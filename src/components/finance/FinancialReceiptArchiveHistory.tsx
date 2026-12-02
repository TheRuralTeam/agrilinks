import { useState } from 'react'
import { Button } from '../ui/button'
import { toast } from 'sonner'
import {
  downloadArchivedFinancialReceipt,
  listArchivedFinancialReceipts,
  type FinancialReceiptType,
} from '../../features/finance/financialReceiptArchive'

type ArchiveRow = {
  id: string
  storage_path: string
  sha256: string
  created_at: string
}

export default function FinancialReceiptArchiveHistory({
  receiptType,
  entityId,
}: {
  receiptType: FinancialReceiptType
  entityId: string
}) {
  const [rows, setRows] = useState<ArchiveRow[]>([])
  const [open, setOpen] = useState(false)
  const [loading, setLoading] = useState(false)
  const [downloadingId, setDownloadingId] = useState<string | null>(null)

  const toggle = async () => {
    if (open) { setOpen(false); return }
    setLoading(true)
    try {
      const data = await listArchivedFinancialReceipts(receiptType, entityId)
      setRows(data as ArchiveRow[])
      setOpen(true)
      if (data.length === 0) toast.info('Ainda não existem comprovativos arquivados para esta operação.')
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Não foi possível consultar os comprovativos arquivados.')
    } finally {
      setLoading(false)
    }
  }

  const download = async (row: ArchiveRow) => {
    setDownloadingId(row.id)
    try {
      await downloadArchivedFinancialReceipt(row.storage_path, `agrilink-${receiptType}-${entityId.slice(0, 8)}-${new Date(row.created_at).toISOString().replace(/[:.]/g, '-')}.pdf`)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Não foi possível descarregar o comprovativo.')
    } finally {
      setDownloadingId(null)
    }
  }

  return (
    <div className="mt-2">
      <Button type="button" variant="ghost" size="sm" onClick={() => void toggle()} disabled={loading}>
        {loading ? 'A consultar…' : open ? 'Ocultar comprovativos arquivados' : 'Comprovativos arquivados'}
      </Button>
      {open && (
        <div className="mt-2 space-y-2 rounded-md border p-3">
          {rows.length === 0 ? <p className="text-xs text-muted-foreground">Nenhum PDF arquivado.</p> : rows.map((row) => (
            <div key={row.id} className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span>{new Date(row.created_at).toLocaleString('pt-AO')} · SHA-256 {row.sha256.slice(0, 12)}…</span>
              <Button type="button" size="sm" variant="outline" disabled={downloadingId === row.id} onClick={() => void download(row)}>
                {downloadingId === row.id ? 'A descarregar…' : 'Descarregar PDF'}
              </Button>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
