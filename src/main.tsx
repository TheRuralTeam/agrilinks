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
    if (this.state.hasError || offline)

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
              width: min(100%, 340px);
              display: grid;
              gap: 8px;
              margin-top: 24px;
            }
            .agrilink-unavailable__actions button {
              min-height: 44px;
              border: 1px solid transparent;
              border-radius: 999px;
              padding: 10px 20px;
              font: inherit;
              font-size: 13px;
              font-weight: 650;
              letter-spacing: -.01em;
              cursor: pointer;
              -webkit-tap-highlight-color: transparent;
              transition: background 200ms ease, border-color 200ms ease, transform 200ms ease;
            }
            .agrilink-unavailable__actions button:focus-visible {
              outline: 2px solid rgba(8,128,60,.35);
              outline-offset: 3px;
            }
            .agrilink-unavailable__actions button:active { transform: scale(.985); }
            .agrilink-unavailable__primary {
              color: #17643A;
              background: rgba(8,128,60,.105);
              border-color: rgba(8,128,60,.08);
            }
            .agrilink-unavailable__primary:hover {
              background: rgba(8,128,60,.15);
              border-color: rgba(8,128,60,.14);
            }
            .agrilink-unavailable__secondary {
              color: #718078;
              background: transparent;
              border-color: rgba(72,105,82,.12);
            }
            .agrilink-unavailable__secondary:hover {
              color: #42634D;
              background: rgba(255,255,255,.48);
              border-color: rgba(72,105,82,.18);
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
