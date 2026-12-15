import { useCallback, useEffect, useState } from 'react'
import { FileDown, Receipt } from 'lucide-react'
import { Button } from '../ui/button'
import { supabase } from '../../integrations/supabase/client'
import { toast } from 'sonner'
import { downloadMarketplacePayoutReceipt } from '../../features/finance/financialTransactionReceipts'
import FinancialReceiptArchiveHistory from './FinancialReceiptArchiveHistory'

type PayoutRow = {
  id: string
  payout_type: 'seller' | 'driver'
  amount: number
  currency: string
  paid_at: string
  payout_reference: string
}

export default function MyMarketplacePayoutReceipts({ userId }: { userId: string }) {
  const [rows, setRows] = useState<PayoutRow[]>([])
  const [loading, setLoading] = useState(true)
  const [busyId, setBusyId] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const { data, error } = await (supabase as any)
        .from('marketplace_payouts')
        .select('id,payout_type,amount,currency,paid_at,payout_reference')
        .eq('recipient_user_id', userId)
        .eq('status', 'paid')
        .order('paid_at', { ascending: false })
      if (error) throw error
      setRows((data ?? []) as unknown as PayoutRow[])
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Não foi possível carregar os comprovativos de repasse.')
    } finally {
      setLoading(false)
    }
  }, [userId])

  useEffect(() => { void load() }, [load])

  const download = async (id: string) => {
    setBusyId(id)
    try {
      await downloadMarketplacePayoutReceipt(id)
      toast.success('Comprovativo de libertação de fundos gerado e arquivado.')
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Não foi possível gerar o comprovativo de repasse.')
    } finally {
      setBusyId(null)
    }
  }

  if (loading || rows.length === 0) return null

  return (
    <section className="mx-auto mb-5 w-full max-w-6xl rounded-xl border border-[#DCE8DE] bg-white p-4 sm:p-5" aria-labelledby="payout-receipts-title">
      <div className="mb-3 flex items-center gap-2">
        <Receipt className="h-4 w-4 text-[#2c863b]" />
        <h2 id="payout-receipts-title" className="font-semibold text-[#12301F]">Comprovativos de libertação de fundos</h2>
      </div>
      <div className="space-y-2">
        {rows.map((row) => (
          <div key={row.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#E5EDE6] p-3">
            <div>
              <p className="text-sm font-medium">{row.payout_type === 'seller' ? 'Repasse ao fornecedor' : 'Repasse ao motorista'}</p>
              <p className="text-xs text-gray-500">{new Intl.NumberFormat('pt-AO', { style: 'currency', currency: row.currency }).format(Number(row.amount))} · {new Date(row.paid_at).toLocaleString('pt-AO')}</p>
              <p className="text-xs text-gray-500">Referência: {row.payout_reference}</p>
            </div>
            <Button size="sm" variant="outline" disabled={busyId === row.id} onClick={() => void download(row.id)}>
              <FileDown className="mr-2 h-4 w-4" />{busyId === row.id ? 'A gerar…' : 'Comprovativo PDF'}
            </Button>
            <FinancialReceiptArchiveHistory receiptType="marketplace_payout" entityId={row.id} />
          </div>
        ))}
      </div>
    </section>
  )
}
