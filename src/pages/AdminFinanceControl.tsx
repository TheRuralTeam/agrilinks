import { useCallback, useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ArrowLeft, Archive, Ban, CheckCircle2, Clock3, Landmark, RefreshCw, ShieldAlert, ShieldCheck } from 'lucide-react'
import { toast } from 'sonner'
import { Badge } from '../components/ui/badge'
import { Button } from '../components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '../components/ui/card'
import { Input } from '../components/ui/input'
import { useAuth } from '../contexts/AuthContext'
import {
  reviewP2PBeneficiaryApplication,
  fetchPendingP2PBankAccounts,
  fetchP2PManualBankEnabled,
  verifyP2PBankAccount,
  type PendingP2PBankAccount,
} from '../features/p2p/p2pService'
import {
  archiveP2PBeneficiaryAccount,
  fetchAdminP2PBeneficiaries,
  fetchAdminP2PBeneficiaryAccounts,
  fetchP2PBeneficiaryControlHistory,
  setP2PBeneficiaryControl,
  type AdminP2PBeneficiaryAccount,
  type AdminP2PBeneficiaryRecord,
  type P2PBeneficiaryControlEvent,
} from '../features/p2p/financeAdminService'

type ReviewDraft = { verificationLevel: '1' | '2' | '3'; evidenceReference: string; reason: string }
type AccountReview = { evidenceReference: string; note: string }
type ControlDraft = { reason: string }

const statusLabels: Record<string, string> = {
  pending: 'Pendente',
  under_review: 'Em análise',
  approved: 'Aprovado',
  active: 'Activo',
  suspended: 'Suspenso',
  banned: 'Banido',
  rejected: 'Rejeitado',
}

