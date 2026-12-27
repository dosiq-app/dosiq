/** O modelo às vezes erra uma letra do nome do remédio ("Lantun" por "Lantus"). */

/** Nome curto tem vizinho demais: uma letra trocada já seria outra palavra. */
const MIN_NAME_LETTERS = 6
const SAME_START = 3
const WORD = /\p{L}+/gu

const plain = (text: string) => text.normalize('NFD').replace(/\p{Mn}/gu, '').toLowerCase()
const wordsOf = (text: string): string[] => text.match(WORD) ?? []

/** Uma letra trocada, a mais ou a menos. */
function isOneLetterApart(a: string, b: string): boolean {
  if (a === b || Math.abs(a.length - b.length) > 1) return false
  let start = 0
  while (start < a.length && a[start] === b[start]) start++
  let end = 0
  while (end < Math.min(a.length, b.length) - start && a[a.length - 1 - end] === b[b.length - 1 - end]) end++
  return Math.max(a.length, b.length) - start - end === 1
}

const isPluralOf = (name: string, written: string) => written === `${name}s`

/**
 * Devolve a grafia cadastrada ao nome escrito com uma letra errada.
 *
 * Trocar um remédio por outro seria pior que o erro: só mexe em palavra com inicial maiúscula, que
 * não está em `known` (dados da pessoa e o que ela escreveu) e que tem um único nome parecido.
 */
export function fixMedicineNames(answer: string, medicineNames: string[], known: string[]): string {
  const names = new Map(medicineNames.flatMap(wordsOf).filter((w) => w.length >= MIN_NAME_LETTERS).map((w) => [plain(w), w]))
  if (!names.size) return answer
  const knownWords = new Set([...medicineNames, ...known].flatMap(wordsOf).map(plain))
  return answer.replace(WORD, (word) => {
    const written = plain(word)
    if (word[0] === word[0].toLowerCase() || knownWords.has(written)) return word
    const close = [...names.keys()].filter(
      (name) => name.slice(0, SAME_START) === written.slice(0, SAME_START) && isOneLetterApart(name, written) && !isPluralOf(name, written)
    )
    return close.length === 1 ? names.get(close[0])! : word
  })
}
