import { describe, it, expect } from 'vitest'
import { redactAuthUrl } from '../authUrlRedaction'

const SECRETS = ['access_token', 'refresh_token', 'code', 'token', 'token_hash']

describe('redactAuthUrl', () => {
  it.each(['dosiq://auth/callback', 'https://dosiq.app/auth/callback'])(
    'redige os 5 parâmetros na query e no fragmento (%s)',
    (base) => {
      for (const p of SECRETS) {
        for (const sep of ['?', '#']) {
          const out = redactAuthUrl(`${base}${sep}type=recovery&${p}=SEGREDO123&error_code=otp_expired`)
          expect(out).not.toContain('SEGREDO123')
          expect(out).toContain(`${p}=[redigido]`)
          expect(out).toContain('type=recovery')
          expect(out).toContain('error_code=otp_expired')
        }
      }
    }
  )

  it('fragmento completo do fluxo implícito', () => {
    const out = redactAuthUrl(
      'dosiq://auth/callback#access_token=aaa.bbb.ccc&expires_in=3600&refresh_token=rrr&token_type=bearer&type=recovery'
    )
    expect(out).toBe(
      'dosiq://auth/callback#access_token=[redigido]&expires_in=3600&refresh_token=[redigido]&token_type=bearer&type=recovery'
    )
  })

  it('primeiro parâmetro logo após ? e caixa diferente', () => {
    expect(redactAuthUrl('https://x/a?CODE=abc')).toBe('https://x/a?CODE=[redigido]')
  })

  it('não confunde parâmetro com sufixo parecido', () => {
    expect(redactAuthUrl('https://x/a?error_code=bad&mycode=1')).toBe('https://x/a?error_code=bad&mycode=1')
  })

  it('URL sem query fica igual; não-string vira vazio', () => {
    expect(redactAuthUrl('dosiq://auth/callback')).toBe('dosiq://auth/callback')
    expect(redactAuthUrl(undefined)).toBe('')
    expect(redactAuthUrl(42)).toBe('')
  })
})
