import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'

const completePasswordRecovery = vi.fn()
const cancelPasswordRecovery = vi.fn()
vi.mock('@shared/utils/supabase', () => ({
  completePasswordRecovery: (...args: unknown[]) => completePasswordRecovery(...args),
  cancelPasswordRecovery: (...args: unknown[]) => cancelPasswordRecovery(...args),
}))

import ResetPasswordView from '../ResetPasswordView'

function fill(password: string, confirm = password) {
  fireEvent.change(screen.getByLabelText('Nova senha'), { target: { value: password } })
  fireEvent.change(screen.getByLabelText('Confirmar nova senha'), { target: { value: confirm } })
  fireEvent.click(screen.getByText('Salvar nova senha'))
}

afterEach(() => {
  vi.clearAllMocks()
  vi.clearAllTimers()
})

describe('ResetPasswordView (spec 144)', () => {
  it('troca completa com o e-mail da sessão e mostra o sucesso; Continuar conclui', async () => {
    completePasswordRecovery.mockResolvedValueOnce('done')
    const onComplete = vi.fn()
    render(<ResetPasswordView email="a@b.c" onComplete={onComplete} />)
    fill('NovaSenha123')
    await screen.findByText('Senha alterada!')
    expect(completePasswordRecovery).toHaveBeenCalledWith('a@b.c', 'NovaSenha123')
    fireEvent.click(screen.getByText('Continuar'))
    expect(onComplete).toHaveBeenCalledTimes(1)
  })

  it('erro da troca fica na tela (recuperação segue pendente)', async () => {
    completePasswordRecovery.mockRejectedValueOnce({ code: 'same_password' })
    const onComplete = vi.fn()
    render(<ResetPasswordView email="a@b.c" onComplete={onComplete} />)
    fill('NovaSenha123')
    expect(await screen.findByRole('alert')).toHaveTextContent('diferente da senha atual')
    expect(onComplete).not.toHaveBeenCalled()
  })

  it('novo login falhou ⇒ avisa o app para mostrar o login', async () => {
    completePasswordRecovery.mockResolvedValueOnce('relogin_required')
    const onReloginRequired = vi.fn()
    render(<ResetPasswordView email="a@b.c" onComplete={vi.fn()} onReloginRequired={onReloginRequired} />)
    fill('NovaSenha123')
    await waitFor(() => expect(onReloginRequired).toHaveBeenCalledTimes(1))
    expect(screen.queryByText('Senha alterada!')).toBeNull()
  })

  it('validação local não chama o serviço', () => {
    render(<ResetPasswordView email="a@b.c" onComplete={vi.fn()} />)
    fill('curta')
    expect(screen.getByRole('alert')).toHaveTextContent('mínimo 8')
    fill('NovaSenha123', 'Outra12345')
    expect(screen.getByRole('alert')).toHaveTextContent('não coincidem')
    expect(completePasswordRecovery).not.toHaveBeenCalled()
  })

  it('os dois campos têm o olho e começam ocultos', () => {
    render(<ResetPasswordView email="a@b.c" onComplete={vi.fn()} />)
    expect(screen.getAllByRole('button', { name: 'Mostrar senha' })).toHaveLength(2)
    expect(screen.getByLabelText('Nova senha')).toHaveAttribute('type', 'password')
    expect(screen.getByLabelText('Confirmar nova senha')).toHaveAttribute('type', 'password')
  })

  it('Cancelar encerra a sessão do link', async () => {
    cancelPasswordRecovery.mockResolvedValueOnce(undefined)
    render(<ResetPasswordView email="a@b.c" onComplete={vi.fn()} />)
    fireEvent.click(screen.getByText('Cancelar'))
    await waitFor(() => expect(cancelPasswordRecovery).toHaveBeenCalledTimes(1))
  })
})
