// useTimeSuggestion — par agendado → proposto do tratamento: o do push (quando veio dele) ou o do
// último insight semanal de horário. Recarrega a cada foco da tela.

import { useCallback, useState } from 'react'
import { useFocusEffect } from '@react-navigation/native'
import { fetchLatestTimeSuggestion, type TimeSuggestionPair } from '../services/timeSuggestionService'

export function useTimeSuggestion(protocolId: string | null | undefined, fromRoute: TimeSuggestionPair | null) {
  // States
  const [stored, setStored] = useState<TimeSuggestionPair | null>(null)

  // Effects
  useFocusEffect(
    useCallback(() => {
      if (!protocolId || fromRoute) return
      let cancelled = false
      fetchLatestTimeSuggestion(protocolId)
        .then((pair) => {
          if (!cancelled) setStored(pair)
        })
        .catch(() => {})
      return () => {
        cancelled = true
      }
    }, [protocolId, fromRoute])
  )

  return fromRoute ?? stored
}

export default useTimeSuggestion
