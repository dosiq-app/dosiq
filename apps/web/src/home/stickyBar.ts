/**
 * stickyBar.ts — barra fixa de instalação da home no celular.
 */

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
