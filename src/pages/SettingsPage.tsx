import React from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowLeft,
  ShieldCheck,
  CreditCard,
  Truck,
  FileText,
  Settings as SettingsIcon,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import PayoutBankDetailsSection from '../features/payments/PayoutBankDetailsSection';
import DriverVehiclesSection from '../components/DriverVehiclesSection';
import MyMarketplacePayoutReceipts from '../components/finance/MyMarketplacePayoutReceipts';
import MyPaymentReconciliationReceipts from '../components/finance/MyPaymentReconciliationReceipts';
import DriverLicenseSettingsSection from '../components/DriverLicenseSettingsSection';
import { FONT, R, T } from '../lib/brand';

/* Regra de marca: sem bordas e sem sombras. Cartões brancos sobre Linho; foco por contorno de 2px. */

interface SectionProps {
  id: string;
  icon: React.ReactNode;
  title: string;
  description?: string;
  children: React.ReactNode;
}

const Section = ({ id, icon, title, description, children }: SectionProps) => (
  <section
    id={id}
    aria-labelledby={`${id}-title`}
    className="st-section"
    style={{ background: T.white, borderRadius: R.md, padding: 20, scrollMarginTop: 88 }}
  >
    <div className="flex items-center gap-3">
      <span className="st-ico" aria-hidden="true">
        {icon}
      </span>
      <h2
        id={`${id}-title`}
        style={{ margin: 0, fontSize: 17, fontWeight: 800, letterSpacing: '-0.01em', color: T.ink }}
      >
        {title}
      </h2>
    </div>
    {description && (
      <p style={{ margin: '10px 0 0', fontSize: 14, lineHeight: 1.55, color: T.muted }}>
        {description}
      </p>
    )}
    <div className="st-body" style={{ marginTop: 16, display: 'grid', gap: 16 }}>
      {children}
    </div>
  </section>
);

const SettingsPage: React.FC = () => {
  const { user, userProfile } = useAuth();

  if (!user) {
    return (
      <main
        className="flex min-h-screen items-center justify-center px-4"
        style={{ background: T.canvas, fontFamily: FONT }}
      >
        <div
          style={{
            maxWidth: 420,
            padding: 28,
            borderRadius: R.md,
            background: T.white,
            textAlign: 'center',
          }}
        >
          <span className="st-ico" style={{ margin: '0 auto' }} aria-hidden="true">
            <SettingsIcon size={22} />
          </span>
          <h1 style={{ margin: '14px 0 6px', fontSize: 20, fontWeight: 800, color: T.ink }}>
            Inicia sessão
          </h1>
          <p style={{ margin: 0, fontSize: 14, color: T.muted }}>
            Precisas de entrar na tua conta para gerir as configurações.
          </p>
          <Link to="/login" className="st-primary" style={{ marginTop: 18 }}>
            Entrar
          </Link>
        </div>
        <style>{STYLES}</style>
      </main>
    );
  }

  const ownName = String(userProfile?.full_name ?? '').trim();
  const userType = String(userProfile?.user_type ?? '').toLowerCase();
  const isDriver = userType === 'motorista';
  const canManagePayout = ['agricultor', 'motorista'].includes(userType);

  const sections = [
    { id: 'documentos', label: 'Documentos' },
    ...(canManagePayout ? [{ id: 'bancos', label: 'Contas bancárias' }] : []),
    ...(isDriver ? [{ id: 'veiculos', label: 'Veículos' }] : []),
    { id: 'comprovativos', label: 'Comprovativos' },
  ];

  return (
    <div
      className="st-page"
      style={{ minHeight: '100vh', background: T.canvas, fontFamily: FONT, color: T.ink }}
    >
      <header className="st-head">
        <div className="mx-auto flex w-full max-w-4xl items-center gap-2 px-2 py-2 sm:px-4">
          <Link to="/perfil" className="st-icon" aria-label="Voltar ao perfil">
            <ArrowLeft size={20} aria-hidden="true" />
          </Link>
          <div style={{ minWidth: 0 }}>
            <p style={{ margin: 0, fontSize: 13, color: T.muted, fontWeight: 600 }}>
              Conta e privacidade
            </p>
            <h1 style={{ margin: 0, fontSize: 20, fontWeight: 800, letterSpacing: '-0.02em' }}>
              Configurações
            </h1>
          </div>
        </div>
      </header>

      <main
        className="mx-auto w-full max-w-4xl px-4 py-5 sm:px-6"
        style={{ display: 'grid', gap: 16 }}
      >
        <p style={{ margin: 0, fontSize: 14, lineHeight: 1.55, color: T.muted }}>
          Documentos, dados de recebimento, veículos e comprovativos da tua conta AgriLink.
        </p>

        {sections.length > 2 && (
          <nav aria-label="Secções das configurações" className="st-chips">
            {sections.map((s) => (
              <a key={s.id} href={`#${s.id}`} className="st-chip">
                {s.label}
              </a>
            ))}
          </nav>
        )}

        <Section
          id="documentos"
          icon={<ShieldCheck size={20} />}
          title="Verificação e documentos"
          description="Os documentos pessoais e de conformidade são privados e só ficam disponíveis para a tua conta e para as equipas autorizadas."
        >
          <DriverLicenseSettingsSection />
        </Section>

        {canManagePayout && (
          <Section
            id="bancos"
            icon={<CreditCard size={20} />}
            title="Contas bancárias e beneficiários"
          >
            <PayoutBankDetailsSection userId={user.id} accountHolder={ownName} />
          </Section>
        )}

        {isDriver && (
          <Section id="veiculos" icon={<Truck size={20} />} title="Veículos e transporte">
            <DriverVehiclesSection />
          </Section>
        )}

        <Section
          id="comprovativos"
          icon={<FileText size={20} />}
          title="Comprovativos e histórico financeiro"
        >
          <MyPaymentReconciliationReceipts />
          <MyMarketplacePayoutReceipts userId={user.id} />
        </Section>
      </main>
      <style>{STYLES}</style>
    </div>
  );
};

