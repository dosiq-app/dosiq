import React, { useCallback, useState } from 'react'
// TODO(040-strict): named imports do lucide-react-native batem em TS2305 sob nodenext
import * as LucideIcons from 'lucide-react-native'
const { Globe, Home } = LucideIcons as any
import PromoCardShell from '@shared/components/ui/PromoCardShell'
import { useToast } from '@shared/components/feedback/Toast'
import { colors } from '@shared/styles/tokens'
import { timezoneCityLabel } from '@dosiq/core'
import TzIntentSheet from '@profile/components/TzIntentSheet'
import { updateTimezone } from '@profile/services/profileService'
import { triggerAlarmResync } from '@platform/alarms/alarmResyncBus'
import { setTravelMode } from '@shared/timezone'
import { logTimezoneChoice } from '@shared/timezone/timezoneChoiceEvent'
import { TIMEZONE_CHOICES, TIMEZONE_ENTRY_POINTS } from '@platform/analytics/analyticsEvents'

interface TimezoneMismatchCardProps {
  deviceTz: string
  scheduleTz: string
  userId?: string | null
  /** Aparelho de volta ao fuso de casa durante o modo viagem: oferece voltar direto. */
  returnHomeTz?: string | null
  /** Fuso de casa (agenda) do modo viagem em vigor; `scheduleTz` é então o da viagem. */
  travelHomeTz?: string | null
  /** "Manter": dispensa enquanto o aparelho seguir neste fuso. */
  onKeep: () => void
  emphasis?: boolean
}

/**
 * Aparelho e horários exibidos em fusos com offset diferente. Viagem e volta para casa só mudam a
 * exibição neste aparelho (a agenda no banco segue no fuso de casa); "Me mudei" grava o fuso novo
 * e regenera as doses futuras. Com sucesso, exibição e aparelho batem e o card some sozinho.
 */
export default function TimezoneMismatchCard({ deviceTz, scheduleTz, userId = null, returnHomeTz = null, travelHomeTz = null, onKeep, emphasis = false }: TimezoneMismatchCardProps) {
  const [open, setOpen] = useState(false)
  const [applying, setApplying] = useState<false | 'travel' | 'move'>(false)
  const toast = useToast()
  const agenda = timezoneCityLabel(scheduleTz)
  const aqui = timezoneCityLabel(deviceTz)

  const apply = useCallback(
    async (mode: 'travel' | 'move' | 'return') => {
      if (mode !== 'move') {
        if (!userId) return
        const homeTz = travelHomeTz ?? scheduleTz
        setTravelMode(userId, mode === 'travel' ? { homeTz, travelTz: deviceTz, startedOnTz: deviceTz } : null)
        logTimezoneChoice(mode === 'travel' ? TIMEZONE_CHOICES.TRAVEL : TIMEZONE_CHOICES.RETURN_HOME, TIMEZONE_ENTRY_POINTS.TODAY_CARD)
        setOpen(false)
        toast.show(mode === 'return' ? 'Modo viagem desligado' : `Em viagem · horários de ${timezoneCityLabel(deviceTz)}`, { variant: 'success' })
        return
      }
      setApplying('move')
      let res: { success?: boolean; error?: string | null } | null = null
      try {
        res = await updateTimezone(deviceTz, { regen: true })
      } catch {
        res = null
      } finally {
        setApplying(false)
      }
      if (res?.success) {
        if (userId) setTravelMode(userId, null)
        logTimezoneChoice(TIMEZONE_CHOICES.MOVE, TIMEZONE_ENTRY_POINTS.TODAY_CARD)
        triggerAlarmResync()
        setOpen(false)
        toast.show('Fuso e horários das doses atualizados', { variant: 'success' })
      } else {
        toast.show(res?.error ?? 'Erro ao salvar fuso horário', { variant: 'error' })
      }
    },
    [deviceTz, scheduleTz, travelHomeTz, userId, toast],
  )

  const keep = useCallback((choice: 'keep' | 'not_now') => {
    logTimezoneChoice(choice === 'keep' ? TIMEZONE_CHOICES.KEEP : TIMEZONE_CHOICES.NOT_NOW, TIMEZONE_ENTRY_POINTS.TODAY_CARD)
    onKeep()
  }, [onKeep])
  const cancel = useCallback(() => {
    logTimezoneChoice(TIMEZONE_CHOICES.CANCEL, TIMEZONE_ENTRY_POINTS.TODAY_CARD)
    setOpen(false)
  }, [])

  if (returnHomeTz) {
    const casa = timezoneCityLabel(returnHomeTz)
    return (
      <PromoCardShell
        emphasis={emphasis}
        icon={<Home size={22} color={colors.text.secondary} strokeWidth={2} />}
        title="A viagem acabou?"
        subtitle={`Seu aparelho voltou ao horário de ${casa}. Os horários ainda aparecem no de ${agenda}.`}
        primary={{
          label: 'Sair do modo viagem',
          accessibilityLabel: 'Sair do modo viagem',
          onPress: () => { apply('return') },
        }}
        secondary={{ label: 'Agora não', accessibilityLabel: 'Agora não', onPress: () => keep('not_now') }}
      />
    )
  }

  return (
    <>
      <PromoCardShell
        emphasis={emphasis}
        icon={<Globe size={22} color={colors.text.secondary} strokeWidth={2} />}
        title={`Suas doses seguem o horário de ${agenda}`}
        subtitle={`Você está em ${aqui} agora.`}
        primary={{ label: 'Usar o fuso daqui', accessibilityLabel: `Usar o fuso de ${aqui}`, onPress: () => setOpen(true) }}
        secondary={{ label: `Manter ${agenda}`, accessibilityLabel: `Manter o horário de ${agenda}`, onPress: () => keep('keep') }}
      />
      <TzIntentSheet
        context="device"
        prompt={open ? { fromTz: scheduleTz, toTz: deviceTz } : null}
        applying={applying}
        onTravel={() => apply('travel')}
        onMove={() => apply('move')}
        onCancel={cancel}
      />
    </>
  )
}
