import React from 'react'
import { Text, View, StyleSheet, type StyleProp, type TextStyle } from 'react-native'
import { timezoneCityLabel } from '@dosiq/core'
// TODO(040-strict): named imports do lucide-react-native batem em TS2305 sob nodenext
import * as LucideIcons from 'lucide-react-native'
import { DoseTimeText } from './DoseTimeText'
import { doseTimeA11yLabel } from './doseTimeLabel'
import { instantToClock } from './instantToClock'
import { useTravelMode } from './travelMode'

const { Plane } = LucideIcons as any

/**
 * Horário do alarme. O texto `time` chega no fuso da agenda (casa). Em modo viagem, com o instante
 * da dose, mostra a hora no relógio da viagem e diz que o modo está ativo — como o chip da Hoje.
 * Sem viagem (ou sem instante), mantém o horário de casa com a legenda de fuso quando diverge.
 */
export function AlarmTimeText({ time, scheduledFor, style, captionStyle, captionColor }: {
  time: string | null | undefined
  scheduledFor?: string | null
  style?: StyleProp<TextStyle>
  captionStyle?: StyleProp<TextStyle>
  captionColor: string
}) {
  const travel = useTravelMode()
  const travelClock = travel ? instantToClock(scheduledFor, travel.travelTz) : null
  if (!travel || !travelClock) {
    return <DoseTimeText time={time} style={style} captionStyle={captionStyle} withCaption zone="schedule" />
  }
  const city = timezoneCityLabel(travel.travelTz)
  const caption = `Em viagem · horário de ${city}`
  return (
    <>
      <Text style={style} accessibilityLabel={`${doseTimeA11yLabel(travelClock, city)}, em viagem`}>{travelClock}</Text>
      <View style={styles.row} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
        <Plane size={14} color={captionColor} strokeWidth={2} />
        <Text style={captionStyle}>{caption}</Text>
      </View>
    </>
  )
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, marginTop: 2 },
})
