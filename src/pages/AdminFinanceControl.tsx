import { useCallback, useEffect, useRef, useState } from 'react';
import type { CSSProperties, FocusEvent, ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  Ban,
  CheckCircle2,
  Clock3,
  Landmark,
  ReceiptText,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '../contexts/AuthContext';
import AdminPayoutBeneficiaryReview from '../components/admin/AdminPayoutBeneficiaryReview';
import AdminUnitelKwikPayouts from '../components/admin/AdminUnitelKwikPayouts';
import AdminP2PManualIdentityReview from '../components/admin/AdminP2PManualIdentityReview';
import {
  reviewP2PBeneficiaryApplication,
  fetchPendingP2PBankAccounts,
  fetchP2PManualBankEnabled,
  verifyP2PBankAccount,
  type PendingP2PBankAccount,
} from '../features/p2p/p2pService';
import {
  fetchAdminP2PBeneficiaries,
  fetchP2PBeneficiaryControlHistory,
  setP2PBeneficiaryControl,
  type AdminP2PBeneficiaryRecord,
  type P2PBeneficiaryControlEvent,
} from '../features/p2p/financeAdminService';
import { FONT, R, T } from '../lib/brand';

type ReviewDraft = {
  verificationLevel: '1' | '2' | '3';
  evidenceReference: string;
  reason: string;
};
type AccountReview = { evidenceReference: string; note: string };
type ControlDraft = { reason: string };

const statusLabels: Record<string, string> = {
  pending: 'Pendente',
  under_review: 'Em análise',
  approved: 'Aprovado',
  active: 'Activo',
  suspended: 'Suspenso',
  banned: 'Banido',
  rejected: 'Rejeitado',
};

/* Degradês verdes da marca (iguais ao perfil) */
const GREEN_DEEP = `linear-gradient(90deg, ${T.g900} 0%, ${T.g700} 100%)`;
const GREEN_HERO = `linear-gradient(120deg, ${T.g900} 0%, ${T.g700} 55%, ${T.g600} 100%)`;

/* ─────────── Componentes de marca ─────────── */

const fieldStyle: CSSProperties = {
  height: 48,
  borderRadius: R.md,
  border: '2px solid transparent',
  padding: '0 14px',
  fontFamily: 'inherit',
  fontSize: 15,
  outline: 'none',
  background: T.white,
  color: T.ink,
  width: '100%',
  transition: 'border-color .2s ease, background .2s ease',
};
const focusOn = (e: FocusEvent<HTMLElement>) => {
  e.currentTarget.style.borderColor = T.g600;
};
const focusOff = (e: FocusEvent<HTMLElement>) => {
  e.currentTarget.style.borderColor = 'transparent';
};

const CountUp = ({ value }: { value: number }) => {
  const [shown, setShown] = useState(0);
  const fromRef = useRef(0);
  useEffect(() => {
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reduce) {
      fromRef.current = value;
      setShown(value);
      return;
    }
    const from = fromRef.current;
    const start = performance.now();
    const duration = 800;
    let raf = 0;
    const tick = (now: number) => {
      const progress = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - progress, 3);
      const current = Math.round(from + (value - from) * eased);
      fromRef.current = current;
      setShown(current);
      if (progress < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value]);
  return <>{shown.toLocaleString('pt-AO')}</>;
};

const Btn = ({
  children,
  onClick,
  disabled,
  loading,
  variant = 'primary',
  ariaLabel,
}: {
  children: ReactNode;
  onClick?: () => void;
  disabled?: boolean;
  loading?: boolean;
  variant?: 'primary' | 'soft' | 'danger' | 'ghost' | 'white' | 'glass';
  ariaLabel?: string;
}) => {
  const palette: Record<string, CSSProperties> = {
    primary: { background: T.g600, color: T.white },
    soft: { background: T.g50, color: T.g900 },
    danger: { background: '#FBE9E5', color: '#B8341E' },
    ghost: { background: 'transparent', color: T.g700 },
    white: { background: T.white, color: T.g700 },
    glass: { background: 'rgba(255,255,255,0.16)', color: T.white },
  };
  return (
    <button
      type="button"
      className="fa-press"
      onClick={onClick}
      disabled={disabled}
      aria-label={ariaLabel}
      aria-busy={loading || undefined}
      style={{
        minHeight: 48,
        padding: '0 18px',
        border: 0,
        borderRadius: R.md,
        fontFamily: 'inherit',
        fontSize: 14.5,
        fontWeight: 800,
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 8,
        cursor: disabled ? (loading ? 'wait' : 'not-allowed') : 'pointer',
        opacity: disabled && !loading ? 0.5 : 1,
        ...palette[variant],
      }}
    >
      {loading && (
        <span
          className="fa-spin"
          aria-hidden="true"
          style={{
            width: 16,
            height: 16,
            borderRadius: '50%',
            border: '2px solid currentColor',
            borderTopColor: 'transparent',
          }}
        />
      )}
      {children}
    </button>
  );
};

const Pill = ({ status, children }: { status: string; children?: ReactNode }) => {
  const tone =
    status === 'active' || status === 'approved'
      ? { bg: T.g600, fg: T.white }
      : status === 'banned' || status === 'rejected'
        ? { bg: '#FBE9E5', fg: '#B8341E' }
        : status === 'neutral'
          ? { bg: T.g50, fg: T.g900 }
          : { bg: '#FDF0DC', fg: '#7A4A06' };
  return (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 7,
        minHeight: 30,
        padding: '0 12px',
        borderRadius: 999,
        background: tone.bg,
        color: tone.fg,
        fontSize: 13,
        fontWeight: 800,
        whiteSpace: 'nowrap',
      }}
    >
      {['pending', 'under_review'].includes(status) && (
        <span
          className="fa-dot"
          aria-hidden="true"
          style={{ width: 8, height: 8, borderRadius: '50%', background: '#E8A317' }}
        />
      )}
      {children ?? statusLabels[status] ?? status}
    </span>
  );
};

