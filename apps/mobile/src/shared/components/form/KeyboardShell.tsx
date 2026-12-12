// KeyboardShell — contêiner de tela com form + rodapé fixo que abre espaço para o teclado.
//
// iOS: KeyboardAvoidingView 'padding'. Android edge-to-edge: padding igual à distância entre a base da
// tela e o topo do teclado (`useKeyboardInset`) — o KeyboardAvoidingView do RN recalcula pelo frame da
// própria view e, em algumas telas, fica com sobra depois que o teclado fecha (rodapé sob a barra do
// sistema) ou abre com vão.

import type React from 'react'
import { View, KeyboardAvoidingView, Platform, StyleSheet } from 'react-native'
import { useKeyboardInset } from '@shared/hooks/useKeyboardInset'

export default function KeyboardShell({ children }: { children: React.ReactNode }) {
  const inset = useKeyboardInset()
  if (Platform.OS === 'ios') {
    return <KeyboardAvoidingView style={styles.flex} behavior="padding">{children}</KeyboardAvoidingView>
  }
  return <View style={[styles.flex, { paddingBottom: inset }]}>{children}</View>
}

const styles = StyleSheet.create({ flex: { flex: 1 } })
