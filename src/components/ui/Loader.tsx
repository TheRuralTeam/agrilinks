import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react'
import { getNetworkActivitySnapshot, subscribeNetworkActivity, type ActiveNetworkRequest, type NetworkFailure } from '../../lib/networkActivity'
import agrilinkLogo from '../../assets/LogoAgriLinkOfficiallNoBackground.png'

interface LoaderProps {
  compact?: boolean
  label?: string
  className?: string
}

interface ActiveProcessingScreen { id: number; label: string; startedAt: number }
type RegisterProcessing = (label: string) => () => void
let processingScreenSequence = 0
const ProcessingContext = createContext<RegisterProcessing | null>(null)

const SHOW_AFTER_MS = 120
const HIDE_AFTER_MS = 180

export function ProcessingScreenProvider({ children }: { children: ReactNode }) {
  const [activeScreens, setActiveScreens] = useState<ActiveProcessingScreen[]>([])
  const [visible, setVisible] = useState(false)
  const [network, setNetwork] = useState(getNetworkActivitySnapshot)
  const [networkPillVisible, setNetworkPillVisible] = useState(false)

  const registerProcessingScreen = useCallback((label: string) => {
    const id = ++processingScreenSequence
    setActiveScreens((current) => [...current, { id, label, startedAt: Date.now() }])
    let released = false
    return () => {
      if (released) return
      released = true
      setActiveScreens((current) => current.filter((screen) => screen.id !== id))
    }
  }, [])

  useEffect(() => subscribeNetworkActivity(setNetwork), [])

  useEffect(() => {
    if (network.activeRequests.length === 0) {
      setNetworkPillVisible(false)
      return
    }
    const timer = window.setTimeout(() => setNetworkPillVisible(true), 350)
    return () => window.clearTimeout(timer)
  }, [network.activeRequests.length])

  useEffect(() => {
    const timer = window.setTimeout(
      () => setVisible(activeScreens.length > 0),
      activeScreens.length > 0 ? SHOW_AFTER_MS : HIDE_AFTER_MS,
    )
    return () => window.clearTimeout(timer)
  }, [activeScreens.length])

  return (
    <ProcessingContext.Provider value={registerProcessingScreen}>
      {children}
      <style>{`
        .agrilink-network-activity-pill {
          position: fixed;
          z-index: 9999;
          top: max(12px, env(safe-area-inset-top));
          left: 50%;
          transform: translateX(-50%);
          display: inline-flex;
          align-items: center;
          gap: 9px;
          max-width: calc(100vw - 28px);
          padding: 9px 15px;
          border: 1px solid rgba(8,128,60,.14);
          border-radius: 999px;
          color: #315B40;
          background: rgba(255,255,255,.88);
          box-shadow: 0 6px 22px rgba(31,75,47,.10), inset 0 1px 0 rgba(255,255,255,.9);
          -webkit-backdrop-filter: blur(16px) saturate(1.3);
          backdrop-filter: blur(16px) saturate(1.3);
          font-size: 12px;
          font-weight: 650;
          white-space: nowrap;
          pointer-events: none;
          animation: agrilink-network-fade-in 180ms ease both;
        }
        .agrilink-network-activity-dot {
          width: 7px;
          height: 7px;
          flex: 0 0 auto;
          border-radius: 50%;
          background: #08803C;
          box-shadow: 0 0 0 3px rgba(8,128,60,.10);
          animation: agrilink-network-pulse 1.4s ease-in-out infinite;
        }
        @keyframes agrilink-network-pulse { 50% { opacity: .45; transform: scale(.82); } }
        @keyframes agrilink-network-fade-in { from { opacity: 0; transform: translate(-50%, -4px); } to { opacity: 1; transform: translate(-50%, 0); } }
        @media (prefers-reduced-motion: reduce) { .agrilink-network-activity-dot { animation: none; } }
      `}</style>
      {visible ? (
        <ProcessingIndicator
          activeRequests={network.activeRequests}
          lastFailure={network.lastFailure}
          screenStartedAt={activeScreens[0]?.startedAt ?? Date.now()}
          screenLabel={activeScreens[0]?.label || 'A carregar a página'}
        />
      ) : null}
      {!visible && networkPillVisible && network.activeRequests.length > 0 ? (
        <div className="agrilink-network-activity-pill" role="status" aria-live="polite">
          <span className="agrilink-network-activity-dot" aria-hidden="true" />
          A comunicar com {network.activeRequests[0].service}
          {network.activeRequests.length > 1 ? ` · ${network.activeRequests.length} pedidos` : ''}
        </div>
      ) : null}
    </ProcessingContext.Provider>
  )
}

