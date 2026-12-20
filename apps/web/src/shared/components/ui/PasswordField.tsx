import { useState, type CSSProperties, type InputHTMLAttributes, type Ref } from 'react'
import { Eye, EyeOff } from 'lucide-react'
import './PasswordField.css'

type PasswordFieldProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> & {
  ref?: Ref<HTMLInputElement>
  /** Estilo do próprio input (`style` vai para o contêiner). */
  inputStyle?: CSSProperties
}

/**
 * Campo de senha com botão de ver/ocultar. Começa oculto; mostrar é escolha da pessoa (reduz erro de
 * digitação no teclado da tela).
 */
export default function PasswordField({ ref, className, style, inputStyle, ...inputProps }: PasswordFieldProps) {
  const [visible, setVisible] = useState(false)

  return (
    <div className="password-field" style={style}>
      <input
        {...inputProps}
        ref={ref}
        style={inputStyle}
        type={visible ? 'text' : 'password'}
        className={`password-field__input${className ? ` ${className}` : ''}`}
      />
      <button
        type="button"
        className="password-field__toggle"
        onClick={() => setVisible((v) => !v)}
        aria-label={visible ? 'Ocultar senha' : 'Mostrar senha'}
        aria-pressed={visible}
        disabled={inputProps.disabled}
      >
        {visible ? <EyeOff size={20} aria-hidden="true" /> : <Eye size={20} aria-hidden="true" />}
      </button>
    </div>
  )
}
