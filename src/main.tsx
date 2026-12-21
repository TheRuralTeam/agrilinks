import { Component, type ErrorInfo, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App.tsx'
import './index.css'
import './i18n' // Initialize i18n
import { ProcessingScreenProvider } from './components/ui/Loader'
import agrilinkLogo from './assets/LogoAgriLinkOfficiallNoBackground.png'

type AppErrorBoundaryState = {
  hasError: boolean
  isOnline: boolean
}

class AppErrorBoundary extends Component<
  { children: ReactNode },
  AppErrorBoundaryState
> {
  state: AppErrorBoundaryState = {
    hasError: false,
    isOnline: typeof navigator === 'undefined' ? true : navigator.onLine,
  }

  static getDerivedStateFromError(): Partial<AppErrorBoundaryState> {
    return { hasError: true }
  }

  componentDidMount() {
    window.addEventListener('online', this.handleOnline)
    window.addEventListener('offline', this.handleOffline)
  }

  componentWillUnmount() {
    window.removeEventListener('online', this.handleOnline)
    window.removeEventListener('offline', this.handleOffline)
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    // Registar o detalhe técnico para diagnóstico, sem o expor ao utilizador.
    console.error('Erro ao renderizar a aplicação:', error, errorInfo)
  }

  private handleOnline = () => this.setState({ isOnline: true })
  private handleOffline = () => this.setState({ isOnline: false })

  private retry = () => {
    window.location.reload()
  }

  private goHome = () => {
    window.location.assign('/')
  }

  render() {
    // Consultar também o estado nativo do browser, sem depender apenas do evento offline.
    const offline = typeof navigator !== 'undefined' && (!navigator.onLine || !this.state.isOnline)
    if (this.state.hasError || offline) {
      return (
        <main className="agrilink-unavailable">
          <section className="agrilink-unavailable__panel" aria-labelledby="unavailable-title">
            <div className="agrilink-unavailable__brand">
              <img src={agrilinkLogo} alt="AgriLink" />
            </div>

            <div className="agrilink-unavailable__status" aria-hidden="true">
              <span className="agrilink-unavailable__status-ring" />
              <span className="agrilink-unavailable__status-icon">
                {offline ? '!' : '…'}
              </span>
            </div>

            <p className="agrilink-unavailable__eyebrow">
              {offline ? 'LIGAÇÃO INDISPONÍVEL' : 'INDISPONIBILIDADE TEMPORÁRIA'}
            </p>
            <h1 id="unavailable-title">
              {offline ? 'Parece que estás sem ligação' : 'Não foi possível abrir esta página'}
            </h1>
            <p className="agrilink-unavailable__description" role="status" aria-live="polite">
              {offline
                ? 'Verifica a tua ligação à internet. Assim que estiver restabelecida, podes tentar novamente.'
                : 'Ocorreu uma falha inesperada ou um conflito ao preparar esta página. A tua informação não foi alterada por esta mensagem.'}
            </p>

            <div className="agrilink-unavailable__actions">
              <button type="button" onClick={this.retry} className="agrilink-unavailable__primary">
                Tentar novamente
              </button>
              <button type="button" onClick={this.goHome} className="agrilink-unavailable__secondary">
                Ir para a página inicial
              </button>
            </div>

            <p className="agrilink-unavailable__footnote">
              A AgriLink estará pronta para continuar assim que a ligação ou o serviço estiver disponível.
            </p>
          </section>

          <style>{`
            .agrilink-unavailable {
              min-height: 100vh;
              min-height: 100svh;
              box-sizing: border-box;
              display: grid;
              place-items: center;
              padding: 28px 20px;
              color: #173B28;
              font-family: 'Plus Jakarta Sans', system-ui, sans-serif;
              background: linear-gradient(135deg, #FAF8F3 0%, #EFF7EF 52%, #F7F8F1 100%);
            }
            .agrilink-unavailable__panel {
              width: min(100%, 460px);
              display: flex;
              flex-direction: column;
              align-items: center;
              text-align: center;
            }
            .agrilink-unavailable__brand img {
              display: block;
              width: 154px;
              height: 76px;
              object-fit: contain;
            }
            .agrilink-unavailable__status {
              position: relative;
              width: 76px;
              height: 76px;
              display: grid;
              place-items: center;
              margin: 28px 0 22px;
              border-radius: 50%;
              background: rgba(255,255,255,.52);
            }
            .agrilink-unavailable__status-ring {
              position: absolute;
              inset: 0;
              border: 2px solid rgba(8,128,60,.16);
              border-top-color: #08803C;
              border-radius: 50%;
              transform: rotate(-28deg);
            }
            .agrilink-unavailable__status-icon {
              display: grid;
              place-items: center;
              width: 46px;
              height: 46px;
              border-radius: 50%;
              color: #08803C;
              background: rgba(8,128,60,.09);
              font-size: 25px;
              font-weight: 800;
            }
            .agrilink-unavailable__eyebrow {
              margin: 0 0 10px;
              color: #568064;
              font-size: 10px;
              font-weight: 800;
              letter-spacing: .15em;
            }
            .agrilink-unavailable h1 {
              max-width: 390px;
              margin: 0;
              color: #173B28;
              font-size: clamp(23px, 5vw, 30px);
              line-height: 1.2;
              letter-spacing: -.045em;
              font-weight: 800;
            }
            .agrilink-unavailable__description {
              max-width: 380px;
              margin: 14px 0 0;
              color: #65766B;
              font-size: 14px;
              line-height: 1.7;
            }
            .agrilink-unavailable__actions {
              width: min(100%, 360px);
              display: grid;
              gap: 10px;
              margin-top: 26px;
            }
            .agrilink-unavailable__actions button {
              position: relative;
              isolation: isolate;
              min-height: 48px;
              border: 1px solid rgba(255,255,255,.72);
              border-radius: 999px;
              padding: 12px 22px;
              font: inherit;
              font-size: 13px;
              font-weight: 650;
              letter-spacing: -.01em;
              cursor: pointer;
              -webkit-tap-highlight-color: transparent;
              -webkit-backdrop-filter: saturate(165%) blur(18px);
              backdrop-filter: saturate(165%) blur(18px);
              box-shadow: inset 0 1px 0 rgba(255,255,255,.82), 0 5px 16px rgba(31,75,47,.055);
              transition: background 220ms ease, border-color 220ms ease, box-shadow 220ms ease, transform 220ms cubic-bezier(.2,.75,.25,1);
            }
            .agrilink-unavailable__actions button:focus-visible {
              outline: 2px solid rgba(8,128,60,.48);
              outline-offset: 3px;
            }
            .agrilink-unavailable__actions button:active {
              transform: scale(.985);
              box-shadow: inset 0 1px 2px rgba(31,75,47,.08), 0 2px 8px rgba(31,75,47,.045);
            }
            .agrilink-unavailable__primary {
              color: #145B35;
              background: linear-gradient(145deg, rgba(255,255,255,.82), rgba(224,244,229,.68));
              border-color: rgba(8,128,60,.19) !important;
              box-shadow: inset 0 1px 0 rgba(255,255,255,.94), inset 0 -1px 0 rgba(8,128,60,.045), 0 6px 18px rgba(8,128,60,.09);
            }
            .agrilink-unavailable__primary:hover {
              background: linear-gradient(145deg, rgba(255,255,255,.94), rgba(214,240,221,.82));
              border-color: rgba(8,128,60,.28) !important;
              box-shadow: inset 0 1px 0 rgba(255,255,255,.98), 0 8px 22px rgba(8,128,60,.13);
            }
            .agrilink-unavailable__secondary {
              color: #52685A;
              background: rgba(255,255,255,.46);
              border-color: rgba(255,255,255,.76);
              box-shadow: inset 0 1px 0 rgba(255,255,255,.78), 0 3px 12px rgba(31,75,47,.035);
            }
            .agrilink-unavailable__secondary:hover {
              color: #315B40;
              background: rgba(255,255,255,.68);
              border-color: rgba(255,255,255,.92);
              box-shadow: inset 0 1px 0 rgba(255,255,255,.94), 0 5px 16px rgba(31,75,47,.065);
            }
            @supports not ((backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px))) {
              .agrilink-unavailable__actions button { background-color: #F4F8F3; }
              .agrilink-unavailable__primary { background-color: #E6F2E8; }
            }
            @media (max-width: 420px) {
              .agrilink-unavailable__actions { width: min(100%, 340px); }
              .agrilink-unavailable__actions button { min-height: 48px; }
            }
            .agrilink-unavailable__footnote {
              max-width: 330px;
              margin: 24px 0 0;
              color: #87948B;
              font-size: 11px;
              line-height: 1.6;
            }
            @media (prefers-reduced-motion: reduce) {
              .agrilink-unavailable__actions button { transition: none; }
            }
          `}</style>
        </main>
      )
    }

    return this.props.children
  }
}

if ('serviceWorker' in navigator && import.meta.env.DEV) {
  void navigator.serviceWorker.getRegistrations()
    .then((registrations) => Promise.all(registrations.map((registration) => registration.unregister())))
    .catch((error) => console.warn('Não foi possível desactivar o service worker durante o desenvolvimento:', error))
} else if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('/service-worker.js')
      .then((registration) => {
        registration.update().catch(() => undefined)
      })
      .catch((error) => {
        console.error('Service worker registration failed:', error);
      });
  });
}

const rootElement = document.getElementById('root')

if (!rootElement) {
  throw new Error('Elemento raiz da aplicação não encontrado')
}

// No hiding of content — theme applied early via inline script in index.html
createRoot(rootElement).render(
  <ProcessingScreenProvider>
    <AppErrorBoundary>
      <App />
    </AppErrorBoundary>
  </ProcessingScreenProvider>,
)