export default function AdminFinanceControl() {
  const navigate = useNavigate()
  const { isRootAdmin, hasPermission } = useAuth()
  const canManagePayments = Boolean(isRootAdmin || hasPermission('manage_payments'))
  const [records, setRecords] = useState<AdminP2PBeneficiaryRecord[]>([])
  const [pendingAccounts, setPendingAccounts] = useState<PendingP2PBankAccount[]>([])
  const [allAccounts, setAllAccounts] = useState<AdminP2PBeneficiaryAccount[]>([])
  const [manualBankEnabled, setManualBankEnabled] = useState(false)
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [reviews, setReviews] = useState<Record<string, ReviewDraft>>({})
  const [accountReviews, setAccountReviews] = useState<Record<string, AccountReview>>({})
  const [controls, setControls] = useState<Record<string, ControlDraft>>({})
  const [historyByBeneficiary, setHistoryByBeneficiary] = useState<Record<string, P2PBeneficiaryControlEvent[]>>({})
  const [historyOpen, setHistoryOpen] = useState<string | null>(null)

  const refresh = useCallback(async (background = false) => {
    if (!canManagePayments) {
      setLoading(false)
      setErrorMessage('Esta área exige a permissão financeira manage_payments.')
      return
    }
    if (background) setRefreshing(true)
    else setLoading(true)
    setErrorMessage(null)
    try {
      const transfersEnabled = await fetchP2PManualBankEnabled().catch(() => false)
      setManualBankEnabled(transfersEnabled)
      const [beneficiaries, allBeneficiaryAccounts, accounts] = await Promise.all([
        fetchAdminP2PBeneficiaries(),
        fetchAdminP2PBeneficiaryAccounts(),
        transfersEnabled ? fetchPendingP2PBankAccounts() : Promise.resolve([]),
      ])
      setRecords(beneficiaries)
      setPendingAccounts(accounts)
      setAllAccounts(allBeneficiaryAccounts)
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Não foi possível carregar os dados financeiros.'
      setErrorMessage(message)
      toast.error('Falha ao carregar o painel financeiro', { description: message })
    } finally {
      setLoading(false)
      setRefreshing(false)
    }
  }, [canManagePayments])

  useEffect(() => { void refresh() }, [refresh])

  const reviewDraft = (id: string): ReviewDraft =>
    reviews[id] ?? { verificationLevel: '1', evidenceReference: '', reason: '' }

  const approveOrReject = async (item: AdminP2PBeneficiaryRecord, decision: 'approved' | 'rejected') => {
    const applicationId = item.application_id
    if (!applicationId) return
    const draft = reviewDraft(applicationId)
    if (decision === 'approved' && !draft.evidenceReference.trim()) return
    if (decision === 'rejected' && draft.reason.trim().length < 4) return
    setBusyId(applicationId)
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
      })
      toast.success(decision === 'approved' ? 'Beneficiário aprovado' : 'Candidatura rejeitada')
      await refresh(true)
    } catch (error) {
      toast.error('A revisão não foi concluída', {
        description: error instanceof Error ? error.message : 'Verifique as permissões e os dados.',
      })
    } finally {
      setBusyId(null)
    }
  }

  const verifyAccount = async (account: PendingP2PBankAccount) => {
    const review = accountReviews[account.account_id]
    if (!review?.evidenceReference.trim()) return
    setBusyId(account.account_id)
    try {
      await verifyP2PBankAccount(account.account_id, review.evidenceReference, review.note)
      toast.success('Conta bancária verificada')
      await refresh(true)
    } catch (error) {
      toast.error('Não foi possível verificar a conta', {
        description: error instanceof Error ? error.message : 'Verifique a referência de evidência.',
      })
    } finally {
      setBusyId(null)
    }
  }

  const archiveAccount = async (account: AdminP2PBeneficiaryAccount) => {
    if (account.archived_at) return
    const reason = window.prompt('Motivo obrigatório para remover/arquivar esta conta P2P (mínimo 4 caracteres):')
    if (!reason || reason.trim().length < 4) {
      toast.error('A remoção exige um motivo com pelo menos 4 caracteres.')
      return
    }
    if (!window.confirm('Arquivar esta conta P2P? A conta deixará de ser elegível para novas operações e o histórico será preservado.')) return
    setBusyId(account.account_id)
    try {
      await archiveP2PBeneficiaryAccount(account.account_id, reason)
      toast.success('Conta P2P removida do catálogo activo. O histórico foi preservado.')
      await refresh(true)
    } catch (error) {
      const message = error instanceof Error ? error.message : 'A operação não foi concluída.'
      toast.error('Não foi possível remover a conta P2P', {
        description: message.includes('P2P_ACCOUNT_HAS_OPEN_ORDERS')
          ? 'A conta está associada a operações em curso. Conclua ou cancele essas operações antes de a remover.'
          : message,
      })
    } finally {
      setBusyId(null)
    }
  }
  const updateControl = async (
    item: AdminP2PBeneficiaryRecord,
    action: 'suspend' | 'ban' | 'reinstate',
  ) => {
    const reason = controls[item.beneficiary_id ?? '']?.reason ?? ''
    if (reason.trim().length < 4 || !item.beneficiary_id) return
    setBusyId(item.beneficiary_id)
    try {
      await setP2PBeneficiaryControl({ beneficiaryId: item.beneficiary_id, action, reason })
      toast.success(action === 'ban' ? 'Beneficiário banido' : action === 'suspend' ? 'Beneficiário suspenso' : 'Beneficiário reintegrado')
      await refresh(true)
      setHistoryByBeneficiary((current) => {
        const next = { ...current }
        delete next[item.beneficiary_id!]
        return next
      })
    } catch (error) {
      toast.error('A alteração de estado falhou', {
        description: error instanceof Error ? error.message : 'Verifique a permissão e o motivo registado.',
      })
    } finally {
      setBusyId(null)
    }
  }

  const toggleHistory = async (beneficiaryId: string) => {
    if (historyOpen === beneficiaryId) {
      setHistoryOpen(null)
      return
    }
    setHistoryOpen(beneficiaryId)
    try {
      const events = await fetchP2PBeneficiaryControlHistory(beneficiaryId)
      setHistoryByBeneficiary((current) => ({ ...current, [beneficiaryId]: events }))
    } catch (error) {
      toast.error('Não foi possível carregar o histórico', {
        description: error instanceof Error ? error.message : 'A consulta administrativa falhou.',
      })
    }
  }

  if (loading) return <div className="p-6 text-sm text-muted-foreground">A carregar administração financeira…</div>

  const pendingApplications = records.filter(
    (item): item is AdminP2PBeneficiaryRecord & { application_id: string } =>
      Boolean(item.application_id) && ['pending', 'under_review'].includes(item.application_status),
  )
  const beneficiaryRecords = records.filter((item) => item.beneficiary_id)

  return (
    <main className="mx-auto w-full max-w-6xl space-y-6 p-4 md:p-6">
      <header className="flex flex-wrap items-start justify-between gap-4 border-b pb-5">
        <div>
          <p className="text-xs font-medium uppercase tracking-[0.14em] text-muted-foreground">AgriLink · Acesso financeiro restrito</p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight">Administração financeira</h1>
          <p className="mt-2 max-w-3xl text-sm text-muted-foreground">
            Gere os destinos autorizados, reconciliações de pagamentos e o ciclo de aprovação e controlo dos beneficiários P2P. Cada suspensão, banimento e reintegração exige motivo e fica registado no histórico.
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" onClick={() => navigate('/admindashboard')}><ArrowLeft className="mr-2 h-4 w-4" />Administração</Button>
          <Button variant="outline" onClick={() => void refresh(true)} disabled={refreshing}>
            <RefreshCw className={`mr-2 h-4 w-4 ${refreshing ? 'animate-spin' : ''}`} />Actualizar
          </Button>
        </div>
      </header>

      <section className="grid gap-3 md:grid-cols-3">
        <Button variant="outline" className="h-auto justify-start whitespace-normal p-4 text-left" onClick={() => navigate('/admindashboard/contas-agrilink')}>
          <Landmark className="mr-3 h-5 w-5 shrink-0" />
          <span><strong className="block">Destinos AgriLink</strong><span className="text-xs text-muted-foreground">Configurar e aprovar contas autorizadas</span></span>
        </Button>
        <Button variant="outline" className="h-auto justify-start whitespace-normal p-4 text-left" onClick={() => navigate('/admindashboard/pagamentos')}>
          <CheckCircle2 className="mr-3 h-5 w-5 shrink-0" />
          <span><strong className="block">Pagamentos e reconciliação</strong><span className="text-xs text-muted-foreground">Validar créditos bancários e comprovativos</span></span>
        </Button>
        <Button variant="outline" className="h-auto justify-start whitespace-normal p-4 text-left" onClick={() => navigate('/pagamentos/p2p')}>
          <ShieldCheck className="mr-3 h-5 w-5 shrink-0" />
          <span><strong className="block">Operações P2P</strong><span className="text-xs text-muted-foreground">Revisão operacional e disputas</span></span>
        </Button>
      </section>

      {!manualBankEnabled && (
        <div role="status" className="rounded-md border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950">
          O serviço P2P está desactivado ou ainda não foi disponibilizado no backend. A gestão e o arquivo auditado de contas continuam disponíveis. Aprovações e verificações de novas contas permanecem bloqueadas enquanto o gate estiver desactivado.
        </div>
      )}
      {errorMessage && <div role="alert" className="rounded-md border border-destructive/40 p-4 text-sm text-destructive">{errorMessage}</div>}

      <Card>
        <CardHeader><CardTitle className="flex items-center gap-2 text-base"><Archive className="h-4 w-4" />Contas bancárias P2P registadas</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          <p className="text-sm text-muted-foreground">A remoção arquiva e desactiva a conta no backend, preservando os dados de verificação e todas as referências históricas. Contas associadas a operações não terminais ficam protegidas.</p>
          {allAccounts.length === 0 ? <p className="text-sm text-muted-foreground">Não existem contas P2P registadas.</p> : allAccounts.map((account) => (
            <article key={account.account_id} className="flex flex-col gap-3 rounded-lg border p-4 md:flex-row md:items-center md:justify-between">
              <div className="min-w-0 text-sm">
                <p className="font-medium">{account.legal_name} · {account.channel}</p>
                <p>{account.account_holder} · <span className="break-all font-mono">{account.account_identifier}</span></p>
                <p className="text-xs text-muted-foreground">{account.currency} · {account.max_amount ? account.max_amount.toLocaleString('pt-AO') : 'Sem limite individual'} · {account.verified_at ? 'Verificada' : 'Não verificada'}</p>
                {account.archived_at && <p className="mt-1 text-xs text-muted-foreground">Arquivada em {new Date(account.archived_at).toLocaleString('pt-AO')}</p>}
                {account.archive_reason && <p className="mt-1 text-xs text-muted-foreground">Motivo: {account.archive_reason}</p>}
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <Badge variant={account.archived_at ? 'secondary' : account.active ? 'default' : 'outline'}>{account.archived_at ? 'Removida' : account.active ? 'Activa' : 'Inactiva'}</Badge>
                {!account.archived_at && <Button size="sm" variant="destructive" onClick={() => void archiveAccount(account)} disabled={busyId === account.account_id}><Archive className="mr-2 h-4 w-4" />{busyId === account.account_id ? 'A remover…' : 'Remover conta'}</Button>}
              </div>
            </article>
          ))}
        </CardContent>
      </Card>

      {manualBankEnabled && (
      <>
      <Card>
        <CardHeader><CardTitle className="flex items-center gap-2 text-base"><Clock3 className="h-4 w-4" />Candidaturas de beneficiários</CardTitle></CardHeader>
        <CardContent className="space-y-4">
          {pendingApplications.length === 0 ? <p className="text-sm text-muted-foreground">Não existem candidaturas pendentes ou em análise.</p> : pendingApplications.map((item) => {
            const draft = reviewDraft(item.application_id)
            const awaitingConsent = item.notes?.startsWith('Convite iniciado pela administração; aguarda confirmação do utilizador.') ?? false
            return (
              <article key={item.application_id} className="space-y-3 rounded-lg border p-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <h2 className="font-medium">{item.legal_name}</h2>
                    <p className="text-sm text-muted-foreground">{item.phone ?? 'Sem telefone'} · {item.requested_channels.join(', ')}</p>
                    <p className="mt-1 text-xs text-muted-foreground">Candidatura {item.application_id.slice(0, 8)} · utilizador {item.user_id.slice(0, 8)} · {new Date(item.application_created_at).toLocaleString('pt-AO')}</p>
                  </div>
                  <Badge variant="outline">{statusLabels[item.application_status] ?? item.application_status}</Badge>
                </div>
                {item.notes && <p className="text-sm">{item.notes}</p>}
                {awaitingConsent && <p className="rounded-md border border-blue-200 bg-blue-50 p-3 text-xs text-blue-950">A candidatura foi iniciada pela administração e ainda não foi aceite pelo utilizador. A aprovação fica bloqueada até à confirmação dos dados na área P2P.</p>}
                <p className="text-xs text-muted-foreground">A aprovação exige verificação documental independente já concluída. Nesta interface registe apenas a referência interna do processo; não carregue BI, selfies ou imagens de documentos.</p>
                <div className="grid gap-2 md:grid-cols-[220px_1fr]">
                  <select
                    className="h-10 rounded-md border bg-background px-3 text-sm"
                    value={draft.verificationLevel}
                    onChange={(event) => setReviews((current) => ({ ...current, [item.application_id]: { ...draft, verificationLevel: event.target.value as ReviewDraft['verificationLevel'] } }))}
                  >
                    <option value="1">Nível 1</option><option value="2">Nível 2</option><option value="3">Nível 3</option>
                  </select>
                  <Input
                    value={draft.evidenceReference}
                    onChange={(event) => setReviews((current) => ({ ...current, [item.application_id]: { ...draft, evidenceReference: event.target.value } }))}
                    placeholder="Referência da verificação KYC independente"
                    maxLength={255}
                  />
                </div>
                <Input
                  value={draft.reason}
                  onChange={(event) => setReviews((current) => ({ ...current, [item.application_id]: { ...draft, reason: event.target.value } }))}
                  placeholder="Motivo obrigatório para rejeição"
                  maxLength={500}
                />
                <div className="flex flex-wrap gap-2">
                  <Button onClick={() => void approveOrReject(item, 'approved')} disabled={!manualBankEnabled || awaitingConsent || !draft.evidenceReference.trim() || busyId === item.application_id}>
                    Aprovar após verificação
                  </Button>
                  <Button variant="outline" onClick={() => void approveOrReject(item, 'rejected')} disabled={draft.reason.trim().length < 4 || busyId === item.application_id}>
                    Rejeitar candidatura
                  </Button>
                </div>
              </article>
            )
          })}
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle className="flex items-center gap-2 text-base"><ShieldAlert className="h-4 w-4" />Contas bancárias P2P pendentes de validação</CardTitle></CardHeader>
        <CardContent className="space-y-4">
          {pendingAccounts.length === 0 ? <p className="text-sm text-muted-foreground">Não há contas pendentes de verificação independente.</p> : pendingAccounts.map((account) => {
            const review = accountReviews[account.account_id] ?? { evidenceReference: '', note: '' }
            return (
              <article key={account.account_id} className="space-y-3 rounded-lg border p-4">
                <div className="text-sm">
                  <p className="font-medium">{account.legal_name}</p>
                  <p>Titular declarado: {account.account_holder}</p>
                  <p className="break-all font-mono">{account.account_identifier}</p>
                  <p className="text-muted-foreground">Limite: {account.max_amount ? `${account.max_amount.toLocaleString('pt-AO')} ${account.currency}` : 'Conforme limite AgriLink'}</p>
                </div>
                <p className="text-xs text-muted-foreground">Confirme titularidade com evidência independente. Não active uma conta com base apenas na declaração do candidato.</p>
                <Input value={review.evidenceReference} onChange={(event) => setAccountReviews((current) => ({ ...current, [account.account_id]: { ...review, evidenceReference: event.target.value } }))} placeholder="Referência da evidência independente" maxLength={255} />
                <Input value={review.note} onChange={(event) => setAccountReviews((current) => ({ ...current, [account.account_id]: { ...review, note: event.target.value } }))} placeholder="Nota de revisão opcional" maxLength={500} />
                <Button onClick={() => void verifyAccount(account)} disabled={!manualBankEnabled || !review.evidenceReference.trim() || busyId === account.account_id}>Verificar destino</Button>
              </article>
            )
          })}
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle className="flex items-center gap-2 text-base"><Ban className="h-4 w-4" />Estado e histórico dos beneficiários</CardTitle></CardHeader>
        <CardContent className="space-y-4">
          {beneficiaryRecords.length === 0 ? <p className="text-sm text-muted-foreground">Ainda não existem beneficiários aprovados.</p> : beneficiaryRecords.map((item) => {
            const beneficiaryId = item.beneficiary_id!
            const draft = controls[beneficiaryId] ?? { reason: '' }
            const status = item.beneficiary_status
            return (
              <article key={beneficiaryId} className="space-y-3 rounded-lg border p-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <h2 className="font-medium">{item.legal_name}</h2>
                    <p className="text-xs text-muted-foreground">{item.phone ?? 'Sem telefone'} · utilizador {item.user_id.slice(0, 8)} · nível {item.verification_level ?? '—'} · {item.active_bank_accounts} destino(s) verificado(s)</p>
                    {item.control_reason && <p className="mt-1 text-sm text-muted-foreground">Motivo registado: {item.control_reason}</p>}
                  </div>
                  <Badge variant={status === 'active' ? 'default' : 'destructive'}>{statusLabels[status] ?? status}</Badge>
                </div>
                <Input value={draft.reason} onChange={(event) => setControls((current) => ({ ...current, [beneficiaryId]: { reason: event.target.value } }))} placeholder="Motivo obrigatório da acção administrativa" maxLength={500} />
                <div className="flex flex-wrap gap-2">
                  {status === 'active' && <Button variant="outline" onClick={() => void updateControl(item, 'suspend')} disabled={draft.reason.trim().length < 4 || busyId === beneficiaryId}>Suspender</Button>}
                  {status !== 'banned' && <Button variant="destructive" onClick={() => void updateControl(item, 'ban')} disabled={draft.reason.trim().length < 4 || busyId === beneficiaryId}>Banir</Button>}
                  {status !== 'active' && <Button onClick={() => void updateControl(item, 'reinstate')} disabled={draft.reason.trim().length < 4 || busyId === beneficiaryId}>Reintegrar</Button>}
                  <Button variant="ghost" onClick={() => void toggleHistory(beneficiaryId)}>{historyOpen === beneficiaryId ? 'Ocultar histórico' : 'Ver histórico'}</Button>
                </div>
                {historyOpen === beneficiaryId && (
                  <div className="space-y-2 border-t pt-3">
                    {(historyByBeneficiary[beneficiaryId] ?? []).length === 0
                      ? <p className="text-sm text-muted-foreground">Sem acções de controlo registadas.</p>
                      : historyByBeneficiary[beneficiaryId].map((event) => (
                        <div key={event.id} className="text-sm">
                          <span className="font-medium">{statusLabels[event.action] ?? event.action}</span>
                          <span className="text-muted-foreground"> · {new Date(event.created_at).toLocaleString('pt-AO')} · admin {event.actor_id.slice(0, 8)} · {event.reason}</span>
                        </div>
                      ))}
                  </div>
                )}
              </article>
            )
          })}
        </CardContent>
      </Card>
      </>
      )}
    </main>
  )
}
