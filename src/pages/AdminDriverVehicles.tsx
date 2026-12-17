import { useCallback, useEffect, useMemo, useState } from 'react'
import { ArrowLeft, CheckCircle2, ExternalLink, FileText, RefreshCw, ShieldAlert, Truck, XCircle } from 'lucide-react'
import { Link } from 'react-router-dom'
import { toast } from 'sonner'
import { Badge } from '../components/ui/badge'
import { Button } from '../components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '../components/ui/card'
import { Textarea } from '../components/ui/textarea'
import { supabase } from '../integrations/supabase/client'

type VehicleRow = {
  id: string; driver_id: string; vehicle_type: string; make: string; model: string; plate_number: string
  color: string; manufacture_year: number | null; capacity_kg: number; condition_notes: string
  brakes_ok: boolean; tires_ok: boolean; lights_ok: boolean; body_condition: string
  registration_document_number: string | null; registration_document_path: string | null
  insurance_document_path: string | null; inspection_document_path: string | null; photo_paths: string[]
  inspection_valid_until: string | null; insurance_valid_until: string | null; maintenance_valid_until: string | null
  verification_status: string; is_active: boolean; created_at: string; reviewed_at: string | null
  reviewed_by: string | null; review_notes: string | null
}
type Person = { id: string; full_name: string | null; email: string | null; phone: string | null }
type Review = { id: string; vehicle_id: string; actor_id: string; previous_status: string | null; new_status: string; notes: string | null; created_at: string }

const statusLabel: Record<string, string> = { pending_review: 'Pendente de verificação', approved: 'Aprovado', rejected: 'Rejeitado' }
const dateLabel = (value: string | null) => value ? new Date(value).toLocaleDateString('pt-AO', { timeZone: 'Africa/Luanda' }) : 'Não indicado'
const dateTimeLabel = (value: string) => new Date(value).toLocaleString('pt-AO', { timeZone: 'Africa/Luanda' })
const isExpired = (value: string | null) => !value || value < new Date().toISOString().slice(0, 10)

