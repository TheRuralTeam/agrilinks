import { useCallback, useEffect, useState } from 'react'
import { ArrowLeft, CheckCircle2, RefreshCw, ShieldCheck, XCircle } from 'lucide-react'
import { Link } from 'react-router-dom'
import { toast } from 'sonner'
import { Badge } from '../components/ui/badge'
import { Button } from '../components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '../components/ui/card'
import { Textarea } from '../components/ui/textarea'
import Loader from '../components/ui/Loader'
import { supabase } from '../integrations/supabase/client'

type Approval = {
  approval_id: string
  task_id: string
  task_type: string
  action_type: string
  requested_by: string | null
  request_payload: Record<string, unknown>
  expires_at: string | null
  created_at: string
}

const taskLabels: Record<string, string> = {
  sourcing_intake: 'Pedido de sourcing',
  supplier_discovery: 'Pesquisa de fornecedores',
  quote_comparison: 'Comparação de propostas',
  missing_information_check: 'Verificação de informação',
  notification_draft: 'Rascunho de notificação',
  admin_review: 'Revisão administrativa',
}

const dateLabel = (value: string) => new Date(value).toLocaleString('pt-AO', { timeZone: 'Africa/Luanda' })

export default function AdminAgentApprovals() {
  const [items, setItems] = useState<Approval[]>([])
  const [reasons, setReasons] = useState<Record<string, string>>({})
  const [loading, setLoading] = useState(true)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true)
    setLoadError(null)
    try {
      const { data, error } = await (supabase as any).rpc('list_pending_agent_approvals', { p_limit: 100 })
      if (error) throw error
      setItems((data ?? []) as Approval[])
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Não foi possível carregar as aprovações.'
      setLoadError(message)
      if (!silent) toast.error('Falha ao carregar aprovações', { description: message })
    } finally {
      if (!silent) setLoading(false)
    }
  }, [])

  useEffect(() => { void load() }, [load])

  useEffect(() => {
    const channel = supabase.channel('admin-agent-approvals')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'agent_approvals' }, () => { void load(true) })
      .subscribe()
    return () => { void supabase.removeChannel(channel) }
  }, [load])

  const decide = async (item: Approval, decision: 'approved' | 'rejected') => {
    const reason = (reasons[item.approval_id] ?? '').trim()
    if (reason.length < 8) {
      toast.error('Indique um motivo com pelo menos 8 caracteres.')
      return
    }
    setBusyId(item.approval_id)
    try {
      const { error } = await (supabase as any).rpc('review_agent_approval', {
        p_approval_id: item.approval_id,
        p_decision: decision,
        p_reason: reason,
        p_decision_payload: {},
      })
      if (error) throw error
      toast.success(decision === 'approved' ? 'Decisão de aprovação registada.' : 'Proposta rejeitada.')
      await load(true)
    } catch (error) {
      const apiError = error && typeof error === 'object' ? error as { message?: string; code?: string } : null
      toast.error('Não foi possível registar a decisão', {
        description: [apiError?.message, apiError?.code ? `Código ${apiError.code}` : null].filter(Boolean).join(' · '),
      })
    } finally {
      setBusyId(null)
    }
  }

  return <main className="mx-auto grid w-full max-w-5xl gap-5 p-4 md:p-6">
    <header className="flex flex-wrap items-start justify-between gap-3">
      <div className="space-y-2">
        <Button asChild variant="ghost" size="sm"><Link to="/admindashboard"><ArrowLeft className="mr-2 h-4 w-4" />Painel administrativo</Link></Button>
        <div className="flex items-center gap-3">
          <div className="rounded-xl bg-primary/10 p-2.5 text-primary"><ShieldCheck className="h-5 w-5" /></div>
          <div>
            <h1 className="text-2xl font-semibold">Aprovações dos agentes</h1>
            <p className="text-sm text-muted-foreground">Reveja propostas da IA. Aprovar não executa automaticamente a acção.</p>
          </div>
        </div>
      </div>
      <Button variant="outline" onClick={() => void load()} disabled={loading}><RefreshCw className={`mr-2 h-4 w-4 ${loading ? 'animate-spin' : ''}`} />Actualizar</Button>
    </header>

    <div className="flex items-center gap-2 text-sm text-muted-foreground">
      <Badge variant="secondary">{items.length}</Badge>
      {items.length === 1 ? 'proposta pendente' : 'propostas pendentes'}
    </div>

    {loading ? <Loader label="A carregar aprovações" /> : loadError ? (
      <Card><CardContent className="p-5 text-sm text-destructive">{loadError}</CardContent></Card>
    ) : items.length === 0 ? (
      <Card><CardContent className="p-8 text-center text-sm text-muted-foreground">Não existem propostas pendentes.</CardContent></Card>
    ) : items.map((item) => (
      <Card key={item.approval_id}>
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <CardTitle className="text-base">{item.action_type.replaceAll('_', ' ')}</CardTitle>
              <p className="mt-1 text-xs text-muted-foreground">{taskLabels[item.task_type] ?? item.task_type} · {dateLabel(item.created_at)}</p>
            </div>
            <Badge variant="outline">Pendente</Badge>
          </div>
        </CardHeader>
        <CardContent className="grid gap-3">
          <div className="rounded-lg bg-muted/50 p-3">
            <p className="mb-1 text-xs font-medium text-muted-foreground">Dados da proposta</p>
            <pre className="max-h-40 overflow-auto whitespace-pre-wrap break-words text-xs">{JSON.stringify(item.request_payload, null, 2)}</pre>
          </div>
          <p className="text-xs text-muted-foreground">Tarefa: {item.task_id}{item.expires_at ? ` · Expira: ${dateLabel(item.expires_at)}` : ''}</p>
          <Textarea
            value={reasons[item.approval_id] ?? ''}
            onChange={(event) => setReasons((current) => ({ ...current, [item.approval_id]: event.target.value }))}
            placeholder="Motivo obrigatório da decisão (mínimo 8 caracteres)"
            rows={2}
          />
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="outline" disabled={busyId === item.approval_id} onClick={() => void decide(item, 'rejected')}>
              <XCircle className="mr-2 h-4 w-4" />Rejeitar
            </Button>
            <Button disabled={busyId === item.approval_id} onClick={() => void decide(item, 'approved')}>
              <CheckCircle2 className="mr-2 h-4 w-4" />Aprovar proposta
            </Button>
          </div>
        </CardContent>
      </Card>
    ))}
  </main>
}
