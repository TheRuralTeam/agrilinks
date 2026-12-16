import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, ShieldCheck, CreditCard, Truck, FileText, Settings as SettingsIcon } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { PayoutBankDetailsSection } from '../features/payments/PayoutBankDetailsSection';
import DriverVehiclesSection from '../components/DriverVehiclesSection';
import MyMarketplacePayoutReceipts from '../components/finance/MyMarketplacePayoutReceipts';
import MyPaymentReconciliationReceipts from '../components/finance/MyPaymentReconciliationReceipts';

const SettingsPage: React.FC = () => {
  const { user, userProfile } = useAuth();
  if (!user) return <main className="mx-auto max-w-3xl p-6">Inicie sessão para gerir as suas configurações.</main>;
  const ownName = String(userProfile?.full_name ?? userProfile?.name ?? '').trim();
  const isDriver = String(userProfile?.user_type ?? '').toLowerCase() === 'motorista';
  const canManagePayout = ['agricultor', 'motorista'].includes(String(userProfile?.user_type ?? '').toLowerCase());

  return (
    <main className="mx-auto w-full max-w-4xl space-y-6 px-4 py-6 sm:px-6">
      <header className="flex items-start gap-3">
        <Link to="/perfil" className="mt-1 rounded-full p-2 hover:bg-muted" aria-label="Voltar ao perfil"><ArrowLeft size={20}/></Link>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 text-sm text-muted-foreground"><SettingsIcon size={16}/> Conta e privacidade</div>
          <h1 className="mt-1 text-2xl font-bold tracking-tight">Configurações</h1>
          <p className="mt-1 text-sm text-muted-foreground">Documentos, dados de recebimento, veículos e comprovativos da sua conta AgriLink.</p>
        </div>
      </header>

      <section className="space-y-3 rounded-2xl border bg-card p-4 sm:p-5">
        <div className="flex items-center gap-2"><ShieldCheck size={19}/><h2 className="font-semibold">Verificação e documentos</h2></div>
        <p className="text-sm text-muted-foreground">Os documentos pessoais e de conformidade são privados e só ficam disponíveis para a própria conta e equipas autorizadas.</p>
        <Link to="/perfil?tab=documentos" className="inline-flex min-h-10 items-center rounded-lg border px-3 text-sm font-medium hover:bg-muted">Gerir documentos e carta de condução</Link>
      </section>

      {canManagePayout && <section className="space-y-3 rounded-2xl border bg-card p-4 sm:p-5">
        <div className="flex items-center gap-2"><CreditCard size={19}/><h2 className="font-semibold">Contas bancárias e beneficiários</h2></div>
        <PayoutBankDetailsSection userId={user.id} accountHolder={ownName}/>
      </section>}

      {isDriver && <section className="space-y-3 rounded-2xl border bg-card p-4 sm:p-5">
        <div className="flex items-center gap-2"><Truck size={19}/><h2 className="font-semibold">Veículos e transporte</h2></div>
        <DriverVehiclesSection/>
      </section>}

      <section className="space-y-3 rounded-2xl border bg-card p-4 sm:p-5">
        <div className="flex items-center gap-2"><FileText size={19}/><h2 className="font-semibold">Comprovativos e histórico financeiro</h2></div>
        <MyPaymentReconciliationReceipts/>
        <MyMarketplacePayoutReceipts userId={user.id}/>
      </section>
    </main>
  );
};

export default SettingsPage;
