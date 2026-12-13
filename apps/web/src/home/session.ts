/**
 * session.ts — comportamentos da home que dependem do navegador: CTA de sessão e barra fixa.
 */
import { hasAuthSignal } from '@utils/authSignal'

type StorageLike = Pick<Storage, 'length' | 'key' | 'getItem'>

/**
 * Com sessão salva no navegador, a home troca "Entrar/Instalar" por "Abrir painel". Só olha a
 * presença da chave de sessão; nunca lê o token nem carrega o cliente do Supabase.
 */
export function applySessionCta(root: HTMLElement, storage: StorageLike | undefined): boolean {
  const hasSession = hasAuthSignal(storage)
  root.classList.toggle('has-session', hasSession)
  return hasSession
}

/**
 * Barra fixa do celular: aparece quando o hero sai da tela. Sem `IntersectionObserver`, fica
 * escondida (a página segue completa sem ela).
 */
export function wireStickyBar(doc: Document, Observer: typeof IntersectionObserver | undefined): boolean {
  const hero = doc.querySelector('.lp-hero')
  const bar = doc.querySelector<HTMLElement>('.lp-mobile-sticky-bar')
  if (!Observer || !hero || !bar) return false
  const observer = new Observer(
    ([entry]) => {
      const visible = !entry.isIntersecting
      bar.classList.toggle('lp-mobile-sticky-bar--visible', visible)
      bar.setAttribute('aria-hidden', String(!visible))
      bar.inert = !visible
    },
    { threshold: 0.1 },
  )
  observer.observe(hero)
  return true
}
