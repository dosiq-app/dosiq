// Chave local do token expo registrado. Módulo próprio para o registro e a liberação a lerem sem
// import circular (registerPushToken ⇄ releaseDeviceToken).
export const PUSH_TOKEN_KEY = '@dosiq/expo-push-token'
