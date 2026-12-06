// api/dlq/_handlers/retry.js
// Dead Letter Queue Handler - Retry a failed notification via Dispatcher (ADR-030)
import { createClient } from '@supabase/supabase-js';
import ws from 'ws';
import { createLogger } from '../../../server/bot/logger.js';
import { dispatchNotification } from '../../../server/notifications/dispatcher/dispatchNotification.js';
import { Expo } from 'expo-server-sdk';
import { getServerTimestamp } from '../../../server/utils/dateUtils.js';
import { createDlqRepository, processDlqEntry } from '../../../server/notifications/repositories/dlqRepository.js';

const logger = createLogger('DLQRetry');

const supabaseUrl = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL;
const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const botToken = process.env.TELEGRAM_BOT_TOKEN;

// === HELPERS: Repository Setup ===

function _createRepositories(supabase) {
  const preferencesRepo = {
    async getByUserId(userId) {
      const { data } = await supabase.from('user_settings').select('notification_preference').eq('user_id', userId).maybeSingle();
      return data?.notification_preference || 'telegram';
    },
    async hasTelegramChat(userId) {
      const { data } = await supabase.from('user_settings').select('telegram_chat_id').eq('user_id', userId).maybeSingle();
      return !!data?.telegram_chat_id;
    },
    async getSettingsByUserId(userId) {
      const { data } = await supabase.from('user_settings').select('*').eq('user_id', userId).maybeSingle();
      return data || {};
    }
  };

  const devicesRepo = {
    async listActiveByUser(userId, provider) {
      const { data } = await supabase.from('notification_devices').select('*').eq('user_id', userId).eq('provider', provider).eq('is_active', true);
      return data || [];
    },
    async deactivateByToken(token) {
      const { error } = await supabase
        .from('notification_devices')
        .update({ is_active: false, updated_at: getServerTimestamp() })
        .eq('push_token', token);
      if (error) logger.error('Falha ao desativar device por token', null, { error: error.message });
    }
  };

  const dlqRepo = createDlqRepository(supabase);

  return { preferencesRepo, devicesRepo, dlqRepo };
}

function _createBotAdapter(token) {
  return {
    sendMessage: async (chatId, text, options) => {
      const response = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chat_id: chatId, text, ...options })
      });
      const result = await response.json();
      if (!result.ok) throw new Error(result.description);
      return { success: true, messageId: result.result.message_id };
    }
  };
}

const CLOSED_STATUSES = new Set(['resolved', 'discarded']);

function _responseFor(outcome) {
  switch (outcome) {
    case 'resolved':
      return { status: 200, body: { success: true, message: 'Notification sent successfully' } };
    case 'discarded':
      return { status: 409, body: { success: false, error: 'Notificação vencida ou de tipo não reenviável: descartada sem envio' } };
    case 'stale':
      return { status: 409, body: { success: false, error: 'A entrada mudou de estado durante o retry' } };
    default:
      return { status: 500, body: { success: false, error: 'Failed to send notification' } };
  }
}

/**
 * Handler para retry de notificação da DLQ
 */
export async function handleRetry(req, res) {
  const { id } = req.query;

  if (!id) return res.status(400).json({ error: 'Missing notification ID' });

  const supabase = createClient(supabaseUrl, supabaseServiceKey, { realtime: { transport: /* TODO(040-strict): typar transport supabase realtime */ ws as any } });
  const expoClient = new Expo({ accessToken: process.env.EXPO_ACCESS_TOKEN });

  try {
    const { preferencesRepo, devicesRepo, dlqRepo } = _createRepositories(supabase);
    const notification = await dlqRepo.getById(id);

    if (!notification) {
      return res.status(404).json({ error: 'Notification not found' });
    }
    if (CLOSED_STATUSES.has(notification.status)) {
      return res.status(400).json({ error: `Notification already ${notification.status}` });
    }

    const bot = _createBotAdapter(botToken);

    // Mesmo ponto único do reenvio automático: tipo fora da lista ou aviso vencido ⇒ descartado.
    const outcome = await processDlqEntry(notification, {
      repo: dlqRepo,
      dispatch: ({ userId, kind, data, context }) => dispatchNotification({
        userId,
        kind,
        data,
        channels: undefined, // TODO(040-strict): canais explícitos por chamada
        context,
        repositories: { preferences: preferencesRepo, devices: devicesRepo, dlq: dlqRepo },
        bot,
        expoClient
      }),
      resolvedNotes: 'Manually retried via admin interface'
    });

    const { status, body } = _responseFor(outcome);
    return res.status(status).json(body);

  } catch (err) {
    logger.error('Unexpected error during retry', err, { id });
    return res.status(500).json({ error: 'Internal server error', details: err.message });
  }
}
