import { describe, it, expect, vi, afterEach } from 'vitest'
import { createRef } from 'react'
import { render, screen, fireEvent } from '@testing-library/react'
import PasswordField from '../PasswordField'

afterEach(() => {
  vi.clearAllMocks()
  vi.clearAllTimers()
})

describe('PasswordField', () => {
  it('começa oculto e alterna mostrar/ocultar', () => {
    render(<PasswordField aria-label="Senha" />)
    const input = screen.getByLabelText('Senha')
    expect(input).toHaveAttribute('type', 'password')

    fireEvent.click(screen.getByRole('button', { name: 'Mostrar senha' }))
    expect(input).toHaveAttribute('type', 'text')
    expect(screen.getByRole('button', { name: 'Ocultar senha' })).toHaveAttribute('aria-pressed', 'true')

    fireEvent.click(screen.getByRole('button', { name: 'Ocultar senha' }))
    expect(input).toHaveAttribute('type', 'password')
  })

  it('botão não envia o formulário e repassa ref, valor e onChange', () => {
    const onSubmit = vi.fn((e) => e.preventDefault())
    const onChange = vi.fn()
    const ref = createRef<HTMLInputElement>()
    render(
      <form onSubmit={onSubmit}>
        <PasswordField ref={ref} aria-label="Senha" value="abc" onChange={onChange} />
      </form>
    )
    fireEvent.click(screen.getByRole('button', { name: 'Mostrar senha' }))
    expect(onSubmit).not.toHaveBeenCalled()
    expect(ref.current).toBe(screen.getByLabelText('Senha'))
    fireEvent.change(screen.getByLabelText('Senha'), { target: { value: 'abcd' } })
    expect(onChange).toHaveBeenCalledTimes(1)
  })

  it('desabilitado junto com o campo', () => {
    render(<PasswordField aria-label="Senha" disabled />)
    expect(screen.getByRole('button', { name: 'Mostrar senha' })).toBeDisabled()
  })
})