function ProcessingIndicator({
  activeRequests,
  lastFailure,
  screenStartedAt,
  screenLabel,
}: {
  activeRequests: ActiveNetworkRequest[]
  lastFailure: NetworkFailure | null
  screenStartedAt: number
  screenLabel: string
}) {
  const [now, setNow] = useState(Date.now())

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [])

  const oldestRequest = activeRequests.reduce<ActiveNetworkRequest | null>(
    (oldest, request) => !oldest || request.startedAt < oldest.startedAt ? request : oldest,
    null,
  )
  const elapsedMs = now - (oldestRequest?.startedAt ?? screenStartedAt)
  const slow = elapsedMs >= 7000
  const recentFailure = lastFailure && lastFailure.occurredAt >= screenStartedAt && now - lastFailure.occurredAt < 30_000
  const service = oldestRequest?.service
  const browserReportsOffline = typeof navigator !== 'undefined' && navigator.onLine === false

  const message = recentFailure && activeRequests.length === 0
    ? 'O serviço não respondeu'
    : activeRequests.length > 0
      ? slow ? `A aguardar resposta de ${service}` : `A contactar ${service}`
      : slow ? 'A carregar os recursos da página' : screenLabel

  const hint = recentFailure && activeRequests.length === 0
    ? `${lastFailure.service}: ${lastFailure.message} A aplicação continua a preparar a página.`
    : activeRequests.length > 0
      ? `${activeRequests.length} pedido${activeRequests.length === 1 ? '' : 's'} ao serviço em curso. ${browserReportsOffline ? 'O navegador indica ausência de rede; a resposta do serviço ainda será avaliada.' : 'O estado é actualizado quando o serviço responder.'}`
      : slow ? 'O ecrã ainda está à espera de um recurso da aplicação. Não existe, neste momento, um pedido Supabase pendente.' : 'A preparar a estrutura e os recursos desta página.'

  return (
    <div
      className="agrilink-processing-overlay"
      role="progressbar"
      aria-live="polite"
      aria-label={message}
      aria-busy="true"
    >
      <div className="agrilink-processing-content">
        <div className="agrilink-processing-ring" aria-hidden="true">
          <span className="agrilink-processing-ring-track" />
          <span className="agrilink-processing-ring-arc" />
          <span className="agrilink-processing-inner-orbit">
            <span className="agrilink-processing-green-dot" />
          </span>
          <span className="agrilink-processing-comet comet-tail-4" />
          <span className="agrilink-processing-comet comet-tail-3" />
          <span className="agrilink-processing-comet comet-tail-2" />
          <span className="agrilink-processing-comet comet-tail-1" />
          <span className="agrilink-processing-comet comet-head" />
          <div className="agrilink-processing-logo-halo">
            <img src={agrilinkLogo} alt="" className="agrilink-processing-logo" />
          </div>
        </div>

        <div className="agrilink-processing-text">
          <div className="agrilink-processing-message" key={message}>
            <p className="agrilink-processing-title">{message}</p>
            <p className="agrilink-processing-hint">{hint}</p>
          </div>
          <div className="agrilink-processing-sweep-track" aria-hidden="true">
            <span className="agrilink-processing-sweep-bar" />
          </div>
        </div>
      </div>

      <style>{`
        .agrilink-processing-overlay {
          position: fixed;
          inset: 0;
          z-index: 10000;
          display: grid;
          place-items: center;
          padding: 24px;
          box-sizing: border-box;
          background: linear-gradient(135deg, rgba(250,248,243,.78) 0%, rgba(239,247,239,.70) 48%, rgba(250,248,243,.82) 100%);
          -webkit-backdrop-filter: blur(7px) saturate(1.08);
          backdrop-filter: blur(7px) saturate(1.08);
          animation: agrilink-processing-fade-in 420ms cubic-bezier(.22,.8,.25,1) both;
        }
        .agrilink-processing-content {
          display: flex;
          flex-direction: column;
          align-items: center;
          width: min(100%, 360px);
        }
        .agrilink-processing-ring {
          position: relative;
          width: 204px;
          height: 204px;
          display: grid;
          place-items: center;
          flex: 0 0 auto;
        }
        .agrilink-processing-ring-track,
        .agrilink-processing-ring-arc {
          position: absolute;
          inset: 0;
          border: 5px solid transparent;
          border-radius: 50%;
          box-sizing: border-box;
        }
        .agrilink-processing-ring-track { border-color: #DDEBDD; }
        .agrilink-processing-ring-arc {
          border-top-color: #08803C;
          border-right-color: #08803C;
          animation: agrilink-processing-spin 2s linear infinite;
        }
        .agrilink-processing-inner-orbit {
          position: absolute;
          inset: 20px;
          display: flex;
          align-items: flex-start;
          justify-content: center;
          animation: agrilink-processing-spin-reverse 4.6s linear infinite;
        }
        .agrilink-processing-green-dot {
          width: 10px;
          height: 10px;
          margin-top: -1px;
          border-radius: 50%;
          background: #06582C;
        }
        .agrilink-processing-comet {
          position: absolute;
          inset: 0;
          display: flex;
          justify-content: center;
          align-items: flex-start;
          animation: agrilink-processing-comet-flow 3s linear infinite;
        }
        .agrilink-processing-comet::before {
          content: '';
          display: block;
          margin-top: -5px;
          border-radius: 50%;
          background: #F2A030;
        }
        .comet-tail-4 { animation-delay: -280ms; }
        .comet-tail-3 { animation-delay: -210ms; }
        .comet-tail-2 { animation-delay: -140ms; }
        .comet-tail-1 { animation-delay: -70ms; }
        .comet-tail-4::before { width: 5px; height: 5px; opacity: .18; }
        .comet-tail-3::before { width: 7px; height: 7px; opacity: .3; }
        .comet-tail-2::before { width: 9px; height: 9px; opacity: .45; }
        .comet-tail-1::before { width: 11px; height: 11px; opacity: .65; }
        .comet-head::before { width: 15px; height: 15px; }
        .agrilink-processing-logo-halo {
          width: 150px;
          height: 150px;
          display: grid;
          place-items: center;
          border-radius: 50%;
          background: transparent;
          animation: agrilink-processing-logo-breathe 3.6s cubic-bezier(.45,0,.55,1) infinite;
        }
        .agrilink-processing-logo {
          display: block;
          width: 134px;
          height: 98px;
          object-fit: contain;
        }
        .agrilink-processing-text {
          width: 100%;
          margin-top: 28px;
          padding: 0 12px;
          box-sizing: border-box;
          text-align: center;
        }
        .agrilink-processing-message {
          min-height: 54px;
          animation: agrilink-processing-fade-in 280ms ease both;
        }
        .agrilink-processing-title {
          margin: 0;
          color: #173B28;
          font-size: 20px;
          font-weight: 900;
          letter-spacing: -.3px;
        }
        .agrilink-processing-hint {
          margin: 6px 0 0;
          color: #718078;
          font-size: 14px;
          line-height: 20px;
        }
        .agrilink-processing-sweep-track {
          position: relative;
          width: 170px;
          height: 5px;
          margin: 14px auto 0;
          overflow: hidden;
          border-radius: 3px;
          background: #DDEBDD;
        }
        .agrilink-processing-sweep-bar {
          position: absolute;
          left: 0;
          top: 0;
          width: 80px;
          height: 5px;
          border-radius: 3px;
          background: #08803C;
          animation: agrilink-processing-sweep 1.9s cubic-bezier(.42,0,.58,1) infinite;
        }
        @keyframes agrilink-processing-spin { to { transform: rotate(360deg); } }
        @keyframes agrilink-processing-spin-reverse { to { transform: rotate(-360deg); } }
        @keyframes agrilink-processing-comet-flow {
          from { transform: rotate(0deg); }
          to { transform: rotate(360deg); }
        }
        @keyframes agrilink-processing-logo-breathe {
          0%, 100% { transform: scale(1); }
          50% { transform: scale(.985); }
        }
        @keyframes agrilink-processing-sweep {
          from { transform: translateX(-80px); }
          to { transform: translateX(180px); }
        }
        @keyframes agrilink-processing-fade-in {
          from { opacity: 0; transform: translateY(4px); }
          to { opacity: 1; transform: translateY(0); }
        }
        @media (max-width: 360px) {
          .agrilink-processing-ring { width: 184px; height: 184px; }
          .agrilink-processing-logo-halo { width: 136px; height: 136px; }
          .agrilink-processing-logo { width: 122px; height: 90px; }
        }
        @media (prefers-reduced-motion: reduce) {
          .agrilink-processing-ring-arc { animation-duration: 3.8s; }
          .agrilink-processing-inner-orbit,
          .agrilink-processing-comet,
          .agrilink-processing-logo-halo,
          .agrilink-processing-sweep-bar {
            animation-duration: 8s;
          }
          .agrilink-processing-overlay { -webkit-backdrop-filter: blur(3px); backdrop-filter: blur(3px); }
        }
      `}</style>
    </div>
  )
}

