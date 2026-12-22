// ResetPasswordScreen — troca completa, Cancelar e novo login quando o servidor não aceita a senha nova.

import React from 'react'
import { Alert } from 'react-native'
import { render, screen, fireEvent, act } from '@testing-library/react-native'

const mockComplete = jest.fn((..._a: any[]) => Promise.resolve({ success: true, outcome: 'done', error: null } as any))
const mockCancel = jest.fn(() => Promise.resolve({ success: true }))
jest.mock('../../platform/auth/authService', () => ({
  completePasswordRecovery: (...a: any[]) => mockComplete(...a),
  cancelPasswordRecovery: () => mockCancel(),
}))
jest.mock('@shared/components/form/KeyboardShell', () => ({ children }) => children)
jest.mock('lucide-react-native', () => new Proxy({}, { get: () => () => null }))
jest.mock('react-native-safe-area-context', () => {
  const { View } = require('react-native')
  return { SafeAreaView: View, SafeAreaProvider: ({ children }) => children, useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }) }
})

import ResetPasswordScreen from '../ResetPasswordScreen'

afterEach(() => {
  jest.clearAllMocks()
  jest.clearAllTimers()
})

function fill() {
  fireEvent.changeText(screen.getByPlaceholderText('Nova senha'), 'novaSenha1')
  fireEvent.changeText(screen.getByPlaceholderText('Confirmar nova senha'), 'novaSenha1')
}

it('troca concluída mostra "Senha alterada!" e só sai pelo Continuar', async () => {
  const onComplete = jest.fn()
  render(<ResetPasswordScreen route={{ params: { onComplete } }} />)
  fill()
  await act(async () => { fireEvent.press(screen.getByText('Definir nova senha')) })
  expect(mockComplete).toHaveBeenCalledWith('novaSenha1', 'novaSenha1')
  expect(screen.getByText('Senha alterada!')).toBeTruthy()
  expect(onComplete).not.toHaveBeenCalled()
  fireEvent.press(screen.getByText('Continuar'))
  expect(onComplete).toHaveBeenCalledTimes(1)
})

it('erro da troca fica na tela, sem sair da recuperação', async () => {
  mockComplete.mockResolvedValueOnce({ success: false, outcome: null, error: 'Senha fraca' })
  render(<ResetPasswordScreen route={{ params: {} }} />)
  fill()
  await act(async () => { fireEvent.press(screen.getByText('Definir nova senha')) })
  expect(screen.getByText('Senha fraca')).toBeTruthy()
  expect(screen.queryByText('Senha alterada!')).toBeNull()
})

it('novo login recusado avisa para entrar com a senha nova', async () => {
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined)
  mockComplete.mockResolvedValueOnce({ success: true, outcome: 'relogin_required', error: null })
  render(<ResetPasswordScreen route={{ params: {} }} />)
  fill()
  await act(async () => { fireEvent.press(screen.getByText('Definir nova senha')) })
  expect(alert).toHaveBeenCalledWith('Senha alterada', expect.stringContaining('senha nova'))
  alert.mockRestore()
})

it('Cancelar encerra a recuperação', async () => {
  render(<ResetPasswordScreen route={{ params: {} }} />)
  await act(async () => { fireEvent.press(screen.getByText('Cancelar')) })
  expect(mockCancel).toHaveBeenCalledTimes(1)
  expect(mockComplete).not.toHaveBeenCalled()
})