const Notice = ({
  tone = 'neutral',
  children,
  role,
}: {
  tone?: 'neutral' | 'warn' | 'error' | 'info';
  children: ReactNode;
  role?: 'status' | 'alert';
}) => {
  const palette = {
    neutral: { bg: T.g50, fg: T.g900 },
    warn: { bg: '#FFF6E0', fg: '#7A4A06' },
    error: { bg: '#FDECE8', fg: '#B8341E' },
    info: { bg: '#E8F1FB', fg: '#1D3F6B' },
  }[tone];
  return (
    <div
      role={role}
      className="fa-reveal"
      style={{
        padding: '12px 14px',
        borderRadius: R.md,
        background: palette.bg,
        color: palette.fg,
        fontSize: 13.5,
        lineHeight: 1.55,
        fontWeight: 600,
      }}
    >
      {children}
    </div>
  );
};

const Section = ({
  icon: Icon,
  title,
  sub,
  right,
  children,
  index = 0,
}: {
  icon: LucideIcon;
  title: string;
  sub?: string;
  right?: ReactNode;
  children: ReactNode;
  index?: number;
}) => (
  <section
    style={{
      background: T.white,
      borderRadius: R.md,
      padding: 20,
      display: 'flex',
      flexDirection: 'column',
      gap: 16,
      animation: `faIn .45s ease-out ${index * 80}ms both`,
    }}
  >
    <div
      style={{
        display: 'flex',
        alignItems: 'flex-start',
        gap: 12,
        justifyContent: 'space-between',
        flexWrap: 'wrap',
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'flex-start',
          gap: 12,
          minWidth: 0,
          flex: '1 1 260px',
        }}
      >
        <span
          style={{
            width: 40,
            height: 40,
            borderRadius: '50%',
            background: T.g50,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            flexShrink: 0,
          }}
        >
          <Icon size={19} color={T.g600} aria-hidden />
        </span>
        <div style={{ minWidth: 0 }}>
          <h2
            style={{
              margin: 0,
              fontSize: 16.5,
              fontWeight: 800,
              color: T.ink,
              letterSpacing: '-0.01em',
            }}
          >
            {title}
          </h2>
          {sub && (
            <p style={{ margin: '4px 0 0', fontSize: 13.5, color: T.mid, lineHeight: 1.55 }}>
              {sub}
            </p>
          )}
        </div>
      </div>
      {right}
    </div>
    {children}
  </section>
);

/* Cartão interno (cada candidatura, conta ou beneficiário) */
const Item = ({ children, index = 0 }: { children: ReactNode; index?: number }) => (
  <article
    className="fa-item"
    style={{
      background: T.g50,
      borderRadius: R.md,
      padding: 16,
      display: 'flex',
      flexDirection: 'column',
      gap: 12,
      animation: `faIn .4s ease-out ${Math.min(index, 8) * 60}ms both`,
    }}
  >
    {children}
  </article>
);

