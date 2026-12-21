// Link e código do cadastro saem do mesmo token: abrir o link (ou um robô de e-mail abri-lo)
// consome o código. O servidor responde igual para código errado, expirado ou já usado, e a tela
// não distingue: uma mensagem só cobre os dois caminhos sem revelar qual deles ocorreu.
export const SIGNUP_OTP_ERROR_MESSAGE =
  'Código inválido ou expirado. Confira os dígitos e tente de novo. Se você já abriu o link do e-mail, sua conta está confirmada: volte ao login e entre com seu e-mail e senha.'

