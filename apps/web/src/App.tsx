import { useState, useEffect, lazy, Suspense } from 'react'
import '@shared/styles/index.css'
import Loading from '@shared/components/ui/Loading'
import AppErrorBoundary from '@shared/components/ui/AppErrorBoundary'
import { handleChunkError } from '@shared/utils/chunkReload'
import { hasAuthSignal } from '@utils/authSignal'
import { authCloseDestination, markReturningUser, resolveAuthDefaultLogin } from '@utils/returningUser'
import { Analytics } from '@vercel/analytics/react'
import {
  publicBeforeSend,
  setPublicTracking,
  trackAuthOpen,
} from '@shared/analytics/publicAnalytics'

const AuthenticatedShell = lazy(() => import('./AuthenticatedShell'))
const Auth = lazy(() => import('./views/Auth'))
const ResetPasswordView = lazy(() => import('./views/ResetPasswordView'))

const RELOGIN_NOTICE = 'Sua senha foi alterada. Entre com a nova senha.'

function AppLoading() {
  return (
    <div
      className="app-container"
      style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', height: '100vh' }}
    >
      <Loading text="Carregando..." />
    </div>
  )
}

function PublicShell({ onAuthSuccess, notice = null }: { onAuthSuccess: () => void; notice?: string | null }) {
  const [authDefaultLogin] = useState(() => {
    if (notice) return true
    if (typeof window === 'undefined') return false
    try {
      return resolveAuthDefaultLogin(window.location.search, window.localStorage)
    } catch {
      return false
    }
  })

  // Sem sessão, /app abre direto a tela de entrar/cadastrar: o mount é a abertura do auth no funil
  // (auth_open). Os parâmetros que escolhem o modo (vindos da home e das páginas estáticas) saem da
  // URL depois de lidos.
  useEffect(() => {
    if (typeof window === 'undefined') return
    trackAuthOpen(authDefaultLogin ? 'login' : 'signup')
    try {
      const params = new URLSearchParams(window.location.search)
      if (params.has('login') || params.has('signup') || params.has('auth')) {
        const url = new URL(window.location.href)
        url.searchParams.delete('login')
        url.searchParams.delete('signup')
        url.searchParams.delete('auth')
        const newSearch = url.searchParams.toString()
        window.history.replaceState(
          {},
          '',
          url.pathname + (newSearch ? `?${newSearch}` : '') + url.hash
        )
      }
    } catch {
      // Fallback silencioso em ambientes de teste
    }
  }, [authDefaultLogin])

  return (
    <>
      <a href="#main-content" className="skip-to-content">
        Ir para conteúdo principal
      </a>
      <div className="app-container">
        <main id="main-content" className="app-main">
          <Suspense fallback={<AppLoading />}>
            <Auth
              defaultLogin={authDefaultLogin}
              initialMessage={notice}
              onAuthSuccess={onAuthSuccess}
              onClose={() => window.location.assign(authCloseDestination(document.referrer, window.location.origin))}
            />
          </Suspense>
        </main>
      </div>
    </>
  )
}

// Sessão nova desliga o analytics já, antes de qualquer replaceState do callback de auth: o
// re-render que também desliga a flag só acontece depois do callback.
function stopPublicTrackingOnSession(session: { user?: unknown } | null): void {
  if (session?.user) setPublicTracking(false)
}

function readAuthSignal(): boolean {
  if (typeof window === 'undefined') return false
  let storage: Storage | undefined
  try {
    storage = window.localStorage
  } catch {
    storage = undefined
  }
  return hasAuthSignal(storage, window.location)
}