const Empty = ({ title, sub }: { title: string; sub?: string }) => (
  <div style={{ textAlign: 'center', padding: '22px 12px', background: T.g50, borderRadius: R.md }}>
    <div
      className="fa-float"
      style={{
        width: 52,
        height: 52,
        margin: '0 auto 10px',
        borderRadius: '50%',
        background: T.white,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <CheckCircle2 size={24} color={T.g600} aria-hidden="true" />
    </div>
    <p style={{ margin: 0, fontSize: 15, fontWeight: 800, color: T.ink }}>{title}</p>
    {sub && <p style={{ margin: '4px 0 0', fontSize: 13, color: T.mid }}>{sub}</p>}
  </div>
);

export default function AdminFinanceControl() {
  const navigate = useNavigate();
  const { isRootAdmin, hasPermission } = useAuth();
  const canManagePayments = Boolean(isRootAdmin || hasPermission('manage_payments'));
  const [records, setRecords] = useState<AdminP2PBeneficiaryRecord[]>([]);
  const [pendingAccounts, setPendingAccounts] = useState<PendingP2PBankAccount[]>([]);
  const [manualBankEnabled, setManualBankEnabled] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [reviews, setReviews] = useState<Record<string, ReviewDraft>>({});
  const [accountReviews, setAccountReviews] = useState<Record<string, AccountReview>>({});
  const [controls, setControls] = useState<Record<string, ControlDraft>>({});
  const [historyByBeneficiary, setHistoryByBeneficiary] = useState<
    Record<string, P2PBeneficiaryControlEvent[]>
  >({});
  const [historyOpen, setHistoryOpen] = useState<string | null>(null);
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  const refresh = useCallback(
    async (background = false) => {
      if (!canManagePayments) {
        setLoading(false);
        setErrorMessage('Esta área exige a permissão financeira manage_payments.');
        return;
      }
      if (background) setRefreshing(true);
      else setLoading(true);
      setErrorMessage(null);
      try {
        const transfersEnabled = await fetchP2PManualBankEnabled().catch(() => false);
        setManualBankEnabled(transfersEnabled);
        const [beneficiaries, accounts] = await Promise.all([
          fetchAdminP2PBeneficiaries(),
          fetchPendingP2PBankAccounts(),
        ]);
        setRecords(beneficiaries);
        setPendingAccounts(accounts);
      } catch (error) {
        const message =
          error instanceof Error
            ? error.message
            : 'Não foi possível carregar os dados financeiros.';
        setErrorMessage(message);
        toast.error('Falha ao carregar o painel financeiro', { description: message });
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [canManagePayments]
  );

  useEffect(() => {    void refresh();  }, [refresh]);

  const reviewDraft = (id: string): ReviewDraft =>
    reviews[id] ?? { verificationLevel: '1', evidenceReference: '', reason: '' };

  const approveOrReject = async (
    item: AdminP2PBeneficiaryRecord,
    decision: 'approved' | 'rejected'
  ) => {
    const applicationId = item.application_id;
    if (!applicationId) return;
    const draft = reviewDraft(applicationId);
    if (decision === 'rejected' && draft.reason.trim().length < 4) return;
    setBusyId(applicationId);
    try {
      await reviewP2PBeneficiaryApplication({
        applicationId,
        decision,
        ...(decision === 'approved'
          ? {
              verificationLevel: Number(draft.verificationLevel) as 1 | 2 | 3,
              evidenceReference: draft.evidenceReference,
            }
          : { reason: draft.reason }),
      });
      toast.success(
        decision === 'approved'
          ? 'Candidatura aprovada; operador pendente de KYC e conta bancária verificada'
          : 'Candidatura rejeitada'
      );
      await refresh(true);
    } catch (error) {
      toast.error('A revisão não foi concluída', {
        description: error instanceof Error ? error.message : 'Verifique as permissões e os dados.',
      });
    } finally {
      setBusyId(null);
    }
  };

  const verifyAccount = async (account: PendingP2PBankAccount) => {
    const review = accountReviews[account.account_id];
    if (!review?.evidenceReference.trim()) return;
    setBusyId(account.account_id);
    try {
      await verifyP2PBankAccount(account.account_id, review.evidenceReference, review.note);
      toast.success('Conta bancária verificada');
      await refresh(true);
    } catch (error) {
      toast.error('Não foi possível verificar a conta', {
        description:
          error instanceof Error ? error.message : 'Verifique a referência de evidência.',
      });
    } finally {
      setBusyId(null);
    }
  };

  const updateControl = async (
    item: AdminP2PBeneficiaryRecord,
    action: 'suspend' | 'ban' | 'reinstate'
  ) => {
    const reason = controls[item.beneficiary_id ?? '']?.reason ?? '';
    if (reason.trim().length < 4 || !item.beneficiary_id) return;
    setBusyId(item.beneficiary_id);
    try {
      await setP2PBeneficiaryControl({ beneficiaryId: item.beneficiary_id, action, reason });
      toast.success(
        action === 'ban'
          ? 'Beneficiário banido'
          : action === 'suspend'
            ? 'Beneficiário suspenso'
            : 'Operador P2P activado após validações'
      );
      await refresh(true);
      setHistoryByBeneficiary((current) => {
        const next = { ...current };
        delete next[item.beneficiary_id!];
        return next;
      });
    } catch (error) {
      toast.error('A alteração de estado falhou', {
        description:
          error instanceof Error ? error.message : 'Verifique a permissão e o motivo registado.',
      });
    } finally {
      setBusyId(null);
    }
  };

  const toggleHistory = async (beneficiaryId: string) => {
    if (historyOpen === beneficiaryId) {
      setHistoryOpen(null);
      return;
    }
    setHistoryOpen(beneficiaryId);
    try {
      const events = await fetchP2PBeneficiaryControlHistory(beneficiaryId);
      setHistoryByBeneficiary((current) => ({ ...current, [beneficiaryId]: events }));
    } catch (error) {
      toast.error('Não foi possível carregar o histórico', {
        description: error instanceof Error ? error.message : 'A consulta administrativa falhou.',
      });
    }
  };

  const styles = (
    <style>{`
      * { box-sizing: border-box; }
      @keyframes faIn { from { opacity: 0; transform: translateY(14px) } to { opacity: 1; transform: translateY(0) } }
      @keyframes faReveal { from { opacity: 0; transform: translateY(-8px) } to { opacity: 1; transform: translateY(0) } }
      @keyframes faSpin { to { transform: rotate(360deg) } }
      @keyframes faDot { 0%, 100% { opacity: 1; transform: scale(1) } 50% { opacity: .4; transform: scale(1.5) } }
      @keyframes faFloat { 0%, 100% { transform: translateY(0) } 50% { transform: translateY(-5px) } }
      @keyframes faBlob { 0%, 100% { transform: translate(0, 0) scale(1) } 50% { transform: translate(14px, -16px) scale(1.08) } }
      @keyframes faShimmer { from { background-position: 200% 0 } to { background-position: -200% 0 } }
      .fa-spin { animation: faSpin .9s linear infinite; }
      .fa-reveal { animation: faReveal .3s ease-out both; }
      .fa-dot { animation: faDot 1.4s ease-in-out infinite; }
      .fa-float { animation: faFloat 3.2s ease-in-out infinite; }
      .fa-blob { position: absolute; border-radius: 50%; background: rgba(255,255,255,0.12); animation: faBlob 8s ease-in-out infinite; pointer-events: none; }
      .fa-blob-1 { width: 150px; height: 150px; top: -48px; right: -32px; }
      .fa-blob-2 { width: 90px; height: 90px; bottom: -32px; left: 24%; background: rgba(255,255,255,0.08); animation-duration: 11s; animation-delay: -3s; }
      .fa-blob-3 { width: 56px; height: 56px; top: 32%; left: -12px; background: rgba(242,160,48,0.38); animation-duration: 9s; animation-delay: -5s; }
      .fa-skel { background: linear-gradient(90deg, #fff 25%, rgba(8,128,60,0.08) 50%, #fff 75%); background-size: 200% 100%; animation: faShimmer 1.4s linear infinite; }
      .fa-press { transition: transform .15s ease, filter .15s ease, background .25s ease, color .25s ease, opacity .2s ease; }
      .fa-press:hover:not(:disabled) { transform: translateY(-1px); filter: brightness(0.96); }
      .fa-press:active:not(:disabled) { transform: scale(0.97); }
      .fa-item { transition: transform .2s ease, box-shadow .2s ease; }
      .fa-item:hover { transform: translateY(-1px); box-shadow: 0 8px 22px rgba(8,128,60,0.10); }
      .fa-tile { transition: transform .2s ease, box-shadow .2s ease, background .25s ease; }
      .fa-tile:hover { transform: translateY(-3px); box-shadow: 0 12px 28px rgba(8,128,60,0.14); }
      .fa-tile:hover .fa-tile-ico { background: ${T.g600}; color: #fff; transform: rotate(-6deg) scale(1.08); }
      .fa-tile-ico { transition: background .25s ease, color .25s ease, transform .25s ease; }
      .fa-grid-2 { display: grid; grid-template-columns: 220px minmax(0, 1fr); gap: 10px; }
      .fa-grid-2b { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
      .fa-tiles { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
      input:focus-visible, select:focus-visible, button:focus-visible { outline: 3px solid ${T.g600}; outline-offset: 2px; }
      header button:focus-visible { outline-color: #fff; }
      @media (max-width: 640px) { .fa-grid-2, .fa-grid-2b, .fa-tiles { grid-template-columns: minmax(0, 1fr); } }
      @media (prefers-reduced-motion: reduce) {
        * { animation-duration: .01ms !important; animation-iteration-count: 1 !important; transition-duration: .01ms !important; }
        .fa-press:hover:not(:disabled), .fa-tile:hover, .fa-item:hover { transform: none; }
      }
    `}</style>
  );

  const pageStyle: CSSProperties = {
    minHeight: '100vh',
    background: T.canvas,
    color: T.ink,
    fontFamily: FONT,
    paddingBottom: 48,
  };

  if (loading)
    return (
      <main role="status" aria-label="A carregar administração financeira" style={pageStyle}>
        <div
          style={{
            maxWidth: 960,
            margin: '0 auto',
            padding: '18px 16px',
            display: 'flex',
            flexDirection: 'column',
            gap: 14,
          }}
        >
          <div className="fa-skel" style={{ height: 56, width: '55%', borderRadius: R.md }} />
          <div className="fa-skel" style={{ height: 120, borderRadius: R.md }} />
          <div className="fa-skel" style={{ height: 200, borderRadius: R.md }} />
          <div className="fa-skel" style={{ height: 200, borderRadius: R.md }} />
        </div>
        {styles}
      </main>
    );

  const pendingApplications = records.filter(
    (item): item is AdminP2PBeneficiaryRecord & { application_id: string } =>
      Boolean(item.application_id) && ['pending', 'under_review'].includes(item.application_status)
  );
  const beneficiaryRecords = records.filter((item) => item.beneficiary_id);

  const stats = [
    { label: 'Candidaturas a rever', value: pendingApplications.length },
    { label: 'Contas por verificar', value: pendingAccounts.length },
    { label: 'Beneficiários', value: beneficiaryRecords.length },
  ];

  const shortcuts = [
    {
      icon: Landmark,
      title: 'Destinos AgriLink',
      text: 'Configurar e aprovar contas autorizadas',
      to: '/admindashboard/contas-agrilink',
    },
    {
      icon: CheckCircle2,
      title: 'Pagamentos e reconciliação',
      text: 'Validar créditos bancários e comprovativos',
      to: '/admindashboard/pagamentos',
    },
    {
      icon: ReceiptText,
      title: 'Transações',
      text: 'Consultar todos os movimentos financeiros',
      to: '/admindashboard/transacoes',
    },
    {
      icon: ShieldCheck,
      title: 'Operações P2P',
      text: 'Revisão operacional e disputas',
      to: '/pagamentos/p2p',
    },
  ];

  return (
    <main style={pageStyle}>
      {/* ═══ CABEÇALHO (verde profundo) ═══ */}
      <header
        style={{
          position: 'sticky',
          top: 0,
          zIndex: 30,
          background: GREEN_DEEP,
          boxShadow: scrolled ? '0 6px 18px rgba(8,40,22,0.25)' : '0 0 0 rgba(8,40,22,0)',
          transition: 'box-shadow .25s ease',
        }}
      >
        <div
          style={{
            maxWidth: 960,
            margin: '0 auto',
            padding: '10px 16px',
            display: 'flex',
            alignItems: 'center',
            gap: 12,
            minHeight: 64,
          }}
        >
          <button
            type="button"
            className="fa-press"
            aria-label="Voltar à administração"
            onClick={() => navigate('/admindashboard')}
            style={{
              width: 44,
              height: 44,
              borderRadius: R.md,
              border: 0,
              background: 'rgba(255,255,255,0.16)',
              color: '#fff',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
              flexShrink: 0,
            }}
          >
            <ArrowLeft size={19} aria-hidden="true" />
          </button>
          <div style={{ minWidth: 0, flex: 1 }}>
            <p
              style={{ margin: 0, fontSize: 12.5, fontWeight: 700, color: 'rgba(255,255,255,0.8)' }}
            >
              AgriLink · Acesso financeiro restrito
            </p>
            <h1
              style={{
                margin: '1px 0 0',
                fontSize: 20,
                fontWeight: 800,
                color: '#fff',
                letterSpacing: '-0.02em',
              }}
            >
              Administração financeira
            </h1>
          </div>
          <Btn
            variant="glass"
            onClick={() => void refresh(true)}
            disabled={refreshing}
            ariaLabel="Actualizar dados"
          >
            <RefreshCw
              size={16}
              aria-hidden="true"
              className={refreshing ? 'fa-spin' : undefined}
            />
            <span className="fa-hide-xs">Actualizar</span>
          </Btn>
        </div>
      </header>

      <div
        style={{
          maxWidth: 960,
          margin: '0 auto',
          padding: '16px 16px 0',
          display: 'flex',
          flexDirection: 'column',
          gap: 14,
        }}
      >
        {/* ═══ BANNER ═══ */}
        <section
          style={{
            position: 'relative',
            overflow: 'hidden',
            padding: '22px 24px',
            borderRadius: R.md,
            background: GREEN_HERO,
            color: '#fff',
            animation: 'faIn .45s ease-out both',
          }}
        >
          <span className="fa-blob fa-blob-1" aria-hidden="true" />
          <span className="fa-blob fa-blob-2" aria-hidden="true" />
          <span className="fa-blob fa-blob-3" aria-hidden="true" />
          <p
            style={{
              position: 'relative',
              margin: 0,
              maxWidth: 640,
              fontSize: 14,
              lineHeight: 1.6,
              color: 'rgba(255,255,255,0.9)',
            }}
          >
            Gere os destinos autorizados, reconciliações de pagamentos e o ciclo de aprovação e
            controlo dos beneficiários P2P. Cada suspensão, banimento e reintegração exige motivo e
            fica registado no histórico.
          </p>
          <div
            style={{
              position: 'relative',
              marginTop: 16,
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))',
              gap: 10,
            }}
          >
            {stats.map((item) => (
              <div
                key={item.label}
                style={{
                  padding: '12px 14px',
                  borderRadius: R.md,
                  background: 'rgba(255,255,255,0.14)',
                }}
              >
                <p
                  style={{
                    margin: 0,
                    fontSize: 26,
                    fontWeight: 800,
                    letterSpacing: '-0.03em',
                    fontVariantNumeric: 'tabular-nums',
                  }}
                >
                  <CountUp value={item.value} />
                </p>
                <p
                  style={{
                    margin: '2px 0 0',
                    fontSize: 12.5,
                    fontWeight: 600,
                    color: 'rgba(255,255,255,0.85)',
                  }}
                >
                  {item.label}
                </p>
              </div>
            ))}
          </div>
        </section>

        {/* ═══ ATALHOS ═══ */}
        <section aria-label="Atalhos financeiros" className="fa-tiles">
          {shortcuts.map((item, index) => {
            const Icon = item.icon;
            return (
              <button
                key={item.to}
                type="button"
                className="fa-tile"
                onClick={() => navigate(item.to)}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 14,
                  padding: 16,
                  border: 0,
                  borderRadius: R.md,
                  background: T.white,
                  fontFamily: 'inherit',
                  textAlign: 'left',
                  cursor: 'pointer',
                  animation: `faIn .45s ease-out ${index * 70}ms both`,
                }}
              >
                <span
                  className="fa-tile-ico"
                  style={{
                    width: 44,
                    height: 44,
                    borderRadius: '50%',
                    background: T.g50,
                    color: T.g600,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    flexShrink: 0,
                  }}
                >
                  <Icon size={20} aria-hidden="true" />
                </span>
                <span style={{ minWidth: 0 }}>
                  <strong style={{ display: 'block', fontSize: 15, fontWeight: 800, color: T.ink }}>
                    {item.title}
                  </strong>
                  <span
                    style={{
                      display: 'block',
                      marginTop: 2,
                      fontSize: 13,
                      color: T.mid,
                      lineHeight: 1.45,
                    }}                  >                    {item.text}
                  </span>
                </span>
              </button>
            );
          })}
        </section>

        {!manualBankEnabled && (
          <Notice tone="warn" role="status">
            As novas operações P2P estão temporariamente indisponíveis. A análise administrativa de
            candidaturas e a verificação independente das contas bancárias submetidas continuam
            disponíveis.
          </Notice>
        )}
        {errorMessage && (
          <Notice tone="error" role="alert">
            {errorMessage}
          </Notice>
        )}

        {/* ═══ CANDIDATURAS ═══ */}
        <Section
          icon={Clock3}
          title="Candidaturas de beneficiários"
          sub="A aprovação valida a candidatura, mas não activa o operador. A activação exige KYC mais recente aprovado e conta bancária verificada independentemente."
          index={1}
        >
          {pendingApplications.length === 0 ? (
            <Empty
              title="Sem candidaturas pendentes"
              sub="Não existem candidaturas pendentes ou em análise."
            />
          ) : (
            pendingApplications.map((item, index) => {
              const draft = reviewDraft(item.application_id);
              const awaitingConsent =
                item.notes?.startsWith(
                  'Convite iniciado pela administração; aguarda confirmação do utilizador.'
                ) ?? false;
              const busy = busyId === item.application_id;
              return (
                <Item key={item.application_id} index={index}>
                  <div
                    style={{
                      display: 'flex',
                      flexWrap: 'wrap',
                      alignItems: 'flex-start',
                      justifyContent: 'space-between',
                      gap: 8,
                    }}
                  >
                    <div style={{ minWidth: 0 }}>
                      <h3 style={{ margin: 0, fontSize: 16, fontWeight: 800, color: T.ink }}>
                        {item.legal_name}
                      </h3>
                      <p style={{ margin: '3px 0 0', fontSize: 13.5, color: T.mid }}>
                        {item.phone ?? 'Sem telefone'} · {item.requested_channels.join(', ')}
                      </p>
                      <p style={{ margin: '4px 0 0', fontSize: 12.5, color: T.mid }}>
                        Candidatura {item.application_id.slice(0, 8)} · utilizador{' '}
                        {item.user_id.slice(0, 8)} ·{' '}
                        {new Date(item.application_created_at).toLocaleString('pt-AO')}
                      </p>
                    </div>
                    <Pill status={item.application_status} />
                  </div>
                  {item.notes && (
                    <p style={{ margin: 0, fontSize: 14, color: T.ink }}>{item.notes}</p>
                  )}
                  {awaitingConsent && (
                    <Notice tone="info">
                      A candidatura foi iniciada pela administração e ainda não foi aceite pelo
                      utilizador. A aprovação fica bloqueada até à confirmação dos dados na área
                      P2P.
                    </Notice>
                  )}
                  <p style={{ margin: 0, fontSize: 12.5, color: T.mid, lineHeight: 1.55 }}>
                    A aprovação administrativa valida apenas a candidatura. Não substitui a
                    verificação KYC nem activa o operador. O KYC é validado no processo de
                    identidade; registe aqui apenas uma referência administrativa opcional, nunca
                    BI, selfies ou imagens de documentos.
                  </p>
                  <p style={{ margin: 0, fontSize: 13, fontWeight: 800, color: T.g900 }}>
                    Nível operacional proposto (não representa aprovação KYC)
                  </p>
                  <div className="fa-grid-2">
                    <select
                      style={fieldStyle}
                      onFocus={focusOn}
                      onBlur={focusOff}
                      aria-label="Nível operacional proposto"
                      value={draft.verificationLevel}
                      onChange={(event) =>
                        setReviews((current) => ({
                          ...current,
                          [item.application_id]: {
                            ...draft,
                            verificationLevel: event.target
                              .value as ReviewDraft['verificationLevel'],
                          },
                        }))
                      }
                    >
                      <option value="1">Nível 1</option>
                      <option value="2">Nível 2</option>
                      <option value="3">Nível 3</option>
                    </select>
                    <input
                      style={fieldStyle}
                      onFocus={focusOn}
                      onBlur={focusOff}
                      value={draft.evidenceReference}
                      onChange={(event) =>
                        setReviews((current) => ({
                          ...current,
                          [item.application_id]: {
                            ...draft,
                            evidenceReference: event.target.value,
                          },
                        }))
                      }
                      placeholder="Referência da análise administrativa (opcional; não substitui KYC)"
                      maxLength={255}
                    />
                  </div>
                  <input
                    style={fieldStyle}
                    onFocus={focusOn}
                    onBlur={focusOff}
                    value={draft.reason}
                    onChange={(event) =>
                      setReviews((current) => ({
                        ...current,
                        [item.application_id]: { ...draft, reason: event.target.value },
                      }))
                    }
                    placeholder="Motivo obrigatório para rejeição"
                    maxLength={500}
                  />
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                    <Btn
                      onClick={() => void approveOrReject(item, 'approved')}
                      disabled={awaitingConsent || busy}
                      loading={busy}
                    >
                      Aprovar candidatura
                    </Btn>
                    <Btn
                      variant="danger"
                      onClick={() => void approveOrReject(item, 'rejected')}
                      disabled={draft.reason.trim().length < 4 || busy}
                    >
                      Rejeitar candidatura
                    </Btn>
                  </div>
                </Item>
              );
            })
          )}
        </Section>

        <AdminP2PManualIdentityReview
          candidates={beneficiaryRecords
            .filter((item) => item.application_status === 'approved' && item.beneficiary_status === 'pending')
            .flatMap((item) => {
              const account = pendingAccounts.find((entry) => entry.user_id === item.user_id);
              return account
                ? [{
                    user_id: item.user_id,
                    legal_name: item.legal_name,
                    account_holder: account.account_holder,
                    account_identifier: account.account_identifier,
                  }]
                : [];
            })}
          onCompleted={() => refresh(true)}
        />

        {/* ═══ VERIFICAÇÃO DE CONTAS ═══ */}
        <Section
          icon={ShieldAlert}
          title="Verificação de contas dos beneficiários"
          sub="Apenas administradores com permissão financeira podem confirmar a titularidade. A conta só fica elegível depois da validação e do registo da evidência independente."
          right={
            <Pill status={pendingAccounts.length > 0 ? 'pending' : 'neutral'}>
              {pendingAccounts.length} pendente(s)
            </Pill>
          }
          index={2}
        >
          {pendingAccounts.length === 0 ? (
            <Empty
              title="Nenhuma conta aguarda validação"
              sub="As novas submissões aparecerão aqui para revisão administrativa."
            />
          ) : (
            pendingAccounts.map((account, index) => {
              const review = accountReviews[account.account_id] ?? {
                evidenceReference: '',
                note: '',
              };
              const busy = busyId === account.account_id;
              return (
                <Item key={account.account_id} index={index}>
                  <div
                    style={{
                      display: 'flex',
                      flexWrap: 'wrap',
                      alignItems: 'flex-start',
                      justifyContent: 'space-between',
                      gap: 10,
                    }}
                  >
                    <div style={{ minWidth: 0, display: 'flex', flexDirection: 'column', gap: 4 }}>
                      <p style={{ margin: 0, fontSize: 16, fontWeight: 800, color: T.ink }}>
                        {account.legal_name}
                      </p>
                      <p style={{ margin: 0, fontSize: 13.5, color: T.mid }}>
                        Titular declarado: {account.account_holder}
                      </p>
                      <p
                        style={{
                          margin: '2px 0 0',
                          fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
                          fontSize: 13.5,
                          fontWeight: 700,
                          color: T.g900,
                          wordBreak: 'break-all',
                        }}
                      >
                        {account.account_identifier}
                      </p>
                      <p style={{ margin: 0, fontSize: 12.5, color: T.mid }}>
                        Limite:{' '}
                        {account.max_amount
                          ? `${account.max_amount.toLocaleString('pt-AO')} ${account.currency}`
                          : 'Conforme limite AgriLink'}
                      </p>
                    </div>
                    <Pill status="pending">Aguarda validação</Pill>
                  </div>
                  <Notice tone="warn">
                    Confirme a titularidade através de evidência independente. A declaração do
                    beneficiário ou o comprovativo de uma transferência não substituem esta
                    verificação.
                  </Notice>
                  <div className="fa-grid-2b">
                    <input
                      style={fieldStyle}
                      onFocus={focusOn}
                      onBlur={focusOff}
                      value={review.evidenceReference}
                      onChange={(event) =>
                        setAccountReviews((current) => ({
                          ...current,
                          [account.account_id]: {
                            ...review,
                            evidenceReference: event.target.value,
                          },
                        }))
                      }
                      placeholder="Referência da evidência independente"
                      maxLength={255}
                      aria-label="Referência da evidência independente"
                    />
                    <input
                      style={fieldStyle}
                      onFocus={focusOn}
                      onBlur={focusOff}
                      value={review.note}
                      onChange={(event) =>
                        setAccountReviews((current) => ({
                          ...current,
                          [account.account_id]: { ...review, note: event.target.value },
                        }))
                      }
                      placeholder="Nota interna opcional"
                      maxLength={500}
                      aria-label="Nota interna da revisão"
                    />
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                    <Btn
                      onClick={() => void verifyAccount(account)}
                      disabled={!review.evidenceReference.trim() || busy}
                      loading={busy}
                    >
                      {busy ? 'A verificar…' : 'Confirmar conta e titularidade'}
                    </Btn>
                  </div>
                </Item>
              );
            })
          )}
        </Section>

        {/* ═══ ESTADO E HISTÓRICO ═══ */}
        <Section icon={Ban} title="Estado e histórico dos beneficiários" index={3}>
          {beneficiaryRecords.length === 0 ? (
            <Empty title="Ainda não existem beneficiários aprovados" />
          ) : (
            beneficiaryRecords.map((item, index) => {
              const beneficiaryId = item.beneficiary_id!;
              const draft = controls[beneficiaryId] ?? { reason: '' };
              const status = item.beneficiary_status;
              const busy = busyId === beneficiaryId;
              const reasonOk = draft.reason.trim().length >= 4;
              const events = historyByBeneficiary[beneficiaryId] ?? [];
              return (
                <Item key={beneficiaryId} index={index}>
                  <div
                    style={{
                      display: 'flex',
                      flexWrap: 'wrap',
                      alignItems: 'flex-start',
                      justifyContent: 'space-between',
                      gap: 8,
                    }}
                  >
                    <div style={{ minWidth: 0 }}>
                      <h3 style={{ margin: 0, fontSize: 16, fontWeight: 800, color: T.ink }}>
                        {item.legal_name}
                      </h3>
                      <p style={{ margin: '3px 0 0', fontSize: 12.5, color: T.mid }}>
                        {item.phone ?? 'Sem telefone'} · utilizador {item.user_id.slice(0, 8)} ·
                        nível {item.verification_level ?? '—'} · {item.active_bank_accounts}{' '}
                        destino(s) verificado(s)
                      </p>
                      {item.control_reason && (
                        <p style={{ margin: '4px 0 0', fontSize: 13.5, color: T.mid }}>
                          Motivo registado: {item.control_reason}
                        </p>
                      )}
                    </div>
                    <Pill status={status} />
                  </div>
                  <input
                    style={fieldStyle}
                    onFocus={focusOn}
                    onBlur={focusOff}
                    value={draft.reason}
                    onChange={(event) =>
                      setControls((current) => ({
                        ...current,
                        [beneficiaryId]: { reason: event.target.value },
                      }))
                    }
                    placeholder="Motivo obrigatório da acção administrativa"
                    maxLength={500}
                  />
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                    {status === 'active' && (
                      <Btn
                        variant="soft"
                        onClick={() => void updateControl(item, 'suspend')}
                        disabled={!reasonOk || busy}
                      >
                        Suspender
                      </Btn>
                    )}
                    {status !== 'banned' && (
                      <Btn
                        variant="danger"
                        onClick={() => void updateControl(item, 'ban')}
                        disabled={!reasonOk || busy}
                      >
                        Banir
                      </Btn>
                    )}
                    {status !== 'active' && (
                      <Btn
                        onClick={() => void updateControl(item, 'reinstate')}
                        disabled={!reasonOk || busy}
                        loading={busy}
                      >
                        {status === 'pending'
                          ? 'Activar após KYC e conta verificada'
                          : 'Reactivar após verificações'}
                      </Btn>
                    )}
                    <Btn variant="ghost" onClick={() => void toggleHistory(beneficiaryId)}>
                      {historyOpen === beneficiaryId ? 'Ocultar histórico' : 'Ver histórico'}
                    </Btn>
                  </div>
                  {historyOpen === beneficiaryId && (
                    <div
                      className="fa-reveal"
                      style={{
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 10,
                        paddingTop: 12,
                        borderTop: '1px solid rgba(8,128,60,0.16)',
                      }}
                    >
                      {events.length === 0 ? (
                        <p style={{ margin: 0, fontSize: 13.5, color: T.mid }}>
                          Sem acções de controlo registadas.
                        </p>
                      ) : (
                        events.map((event) => (
                          <div
                            key={event.id}
                            style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}
                          >
                            <span
                              aria-hidden="true"
                              style={{
                                width: 10,
                                height: 10,
                                borderRadius: '50%',
                                background: T.g600,
                                marginTop: 6,
                                flexShrink: 0,
                              }}
                            />
                            <p style={{ margin: 0, fontSize: 13.5, lineHeight: 1.55 }}>
                              <strong style={{ color: T.ink }}>
                                {statusLabels[event.action] ?? event.action}
                              </strong>
                              <span style={{ color: T.mid }}>
                                {' '}
                                · {new Date(event.created_at).toLocaleString('pt-AO')} · admin{' '}
                                {event.actor_id.slice(0, 8)} · {event.reason}
                              </span>
                            </p>
                          </div>
                        ))
                      )}
                    </div>
                  )}
                </Item>
              );
            })
          )}
        </Section>

        {canManagePayments && <AdminPayoutBeneficiaryReview />}
        {canManagePayments && <AdminUnitelKwikPayouts />}
      </div>
      {styles}
      <style>{`@media (max-width: 480px) { .fa-hide-xs { display: none; } }`}</style>
    </main>
  );
}