import agrilinkLogo from '../../assets/LogoAgriLinkOfficiallNoBackground.png'

interface LoaderProps {
  compact?: boolean
  label?: string
  className?: string
}

const Loader = ({ compact = false, label = '', className = '' }: LoaderProps) => {
  const accessibleLabel = label || 'A preparar a AgriLink'

  return (
    <div
      className={`agrilink-loader-shell ${compact ? 'is-compact' : ''} ${className}`.trim()}
      role="status"
      aria-live="polite"
      aria-label={accessibleLabel}
    >
      <div className="agrilink-loader-content">
        <div className="agrilink-loader-mark">
          <span className="agrilink-loader-orbit" aria-hidden="true" />
          <img src={agrilinkLogo} alt="AgriLink" className="agrilink-loading-logo" />
        </div>
        {!compact && (
          <>
            <p className="agrilink-loader-name">AgriLink</p>
            <p className="agrilink-loader-label">{accessibleLabel}</p>
            <span className="agrilink-loader-dots" aria-hidden="true">
              <i />
              <i />
              <i />
            </span>
          </>
        )}
      </div>
      <style>{`
        .agrilink-loader-shell {
          min-height: 100svh;
          width: 100%;
          display: grid;
          place-items: center;
          padding: 24px;
          background: #FAF8F3;
          color: #1E2A24;
        }
        .agrilink-loader-shell.is-compact {
          min-height: 0;
          width: auto;
          padding: 12px;
          background: transparent;
        }
        .agrilink-loader-content {
          display: flex;
          flex-direction: column;
          align-items: center;
          gap: 8px;
        }
        .agrilink-loader-mark {
          width: 88px;
          height: 88px;
          position: relative;
          display: grid;
          place-items: center;
          border-radius: 26px;
          background: rgba(255,255,255,.82);
          box-shadow: 0 12px 34px rgba(6,88,44,.09), inset 0 0 0 1px rgba(8,128,60,.08);
        }
        .agrilink-loader-orbit {
          position: absolute;
          inset: -7px;
          border: 2px solid rgba(8,128,60,.13);
          border-top-color: #08803C;
          border-right-color: #6CC24A;
          border-radius: 30px;
          animation: agrilink-loader-turn 1.8s cubic-bezier(.55,.15,.35,.85) infinite;
        }
        .agrilink-loading-logo {
          width: 58px;
          height: 58px;
          position: relative;
          z-index: 1;
          object-fit: contain;
          animation: agrilink-loader-breathe 2.4s ease-in-out infinite;
        }
        .agrilink-loader-name {
          margin: 12px 0 0;
          font-size: 17px;
          line-height: 1.2;
          font-weight: 800;
          letter-spacing: -.035em;
          color: #06582C;
        }
        .agrilink-loader-label {
          margin: 0;
          color: #515A53;
          font-size: 13px;
          line-height: 1.5;
          font-weight: 500;
          text-align: center;
        }
        .agrilink-loader-dots {
          display: flex;
          gap: 5px;
          margin-top: 8px;
        }
        .agrilink-loader-dots i {
          display: block;
          width: 5px;
          height: 5px;
          border-radius: 50%;
          background: #08803C;
          animation: agrilink-loader-dot 1.1s ease-in-out infinite;
        }
        .agrilink-loader-dots i:nth-child(2) { animation-delay: .14s; }
        .agrilink-loader-dots i:nth-child(3) { animation-delay: .28s; }
        @keyframes agrilink-loader-turn { to { transform: rotate(360deg); } }
        @keyframes agrilink-loader-breathe {
          0%, 100% { transform: translateY(0) scale(1); }
          50% { transform: translateY(-2px) scale(1.035); }
        }
        @keyframes agrilink-loader-dot {
          0%, 80%, 100% { opacity: .35; transform: translateY(0); }
          40% { opacity: 1; transform: translateY(-3px); }
        }
        @media (prefers-reduced-motion: reduce) {
          .agrilink-loader-orbit, .agrilink-loading-logo, .agrilink-loader-dots i {
            animation: none !important;
          }
        }
      `}</style>
    </div>
  )
}

export default Loader
export { Loader }
