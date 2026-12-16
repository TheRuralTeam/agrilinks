import { useCallback, useEffect, useMemo, useState } from 'react'
import { ArrowLeft, CheckCircle2, ExternalLink, RefreshCw, ShieldAlert, XCircle } from 'lucide-react'
import { Link } from 'react-router-dom'
import { toast } from 'sonner'
import { Badge } from '../components/ui/badge'
import { Button } from '../components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '../components/ui/card'
import { Textarea } from '../components/ui/textarea'
import { supabase } from '../integrations/supabase/client'

type LicenseRow = {
  driver_id: string; license_number: string; license_categories: string[]; issued_at: string
  expires_at: string; issuing_authority: string; verification_status: string
  front_document_path: string | null; back_document_path: string | null; review_notes: string | null
  submitted_at: string | null; reviewed_at: string | null; created_at: string
}
type ReviewRow = {
  id: string; driver_id: string; actor_id: string; previous_status: string | null; new_status: string
  notes: string | null; license_number_snapshot: string; license_categories_snapshot: string[]
  expires_at_snapshot: string; created_at: string
}
type Driver = { id: string; full_name: string | null; email: string | null; phone: string | null }
const statusLabel: Record<string, string> = { pending_review: 'Pendente de revisão', approved: 'Aprovada', rejected: 'Rejeitada' }
const dateLabel = (value: string | null | undefined) => value ? new Date(value).toLocaleDateString('pt-AO') : 'Não indicado'
const isDateExpired = (value: string) => value < new Date().toISOString().slice(0, 10)