function AppInner() {
  const [session, setSession] = useState<any>(null)
  // /app sem sessão abre a tela de entrar/cadastrar: o runtime do Supabase sempre carrega aqui
  // (a home pública mora em `/`, sem React e sem Supabase).
  const [isLoading, setIsLoading] = useState(true)
  const [isPasswordRecovery, setIsPasswordRecovery] = useState(false)
  const [authNotice, setAuthNotice] = useState<string | null>(null)
  // Sinal de sessão no boot ⇒ o script de analytics nem é baixado
  const [analyticsAllowed] = useState(() => !readAuthSignal())

  useEffect(() => {
    let cancelled = false
    let unsubscribe: (() => void) | null = null

    import('@shared/utils/supabase')
      .then(({ getCurrentUser, getCurrentSession, isPasswordRecoveryPending, markPasswordRecovery, clearPasswordRecovery, onAuthStateChange, supabase }) => {
        if (cancelled) return

        // Recuperação pendente decide no boot, ANTES de montar qualquer tela logada (sobrevive a
        // reload e nova aba: `amr` da sessão + marcador local).
        Promise.all([getCurrentUser(), getCurrentSession().catch(() => null)])
          .then(([user, currentSession]) => {
            if (cancelled) return
            // Sem a sessão (falha no getSession), o marcador do usuário ainda decide. Um
            // PASSWORD_RECOVERY que chegou antes do boot não é desligado por ele.
            const pending = user ? isPasswordRecoveryPending(currentSession ?? { user }) : false
            setIsPasswordRecovery((prev) => (user ? prev || pending : false))
            setSession(user)
            setIsLoading(false)
          })
          .catch(() => {
            if (!cancelled) {
              setSession(null)
              setIsLoading(false)
            }
          })

        const {
          data: { subscription },
        } = onAuthStateChange(async (event, session) => {
          stopPublicTrackingOnSession(session)
          if (event === 'PASSWORD_RECOVERY') {
            markPasswordRecovery(session?.user?.id)
            setIsPasswordRecovery(true)
            setSession(session?.user ?? null)

            // Limpar o hash da URL para evitar re-gatilhos do fluxo de recuperação em reloads/signouts
            if (window.history && window.history.replaceState) {
              window.history.replaceState(
                null,
                null,
                window.location.pathname + window.location.search
              )
            }
            return
          }

          if (event === 'SIGNED_OUT') {
            // Sessão e recuperação caem JUNTAS: desligar só a recuperação com o usuário ainda em
            // estado monta o shell logado por um render.
            clearPasswordRecovery()
            setIsPasswordRecovery(false)
            setSession(null)
            // Corrida PWA + aba concorrente (outra aba entrou de novo): conferida FORA do callback.
            // `getSession` dentro do `onAuthStateChange` espera o lock que o próprio `signOut` segura
            // — trava esta aba e, pelo Web Lock, todas as outras da mesma origem.
            setTimeout(() => {
              supabase.auth
                .getSession()
                .then(({ data: { session: latestSession } }) => {
                  if (cancelled || !latestSession?.user) return
                  if (isPasswordRecoveryPending(latestSession)) setIsPasswordRecovery(true)
                  setSession(latestSession.user)
                })
                .catch(() => {})
            }, 0)
            return
          }
          // Eventos só LIGAM a recuperação; quem desliga é a troca concluída, o cancelar ou o
          // SIGNED_OUT — a tela de sucesso continua visível depois do novo login com a senha nova.
          if (isPasswordRecoveryPending(session)) setIsPasswordRecovery(true)
          if (session?.user) setAuthNotice(null)
          setSession(session?.user ?? null)
        })
        unsubscribe = () => subscription.unsubscribe()
      })
      .catch((error) => {
        if (cancelled) return
        // Chunk do Supabase indisponível (deploy novo, offline): 1 reload protegido; se já
        // recarregou nesta janela, segue como anônimo em vez de prender no spinner.
        if (handleChunkError()) return
        console.error('Falha ao carregar o módulo de autenticação:', error)
        setSession(null)
        setIsLoading(false)
      })

    return () => {
      cancelled = true
      unsubscribe?.()
    }
  }, [])

  // Escrita no render, não em effect: effects dos filhos rodam antes dos do pai, e o
  // AuthenticatedShell faz replaceState no mount — a flag precisa estar desligada antes disso.
  // Carregando conta como logado.
  setPublicTracking(!isLoading && !session)

  useEffect(() => {
    if (!session) return
    try {
      markReturningUser(window.localStorage)
    } catch {
      // Storage indisponível: sem marca
    }
  }, [session])

  let content
  if (isLoading) {
    content = <AppLoading />
  } else if (!session) {
    content = (
      <PublicShell key={authNotice ?? 'auth'} onAuthSuccess={() => {}} notice={authNotice} />
    )
  } else if (isPasswordRecovery) {
    // Tela cheia, sem o shell: nada logado monta nem busca dado antes da troca.
    content = (
      <Suspense fallback={<AppLoading />}>
        <ResetPasswordView
          email={session.email ?? ''}
          onComplete={() => setIsPasswordRecovery(false)}
          onReloginRequired={() => setAuthNotice(RELOGIN_NOTICE)}
        />
      </Suspense>
    )
  } else {
    content = (
      <Suspense fallback={<AppLoading />}>
        <AuthenticatedShell session={session} />
      </Suspense>
    )
  }

  return (
    <>
      {analyticsAllowed && (
        <Analytics
          beforeSend={publicBeforeSend}
          mode={import.meta.env.PROD ? 'production' : 'development'}
        />
      )}
      {content}
    </>
  )
}

function App() {
  return (
    <AppErrorBoundary>
      <AppInner />
    </AppErrorBoundary>
  )
}

export default App
