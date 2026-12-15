import React from 'react'
import { Text, View, StyleSheet, type StyleProp, type TextStyle, type ViewStyle } from 'react-native'
import { colors, typography } from '@shared/styles/tokens'
// TODO(040-strict): named imports do lucide-react-native batem em TS2305 sob nodenext
import * as LucideIcons from 'lucide-react-native'
import { doseTimeA11yLabel, doseTimezoneCaption } from './doseTimeLabel'
import { useDoseTimezoneCity } from './useDoseTimezone'
import { useTravelMode } from './travelMode'
import { timezoneCityLabel } from '@dosiq/core'

const { Globe, Plane } = LucideIcons as any

/**
 * Horário de dose que diz o fuso quando aparelho e agenda divergem.
 * - Leitor de tela: sempre "8 horas, horário de São Paulo" (inclusive em linha de lista).
 * - Visual: `withCaption` mostra "horário de São Paulo" logo abaixo (cartões de dose única);
 *   nas listas a legenda vai uma vez no cabeçalho (`DoseTimezoneListCaption`).
 * `text` é o que aparece (ex.: "Próxima: 08:00"); `time` ("08:00") é o horário falado.
 */
export function DoseTimeText({ time, text, style, captionStyle, containerStyle, withCaption = false, numberOfLines, zone = 'display' }: {
  time: string | null | undefined
  text?: string
  style?: StyleProp<TextStyle>
  captionStyle?: StyleProp<TextStyle>
  /** Envolve horário + legenda (ex.: margem do bloco nos cartões). */
  containerStyle?: StyleProp<ViewStyle>
  withCaption?: boolean
  numberOfLines?: number
  /** 'schedule' quando `time` já vem no fuso da agenda (alarme), não no exibido. */
  zone?: 'display' | 'schedule'
}) {
  const city = useDoseTimezoneCity(zone)
  const shown = text ?? time ?? ''
  const prefix = text && time && text !== time ? text.replace(time, '').trim() : ''
  const spoken = `${prefix ? `${prefix} ` : ''}${doseTimeA11yLabel(time, city)}`.trim()
  const caption = withCaption ? doseTimezoneCaption(city, 'single') : null
  const body = (
    <>
      <Text style={style} numberOfLines={numberOfLines} accessibilityLabel={spoken || undefined}>{shown}</Text>
      {caption ? (
        <Text style={[styles.caption, captionStyle]} importantForAccessibility="no" accessibilityElementsHidden>
          {caption}
        </Text>
      ) : null}
    </>
  )
  return containerStyle ? <View style={containerStyle}>{body}</View> : body
}

/**
 * Cabeçalho de lista: "Horários de São Paulo" quando os fusos divergem; em modo viagem (exibição no
 * fuso da viagem), "Em viagem · horários de Tóquio".
 */
export function DoseTimezoneListCaption({ style }: { style?: StyleProp<TextStyle> }) {
  const divergent = doseTimezoneCaption(useDoseTimezoneCity(), 'list')
  const travel = useTravelMode()
  const caption = divergent ?? (travel ? `Em viagem · horários de ${timezoneCityLabel(travel.travelTz)}` : null)
  if (!caption) return null
  const Icon = divergent ? Globe : Plane
  return (
    <View style={styles.listChip}>
      <Icon size={14} color={colors.brand.primary} strokeWidth={2} />
      <Text style={[styles.listCaption, style]}>{caption}</Text>
    </View>
  )
}

const styles = StyleSheet.create({
  caption: {
    fontSize: 12,
    color: colors.text.secondary,
    marginTop: 2,
    fontFamily: typography.fontFamily.regular || 'System',
  },
  listChip: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 6,
    marginTop: 6,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: colors.brand.mint,
    borderWidth: 1,
    borderColor: colors.brand.secondary,
  },
  listCaption: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.brand.forest,
    fontFamily: typography.fontFamily.medium || typography.fontFamily.regular || 'System',
  },
})