export default function AdminDriverLicenses() {
  const [licenses, setLicenses] = useState<LicenseRow[]>([])
  const [drivers, setDrivers] = useState<Record<string, Driver>>({})
  const [history, setHistory] = useState<Record<string, ReviewRow[]>>({})
  const [signedUrls, setSignedUrls] = useState<Record<string, string>>({})
  const [notes, setNotes] = useState<Record<string, string>>({})
  const [filter, setFilter] = useState('pending_review')
  const [loading, setLoading] = useState(true)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true); setLoadError(null)
    try {
      const { data, error } = await supabase.from('driver_licenses')
        .select('driver_id,license_number,license_categories,issued_at,expires_at,issuing_authority,verification_status,front_document_path,back_document_path,review_notes,submitted_at,reviewed_at,created_at')
        .order('submitted_at', { ascending: false, nullsFirst: false })
      if (error) throw error
      const rows = (data ?? []) as LicenseRow[]
      setLicenses(rows)
      const ids = rows.map((row) => row.driver_id)
      if (ids.length) {
        const [peopleResult, historyResult] = await Promise.all([
          supabase.from('users').select('id,full_name,email,phone').in('id', ids),
          supabase.from('driver_license_reviews').select('*').in('driver_id', ids).order('created_at', { ascending: false }),
        ])
        if (peopleResult.error) throw peopleResult.error
        if (historyResult.error) throw historyResult.error
        setDrivers(Object.fromEntries(((peopleResult.data ?? []) as Driver[]).map((driver) => [driver.id, driver])))
        const grouped: Record<string, ReviewRow[]> = {}
        ;((historyResult.data ?? []) as ReviewRow[]).forEach((entry) => { (grouped[entry.driver_id] ??= []).push(entry) })
        setHistory(grouped)
      } else { setDrivers({}); setHistory({}) }
      const paths = [...new Set(rows.flatMap((row) => [row.front_document_path, row.back_document_path]).filter((path): path is string => Boolean(path)))]
      const urls = await Promise.all(paths.map(async (path) => {
        const { data: signed, error: signedError } = await supabase.storage.from('driver-vehicle-documents').createSignedUrl(path, 600)
        return [path, signedError ? '' : signed?.signedUrl ?? ''] as const
      }))
      setSignedUrls(Object.fromEntries(urls))
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Não foi possível carregar a documentação.'
      setLoadError(message); toast.error('Falha ao carregar cartas de condução', { description: message })
    } finally { setLoading(false) }
  }, [])
  useEffect(() => { void load() }, [load])

  const counts = useMemo(() => ({
    pending_review: licenses.filter((row) => row.verification_status === 'pending_review').length,
    approved: licenses.filter((row) => row.verification_status === 'approved').length,
    rejected: licenses.filter((row) => row.verification_status === 'rejected').length,
    all: licenses.length,
  }), [licenses])
  const shown = licenses.filter((row) => filter === 'all' || row.verification_status === filter)

  const review = async (row: LicenseRow, status: 'approved' | 'rejected' | 'pending_review') => {
    const reason = (notes[row.driver_id] ?? row.review_notes ?? '').trim()
    if (status === 'rejected' && reason.length < 5) { toast.error('Indique um motivo de rejeição com pelo menos 5 caracteres.'); return }
    if (status === 'approved' && (!row.front_document_path || !row.back_document_path || isDateExpired(row.expires_at))) {
      toast.error('A aprovação exige frente, verso e carta dentro da validade.'); return
    }
    setBusyId(row.driver_id)
    try {
      const { error } = await supabase.rpc('admin_review_driver_license', { p_driver_id: row.driver_id, p_status: status, p_notes: reason || undefined })
      if (error) throw error
      toast.success(status === 'approved' ? 'Carta de condução aprovada.' : status === 'rejected' ? 'Carta de condução rejeitada.' : 'Revisão reaberta.')
      await load()
    } catch (error) {
      toast.error('Não foi possível actualizar a carta', { description: error instanceof Error ? error.message : 'A revisão não foi concluída.' })
    } finally { setBusyId(null) }
  }

  return <main className="mx-auto grid w-full max-w-6xl gap-5 p-4 md:p-6">
    <header className="flex flex-wrap items-start justify-between gap-3">
      <div className="space-y-1">
        <Button asChild variant="ghost" size="sm"><Link to="/admindashboard/motoristas/veiculos"><ArrowLeft className="mr-2 h-4 w-4" />Voltar aos veículos</Link></Button>
        <h1 className="text-2xl font-semibold">Verificação de cartas de condução</h1>
        <p className="text-sm text-muted-foreground">Análise documental privada, decisão administrativa e histórico auditável.</p>
      </div>
      <Button variant="outline" onClick={() => void load()} disabled={loading}><RefreshCw className={`mr-2 h-4 w-4 ${loading ? 'animate-spin' : ''}`} />Actualizar</Button>
    </header>
    <div className="flex flex-wrap gap-2">{(['pending_review','approved','rejected','all'] as const).map((key) =>
      <Button key={key} size="sm" variant={filter === key ? 'default' : 'outline'} onClick={() => setFilter(key)}>{key === 'all' ? 'Todas' : statusLabel[key]} ({counts[key]})</Button>)}</div>
    {loadError && <Card className="border-destructive"><CardContent className="flex items-center gap-2 p-4 text-sm text-destructive"><ShieldAlert className="h-4 w-4" />{loadError}</CardContent></Card>}
    {loading ? <p className="py-8 text-center text-sm text-muted-foreground">A carregar candidaturas e documentos…</p>
      : shown.length === 0 ? <Card><CardContent className="p-8 text-center text-sm text-muted-foreground">Não existem cartas neste estado.</CardContent></Card>
      : shown.map((row) => {
        const driver = drivers[row.driver_id], expired = new Date(row.expires_at).getTime() < Date.now()
        return <Card key={row.driver_id}>
          <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3 space-y-0">
            <div className="space-y-1"><CardTitle className="text-base">{driver?.full_name || 'Motorista sem nome de perfil'}</CardTitle>
              <p className="text-xs text-muted-foreground">{driver?.email || '—'} · {driver?.phone || '—'}</p>
              <p className="text-xs text-muted-foreground">Submetida: {dateLabel(row.submitted_at || row.created_at)}</p></div>
            <Badge variant={row.verification_status === 'approved' ? 'default' : row.verification_status === 'rejected' ? 'destructive' : 'secondary'}>{statusLabel[row.verification_status] || row.verification_status}</Badge>
          </CardHeader>
          <CardContent className="grid gap-4">
            <div className="grid gap-3 text-sm sm:grid-cols-2">
              <p><span className="text-muted-foreground">Número:</span> {row.license_number}</p>
              <p><span className="text-muted-foreground">Categorias:</span> {row.license_categories?.join(', ') || '—'}</p>
              <p><span className="text-muted-foreground">Emitida por:</span> {row.issuing_authority}</p>
              <p><span className="text-muted-foreground">Emissão:</span> {dateLabel(row.issued_at)}</p>
              <p className={expired ? 'font-medium text-destructive' : ''}><span className="text-muted-foreground">Validade:</span> {dateLabel(row.expires_at)}{expired ? ' · EXPIRADA' : ''}</p>
              <p><span className="text-muted-foreground">Última revisão:</span> {dateLabel(row.reviewed_at)}</p>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">{([{ label: 'Frente da carta', path: row.front_document_path }, { label: 'Verso da carta', path: row.back_document_path }] as const).map((doc) =>
              <div key={doc.label} className="rounded-lg border p-3"><p className="mb-2 text-sm font-medium">{doc.label}</p>
                {doc.path && signedUrls[doc.path] ? <div className="space-y-2">
                  {/\.(jpg|jpeg|png|webp)$/i.test(doc.path) ? <a href={signedUrls[doc.path]} target="_blank" rel="noreferrer"><img src={signedUrls[doc.path]} alt={doc.label} loading="lazy" className="max-h-64 w-full rounded-md border object-contain" /></a> : null}
                  <a className="inline-flex items-center gap-2 text-sm text-primary underline" href={signedUrls[doc.path]} target="_blank" rel="noreferrer"><ExternalLink className="h-4 w-4" />Abrir documento privado</a>
                </div> : <p className="text-xs text-muted-foreground">Documento não submetido ou acesso temporário indisponível.</p>}</div>)}</div>
            {(history[row.driver_id] ?? []).length > 0 && <details className="rounded-lg border p-3"><summary className="cursor-pointer text-sm font-medium">Histórico de revisões ({history[row.driver_id].length})</summary>
              <div className="mt-3 space-y-3">{history[row.driver_id].map((entry) => <div key={entry.id} className="border-l-2 pl-3 text-xs">
                <p className="font-medium">{new Date(entry.created_at).toLocaleString('pt-AO')} · {statusLabel[entry.previous_status || ''] || entry.previous_status || 'Nova'} → {statusLabel[entry.new_status] || entry.new_status}</p>
                <p className="text-muted-foreground">Responsável: {entry.actor_id.slice(0, 8)} · Número {entry.license_number_snapshot} · Categorias {entry.license_categories_snapshot?.join(', ')} · Validade {dateLabel(entry.expires_at_snapshot)}</p>
                {entry.notes && <p className="mt-1">{entry.notes}</p>}</div>)}</div></details>}
            <div className="grid gap-2"><Textarea value={notes[row.driver_id] ?? row.review_notes ?? ''} onChange={(event) => setNotes((current) => ({ ...current, [row.driver_id]: event.target.value }))} placeholder="Notas de revisão; motivo obrigatório para rejeitar." maxLength={1000} />
              <div className="flex flex-wrap gap-2">
                <Button disabled={busyId === row.driver_id || !row.front_document_path || !row.back_document_path || expired} onClick={() => void review(row, 'approved')}><CheckCircle2 className="mr-2 h-4 w-4" />Aprovar carta</Button>
                <Button variant="destructive" disabled={busyId === row.driver_id || (notes[row.driver_id] ?? row.review_notes ?? '').trim().length < 5} onClick={() => void review(row, 'rejected')}><XCircle className="mr-2 h-4 w-4" />Rejeitar</Button>
                <Button variant="outline" disabled={busyId === row.driver_id || row.verification_status === 'pending_review'} onClick={() => void review(row, 'pending_review')}>Reabrir revisão</Button>
              </div>
            </div>
          </CardContent>
        </Card>
      })}
  </main>
}
