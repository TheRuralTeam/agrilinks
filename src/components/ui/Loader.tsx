import agrilinkLogo from '../../assets/LogoAgriLinkOfficiallNoBackground.png'

interface LoaderProps {
  compact?: boolean
  label?: string
  className?: string
}

/**
 * Loader web alinhado ao ProcessingScreen do mobileagri:
 * aro quadrado, pista cinza, arco verde rotativo e logótipo central.
 */
const Loader = ({ compact = false, label = '', className = '' }: LoaderProps) => {
  const accessibleLabel = label || 'A carregar a página'

  return (
    <div
      className={`agrilink-loader-shell ${compact ? 'is-compact' : ''} ${className}`.trim()}
      role="progressbar"
      aria-live="polite"
      aria-label={accessibleLabel}
      aria-busy="true"
    >
      <div className="agrilink-loader-ring" aria-hidden="true">
        <span className="agrilink-loader-track" />
        <span className="agrilink-loader-arc" />
        <img src={agrilinkLogo} alt="" className="agrilink-loading-logo" />
      </div>
      <style>{`
        .agrilink-loader-shell {
          width: 100%;
          min-height: 100svh;
          display: grid;
          place-items: center;
          padding: 24px;
          background: #FFFFFF;
          box-sizing: border-box;
        }
        .agrilink-loader-ring {
          position: relative;
          width: 230px;
          height: 230px;
          display: grid;
          place-items: center;
          flex: 0 0 auto;
        }
        .agrilink-loader-track,
        .agrilink-loader-arc {
          position: absolute;
          inset: 0;
          border: 2px solid transparent;
          border-radius: 75px;
          box-sizing: border-box;
        }
        .agrilink-loader-track {
          border-color: #E8ECE6;
        }
        .agrilink-loader-arc {
          border-top-color: #218B4A;
          animation: agrilink-processing-turn 1s linear infinite;
        }
        .agrilink-loading-logo {
          position: relative;
          z-index: 1;
          display: block;
          width: 200px;
          height: 142px;
          object-fit: contain;
        }
        .agrilink-loader-shell.is-compact {
          width: auto;
          min-height: 0;
          padding: 0;
          background: transparent;
        }
        .agrilink-loader-shell.is-compact .agrilink-loader-ring {
          width: 36px;
          height: 36px;
        }
        .agrilink-loader-shell.is-compact .agrilink-loader-track,
        .agrilink-loader-shell.is-compact .agrilink-loader-arc {
          border-width: 1.5px;
          border-radius: 12px;
        }
        .agrilink-loader-shell.is-compact .agrilink-loading-logo {
          width: 29px;
          height: 22px;
        }
        @keyframes agrilink-processing-turn {
          to { transform: rotate(360deg); }
        }
        @media (max-width: 360px) {
          .agrilink-loader-ring {
            width: 200px;
            height: 200px;
          }
          .agrilink-loader-shell:not(.is-compact) .agrilink-loading-logo {
            width: 174px;
            height: 124px;
          }
        }
        @media (prefers-reduced-motion: reduce) {
          .agrilink-loader-arc { animation-duration: 3s; }
        }
      `}</style>
    </div>
  )
}

export default Loader
export { Loader }