function ProcessingScreen({ label = 'A carregar a página' }: { label?: string }) {
  const registerProcessingScreen = useContext(ProcessingContext)

  useEffect(() => {
    if (!registerProcessingScreen) return
    return registerProcessingScreen(label)
  }, [registerProcessingScreen, label])

  if (!registerProcessingScreen) return <span className="sr-only" role="status">{label}</span>
  return <span className="sr-only" role="status">{label}</span>
}

const Loader = ({ compact = false, label = '', className = '' }: LoaderProps) => {
  if (!compact) return <ProcessingScreen label={label || 'A carregar a página'} />

  return (
    <span
      className={`agrilink-loader-compact ${className}`.trim()}
      role="progressbar"
      aria-live="polite"
      aria-label={label || 'A carregar'}
      aria-busy="true"
    >
      <span className="agrilink-loader-compact-ring" aria-hidden="true" />
      <style>{`
        .agrilink-loader-compact {
          display: inline-grid;
          place-items: center;
          width: 36px;
          height: 36px;
        }
        .agrilink-loader-compact-ring {
          width: 28px;
          height: 28px;
          border: 2px solid #DDEBDD;
          border-top-color: #08803C;
          border-radius: 50%;
          animation: agrilink-compact-spin 850ms linear infinite;
        }
        @keyframes agrilink-compact-spin { to { transform: rotate(360deg); } }
        @media (prefers-reduced-motion: reduce) {
          .agrilink-loader-compact-ring { animation-duration: 3s; }
        }
      `}</style>
    </span>
  )
}

export default Loader
export { Loader }
