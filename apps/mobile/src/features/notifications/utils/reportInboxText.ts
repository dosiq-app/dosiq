// Relatórios de adesão: o corpo gravado é o texto do Telegram, que não tem campo de título e por
// isso abre com o título em negrito. Na inbox o título já tem lugar próprio, então essa primeira
// linha sai do corpo e o título vem da coluna `title`.

export const REPORT_KINDS: ReadonlyArray<string> = ['adherence_report', 'weekly_adherence', 'monthly_report']

/** O corpo começa com uma linha inteira em negrito seguida de linha em branco. */
const LEADING_BOLD_LINE = /^\*[^*\n]+\*\n\n/

export function isReportKind(type: string | null | undefined): boolean {
  return !!type && REPORT_KINDS.includes(type)
}

/** Remove a linha de título em negrito do início do corpo de um relatório; demais tipos intactos. */
export function stripReportTitleLine(type: string | null | undefined, body: string | null | undefined): string | null {
  if (body == null) return null
  if (!isReportKind(type)) return body
  return body.replace(LEADING_BOLD_LINE, '')
}
