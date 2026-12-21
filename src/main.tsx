import { Component, type ErrorInfo, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App.tsx'
import './index.css'
import './i18n' // Initialize i18n
import Loader, { ProcessingScreenProvider } from './components/ui/Loader'

class AppErrorBoundary extends Component<
  { children: ReactNode },
  { hasError: boolean; recoveryAttempted: boolean }
> {
  state = { hasError: false, recoveryAttempted: false }
  private recoveryTimer?: number

  static getDerivedStateFromError() {
    return { hasError: true }
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error('Erro ao renderizar a aplicação:', error, errorInfo)

    // Uma única recuperação automática por sessão evita ciclos infinitos
    // quando a falha é permanente. O loader global mantém a experiência visual.
    const recoveryKey = 'agrilink-render-recovery-attempted'
    let alreadyAttempted = false
    try {
      alreadyAttempted = sessionStorage.getItem(recoveryKey) === '1'
      if (!alreadyAttempted) sessionStorage.setItem(recoveryKey, '1')
    } catch {
      alreadyAttempted = true
    }

    if (alreadyAttempted) {
      this.setState({ recoveryAttempted: true })
      return
    }

    this.recoveryTimer = window.setTimeout(() => window.location.reload(), 1400)
  }

  componentWillUnmount() {
    if (this.recoveryTimer) window.clearTimeout(this.recoveryTimer)
  }

  render() {
    if (this.state.hasError) {
      return (
        <main
          style={{
            minHeight: '100vh',
            display: 'grid',
            placeItems: 'center',
            padding: 24,
            textAlign: 'center',
            color: '#173B28',
            fontFamily: "'Plus Jakarta Sans', system-ui, sans-serif",
          }}
        >
          <section style={{ display: 'grid', justifyItems: 'center', gap: 16 }}>
            <Loader label="A recuperar a aplicação" />
            <p style={{ margin: 0, fontSize: 14, color: '#52665A' }} role="status" aria-live="polite">
              {this.state.recoveryAttempted
                ? 'A aplicação continua a recuperar. Podes tentar novamente.'
                : 'Estamos a recuperar a aplicação…'}
            </p>
            {this.state.recoveryAttempted && (
              <button
                type="button"
                onClick={() => window.location.reload()}
                style={{
                  border: 0,
                  borderRadius: 14,
                  padding: '11px 18px',
                  background: '#08803C',
                  color: '#FFFFFF',
                  fontWeight: 700,
                  cursor: 'pointer',
                  font: 'inherit',
                }}
              >
                Tentar novamente
              </button>
            )}
          </section>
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
