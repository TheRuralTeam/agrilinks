import { useCallback, useEffect, useMemo, useState } from 'react'
import { AlertCircle, ExternalLink, FileText, RefreshCw, ShieldCheck, UserCheck } from 'lucide-react'
import { Badge } from '../../components/ui/badge'
import { Button } from '../../components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '../../components/ui/card'
import { Label } from '../../components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../components/ui/select'
import { toast } from '../../hooks/use-toast'
import { useAuth } from '../../contexts/AuthContext'
import {
  assignP2PDisputeSupport,
  createP2PDisputeEvidenceLink,
  fetchP2PDisputeEvidence,
  type P2PDisputeEvidence,
} from './p2pService'
import { supabase } from '../../integrations/supabase/client'

interface CaseRow {
  dispute_id: string
  p2p_order_id: string
  dispute_status: string
  reason: string
  opened_by: string
  assigned_to: string | null
  assigned_at: string | null
  assignment_note: string | null
  created_at: string
  updated_at: string
  amount: number
  currency: string
  payment_channel: string
  order_status: string
  buyer_id: string
  beneficiary_id: string | null
}

interface AgentRow { agent_id: string; full_name: string }

export default function P2PDisputeSupportQueue() {
  const { user, isSupportAgent, isRootAdmin, hasPermission } = useAuth()
  const canManage = isRootAdmin || hasPermission('manage_support')
  const [cases, setCases] = useState<CaseRow[]>([])
  const [agents, setAgents] = useState<AgentRow[]>([])
  const [selectedAgents, setSelectedAgents] = useState<Record<string, string>>({})
  const [evidence, setEvidence] = useState<Record<string, P2PDisputeEvidence[]>>({})
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState<string | null>(null)
  const [opening, setOpening] = useState<string | null>(null)

  const load = useCallback(async () => {
    if (!isSupportAgent && !canManage) { setLoading(false); return }
    setLoading(true)
    try {
      const [queueResult, agentResult] = await Promise.all([
        supabase.rpc('get_p2p_support_case_queue'),
        canManage ? supabase.rpc('admin_list_p2p_support_agents') : Promise.resolve({ data: [], error: null } as any),
      ])
      if (queueResult.error) throw queueResult.error
      if (agentResult.error) throw agentResult.error
      const nextCases = (queueResult.data ?? []) as CaseRow[]
      const nextAgents = (agentResult.data ?? []) as AgentRow[]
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
  }, [isSupportAgent, canManage])

  useEffect(() => { void load() }, [load])

  const money = useMemo(() => (amount: number, currency: string) =>
    new Intl.NumberFormat('pt-AO', { style: 'currency', currency, maximumFractionDigits: 2 }).format(amount), [])

  const assign = async (item: CaseRow, target: string | null) => {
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

  const openEvidence = async (item: P2PDisputeEvidence) => {
    setOpening(item.id)
    try {
      const url = await createP2PDisputeEvidenceLink(item.object_path)
      window.open(url, '_blank', 'noopener,noreferrer')
    } catch (error: any) {
      toast({ title: 'Documento indisponível', description: error?.message ?? 'Não foi possível abrir a evidência.', variant: 'destructive' })
    } finally {
      setOpening(null)
    }
  }

  if (!isSupportAgent && !canManage) return null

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
              </div>
            </article>
          ))}
      </CardContent>
    </Card>
  )
}