const STYLES = `
  .st-head { position: sticky; top: 0; z-index: 30; background: ${T.white}; }
  .st-icon { display: inline-flex; align-items: center; justify-content: center; width: 44px; height: 44px; flex-shrink: 0; border-radius: 10px; color: ${T.mid}; }
  .st-icon:hover { background: ${T.canvas}; }
  .st-ico { display: inline-flex; align-items: center; justify-content: center; width: 40px; height: 40px; flex-shrink: 0; border-radius: 10px; background: ${T.g50}; color: ${T.g600}; }
  .st-primary { display: inline-flex; align-items: center; justify-content: center; min-height: 44px; padding: 0 22px; border-radius: 10px; background: ${T.g600}; color: #fff; font-size: 14px; font-weight: 700; }
  .st-primary:hover { background: ${T.g900}; }
  .st-chips { display: flex; gap: 8px; overflow-x: auto; scrollbar-width: none; }
  .st-chips::-webkit-scrollbar { display: none; }
  .st-chip { flex-shrink: 0; display: inline-flex; align-items: center; min-height: 40px; padding: 0 16px; border-radius: 999px; background: ${T.white}; color: ${T.mid}; font-size: 13px; font-weight: 700; }
  .st-chip:hover { background: ${T.g50}; color: ${T.g900}; }
  .st-icon:focus-visible, .st-primary:focus-visible, .st-chip:focus-visible { outline: 2px solid ${T.g600}; outline-offset: 2px; }
  .st-section { min-width: 0; max-width: 100%; overflow-wrap: anywhere; animation: st-in .3s ease both; }\n  .st-section > div:first-child, .st-body, .st-body > * { min-width: 0; max-width: 100%; }\n  .st-section h2 { min-width: 0; overflow-wrap: anywhere; }\n  @media (max-width: 640px) { .st-section { padding: 16px !important; } .st-body { gap: 12px !important; } }\n  @media (max-width: 380px) { .st-section { padding: 14px !important; } .st-chip { padding-inline: 12px; } }
  @keyframes st-in { from { opacity: 0; transform: translateY(6px); } to { opacity: 1; transform: none; } }
  html { scroll-behavior: smooth; }
  @media (prefers-reduced-motion: reduce) { .st-section { animation: none; } html { scroll-behavior: auto; } }
`;

export default SettingsPage;
