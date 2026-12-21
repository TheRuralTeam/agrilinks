import agrilinkLogo from '../../assets/LogoAgriLinkOfficiallNoBackground.png'

interface LoaderProps {
  compact?: boolean
  label?: string
  className?: string
}

const Loader = ({ compact = false, label = '', className = '' }: LoaderProps) => {
  const logoSize = compact ? 'h-11' : 'h-14 sm:h-16'

  return (
    <div
      className={`agrilink-splash flex min-h-screen items-center justify-center px-6 ${className}`}
      style={{ background: 'linear-gradient(180deg, #ffffff 0%, #f7f9f6 100%)' }}
    >
      <div className="flex flex-col items-center gap-6" role="status" aria-live="polite" aria-label={label || 'A carregar a AgriLink'}>
        <div className="agrilink-splash-mark relative flex items-center justify-center rounded-[28px] border border-[#e8eee7] bg-white px-7 py-6 shadow-[0_16px_48px_rgba(30,42,36,0.07)]">
          <img
            src={agrilinkLogo}
            alt="AgriLink"
            className={`${logoSize} relative z-10 w-auto object-contain`}
          />
        </div>
        <div className="flex flex-col items-center gap-3">
          <span className="text-[11px] font-semibold tracking-[0.22em] text-[#68766b]">AGRILINK</span>
          <span className="agrilink-splash-progress h-[3px] w-24 overflow-hidden rounded-full bg-[#e7eee7]" aria-hidden="true">
            <span className="block h-full w-2/5 rounded-full bg-[#08803c]" />
          </span>
          {label && <span className="text-xs text-[#68766b]">{label}</span>}
        </div>
      </div>
      <style>{`
        .agrilink-splash-mark { animation: agrilink-splash-arrive 520ms cubic-bezier(.2,.8,.2,1) both; }
        .agrilink-splash-progress > span { animation: agrilink-splash-loading 1.35s ease-in-out infinite; }
        @keyframes agrilink-splash-arrive {
          from { opacity: 0; transform: translateY(8px) scale(.985); }
          to { opacity: 1; transform: translateY(0) scale(1); }
        }
        @keyframes agrilink-splash-loading {
          0% { transform: translateX(-110%); }
          55% { transform: translateX(160%); }
          100% { transform: translateX(260%); }
        }
        @media (prefers-reduced-motion: reduce) {
          .agrilink-splash-mark, .agrilink-splash-progress > span { animation: none; }
        }
      `}</style>
    </div>
  )
}

export default Loader
export { Loader }
