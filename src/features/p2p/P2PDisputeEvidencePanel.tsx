import { useCallback, useEffect, useState } from 'react'
import { ExternalLink, FileText, Loader2, UploadCloud } from 'lucide-react'
import { Button } from '../../components/ui/button'
import { Input } from '../../components/ui/input'
import { Label } from '../../components/ui/label'
import { Textarea } from '../../components/ui/textarea'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '../../components/ui/dialog'
import { toast } from '../../hooks/use-toast'
import {
  createP2PDisputeEvidenceLink,
  fetchP2PDisputeEvidence,
  submitP2PDisputeEvidence,
  type P2PDisputeEvidence,
} from './p2pService'

interface Props {
  disputeId: string
  evidenceType: P2PDisputeEvidence['evidence_type']
  title: string
  description: string
}

const MAX_BYTES = 10 * 1024 * 1024

export default function P2PDisputeEvidencePanel({ disputeId, evidenceType, title, description }: Props) {
  const [items, setItems] = useState<P2PDisputeEvidence[]>([])
  const [file, setFile] = useState<File | null>(null)
  const [note, setNote] = useState('')
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [preview, setPreview] = useState<{ url: string; mimeType: string; name: string } | null>(null)
  const refresh = useCallback(async () => {
    setLoading(true)
    try {
      setItems(await fetchP2PDisputeEvidence(disputeId))
    } catch (error: any) {
      toast({ title: 'Evidências da disputa', description: error?.message ?? 'Não foi possível carregar os ficheiros.', variant: 'destructive' })
    } finally {
      setLoading(false)
    }
  }, [disputeId])

  useEffect(() => { void refresh() }, [refresh])

  const submit = async () => {
    if (!file) return
    setBusy(true)
    try {
      await submitP2PDisputeEvidence({ disputeId, evidenceType, file, note })
      setFile(null)
      setNote('')
      const picker = document.getElementById(`p2p-dispute-file-${disputeId}-${evidenceType}`) as HTMLInputElement | null
      if (picker) picker.value = ''
      toast({ title: 'Evidência enviada', description: 'O ficheiro ficou associado à disputa e disponível para os intervenientes autorizados.' })
      await refresh()
    } catch (error: any) {
      toast({ title: 'Não foi possível enviar a evidência', description: error?.message ?? 'Verifique o ficheiro e tente novamente.', variant: 'destructive' })
    } finally {
      setBusy(false)
    }
  }

  const openEvidence = async (path: string) => {
    try {
      const url = await createP2PDisputeEvidenceLink(path)
      const fileName = path.split('/').pop() ?? 'Documento de evidência'
      const row = items.find((item) => item.object_path === path)
      setPreview({ url, mimeType: row?.mime_type ?? 'application/octet-stream', name: fileName })
    } catch (error: any) {
      toast({ title: 'Ficheiro indisponível', description: error?.message ?? 'Não foi possível abrir o ficheiro.', variant: 'destructive' })
    }
  }

  const visibleItems = items.filter((item) => item.evidence_type === evidenceType)

  return (
    <section className="space-y-3 rounded-xl border bg-muted/20 p-3 sm:p-4" aria-label={title}>
      <div>
        <h4 className="text-sm font-semibold">{title}</h4>
        <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{description}</p>
      </div>
      <div className="grid gap-3">
        <div className="space-y-1.5">
          <Label htmlFor={`p2p-dispute-file-${disputeId}-${evidenceType}`}>Documento (PDF, JPG, PNG ou WebP · máximo 10 MB)</Label>
          <Input
            id={`p2p-dispute-file-${disputeId}-${evidenceType}`}
            type="file"
            accept=".pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/jpeg,image/png,image/webp"
            onChange={(event) => setFile(event.target.files?.[0] ?? null)}
            disabled={busy}
          />
          {file && <p className="text-xs text-muted-foreground">{file.name} · {(file.size / 1024 / 1024).toFixed(2)} MB</p>}
        </div>
        <div className="space-y-1.5">
          <Label htmlFor={`p2p-dispute-note-${disputeId}-${evidenceType}`}>Nota contextual (opcional)</Label>
          <Textarea
            id={`p2p-dispute-note-${disputeId}-${evidenceType}`}
            value={note}
            onChange={(event) => setNote(event.target.value.slice(0, 1000))}
            maxLength={1000}
            rows={2}
            placeholder="Indique a que transferência ou movimento corresponde o documento."
            disabled={busy}
          />
        </div>
        <div>
          <Button type="button" onClick={() => void submit()} disabled={!file || busy || file.size > MAX_BYTES} className="w-full sm:w-auto">
            {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <UploadCloud className="mr-2 h-4 w-4" />}
            {busy ? 'A enviar…' : 'Enviar evidência'}
          </Button>
        </div>
      </div>
      <div className="space-y-2 border-t pt-3">
        <p className="text-xs font-medium text-muted-foreground">Documentos associados</p>
        {loading ? <p className="text-xs text-muted-foreground">A carregar evidências…</p>
          : visibleItems.length === 0 ? <p className="text-xs text-muted-foreground">Ainda não foram enviados documentos deste tipo.</p>
          : visibleItems.map((item) => (
            <div key={item.id} className="flex min-w-0 items-center justify-between gap-3 rounded-lg border bg-background p-2.5">
              <div className="flex min-w-0 items-center gap-2">
                <FileText className="h-4 w-4 shrink-0 text-muted-foreground" />
                <div className="min-w-0">
                  <p className="truncate text-xs font-medium">{item.object_path.split('/').pop()}</p>
                  <p className="text-[11px] text-muted-foreground">{new Date(item.created_at).toLocaleString('pt-AO')} · {(Number(item.file_size_bytes) / 1024 / 1024).toFixed(2)} MB</p>
                  {item.note && <p className="break-words text-xs text-muted-foreground">{item.note}</p>}
                </div>
              </div>
              <Button type="button" variant="outline" size="sm" className="shrink-0" onClick={() => void openEvidence(item.object_path)}>
                <ExternalLink className="mr-1.5 h-3.5 w-3.5" /> Abrir
              </Button>
            </div>
          ))}
      </div>
      <Dialog open={Boolean(preview)} onOpenChange={(open) => { if (!open) setPreview(null) }}>
        <DialogContent className="max-h-[90vh] w-[calc(100vw-1.5rem)] max-w-5xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="break-all">{preview?.name ?? 'Evidência da disputa'}</DialogTitle>
            <DialogDescription>Pré-visualização privada. O acesso temporário expira automaticamente.</DialogDescription>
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
    </section>
  )
}
