import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Clock3,
  ShieldCheck,
  AlertTriangle,
  ArrowRight,
  WalletCards,
} from 'lucide-react';
import { Button } from '../components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '../components/ui/card';
import { Input } from '../components/ui/input';
import { Label } from '../components/ui/label';
import { Badge } from '../components/ui/badge';
import { Textarea } from '../components/ui/textarea';
import { Checkbox } from '../components/ui/checkbox';
import { toast } from '../hooks/use-toast';
import { useAuth } from '../contexts/AuthContext';
import {
  acceptP2PMatch,
  confirmP2PPaymentReceived,
  fetchP2PPaymentAccount,
  setP2PBeneficiaryAvailability,
  fetchMyP2PAccounts,
  fetchMyP2PApplication,
  fetchMyP2PBeneficiary,
  fetchMyP2PMatches,
  fetchMyP2POrders,
  fetchP2PManualBankEnabled,
  openP2PDispute,
  submitP2PPaymentTrace,
  submitP2PBeneficiaryApplication,
  reviewP2PBeneficiaryApplication,
  type P2PPaymentChannel,
  type P2PApplication,
  type P2PBeneficiary,
  type P2PAccount,
  type P2PMatch,
  type P2POrder,
} from '../features/p2p/p2pService';
import { supabase } from '../integrations/supabase/client';
import {
  downloadP2PTransactionReceipt,
  fetchP2PTransactionHistory,
  type P2PHistoryEvent,
} from '../features/p2p/p2pReceipts';
import { downloadMarketplaceTransactionReceipt } from '../features/orders/transactionReceipts';
import { FONT, T } from '../lib/brand';

const channels: { id: P2PPaymentChannel; label: string }[] = [
  { id: 'unitel_money', label: 'UNITEL Money' },
  { id: 'multicaixa_express', label: 'Multicaixa Express' },
  { id: 'bank_transfer', label: 'Transferência bancária' },
  { id: 'afrimoney', label: 'Afrimoney' },
  { id: 'paypay', label: 'PayPay' },
];

const statusLabel: Record<string, string> = {
  pending: 'Em análise',
  under_review: 'Em revisão',
  approved: 'Aprovada',
  rejected: 'Rejeitada',
  suspended: 'Suspensa',
  active: 'Activo',
  paused: 'Pausado',
  revoked: 'Revogado',
  matching: 'À procura de beneficiário',
  offered: 'Oferta disponível',
  payment_pending: 'A aguardar pagamento',
  payment_submitted: 'Pagamento comunicado',
  payment_detected: 'Pagamento recebido',
  completed: 'Concluída',
  disputed: 'Em disputa',
  expired: 'Expirada',
};

const money = (value: number, currency = 'AOA') =>
  new Intl.NumberFormat('pt-AO', { style: 'currency', currency, maximumFractionDigits: 2 }).format(
    value
  );

