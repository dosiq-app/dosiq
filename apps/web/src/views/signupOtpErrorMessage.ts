// Link e código do cadastro saem do mesmo token: abrir o link (ou um robô de e-mail abri-lo)
// consome o código. Quem chega aqui com o código "expirado" pode já ter a conta confirmada.
export function signupOtpErrorMessage(err: { code?: string } | null | undefined): string {
  if (err?.code === 'otp_expired') {
    return 'Este código expirou ou já foi usado. Se você já abriu o link do e-mail, sua conta está confirmada: volte ao login e entre com seu e-mail e senha.'
  }
  return 'Código inválido ou expirado. Verifique o código enviado no e-mail.'
}
