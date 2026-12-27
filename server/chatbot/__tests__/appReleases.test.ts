import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, it, expect } from 'vitest'
import { compareSemver } from '@dosiq/core'
import { appVersionText, PUBLISHED_VERSIONS, RELEASE_NOTES, releaseNotesText, travelModeText, updateLineFor } from '../appReleases.js'
import { latestInstalled, type DeviceRow } from '../appVersion.js'

const ROOT = path.join(import.meta.dirname, '../../..')
const read = (file: string) => readFileSync(path.join(ROOT, file), 'utf8')
const minorOf = (version: string) => version.split('.').slice(0, 2).join('.')

describe('gate de lançamento', () => {
  it('a versão do app tem novidade escrita em appReleases.ts', () => {
    const appVersion = /APP_VERSION = '([\d.]+)'/.exec(read('apps/mobile/app.config.js'))?.[1]
    expect(appVersion).toBeTruthy()
    expect(RELEASE_NOTES.map((note) => note.version)).toContain(minorOf(appVersion!))
  })

  it('a versão publicada é a última que o RELEASES.md diz publicada', () => {
    const published = [...read('docs/standards/RELEASES.md').matchAll(/^## v([\d.]+) — publicada/gm)].map((match) => match[1])
    const newest = published.sort((a, b) => compareSemver(b, a) ?? 0)[0]
    expect(Object.values(PUBLISHED_VERSIONS)).toContain(newest)
    for (const version of Object.values(PUBLISHED_VERSIONS)) expect(published).toContain(version)
  })
})

describe('appVersionText', () => {
  const both = { ios: '0.36.0', android: '0.36.0' }

  it('versão antiga: diz o que falta e que há atualização', () => {
    expect(appVersionText({ platform: 'ios', version: '0.35.0' }, both)).toBe(
      'VERSÃO DO APP: instalada 0.35.0 (iPhone). A 0.36.0 já está na App Store: há atualização. Ainda não tem as novidades da 0.36.'
    )
    expect(appVersionText({ platform: 'android', version: '0.34.4' }, both)).toContain('novidades da 0.35 nem da 0.36.')
  })

  it('versão atual', () => {
    expect(appVersionText({ platform: 'android', version: '0.36.0' }, both)).toBe(
      'VERSÃO DO APP: instalada 0.36.0 (Android). É a mais recente na Google Play.'
    )
  })

  it('versão desconhecida', () => {
    expect(appVersionText(null, both)).toBe('VERSÃO DO APP: não se sabe qual está instalada. A mais recente nas lojas é a 0.36.0.')
  })

  it('só a correção falta: há atualização, sem novidade faltando', () => {
    const text = appVersionText({ platform: 'ios', version: '0.36.0' }, { ios: '0.36.1', android: '0.36.1' })
    expect(text).toContain('há atualização')
    expect(text).not.toContain('novidades')
  })

  it('build interno acima da loja não anuncia atualização', () => {
    expect(appVersionText({ platform: 'ios', version: '0.36.7' }, both)).toContain('Não há atualização pendente.')
  })

  it('publicada só na outra loja: não anuncia como disponível', () => {
    const split = { ios: '0.35.0', android: '0.36.0' }
    const text = appVersionText({ platform: 'ios', version: '0.35.0' }, split)
    expect(text).toContain('É a mais recente na App Store. A 0.36 ainda não chegou à App Store.')
    expect(text).not.toContain('há atualização')
    expect(appVersionText(null, split)).toContain('a 0.35.0 na App Store e a 0.36.0 na Google Play')
  })

  it('novidade de versão que nenhuma loja publicou não vai ao modelo', () => {
    expect(releaseNotesText({ ios: '0.35.0', android: '0.35.0' })).not.toContain('0.36')
    expect(releaseNotesText(both)).toContain('- 0.36: ')
  })
})

describe('travelModeText', () => {
  it('só ensina o caminho a quem pode ter o recurso', () => {
    expect(travelModeText({ platform: 'android', version: '0.36.0' })).toContain('Usar o fuso daqui')
    expect(travelModeText(null)).toContain('não se sabe se a versão instalada tem. Se tiver:')
    expect(travelModeText({ platform: 'ios', version: '0.35.9' })).toBe(
      'MODO VIAGEM: existe desde a 0.36; a versão instalada ainda não tem. Só muda a hora mostrada na tela Hoje; os lembretes seguem o horário de casa.'
    )
  })
})

describe('updateLineFor', () => {
  const both = { ios: '0.36.0', android: '0.36.0' }
  const old = { platform: 'android', version: '0.34.4' } as const
  const LINE = 'Seu app está na versão 0.34.4. A 0.36.0 já está na Google Play.'

  it.each([
    'Como uso o modo viagem?',
    'O app me ajuda com o fuso?',
    'O que mudou nas últimas versões que eu ainda não tenho?',
    'O que tem de novo no app?',
    'Meu aplicativo está atualizado?',
  ])('avisa em "%s"', (question) => {
    expect(updateLineFor(question, old, 'Resposta.', both)).toBe(LINE)
  })

  it.each([
    'Qual minha próxima dose?',
    'Existe versão genérica da losartana?',
    'Meu médico mudou a dose. Já muda no app?',
    'Vou viajar. Levo a insulina na geladeira?',
  ])('não avisa em "%s"', (question) => {
    expect(updateLineFor(question, old, 'Resposta.', both)).toBeNull()
  })

  it('não repete o que a resposta já diz, nem avisa sem atualização ou sem versão', () => {
    const question = 'Meu app está atualizado?'
    expect(updateLineFor(question, old, 'Você tem a 0.34.4 e a 0.36.0 já está na Google Play.', both)).toBeNull()
    expect(updateLineFor(question, old, 'Você tem a 0.34.4; atualize para a 0.36 na Google\u202fPlay.', both)).toBeNull()
    expect(updateLineFor(question, old, 'Versão 0.36: gráfico novo. Ainda não está na sua 0.34.4.', both)).toBe(LINE)
    expect(updateLineFor(question, { platform: 'ios', version: '0.36.0' }, 'Você tem a 0.36.0.', { ios: '0.36.1', android: '0.36.1' })).toContain('A 0.36.1 já está')
    expect(updateLineFor(question, { platform: 'ios', version: '0.36.0' }, '', both)).toBeNull()
    expect(updateLineFor(question, { platform: 'ios', version: '0.36.7' }, '', both)).toBeNull()
    expect(updateLineFor(question, { platform: 'ios', version: '0.35.0' }, '', { ios: '0.35.0', android: '0.36.0' })).toBeNull()
    expect(updateLineFor(question, null, '', both)).toBeNull()
  })
})

describe('latestInstalled', () => {
  const row = (platform: string | null, app_version: string | null, last_seen_at: string | null): DeviceRow => ({ platform, app_version, last_seen_at })

  it('dois aparelhos: vale o visto por último', () => {
    const rows = [row('ios', '0.36.0', '2026-12-01T10:00:00Z'), row('android', '0.35.0', '2026-12-20T10:00:00+00:00')]
    expect(latestInstalled(rows)).toEqual({ platform: 'android', version: '0.35.0' })
  })

  it('ignora versão nula ou ilegível e plataforma que não é loja', () => {
    const rows = [
      row('ios', null, '2026-12-25T10:00:00Z'), row('ios', 'dev', '2026-12-24T10:00:00Z'), row('web', '4.48.1', '2026-12-23T10:00:00Z'),
      row(null, '0.36.0', '2026-12-23T10:00:00Z'), row('ios', '0.34.4', '2026-12-01T10:00:00Z'),
    ]
    expect(latestInstalled(rows)).toEqual({ platform: 'ios', version: '0.34.4' })
    expect(latestInstalled([])).toBeNull()
  })
})