export default function P2PBeneficiaryPage() {
  const { user, isAdmin, isRootAdmin } = useAuth();
  const canReview = Boolean(isAdmin || isRootAdmin);
  const [application, setApplication] = useState<P2PApplication | null>(null);
  const [beneficiary, setBeneficiary] = useState<P2PBeneficiary | null>(null);
  const [accounts, setAccounts] = useState<P2PAccount[]>([]);
  const [matches, setMatches] = useState<P2PMatch[]>([]);
  const [orders, setOrders] = useState<P2POrder[]>([]);
  const [adminApplications, setAdminApplications] = useState<P2PApplication[]>([]);
  const [reviewEvidenceReferences, setReviewEvidenceReferences] = useState<Record<string, string>>(
    {}
  );
  const [reviewLevels, setReviewLevels] = useState<Record<string, 1 | 2 | 3>>({});
  const [adminReviewOrders, setAdminReviewOrders] = useState<P2POrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [gateLoading, setGateLoading] = useState(true);
  const [p2pEnabled, setP2pEnabled] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [legalName, setLegalName] = useState('');
  const [phone, setPhone] = useState('');
  const [notes, setNotes] = useState('');
  const [selectedChannels, setSelectedChannels] = useState<P2PPaymentChannel[]>(['unitel_money']);
  const [paymentAccount, setPaymentAccount] = useState<P2PAccount | null>(null);
  const [buyerP2POrders, setBuyerP2POrders] = useState<P2POrder[]>([]);
  const [buyerProofOrderId, setBuyerProofOrderId] = useState<string | null>(null);
  const [buyerProofReference, setBuyerProofReference] = useState('');
  const [buyerSourceBankName, setBuyerSourceBankName] = useState('');
  const [buyerSourceAccountLast4, setBuyerSourceAccountLast4] = useState('');
  const [buyerSourceHolder, setBuyerSourceHolder] = useState('');
  const [buyerSourceTransferAt, setBuyerSourceTransferAt] = useState('');
  const [buyerProofFile, setBuyerProofFile] = useState<File | null>(null);
  const [disputeOrderId, setDisputeOrderId] = useState<string | null>(null);
  const [disputeReason, setDisputeReason] = useState('');
  const [historyOrderId, setHistoryOrderId] = useState<string | null>(null);
  const [historyEvents, setHistoryEvents] = useState<P2PHistoryEvent[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);

  const refresh = useCallback(async () => {
    const currentUserId = user?.id;
    if (!currentUserId || !p2pEnabled) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const [app, ben] = await Promise.all([fetchMyP2PApplication(), fetchMyP2PBeneficiary()]);
      setApplication(app);
      setBeneficiary(ben);
      setBuyerP2POrders(await fetchMyP2POrders());
      if (ben) {
        const [acc, m, o] = await Promise.all([
          fetchMyP2PAccounts(ben.id),
          fetchMyP2PMatches(ben.id),
          fetchMyP2POrders(ben.id),
        ]);
        setAccounts(acc);
        setMatches(m);
        setOrders(o);
      } else {
        setAccounts([]);
        setMatches([]);
        setOrders([]);
      }
      if (canReview) {
        const { data, error } = await supabase
          .from('p2p_beneficiary_applications')
          .select(
            'id,user_id,status,legal_name,phone,requested_channels,notes,rejection_reason,created_at,reviewed_at,invited_by,user_consent_at'
          )
          .in('status', ['pending', 'under_review'])
          .order('created_at', { ascending: true });
        if (error) throw error;
        setAdminApplications((data ?? []) as P2PApplication[]);
        const { data: reviewOrders, error: reviewError } = await supabase
          .from('p2p_orders')
          .select('*')
          .in('status', ['payment_detected', 'under_review', 'disputed'])
          .order('created_at', { ascending: true });
        if (reviewError) throw reviewError;
        setAdminReviewOrders((reviewOrders ?? []) as P2POrder[]);
      }
    } catch (error: any) {
      toast({
        title: 'P2P',
        description: error?.message ?? 'Não foi possível carregar o módulo.',
        variant: 'destructive',
      });
    } finally {
      setLoading(false);
    }
  }, [user?.id, canReview, p2pEnabled]);

  useEffect(() => {
    let active = true;
    void fetchP2PManualBankEnabled()
      .then((enabled) => {
        if (active) setP2pEnabled(enabled);
      })
      .catch(() => {
        if (active) setP2pEnabled(false);
      })
      .finally(() => {
        if (active) setGateLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!gateLoading && user?.id && p2pEnabled) void refresh();
    else if (!gateLoading) setLoading(false);
  }, [user?.id, gateLoading, p2pEnabled, refresh]);

  const activeOrders = useMemo(
    () =>
      orders.filter(
        (order) =>
          !['completed', 'cancelled', 'expired', 'rejected', 'refunded'].includes(order.status)
      ),
    [orders]
  );

  const toggleChannel = (channel: P2PPaymentChannel) => {
    setSelectedChannels((current) =>
      current.includes(channel) ? current.filter((item) => item !== channel) : [...current, channel]
    );
  };

  const submitApplication = async () => {
    if (!legalName.trim() || selectedChannels.length === 0) return;
    setBusy('application');
    try {
      await submitP2PBeneficiaryApplication({
        legalName,
        phone,
        channels: selectedChannels,
        notes,
      });
      toast({
        title: 'Candidatura enviada',
        description: 'A equipa AgriLink irá verificar os dados antes da aprovação.',
      });
      await refresh();
    } catch (error: any) {
      toast({
        title: 'Não foi possível enviar',
        description: error?.message ?? 'Verifique os dados e tente novamente.',
        variant: 'destructive',
      });
    } finally {
      setBusy(null);
    }
  };

  const setAvailability = async (status: 'online' | 'busy' | 'offline') => {
    setBusy('availability');
    try {
      await setP2PBeneficiaryAvailability(status);
      toast({ title: 'Disponibilidade actualizada' });
      await refresh();
    } catch (error: any) {
      toast({
        title: 'Não foi possível actualizar',
        description: error?.message ?? 'Tente novamente.',
        variant: 'destructive',
      });
    } finally {
      setBusy(null);
    }
  };

  const loadPaymentAccount = async (accountId: string) => {
    try {
      setPaymentAccount(await fetchP2PPaymentAccount(accountId));
    } catch (error: any) {
      toast({
        title: 'Dados de pagamento',
        description: error?.message ?? 'Não foi possível carregar os dados.',
        variant: 'destructive',
      });
    }
  };

  const submitBuyerProof = async () => {
    const order = buyerP2POrders.find((item) => item.id === buyerProofOrderId);
    if (!order) return;

    if (order.payment_channel !== 'bank_transfer' || order.currency !== 'AOA') {
      toast({
        title: 'Canal não suportado',
        description:
          'O envio de comprovativos está disponível apenas para transferências bancárias em AOA.',
        variant: 'destructive',
      });
      return;
    }

    if (
      !buyerProofReference.trim() ||
      !buyerSourceBankName.trim() ||
      !/^[A-Za-z0-9]{4}$/.test(buyerSourceAccountLast4.trim()) ||
      !buyerSourceHolder.trim() ||
      !buyerSourceTransferAt ||
      !buyerProofFile
    ) {
      toast({
        title: 'Dados incompletos',
        description: 'Preencha os dados da transferência e anexe o comprovativo.',
        variant: 'destructive',
      });
      return;
    }

    const transferDate = new Date(buyerSourceTransferAt);
    if (!Number.isFinite(transferDate.getTime())) {
      toast({
        title: 'Data inválida',
        description: 'Indique uma data e hora válidas para a transferência.',
        variant: 'destructive',
      });
      return;
    }

    setBusy(order.id);
    try {
      await submitP2PPaymentTrace({
        orderId: order.id,
        transferReference: buyerProofReference,
        sourceBankName: buyerSourceBankName,
        sourceAccountLast4: buyerSourceAccountLast4,
        sourceHolderDeclared: buyerSourceHolder,
        sourceTransferAt: transferDate.toISOString(),
        proofFile: buyerProofFile,
      });

      setBuyerProofOrderId(null);
      setBuyerProofReference('');
      setBuyerSourceBankName('');
      setBuyerSourceAccountLast4('');
      setBuyerSourceHolder('');
      setBuyerSourceTransferAt('');
      setBuyerProofFile(null);

      toast({
        title: 'Pagamento comunicado',
        description:
          'O comprovativo foi enviado. A operação aguarda confirmação e reconciliação bancária.',
      });
      await refresh();
    } catch (error: any) {
      toast({
        title: 'Não foi possível comunicar o pagamento',
        description: error?.message ?? 'Tente novamente.',
        variant: 'destructive',
      });
    } finally {
      setBusy(null);
    }
  };

  const acceptMatch = async (matchId: string) => {
    setBusy(matchId);
    try {
      await acceptP2PMatch(matchId);
      toast({
        title: 'Transacção aceite',
        description: 'A operação foi reservada para si. Consulte os dados do pagamento.',
      });
      await refresh();
    } catch (error: any) {
      toast({
        title: 'Oferta indisponível',
        description: error?.message ?? 'Outro beneficiário pode ter aceite esta operação.',
        variant: 'destructive',
      });
    } finally {
      setBusy(null);
    }
  };

  const confirmReceived = async (orderId: string) => {
    setBusy(orderId);
    try {
      await confirmP2PPaymentReceived(orderId);
      toast({
        title: 'Confirmação registada',
        description:
          'A operação foi encaminhada para revisão independente. Ainda não foi marcada como paga.',
      });
      await refresh();
    } catch (error: any) {
      toast({
        title: 'Confirmação bloqueada',
        description: error?.message ?? 'A operação já não está disponível.',
        variant: 'destructive',
      });
    } finally {
      setBusy(null);
    }
  };

  const showHistory = async (orderId: string) => {
    if (historyOrderId === orderId) {
      setHistoryOrderId(null);
      setHistoryEvents([]);
      return;
    }
    setHistoryLoading(true);
    try {
      setHistoryEvents(await fetchP2PTransactionHistory(orderId));
      setHistoryOrderId(orderId);
    } catch (error: any) {
      toast({
        title: 'Histórico indisponível',
        description: error?.message ?? 'Não foi possível carregar o histórico.',
        variant: 'destructive',
      });
    } finally {
      setHistoryLoading(false);
    }
  };

  const downloadCompleteReceipt = async (preOrderId: string | null) => {
    if (!preOrderId) {
      toast({
        title: 'Comprovante indisponível',
        description: 'Esta operação não está associada a uma pré-compra.',
      });
      return;
    }
    setBusy(`order-pdf:${preOrderId}`);
    try {
      await downloadMarketplaceTransactionReceipt(preOrderId);
      toast({
        title: 'Comprovante completo gerado',
        description: 'O PDF inclui pagamento, pedido, logística e histórico disponível.',
      });
    } catch (error: any) {
      toast({
        title: 'Comprovante completo indisponível',
        description: error?.message ?? 'Não foi possível gerar o documento.',
        variant: 'destructive',
      });
    } finally {
      setBusy(null);
    }
  };

  const downloadReceipt = async (orderId: string) => {
    setBusy(`pdf:${orderId}`);
    try {
      await downloadP2PTransactionReceipt(orderId);
      toast({
        title: 'Comprovante gerado',
        description: 'O PDF foi preparado com o histórico da operação.',
      });
    } catch (error: any) {
      toast({
        title: 'Comprovante indisponível',
        description: error?.message ?? 'Não foi possível gerar o PDF.',
        variant: 'destructive',
      });
    } finally {
      setBusy(null);
    }
  };

  const submitDispute = async () => {
    if (!disputeOrderId || !disputeReason.trim()) return;
    setBusy(disputeOrderId);
    try {
      await openP2PDispute(disputeOrderId, disputeReason);
      setDisputeOrderId(null);
      setDisputeReason('');
      toast({
        title: 'Disputa aberta',
        description: 'A operação foi encaminhada para análise da AgriLink.',
      });
      await refresh();
    } catch (error: any) {
      toast({
        title: 'Não foi possível abrir a disputa',
        description: error?.message ?? 'Tente novamente.',
        variant: 'destructive',
      });
    } finally {
      setBusy(null);
    }
  };

  const reviewApplication = async (item: P2PApplication, decision: 'approved' | 'rejected') => {
    const evidenceReference = reviewEvidenceReferences[item.id]?.trim();
    const verificationLevel = reviewLevels[item.id] ?? 1;
    if (decision === 'approved' && item.invited_by && !item.user_consent_at) {
      toast({
        title: 'Consentimento pendente',
        description: 'O próprio candidato deve confirmar os dados antes da aprovação.',
        variant: 'destructive',
      });
      return;
    }
    if (decision === 'approved' && !evidenceReference) {
      toast({
        title: 'Evidência obrigatória',
        description: 'Registe a referência da evidência de verificação antes de aprovar.',
        variant: 'destructive',
      });
      return;
    }
    setBusy(item.id);
    try {
      await reviewP2PBeneficiaryApplication({
        applicationId: item.id,
        decision,
        ...(decision === 'approved' ? { verificationLevel, evidenceReference } : {}),
        ...(decision === 'rejected' ? { reason: 'Candidatura não aprovada nesta revisão.' } : {}),
      });
      toast({ title: decision === 'approved' ? 'Beneficiário aprovado' : 'Candidatura rejeitada' });
      await refresh();
    } catch (error: any) {
      toast({
        title: 'Revisão falhou',
        description: error?.message ?? 'Sem autorização ou dados inválidos.',
        variant: 'destructive',
      });
    } finally {
      setBusy(null);
    }
  };

  if (gateLoading)
    return (
      <div
        role="status"
        className="min-h-screen p-6 text-sm text-muted-foreground"
        style={{ background: T.canvas, fontFamily: FONT }}
      >
        A verificar disponibilidade do serviço…
      </div>
    );

  if (!p2pEnabled)
    return (
      <div className="min-h-screen p-4 md:p-6" style={{ background: T.canvas, fontFamily: FONT }}>
        <div className="mx-auto w-full max-w-3xl">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <ShieldCheck className="h-4 w-4" /> Pagamentos P2P indisponíveis
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <p className="text-sm text-muted-foreground">
                Este serviço permanece desactivado enquanto a AgriLink conclui a integração e
                validação dos controlos bancários e de custódia. Nenhum comprovativo ou confirmação
                de beneficiário será tratado como crédito bancário confirmado.
              </p>
              <p className="text-sm text-muted-foreground">
                Para consultar e pagar compras do marketplace, utilize o fluxo oficial em Minhas
                compras.
              </p>
              <a
                href="/minhas-compras"
                className="inline-flex min-h-11 items-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground"
              >
                Abrir as minhas compras
              </a>
            </CardContent>
          </Card>
        </div>
      </div>
    );

  if (loading)
    return (
      <div
        role="status"
        className="min-h-screen p-6 text-sm text-muted-foreground"
        style={{ background: T.canvas, fontFamily: FONT }}
      >
        A carregar operação P2P…
      </div>
    );

  return (
    <main
      className="min-h-screen space-y-6 p-4 md:p-6 [&_button]:min-h-11 [&_button]:min-w-11 [&_input]:min-h-11 [&_select]:min-h-11 [&_textarea]:min-h-11"
      style={{ background: T.canvas, fontFamily: FONT }}
    >
      <div className="mx-auto w-full max-w-6xl space-y-6">
        <header className="border-b pb-5">
          <div className="flex items-start justify-between gap-4">
            <div>
              <p className="text-sm font-medium text-muted-foreground">AgriLink · Pagamentos</p>
              <h1 className="mt-1 text-2xl font-semibold tracking-tight">P2P AgriLink</h1>
              <p className="mt-2 max-w-2xl text-sm text-muted-foreground">
                Rede de beneficiários oficiais verificados pela AgriLink para intermediar pagamentos
                quando não existe um PSP activo.
              </p>
            </div>
            <Badge variant="outline" className="shrink-0 gap-1">
              <ShieldCheck className="h-3.5 w-3.5" /> Controlo AgriLink
            </Badge>
          </div>
        </header>

        {!beneficiary && (
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Tornar-se beneficiário oficial</CardTitle>
            </CardHeader>
            <CardContent className="space-y-5">
              {application ? (
                <div className="flex items-start gap-3 rounded-md border p-4">
                  {application.status === 'rejected' ? (
                    <AlertTriangle className="mt-0.5 h-5 w-5" />
                  ) : (
                    <Clock3 className="mt-0.5 h-5 w-5" />
                  )}
                  <div>
                    <p className="font-medium">
                      {statusLabel[application.status] ?? application.status}
                    </p>
                    <p className="mt-1 text-sm text-muted-foreground">
                      {application.status === 'rejected'
                        ? (application.rejection_reason ?? 'A candidatura não foi aprovada.')
                        : 'A candidatura está sujeita a verificação e aprovação administrativa. Nenhum pagamento pode ser recebido enquanto não houver aprovação.'}
                    </p>
                  </div>
                </div>
              ) : (
                <>
                  <div className="grid gap-4 md:grid-cols-2">
                    <div>
                      <Label>Nome completo / denominação</Label>
                      <Input
                        value={legalName}
                        onChange={(e) => setLegalName(e.target.value)}
                        placeholder="Nome oficial"
                      />
                    </div>
                    <div>
                      <Label>Telefone</Label>
                      <Input
                        value={phone}
                        onChange={(e) => setPhone(e.target.value)}
                        placeholder="+244 ..."
                      />
                    </div>
                  </div>
                  <div>
                    <Label>Canais de pagamento aceites</Label>
                    <div className="mt-2 grid gap-2 sm:grid-cols-2">
                      {channels.map((channel) => (
                        <label
                          key={channel.id}
                          className="flex items-center gap-2 rounded-md border p-3 text-sm"
                        >
                          <Checkbox
                            checked={selectedChannels.includes(channel.id)}
                            onCheckedChange={() => toggleChannel(channel.id)}
                          />
                          {channel.label}
                        </label>
                      ))}
                    </div>
                  </div>
                  <div>
                    <Label>Observações</Label>
                    <Textarea
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      placeholder="Informações úteis para a equipa de verificação."
                    />
                  </div>
                  <Button
                    onClick={submitApplication}
                    disabled={
                      busy === 'application' || !legalName.trim() || selectedChannels.length === 0
                    }
                  >
                    {busy === 'application' ? 'A enviar…' : 'Enviar candidatura'}{' '}
                    <ArrowRight className="ml-2 h-4 w-4" />
                  </Button>
                </>
              )}
            </CardContent>
          </Card>
        )}

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Pagamento de compras AgriLink</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <p className="text-sm text-muted-foreground">
              As compras do marketplace devem ser pagas exclusivamente através das contas oficiais
              AgriLink apresentadas no checkout. O encaminhamento para contas de beneficiários P2P
              externos foi desactivado para novas pré-compras.
            </p>
            <a
              href="/minhas-compras"
              className="inline-flex h-10 items-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground"
            >
              Abrir Minhas compras
            </a>
          </CardContent>
        </Card>

        {buyerP2POrders.length > 0 && (
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Minhas operações P2P</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              {buyerP2POrders.map((order) => (
                <div key={order.id} className="rounded-md border p-4">
                  <div className="flex flex-col gap-2 md:flex-row md:items-center md:justify-between">
                    <div>
                      <p className="font-medium">{money(order.amount, order.currency)}</p>
                      <p className="text-sm text-muted-foreground">
                        #{order.id.slice(0, 8)} · {statusLabel[order.status] ?? order.status}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant="outline">{statusLabel[order.status] ?? order.status}</Badge>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => void showHistory(order.id)}
                        disabled={historyLoading && historyOrderId !== order.id}
                      >
                        {historyOrderId === order.id ? 'Ocultar histórico' : 'Histórico'}
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => void downloadReceipt(order.id)}
                        disabled={busy === `pdf:${order.id}`}
                      >
                        {busy === `pdf:${order.id}` ? 'A gerar…' : 'Comprovante P2P'}
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => void downloadCompleteReceipt(order.pre_order_id)}
                        disabled={!order.pre_order_id || busy === `order-pdf:${order.pre_order_id}`}
                      >
                        {busy === `order-pdf:${order.pre_order_id}`
                          ? 'A gerar…'
                          : 'Comprovante completo'}
                      </Button>
                    </div>
                  </div>
                  {order.status === 'payment_pending' && order.beneficiary_account_id && (
                    <div className="mt-3 rounded-md border p-3 text-sm">
                      <p className="font-medium">Dados oficiais para esta operação</p>
                      {paymentAccount?.id === order.beneficiary_account_id ? (
                        <>
                          <p>{paymentAccount.account_holder}</p>
                          <p>{paymentAccount.account_identifier}</p>
                          <p className="text-muted-foreground">
                            {paymentAccount.instructions ??
                              'Utilize apenas estes dados para efectuar o pagamento.'}
                          </p>
                        </>
                      ) : (
                        <Button
                          variant="outline"
                          className="mt-2"
                          onClick={() => void loadPaymentAccount(order.beneficiary_account_id!)}
                        >
                          Mostrar dados verificados
                        </Button>
                      )}
                      {order.payment_channel === 'bank_transfer' && order.currency === 'AOA' ? (
                        buyerProofOrderId === order.id ? (
                          <div className="mt-3 space-y-3">
                            <div>
                              <Label htmlFor={`buyer-transfer-reference-${order.id}`}>
                                Referência da transferência
                              </Label>
                              <Input
                                id={`buyer-transfer-reference-${order.id}`}
                                value={buyerProofReference}
                                onChange={(e) => setBuyerProofReference(e.target.value)}
                                maxLength={120}
                                required
                              />
                            </div>
                            <div>
                              <Label htmlFor={`buyer-source-bank-${order.id}`}>
                                Banco de origem
                              </Label>
                              <Input
                                id={`buyer-source-bank-${order.id}`}
                                value={buyerSourceBankName}
                                onChange={(e) => setBuyerSourceBankName(e.target.value)}
                                maxLength={120}
                                required
                              />
                            </div>
                            <div>
                              <Label htmlFor={`buyer-source-account-${order.id}`}>
                                Últimos quatro caracteres da conta de origem
                              </Label>
                              <Input
                                id={`buyer-source-account-${order.id}`}
                                value={buyerSourceAccountLast4}
                                onChange={(e) =>
                                  setBuyerSourceAccountLast4(
                                    e.target.value.toUpperCase().slice(0, 4)
                                  )
                                }
                                maxLength={4}
                                required
                              />
                            </div>
                            <div>
                              <Label htmlFor={`buyer-source-holder-${order.id}`}>
                                Titular declarado da conta de origem
                              </Label>
                              <Input
                                id={`buyer-source-holder-${order.id}`}
                                value={buyerSourceHolder}
                                onChange={(e) => setBuyerSourceHolder(e.target.value)}
                                maxLength={160}
                                required
                              />
                            </div>
                            <div>
                              <Label htmlFor={`buyer-transfer-date-${order.id}`}>
                                Data e hora da transferência
                              </Label>
                              <Input
                                id={`buyer-transfer-date-${order.id}`}
                                type="datetime-local"
                                value={buyerSourceTransferAt}
                                onChange={(e) => setBuyerSourceTransferAt(e.target.value)}
                                required
                              />
                            </div>
                            <div>
                              <Label htmlFor={`buyer-payment-proof-${order.id}`}>
                                Comprovativo bancário (PDF, JPG, PNG ou WebP; máximo 10 MB)
                              </Label>
                              <input
                                id={`buyer-payment-proof-${order.id}`}
                                type="file"
                                accept=".pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/jpeg,image/png,image/webp"
                                className="mt-1 block w-full text-sm"
                                onChange={(e) => setBuyerProofFile(e.target.files?.[0] ?? null)}
                                required
                              />
                              {buyerProofFile && (
                                <p className="mt-1 text-sm text-muted-foreground">
                                  {buyerProofFile.name} ·{' '}
                                  {(buyerProofFile.size / 1024 / 1024).toFixed(2)} MB
                                </p>
                              )}
                            </div>
                            <div className="flex flex-wrap gap-2">
                              <Button
                                onClick={() => void submitBuyerProof()}
                                disabled={busy === order.id}
                              >
                                {busy === order.id ? 'A enviar…' : 'Enviar comprovativo'}
                              </Button>
                              <Button
                                variant="outline"
                                onClick={() => setBuyerProofOrderId(null)}
                                disabled={busy === order.id}
                              >
                                Cancelar
                              </Button>
                            </div>
                          </div>
                        ) : (
                          <Button className="mt-3" onClick={() => setBuyerProofOrderId(order.id)}>
                            Já efectuei a transferência bancária
                          </Button>
                        )
                      ) : (
                        <p className="mt-3 text-sm text-muted-foreground">
                          O envio de comprovativos ainda não está disponível para este canal de
                          pagamento.
                        </p>
                      )}
                    </div>
                  )}
                  {historyOrderId === order.id && (
                    <div className="mt-3 border-t pt-3">
                      <p className="mb-2 text-sm font-medium text-muted-foreground">
                        Histórico da operação
                      </p>
                      <div className="space-y-2">
                        {historyEvents.length === 0 ? (
                          <p className="text-sm text-muted-foreground">
                            Ainda não existem eventos registados.
                          </p>
                        ) : (
                          historyEvents.map((event) => (
                            <div
                              key={event.event_id}
                              className="flex flex-col gap-1 rounded-md border p-3 text-sm md:flex-row md:items-center md:justify-between"
                            >
                              <div>
                                <p className="font-medium">{event.event_type}</p>
                                <p className="text-sm text-muted-foreground">
                                  {new Date(event.created_at).toLocaleString('pt-AO')}
                                </p>
                              </div>
                              <Badge variant="outline">{event.actor_role}</Badge>
                            </div>
                          ))
                        )}
                      </div>
                    </div>
                  )}
                </div>
              ))}
            </CardContent>
          </Card>
        )}

        {beneficiary && (
          <>
            <section className="grid gap-4 md:grid-cols-4">
              <Card>
                <CardContent className="p-5">
                  <p className="text-sm text-muted-foreground">Estado</p>
                  <p className="mt-1 font-semibold">
                    {statusLabel[beneficiary.status] ?? beneficiary.status}
                  </p>
                  <p className="mt-1 text-sm text-muted-foreground">
                    {beneficiary.availability_status === 'online'
                      ? 'Disponível para matching'
                      : 'Não disponível para novas ofertas'}
                  </p>
                </CardContent>
              </Card>
              <Card>
                <CardContent className="p-5">
                  <p className="text-sm text-muted-foreground">Conclusão</p>
                  <p className="mt-1 text-2xl font-semibold">
                    {beneficiary.completion_rate.toFixed(1)}%
                  </p>
                </CardContent>
              </Card>
              <Card>
                <CardContent className="p-5">
                  <p className="text-sm text-muted-foreground">Operações concluídas</p>
                  <p className="mt-1 text-2xl font-semibold">{beneficiary.completed_count}</p>
                </CardContent>
              </Card>
              <Card>
                <CardContent className="p-5">
                  <p className="text-sm text-muted-foreground">Limite / operação</p>
                  <p className="mt-1 text-lg font-semibold">
                    {beneficiary.per_transaction_limit
                      ? money(beneficiary.per_transaction_limit)
                      : 'Definido pela AgriLink'}
                  </p>
                </CardContent>
              </Card>
            </section>

            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base">
                  <WalletCards className="h-4 w-4" /> Ofertas disponíveis
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                {matches.length === 0 ? (
                  <p className="text-sm text-muted-foreground">
                    Não existem ofertas compatíveis neste momento.
                  </p>
                ) : (
                  matches.map((match) => (
                    <div
                      key={match.id}
                      className="flex flex-col gap-3 rounded-md border p-4 md:flex-row md:items-center md:justify-between"
                    >
                      <div>
                        <p className="font-medium">Transacção #{match.p2p_order_id.slice(0, 8)}</p>
                        <p className="text-sm text-muted-foreground">
                          Score de matching {match.score.toFixed(1)} · disponível desde{' '}
                          {new Date(match.offered_at).toLocaleString('pt-AO')}
                        </p>
                      </div>
                      <Button onClick={() => acceptMatch(match.id)} disabled={busy === match.id}>
                        Aceitar operação
                      </Button>
                    </div>
                  ))
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-base">Disponibilidade para matching</CardTitle>
              </CardHeader>
              <CardContent className="flex flex-wrap gap-2">
                {(['online', 'busy', 'offline'] as const).map((status) => (
                  <Button
                    key={status}
                    variant={beneficiary.availability_status === status ? 'default' : 'outline'}
                    disabled={busy === 'availability'}
                    onClick={() => setAvailability(status)}
                  >
                    {status === 'online' ? 'Disponível' : status === 'busy' ? 'Ocupado' : 'Offline'}
                  </Button>
                ))}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-base">Operações P2P</CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                {activeOrders.length === 0 ? (
                  <p className="text-sm text-muted-foreground">
                    Ainda não existem operações activas.
                  </p>
                ) : (
                  activeOrders.map((order) => (
                    <div key={order.id} className="rounded-md border p-4">
                      <div className="flex flex-col gap-2 md:flex-row md:items-center md:justify-between">
                        <div>
                          <p className="font-medium">{money(order.amount, order.currency)}</p>
                          <p className="text-sm text-muted-foreground">
                            #{order.id.slice(0, 8)} · {statusLabel[order.status] ?? order.status} ·{' '}
                            {order.payment_channel}
                          </p>
                        </div>
                        <Badge variant="outline">{statusLabel[order.status] ?? order.status}</Badge>
                      </div>
                      {order.status === 'payment_pending' && (
                        <>
                          <p className="mt-3 text-sm text-muted-foreground">
                            A aguardar que o comprador envie o pagamento para os dados verificados
                            da operação.
                          </p>
                          {order.beneficiary_account_id && (
                            <Button
                              variant="outline"
                              className="mt-3"
                              onClick={() => void loadPaymentAccount(order.beneficiary_account_id!)}
                            >
                              Ver dados do recebimento
                            </Button>
                          )}
                          {paymentAccount?.id === order.beneficiary_account_id && (
                            <div className="mt-3 rounded-md border p-3 text-sm">
                              <p className="font-medium">{paymentAccount.account_holder}</p>
                              <p>{paymentAccount.account_identifier}</p>
                              <p className="text-muted-foreground">
                                {paymentAccount.instructions ??
                                  'Utilize apenas os dados apresentados nesta operação.'}
                              </p>
                            </div>
                          )}
                        </>
                      )}
                      <div className="mt-3 flex flex-wrap gap-2">
                        <Button variant="outline" onClick={() => void showHistory(order.id)}>
                          {historyOrderId === order.id ? 'Ocultar histórico' : 'Histórico'}
                        </Button>
                        <Button
                          variant="outline"
                          onClick={() => void downloadReceipt(order.id)}
                          disabled={busy === `pdf:${order.id}`}
                        >
                          {busy === `pdf:${order.id}` ? 'A gerar…' : 'Comprovante P2P'}
                        </Button>
                        <Button
                          variant="outline"
                          onClick={() => void downloadCompleteReceipt(order.pre_order_id)}
                          disabled={busy === `order-pdf:${order.pre_order_id}`}
                        >
                          {busy === `order-pdf:${order.pre_order_id}`
                            ? 'A gerar…'
                            : 'Comprovante completo'}
                        </Button>
                      </div>
                      {order.status === 'payment_submitted' && (
                        <Button
                          className="mt-3"
                          onClick={() => confirmReceived(order.id)}
                          disabled={busy === order.id}
                        >
                          <CheckCircle2 className="mr-2 h-4 w-4" /> Confirmar recebimento
                        </Button>
                      )}
                      {['payment_submitted', 'payment_detected'].includes(order.status) && (
                        <Button
                          variant="outline"
                          className="ml-2 mt-3"
                          onClick={() => setDisputeOrderId(order.id)}
                        >
                          Abrir disputa
                        </Button>
                      )}
                      {historyOrderId === order.id && (
                        <div className="mt-3 border-t pt-3">
                          <p className="mb-2 text-sm font-medium text-muted-foreground">
                            Histórico da operação
                          </p>
                          <div className="space-y-2">
                            {historyEvents.map((event) => (
                              <div key={event.event_id} className="rounded-md border p-3 text-sm">
                                <div className="flex justify-between gap-3">
                                  <span className="font-medium">{event.event_type}</span>
                                  <Badge variant="outline">{event.actor_role}</Badge>
                                </div>
                                <p className="mt-1 text-sm text-muted-foreground">
                                  {new Date(event.created_at).toLocaleString('pt-AO')}
                                </p>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  ))
                )}
              </CardContent>
            </Card>

            {accounts.length > 0 && (
              <Card>
                <CardHeader>
                  <CardTitle className="text-base">Meios de recebimento verificados</CardTitle>
                </CardHeader>
                <CardContent className="space-y-2">
                  {accounts.map((account) => (
                    <div
                      key={account.id}
                      className="flex items-center justify-between rounded-md border p-3 text-sm"
                    >
                      <span>
                        {channels.find((item) => item.id === account.channel)?.label ??
                          account.channel}
                      </span>
                      <span className="text-muted-foreground">
                        {account.account_holder} · {account.account_identifier}
                      </span>
                    </div>
                  ))}
                </CardContent>
              </Card>
            )}
          </>
        )}

        {canReview && (
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Revisão administrativa</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              {adminApplications.length === 0 ? (
                <p className="text-sm text-muted-foreground">Não existem candidaturas pendentes.</p>
              ) : (
                adminApplications.map((item) => {
                  const consentPending = Boolean(item.invited_by && !item.user_consent_at);
                  return (
                    <div key={item.id} className="space-y-3 rounded-md border p-4">
                      <div>
                        <p className="font-medium">{item.legal_name}</p>
                        <p className="text-sm text-muted-foreground">
                          {item.phone ?? 'Sem telefone'} · {item.requested_channels.join(', ')}
                        </p>
                        {consentPending && (
                          <p className="mt-2 text-sm text-amber-700">
                            A aguardar confirmação dos dados pelo próprio candidato.
                          </p>
                        )}
                      </div>
                      <div className="grid gap-3 md:grid-cols-[180px_minmax(0,1fr)]">
                        <div className="space-y-1">
                          <Label htmlFor={`p2p-level-${item.id}`}>Nível de verificação</Label>
                          <select
                            id={`p2p-level-${item.id}`}
                            aria-label={`Nível de verificação de ${item.legal_name}`}
                            className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                            value={reviewLevels[item.id] ?? 1}
                            onChange={(event) =>
                              setReviewLevels((current) => ({
                                ...current,
                                [item.id]: Number(event.target.value) as 1 | 2 | 3,
                              }))
                            }
                          >
                            <option value={1}>Nível 1</option>
                            <option value={2}>Nível 2</option>
                            <option value={3}>Nível 3</option>
                          </select>
                        </div>
                        <div className="space-y-1">
                          <Label htmlFor={`p2p-evidence-${item.id}`}>Referência da evidência</Label>
                          <Input
                            id={`p2p-evidence-${item.id}`}
                            value={reviewEvidenceReferences[item.id] ?? ''}
                            onChange={(event) =>
                              setReviewEvidenceReferences((current) => ({
                                ...current,
                                [item.id]: event.target.value,
                              }))
                            }
                            placeholder="Referência interna da verificação"
                            maxLength={255}
                          />
                        </div>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <Button
                          onClick={() => reviewApplication(item, 'approved')}
                          disabled={
                            busy === item.id ||
                            consentPending ||
                            !reviewEvidenceReferences[item.id]?.trim()
                          }
                        >
                          Aprovar
                        </Button>
                        <Button
                          variant="outline"
                          onClick={() => reviewApplication(item, 'rejected')}
                          disabled={busy === item.id}
                        >
                          Rejeitar
                        </Button>
                      </div>
                    </div>
                  );
                })
              )}{' '}
              <div className="mt-6 border-t pt-5">
                <p className="mb-3 text-sm font-medium">Operações que aguardam validação</p>
                {adminReviewOrders.length === 0 ? (
                  <p className="text-sm text-muted-foreground">Nenhuma operação aguarda revisão.</p>
                ) : (
                  adminReviewOrders.map((order) => (
                    <div
                      key={order.id}
                      className="mb-2 flex flex-col gap-3 rounded-md border p-4 md:flex-row md:items-center md:justify-between"
                    >
                      <div>
                        <p className="font-medium">{money(order.amount, order.currency)}</p>
                        <p className="text-sm text-muted-foreground">
                          #{order.id.slice(0, 8)} · {statusLabel[order.status] ?? order.status} ·
                          referência: {order.transfer_reference ?? 'não informada'}
                        </p>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <Button variant="outline" onClick={() => void showHistory(order.id)}>
                          {historyOrderId === order.id ? 'Ocultar histórico' : 'Histórico'}
                        </Button>
                        <Button
                          variant="outline"
                          onClick={() => void downloadCompleteReceipt(order.pre_order_id)}
                          disabled={busy === `order-pdf:${order.pre_order_id}`}
                        >
                          {busy === `order-pdf:${order.pre_order_id}`
                            ? 'A gerar…'
                            : 'Comprovante PDF'}
                        </Button>
                        {order.status !== 'disputed' && (
                          <p className="max-w-xs text-sm text-amber-700">
                            Conclusão financeira suspensa neste fluxo legado. Não validar sem
                            reconciliação bancária independente.
                          </p>
                        )}
                      </div>
                      {historyOrderId === order.id && (
                        <div className="mt-3 border-t pt-3 text-sm">
                          <p className="mb-2 text-sm font-medium">Histórico da operação</p>
                          {historyEvents.map((event) => (
                            <div key={event.event_id} className="border-b py-2">
                              <div className="flex justify-between">
                                <span>{event.event_type}</span>
                                <Badge variant="outline">{event.actor_role}</Badge>
                              </div>
                              <p className="text-sm text-muted-foreground">
                                {new Date(event.created_at).toLocaleString('pt-AO')}
                              </p>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  ))
                )}
              </div>
            </CardContent>
          </Card>
        )}

        {disputeOrderId && (
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Abrir disputa</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <Label>Motivo</Label>
              <Textarea
                value={disputeReason}
                onChange={(e) => setDisputeReason(e.target.value)}
                placeholder="Descreva objectivamente o problema."
              />
              <div className="flex gap-2">
                <Button onClick={submitDispute} disabled={!disputeReason.trim()}>
                  Encaminhar para análise
                </Button>
                <Button variant="outline" onClick={() => setDisputeOrderId(null)}>
                  Cancelar
                </Button>
              </div>
            </CardContent>
          </Card>
        )}
      </div>
    </main>
  );
}
