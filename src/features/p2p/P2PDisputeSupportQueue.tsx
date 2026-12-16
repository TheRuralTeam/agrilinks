import { useCallback, useEffect, useMemo, useState } from 'react'
import { ExternalLink, FileText, RefreshCw, ShieldCheck, UserCheck, Landmark } from 'lucide-react'
import { Badge } from '../../components/ui/badge'
import { Button } from '../../components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '../../components/ui/card'
import { Label } from '../../components/ui/label'
import { Input } from '../../components/ui/input'
import { Textarea } from '../../components/ui/textarea'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '../../components/ui/dialog'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../components/ui/select'
import { toast } from '../../hooks/use-toast'
import { useAuth } from '../../contexts/AuthContext'
import {
  assignP2PDisputeSupport,
  createP2PDisputeEvidenceLink,
  fetchP2PDisputeEvidence,
  type P2PDisputeEvidence,
  type P2PSupportCase,
  fetchP2PSupportCaseQueue,
  fetchP2PSupportAgents,
  reconcileDisputedP2POrder,
  resolveP2PDispute,
} from './p2pService'

interface AgentRow { agent_id: string; full_name: string }

export default function P2PDisputeSupportQueue() {
  const { user, isAdmin, isSupportAgent, isRootAdmin, hasPermission } = useAuth()
  const canManage = isRootAdmin || hasPermission('manage_support')
  const canReconcile = isRootAdmin || hasPermission('manage_payments')
  const canResolve = isRootAdmin || isAdmin
  const canAccessQueue = canManage || canReconcile || canResolve || isSupportAgent
  const [cases, setCases] = useState<P2PSupportCase[]>([])
  const [agents, setAgents] = useState<AgentRow[]>([])
  const [selectedAgents, setSelectedAgents] = useState<Record<string, string>>({})
  const [evidence, setEvidence] = useState<Record<string, P2PDisputeEvidence[]>>({})
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState<string | null>(null)
  const [opening, setOpening] = useState<string | null>(null)
  const [preview, setPreview] = useState<{ url: string; mimeType: string; name: string } | null>(null)
  const [financeForms, setFinanceForms] = useState<Record<string, { reference: string; amount: string; creditedAt: string; evidence: string; note: string }>>({})
  const [resolutionForms, setResolutionForms] = useState<Record<string, { note: string; refundReference: string }>>({})

  const load = useCallback(async () => {
    if (!canAccessQueue) { setLoading(false); return }
    setLoading(true)
    try {
      const [nextCases, nextAgents] = await Promise.all([
        fetchP2PSupportCaseQueue(),
        canManage ? fetchP2PSupportAgents() : Promise.resolve([] as AgentRow[]),
      ])
      setCases(nextCases)
      setAgents(nextAgents)
      setSelectedAgents((current) => {
        const next = { ...current }
        for (const item of nextCases) {
          if (!next[item.dispute_id]) next[item.dispute_id] = item.assigned_to ?? nextAgents[0]?.agent_id ?? ''
        }
        return next
      })
      const evidenceEntries = await Promise.all(nextCases.map(async (item) => {
        try { return [item.dispute_id, await fetchP2PDisputeEvidence(item.dispute_id)] as const }
        catch { return [item.dispute_id, []] as const }
      }))
      setEvidence(Object.fromEntries(evidenceEntries))
    } catch (error: any) {
      toast({ title: 'Fila de disputas P2P', description: error?.message ?? 'Não foi possível carregar os casos.', variant: 'destructive' })
    } finally {
      setLoading(false)
    }
  }, [canAccessQueue, canManage])

  useEffect(() => { void load() }, [load])

  const money = useMemo(() => (amount: number, currency: string) =>
    new Intl.NumberFormat('pt-AO', { style: 'currency', currency, maximumFractionDigits: 2 }).format(amount), [])

  const assign = async (item: P2PSupportCase, target: string | null) => {
    if (!target && !canManage) return
    if (target === '' || (canManage && !target && !item.assigned_to)) return
    setBusy(item.dispute_id)
    try {
      await assignP2PDisputeSupport({
        disputeId: item.dispute_id,
        agentId: target,
        note: target ? (item.assigned_to === target ? 'Atribuição confirmada pela fila de suporte.' : 'Caso atribuído pela fila de suporte.') : 'Atribuição removida por administrador autorizado.',
      })
      toast({ title: target ? 'Caso atribuído' : 'Atribuição removida', description: 'A alteração foi registada no histórico da operação.' })
      await load()
    } catch (error: any) {
      toast({ title: 'Não foi possível atribuir o caso', description: error?.message ?? 'Verifique a autorização e tente novamente.', variant: 'destructive' })
    } finally {
      setBusy(null)
    }
  }

  const reconcile = async (item: P2PSupportCase) => {
    const form = financeForms[item.dispute_id]
    const amount = Number(form?.amount)
    const creditedAt = form?.creditedAt ? new Date(form.creditedAt) : null
    if (!form?.reference.trim() || !form.evidence.trim() || !Number.isFinite(amount) || amount <= 0 || !creditedAt || !Number.isFinite(creditedAt.getTime())) {
      toast({ title: 'Dados de reconciliação incompletos', description: 'Indique a referência bancária, o montante exacto, a data/hora do crédito e a referência da evidência.', variant: 'destructive' })
      return
    }
    setBusy(item.dispute_id)
    try {
      await reconcileDisputedP2POrder({
        orderId: item.p2p_order_id,
        bankCreditReference: form.reference,
        creditedAmount: amount,
        creditedAt: creditedAt.toISOString(),
        evidenceReference: form.evidence,
        reviewerNote: form.note,
      })
      toast({ title: 'Crédito bancário reconciliado', description: 'A operação continua em disputa até à decisão administrativa final. Nenhum valor foi libertado para o fornecedor ou motorista.' })
      await load()
    } catch (error: any) {
      toast({ title: 'Reconciliação recusada', description: error?.message ?? 'Não foi possível confirmar o crédito bancário.', variant: 'destructive' })
    } finally {
      setBusy(null)
    }
  }

  const resolveCase = async (item: P2PSupportCase, resolution: 'buyer' | 'beneficiary') => {
    const form = resolutionForms[item.dispute_id]
    if (!form?.note.trim() || (resolution === 'buyer' && !form.refundReference.trim())) {
      toast({ title: 'Decisão incompleta', description: 'Indique a fundamentação e, no caso de reembolso, a referência do reembolso.', variant: 'destructive' })
      return
    }
    if (resolution === 'beneficiary' && !item.bank_reconciled_at) {
      toast({ title: 'Reconciliação obrigatória', description: 'A decisão a favor do beneficiário exige crédito bancário confirmado independentemente.', variant: 'destructive' })
      return
    }
    setBusy(item.dispute_id)
    try {
      await resolveP2PDispute({
        disputeId: item.dispute_id,
        resolution,
        resolutionNote: form.note,
        ...(resolution === 'buyer' ? { refundReference: form.refundReference } : {}),
      })
      toast({ title: 'Disputa resolvida', description: resolution === 'buyer' ? 'A operação foi resolvida a favor do comprador.' : 'A operação foi resolvida após reconciliação bancária independente.' })
      await load()
    } catch (error: any) {
      toast({ title: 'Não foi possível resolver a disputa', description: error?.message ?? 'A decisão não foi aceite pelo backend.', variant: 'destructive' })
    } finally {
      setBusy(null)
    }
  }

  const openEvidence = async (item: P2PDisputeEvidence) => {
    setOpening(item.id)
    try {
      const url = await createP2PDisputeEvidenceLink(item.object_path)
      setPreview({ url, mimeType: item.mime_type, name: item.object_path.split('/').pop() ?? 'Documento de evidência' })
    } catch (error: any) {
      toast({ title: 'Documento indisponível', description: error?.message ?? 'Não foi possível abrir a evidência.', variant: 'destructive' })
    } finally {
      setOpening(null)
    }
  }

  if (!canAccessQueue) return null

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-3 space-y-0">
        <div>
          <CardTitle className="flex items-center gap-2 text-base"><ShieldCheck className="h-4 w-4" /> Fila de disputas e suporte P2P</CardTitle>
          <p className="mt-1 text-sm text-muted-foreground">Casos pendentes e em revisão, com evidências privadas e atribuição auditável.</p>
        </div>
        <Button type="button" variant="outline" size="sm" onClick={() => void load()} disabled={loading}>
          <RefreshCw className={`mr-2 h-4 w-4 ${loading ? 'animate-spin' : ''}`} /> Actualizar
        </Button>
      </CardHeader>
      <CardContent className="space-y-3">
        {loading ? <p className="text-sm text-muted-foreground">A carregar casos…</p>
          : cases.length === 0 ? <p className="rounded-lg bg-muted p-4 text-sm text-muted-foreground">Não existem disputas pendentes ou em revisão atribuídas a si ou disponíveis para assumir.</p>
          : cases.map((item) => (
            <article key={item.dispute_id} className="space-y-3 rounded-xl border p-3 sm:p-4">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0">
                  <p className="font-semibold">{money(Number(item.amount), item.currency)}</p>
                  <p className="break-all text-xs text-muted-foreground">Disputa #{item.dispute_id.slice(0, 8)} · Operação #{item.p2p_order_id.slice(0, 8)}</p>
                  <p className="mt-2 text-sm">{item.reason}</p>
                  <p className="mt-1 text-xs text-muted-foreground">Aberta em {new Date(item.created_at).toLocaleString('pt-AO')} · Canal: {item.payment_channel}</p>
                </div>
                <Badge variant="outline">{item.dispute_status === 'under_review' ? 'Em revisão' : 'Aberta'}</Badge>
              </div>
              <div className="grid gap-2 rounded-lg bg-muted/40 p-3 text-xs sm:grid-cols-2">
                <p className="break-all"><b>Comprador:</b> {item.buyer_id}</p>
                <p className="break-all"><b>Beneficiário:</b> {item.beneficiary_id ?? 'Não atribuído'}</p>
                <p><b>Estado da operação:</b> {item.order_status}</p>
                <p><b>Responsável:</b> {item.assigned_to ? (agents.find((agent) => agent.agent_id === item.assigned_to)?.full_name ?? item.assigned_to) : 'Por atribuir'}</p>
              </div>
              <div className="space-y-2">
                <p className="text-xs font-semibold text-muted-foreground">Evidências do processo</p>
                {(evidence[item.dispute_id] ?? []).length === 0
                  ? <p className="text-xs text-muted-foreground">Ainda não existem documentos anexados.</p>
                  : (evidence[item.dispute_id] ?? []).map((file) => (
                    <div key={file.id} className="flex min-w-0 items-center justify-between gap-2 rounded-lg border p-2">
                      <div className="flex min-w-0 items-center gap-2">
                        <FileText className="h-4 w-4 shrink-0 text-muted-foreground" />
                        <div className="min-w-0">
                          <p className="truncate text-xs font-medium">{file.evidence_type === 'buyer_reaffirmation' ? 'Reafirmação do comprador' : 'Extracto do beneficiário'}</p>
                          <p className="text-[11px] text-muted-foreground">{new Date(file.created_at).toLocaleString('pt-AO')} · {(Number(file.file_size_bytes) / 1024 / 1024).toFixed(2)} MB</p>
                          {file.note && <p className="break-words text-xs text-muted-foreground">{file.note}</p>}
                        </div>
                      </div>
                      <Button type="button" variant="outline" size="sm" className="shrink-0" onClick={() => void openEvidence(file)} disabled={opening === file.id}>
                        <ExternalLink className="mr-1 h-3.5 w-3.5" /> {opening === file.id ? 'A abrir…' : 'Abrir'}
                      </Button>
                    </div>
                  ))}
              </div>
              <div className="border-t pt-3">
                {canManage ? (
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
                    <div className="min-w-0 flex-1 space-y-1">
                      <Label>Agente responsável</Label>
                      <Select value={selectedAgents[item.dispute_id] ?? item.assigned_to ?? ''} onValueChange={(value) => setSelectedAgents((current) => ({ ...current, [item.dispute_id]: value }))}>
                        <SelectTrigger><SelectValue placeholder="Seleccionar agente" /></SelectTrigger>
                        <SelectContent>
                          {agents.map((agent) => <SelectItem key={agent.agent_id} value={agent.agent_id}>{agent.full_name}</SelectItem>)}
                        </SelectContent>
                      </Select>
                    </div>
                    <Button type="button" onClick={() => void assign(item, selectedAgents[item.dispute_id] ?? item.assigned_to)} disabled={busy === item.dispute_id || !(selectedAgents[item.dispute_id] ?? item.assigned_to)}>
                      <UserCheck className="mr-2 h-4 w-4" /> Atribuir
                    </Button>
                    {item.assigned_to && <Button type="button" variant="outline" onClick={() => void assign(item, null)} disabled={busy === item.dispute_id}>Remover atribuição</Button>}
                  </div>
                ) : item.assigned_to === user?.id ? (
                  <p className="flex items-center gap-2 text-sm text-emerald-700"><ShieldCheck className="h-4 w-4" /> Este caso está atribuído a si.</p>
                ) : (
                  <Button type="button" onClick={() => void assign(item, user?.id ?? null)} disabled={busy === item.dispute_id || !user?.id}>
                    <UserCheck className="mr-2 h-4 w-4" /> Assumir este caso
                  </Button>
                )}
              {item.bank_reconciled_at ? (
                <div className="rounded-lg border border-emerald-300 bg-emerald-50/60 p-3 text-sm">
                  <p className="flex items-center gap-2 font-semibold text-emerald-900"><Landmark className="h-4 w-4" /> Crédito bancário reconciliado</p>
                  <p className="mt-1 text-xs text-emerald-900">Referência: {item.bank_credit_reference} · Montante: {money(Number(item.bank_credited_amount), item.currency)} · {item.bank_credited_at ? new Date(item.bank_credited_at).toLocaleString('pt-AO') : 'Data não registada'}</p>
                  <p className="mt-1 text-xs text-emerald-900">A decisão da disputa continua separada da reconciliação e da liquidação logística.</p>
                </div>
              ) : canReconcile && item.order_status === 'disputed' ? (
                <div className="space-y-3 rounded-lg border border-amber-300 bg-amber-50/50 p-3">
                  <div><p className="flex items-center gap-2 text-sm font-semibold text-amber-950"><Landmark className="h-4 w-4" /> Reconciliação bancária independente</p><p className="mt-1 text-xs text-amber-900">Confirme o crédito directamente no canal bancário institucional. Não utilize o comprovativo do comprador ou a declaração do beneficiário como confirmação de crédito.</p></div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="space-y-1"><Label>Referência do crédito bancário</Label><Input value={financeForms[item.dispute_id]?.reference ?? ''} onChange={(e) => setFinanceForms((current) => ({ ...current, [item.dispute_id]: { reference: e.target.value, amount: current[item.dispute_id]?.amount ?? String(item.amount), creditedAt: current[item.dispute_id]?.creditedAt ?? '', evidence: current[item.dispute_id]?.evidence ?? '', note: current[item.dispute_id]?.note ?? '' } }))} maxLength={160} /></div>
                    <div className="space-y-1"><Label>Montante creditado (AOA)</Label><Input type="number" min="0.01" step="0.01" value={financeForms[item.dispute_id]?.amount ?? String(item.amount)} onChange={(e) => setFinanceForms((current) => ({ ...current, [item.dispute_id]: { reference: current[item.dispute_id]?.reference ?? '', amount: e.target.value, creditedAt: current[item.dispute_id]?.creditedAt ?? '', evidence: current[item.dispute_id]?.evidence ?? '', note: current[item.dispute_id]?.note ?? '' } }))} /></div>
                    <div className="space-y-1"><Label>Data/hora do crédito</Label><Input type="datetime-local" value={financeForms[item.dispute_id]?.creditedAt ?? ''} onChange={(e) => setFinanceForms((current) => ({ ...current, [item.dispute_id]: { reference: current[item.dispute_id]?.reference ?? '', amount: current[item.dispute_id]?.amount ?? String(item.amount), creditedAt: e.target.value, evidence: current[item.dispute_id]?.evidence ?? '', note: current[item.dispute_id]?.note ?? '' } }))} /></div>
                    <div className="space-y-1"><Label>Referência da evidência bancária</Label><Input value={financeForms[item.dispute_id]?.evidence ?? ''} onChange={(e) => setFinanceForms((current) => ({ ...current, [item.dispute_id]: { reference: current[item.dispute_id]?.reference ?? '', amount: current[item.dispute_id]?.amount ?? String(item.amount), creditedAt: current[item.dispute_id]?.creditedAt ?? '', evidence: e.target.value, note: current[item.dispute_id]?.note ?? '' } }))} maxLength={255} /></div>
                  </div>
                  <div className="space-y-1"><Label>Nota do revisor (opcional)</Label><Textarea rows={2} value={financeForms[item.dispute_id]?.note ?? ''} onChange={(e) => setFinanceForms((current) => ({ ...current, [item.dispute_id]: { reference: current[item.dispute_id]?.reference ?? '', amount: current[item.dispute_id]?.amount ?? String(item.amount), creditedAt: current[item.dispute_id]?.creditedAt ?? '', evidence: current[item.dispute_id]?.evidence ?? '', note: e.target.value.slice(0, 500) } }))} maxLength={500} /></div>
                  <Button type="button" onClick={() => void reconcile(item)} disabled={busy === item.dispute_id}>Confirmar reconciliação bancária</Button>
                </div>
              ) : null}
              {canResolve && item.order_status === 'disputed' && (
                <div className="space-y-3 rounded-lg border p-3">
                  <p className="text-sm font-semibold">Decisão administrativa da disputa</p>
                  <div className="space-y-1"><Label>Fundamentação da decisão</Label><Textarea rows={2} maxLength={2000} value={resolutionForms[item.dispute_id]?.note ?? ''} onChange={(e) => setResolutionForms((current) => ({ ...current, [item.dispute_id]: { note: e.target.value.slice(0, 2000), refundReference: current[item.dispute_id]?.refundReference ?? '' } }))} /></div>
                  <div className="space-y-1"><Label>Referência do reembolso (obrigatória se resolver a favor do comprador)</Label><Input value={resolutionForms[item.dispute_id]?.refundReference ?? ''} onChange={(e) => setResolutionForms((current) => ({ ...current, [item.dispute_id]: { note: current[item.dispute_id]?.note ?? '', refundReference: e.target.value.slice(0, 255) } }))} maxLength={255} /></div>
                  <div className="flex flex-wrap gap-2">
                    <Button type="button" onClick={() => void resolveCase(item, 'beneficiary')} disabled={busy === item.dispute_id || !item.bank_reconciled_at || !resolutionForms[item.dispute_id]?.note.trim()}>Resolver a favor do beneficiário</Button>
                    <Button type="button" variant="outline" onClick={() => void resolveCase(item, 'buyer')} disabled={busy === item.dispute_id || !resolutionForms[item.dispute_id]?.note.trim() || !resolutionForms[item.dispute_id]?.refundReference.trim()}>Resolver a favor do comprador</Button>
                  </div>
                  {!item.bank_reconciled_at && <p className="text-xs text-amber-700">A resolução a favor do beneficiário permanece bloqueada até à reconciliação independente.</p>}
                </div>
              )}
              </div>
            </article>
          ))}
        <Dialog open={Boolean(preview)} onOpenChange={(open) => { if (!open) setPreview(null) }}>
          <DialogContent className="max-h-[90vh] w-[calc(100vw-1.5rem)] max-w-5xl overflow-y-auto">
            <DialogHeader>
              <DialogTitle className="break-all">{preview?.name ?? 'Evidência da disputa'}</DialogTitle>
              <DialogDescription>Pré-visualização privada para o agente autorizado. O acesso temporário expira automaticamente.</DialogDescription>
            </DialogHeader>
            {preview?.mimeType.startsWith('image/') ? (
              <img src={preview.url} alt={preview.name} className="mx-auto max-h-[72vh] max-w-full rounded-lg object-contain" />
            ) : preview?.mimeType === 'application/pdf' ? (
              <iframe src={preview.url} title={preview.name} className="h-[72vh] w-full rounded-lg border" />
            ) : (
              <a href={preview?.url} target="_blank" rel="noreferrer" className="text-sm text-primary underline">Abrir documento</a>
            )}
          </DialogContent>
        </Dialog>
      </CardContent>
    </Card>
  )
}