export default function AdminDriverVehicles() {
  const [rows, setRows] = useState<VehicleRow[]>([])
  const [people, setPeople] = useState<Record<string, Person>>({})
  const [history, setHistory] = useState<Record<string, Review[]>>({})
  const [signedUrls, setSignedUrls] = useState<Record<string, string>>({})
  const [notes, setNotes] = useState<Record<string, string>>({})
  const [filter, setFilter] = useState('pending_review')
  const [loading, setLoading] = useState(true)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true)
    setLoadError(null)
    try {
      const { data, error } = await supabase.from('driver_vehicles').select('*').order('created_at', { ascending: false })
      if (error) throw error
      const vehicles = (data ?? []) as VehicleRow[]
      setRows(vehicles)
      const ids = [...new Set(vehicles.map((vehicle) => vehicle.driver_id))]
      const reviewIds = vehicles.map((vehicle) => vehicle.id)
      const [peopleResult, historyResult] = await Promise.all([
        ids.length ? supabase.from('users').select('id,full_name,email,phone').in('id', ids) : Promise.resolve({ data: [], error: null }),
        reviewIds.length ? supabase.from('driver_vehicle_reviews').select('*').in('vehicle_id', reviewIds).order('created_at', { ascending: false }) : Promise.resolve({ data: [], error: null }),
      ])
      if (peopleResult.error) throw peopleResult.error
      if (historyResult.error) throw historyResult.error
      const reviews = (historyResult.data ?? []) as Review[]
      const actorIds = [...new Set(reviews.map((review) => review.actor_id).concat(vehicles.map((vehicle) => vehicle.reviewed_by).filter((id): id is string => Boolean(id))))]
      const actorsResult = actorIds.length ? await supabase.from('users').select('id,full_name,email').in('id', actorIds) : { data: [], error: null }
      if (actorsResult.error) throw actorsResult.error
      const personMap = Object.fromEntries([...(peopleResult.data ?? []), ...(actorsResult.data ?? [])].map((person: any) => [person.id, person])) as Record<string, Person>
      setPeople(personMap)
      const grouped: Record<string, Review[]> = {}
      reviews.forEach((review) => { (grouped[review.vehicle_id] ??= []).push(review) })
      setHistory(grouped)

      // Generate private signed URLs only when an administrator opens an evidence file.
      // Storage latency must never prevent the verification queue from loading.
      setSignedUrls({})
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Não foi possível carregar os veículos.'
      setLoadError(message)
      if (!silent) toast.error('Falha ao carregar a verificação de veículos', { description: message })
    } finally {
      if (!silent) setLoading(false)
    }
  }, [])

  useEffect(() => { void load() }, [load])
  useEffect(() => {
    const channel = supabase.channel('admin-driver-vehicle-review')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'driver_vehicles' }, () => { void load(true) })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'driver_vehicle_reviews' }, () => { void load(true) })
      .subscribe()
    return () => { void supabase.removeChannel(channel) }
  }, [load])

  const counts = useMemo(() => ({
    pending_review: rows.filter((row) => row.verification_status === 'pending_review').length,
    approved: rows.filter((row) => row.verification_status === 'approved').length,
    rejected: rows.filter((row) => row.verification_status === 'rejected').length,
    all: rows.length,
  }), [rows])
  const shown = rows.filter((row) => filter === 'all' || row.verification_status === filter)

  const [signingPaths, setSigningPaths] = useState<Record<string, boolean>>({})
  const openEvidence = async (path: string) => {
    if (signedUrls[path] || signingPaths[path]) return
    setSigningPaths((current) => ({ ...current, [path]: true }))
    try {
      const { data, error } = await supabase.storage.from('driver-vehicle-documents').createSignedUrl(path, 600)
      if (error) throw error
      if (!data?.signedUrl) throw new Error('O Storage não devolveu um endereço temporário para este ficheiro.')
      setSignedUrls((current) => ({ ...current, [path]: data.signedUrl }))
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Não foi possível abrir a evidência.'
      toast.error('Falha ao carregar evidência', { description: message })
    } finally {
      setSigningPaths((current) => ({ ...current, [path]: false }))
    }
  }

  const review = async (row: VehicleRow, status: 'approved' | 'rejected' | 'pending_review') => {
    const reason = (notes[row.id] ?? row.review_notes ?? '').trim()
    if (status === 'rejected' && reason.length < 5) {
      toast.error('Indique um motivo de rejeição com pelo menos 5 caracteres.')
      return
    }
    setBusyId(row.id)
    try {
      const { error } = await supabase.rpc('review_driver_vehicle', {
        p_vehicle_id: row.id, p_status: status, p_notes: reason || undefined,
      })
      if (error) throw error
      toast.success(status === 'approved' ? 'Veículo aprovado.' : status === 'rejected' ? 'Veículo rejeitado.' : 'Verificação reaberta.')
      await load()
    } catch (error) {
      const apiError = error && typeof error === 'object' ? error as { message?: string; details?: string; hint?: string; code?: string } : null
      const description = [apiError?.message, apiError?.details, apiError?.hint].filter(Boolean).join(' · ') || 'A revisão não foi concluída.'
      toast.error('Não foi possível actualizar o veículo', { description: apiError?.code ? `${description} (código ${apiError.code})` : description })
    } finally { setBusyId(null) }
  }

  return <main className="mx-auto grid w-full max-w-6xl gap-5 p-4 md:p-6">
    <header className="flex flex-wrap items-start justify-between gap-3">
      <div className="space-y-2">
        <Button asChild variant="ghost" size="sm"><Link to="/admindashboard"><ArrowLeft className="mr-2 h-4 w-4" />Painel administrativo</Link></Button>
        <div className="flex items-center gap-3"><div className="rounded-xl bg-primary/10 p-2.5 text-primary"><Truck className="h-5 w-5" /></div><div>
          <h1 className="text-2xl font-semibold">Verificação de veículos dos motoristas</h1>
          <p className="text-sm text-muted-foreground">Um administrador com permissão de gestão de utilizadores pode concluir a análise.</p>
        </div></div>
      </div>
      <Button variant="outline" onClick={() => void load()} disabled={loading}><RefreshCw className={`mr-2 h-4 w-4 ${loading ? 'animate-spin' : ''}`} />Actualizar</Button>
    </header>

    <div className="grid gap-3 sm:grid-cols-3">
      <Card><CardContent className="p-4"><p className="text-2xl font-semibold">{counts.pending_review}</p><p className="text-xs text-muted-foreground">Aguardam verificação</p></CardContent></Card>
      <Card><CardContent className="p-4"><p className="text-2xl font-semibold">{counts.approved}</p><p className="text-xs text-muted-foreground">Aprovados</p></CardContent></Card>
      <Card><CardContent className="p-4"><p className="text-2xl font-semibold">{counts.rejected}</p><p className="text-xs text-muted-foreground">Rejeitados</p></CardContent></Card>
    </div>

    <div className="flex flex-wrap gap-2">{(['pending_review','approved','rejected','all'] as const).map((key) =>
      <Button key={key} size="sm" variant={filter === key ? 'default' : 'outline'} onClick={() => setFilter(key)}>
        {key === 'all' ? 'Todos' : statusLabel[key]} ({counts[key]})
      </Button>)}</div>

    {loadError && <Card className="border-destructive"><CardContent className="flex items-center gap-2 p-4 text-sm text-destructive"><ShieldAlert className="h-4 w-4" />{loadError}</CardContent></Card>}
    {loading ? <p className="py-10 text-center text-sm text-muted-foreground">A carregar veículos e documentos…</p>
      : shown.length === 0 ? <Card><CardContent className="p-8 text-center text-sm text-muted-foreground">{filter === 'pending_review' ? 'Não existem veículos pendentes de verificação.' : 'Não existem veículos neste estado.'}</CardContent></Card>
      : shown.map((row) => {
        const driver = people[row.driver_id]
        const documents = [
          { label: 'Documento de registo', path: row.registration_document_path },
          { label: 'Seguro', path: row.insurance_document_path },
          { label: 'Inspecção', path: row.inspection_document_path },
          ...(row.photo_paths ?? []).map((path, index) => ({ label: `Fotografia ${index + 1}`, path })),
        ]
        const requiredDocuments = documents.filter((document) => !document.label.startsWith('Fotografia'))
        const missingDocs = requiredDocuments.filter((document) => !document.path).map((document) => document.label)
        const safetyValid = row.brakes_ok && row.tires_ok && row.lights_ok && row.body_condition !== 'needs_attention'
          && !isExpired(row.inspection_valid_until) && !isExpired(row.insurance_valid_until) && !isExpired(row.maintenance_valid_until)
        const photosWithinLimit = (row.photo_paths ?? []).length <= 6
        // The review RPC validates the actual Storage objects, ownership and path format.
        // A temporary URL is only for viewing and is not an approval prerequisite.
        const canApprove = missingDocs.length === 0 && safetyValid && photosWithinLimit
        return <Card key={row.id}>
          <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3 space-y-0">
            <div className="space-y-1"><CardTitle className="text-base">{row.make} {row.model} · {row.plate_number}</CardTitle>
              <p className="text-xs text-muted-foreground">{driver?.full_name || 'Motorista sem nome'} · {driver?.email || '—'} · {driver?.phone || '—'}</p>
              <p className="text-xs text-muted-foreground">Registado: {dateTimeLabel(row.created_at)}</p>
            </div>
            <Badge variant={row.verification_status === 'approved' ? 'default' : row.verification_status === 'rejected' ? 'destructive' : 'secondary'}>
              {statusLabel[row.verification_status] || row.verification_status}
            </Badge>
          </CardHeader>
          <CardContent className="grid gap-4">
            <div className="grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-3">
              <p><span className="text-muted-foreground">Tipo:</span> {row.vehicle_type}</p>
              <p><span className="text-muted-foreground">Cor:</span> {row.color}</p>
              <p><span className="text-muted-foreground">Ano:</span> {row.manufacture_year || '—'}</p>
              <p><span className="text-muted-foreground">Capacidade:</span> {Number(row.capacity_kg).toLocaleString('pt-AO')} kg</p>
              <p><span className="text-muted-foreground">Documento de registo n.º:</span> {row.registration_document_number || '—'}</p>
              <p><span className="text-muted-foreground">Travões / Pneus / Luzes:</span> {row.brakes_ok ? 'OK' : 'Verificar'} / {row.tires_ok ? 'OK' : 'Verificar'} / {row.lights_ok ? 'OK' : 'Verificar'}</p>
              <p><span className="text-muted-foreground">Carroçaria:</span> {row.body_condition}</p>
              <p><span className="text-muted-foreground">Inspecção:</span> {dateLabel(row.inspection_valid_until)}</p>
              <p><span className="text-muted-foreground">Seguro:</span> {dateLabel(row.insurance_valid_until)}</p>
              <p><span className="text-muted-foreground">Manutenção:</span> {dateLabel(row.maintenance_valid_until)}</p>
            </div>
            {row.condition_notes && <p className="rounded-lg bg-muted/40 p-3 text-sm">{row.condition_notes}</p>}
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {documents.map((document) => <div key={document.label} className="rounded-lg border p-3">
                <p className="mb-2 text-xs font-medium">{document.label}</p>
                {document.path ? signedUrls[document.path] ? <div className="space-y-2">
                  {/\.(jpg|jpeg|png|webp)$/i.test(document.path)
                    ? <a href={signedUrls[document.path]} target="_blank" rel="noreferrer"><img src={signedUrls[document.path]} alt={document.label} loading="lazy" className="max-h-40 w-full rounded-md border object-contain" /></a>
                    : <a className="inline-flex items-center gap-2 text-sm text-primary underline" href={signedUrls[document.path]} target="_blank" rel="noreferrer"><FileText className="h-4 w-4" />Abrir documento privado</a>}
                </div> : <Button type="button" size="sm" variant="outline" disabled={Boolean(signingPaths[document.path])} onClick={() => void openEvidence(document.path!)}>{signingPaths[document.path] ? 'A carregar evidência…' : 'Carregar evidência'}</Button> : <p className="text-xs text-muted-foreground">Não submetido</p>}
              </div>)}
            </div>
            {missingDocs.length > 0 && row.verification_status === 'pending_review' && <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">A aprovação está bloqueada. Peça ao motorista para editar o veículo e submeter: {missingDocs.join(', ')}. Depois de guardar, actualize esta lista para rever os ficheiros.</p>}
            {row.verification_status === 'pending_review' && (row.photo_paths ?? []).length === 0 && <p className="rounded-lg border border-sky-200 bg-sky-50 p-3 text-sm text-sky-900">Fotografias do veículo: opcionais. O administrador pode concluir a aprovação sem fotografias, desde que os três documentos obrigatórios e os requisitos de segurança estejam válidos.</p>}
            {!photosWithinLimit && <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">O veículo não pode ser aprovado com mais de seis fotografias anexadas.</p>}
            {!safetyValid && <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">A aprovação também exige travões, pneus, luzes, carroçaria, inspecção, seguro e manutenção em condições válidas.</p>}
            {row.reviewed_at && <p className="text-xs text-muted-foreground">Última decisão: {dateTimeLabel(row.reviewed_at)} · {people[row.reviewed_by || '']?.full_name || 'Administrador'} · {row.review_notes || 'Sem observações'}</p>}
            {(history[row.id] ?? []).length > 0 && <details className="rounded-lg border p-3"><summary className="cursor-pointer text-sm font-medium">Histórico de verificações ({history[row.id].length})</summary>
              <div className="mt-3 space-y-3">{history[row.id].map((entry) => <div key={entry.id} className="border-l-2 pl-3 text-xs">
                <p className="font-medium">{dateTimeLabel(entry.created_at)} · {statusLabel[entry.previous_status || ''] || entry.previous_status || 'Novo'} → {statusLabel[entry.new_status] || entry.new_status}</p>
                <p className="text-muted-foreground">Responsável: {people[entry.actor_id]?.full_name || 'Administrador'}</p>
                {entry.notes && <p className="mt-1">{entry.notes}</p>}
              </div>)}</div>
            </details>}
            <Textarea value={notes[row.id] ?? row.review_notes ?? ''} onChange={(event) => setNotes((current) => ({ ...current, [row.id]: event.target.value }))} placeholder="Notas da verificação; motivo obrigatório para rejeitar." maxLength={1000} />
            <div className="flex flex-wrap gap-2">
              <Button disabled={busyId === row.id || !canApprove} onClick={() => void review(row, 'approved')}><CheckCircle2 className="mr-2 h-4 w-4" />Aprovar veículo</Button>
              <Button variant="destructive" disabled={busyId === row.id || (notes[row.id] ?? row.review_notes ?? '').trim().length < 5} onClick={() => void review(row, 'rejected')}><XCircle className="mr-2 h-4 w-4" />Rejeitar</Button>
              <Button variant="outline" disabled={busyId === row.id || row.verification_status === 'pending_review'} onClick={() => void review(row, 'pending_review')}>Reabrir verificação</Button>
            </div>
          </CardContent>
        </Card>
      })}
  </main>
}
