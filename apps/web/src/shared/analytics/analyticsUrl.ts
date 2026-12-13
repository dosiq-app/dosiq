/**
 * analyticsUrl.ts — saneamento da URL enviada ao Vercel Web Analytics (ADR-135, ADR-142).
 *
 * Sem React e sem o SDK: é importado pela home estática e pela 404, que não carregam React.
 */

/**
 * URL sem fragmento e sem query: origem medida só pelo referrer. Os `utm_*` só aparecem no
 * painel com o Analytics Plus; sem ele, mandá-los seria enviar dado sem uso. Lança se inválida.
 */
export function sanitizeAnalyticsUrl(raw: string): string {
  const url = new URL(raw)
  url.hash = ''
  url.search = ''
  return url.toString()
}
