import { useCallback, useEffect, useState } from 'react'
import { Receipt } from 'lucide-react'
import { supabase } from '../../integrations/supabase/client'
import FinancialReceiptArchiveHistory from './FinancialReceiptArchiveHistory'

type ReconciliationRow = {
  reconciliation_id: string
  payment_intent_id: string
  credited_amount: number
  currency: string
  bank_credit_reference: string
  reconciled_at: string
}

export default function MyPaymentReconciliationReceipts() {
  const [rows, setRows] = useState<ReconciliationRow[]>([])
  const [loading, setLoading] = useState(true)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const { data, error } = await (supabase as any).rpc('get_my_payment_reconciliation_receipts')
      if (error) throw error
      setRows((data ?? []) as ReconciliationRow[])
    } catch {
      setRows([])
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { void load() }, [load])

  if (loading || rows.length === 0) return null

  return (
    <section className="mx-auto mb-5 w-full max-w-6xl rounded-xl border border-[#DCE8DE] bg-white p-4 sm:p-5" aria-labelledby="reconciliation-receipts-title">
      <div className="mb-3 flex items-center gap-2">
        <Receipt className="h-4 w-4 text-[#2c863b]" />
        <h2 id="reconciliation-receipts-title" className="font-semibold text-[#12301F]">Comprovativos de pagamento recebido</h2>
      </div>
      <div className="space-y-3">
        {rows.map((row) => (
          <div key={row.reconciliation_id} className="rounded-lg border border-[#E5EDE6] p-3">
            <p className="text-sm font-medium">{new Intl.NumberFormat('pt-AO', { style: 'currency', currency: row.currency }).format(Number(row.credited_amount))}</p>
            <p className="text-xs text-gray-500">Crédito reconciliado em {new Date(row.reconciled_at).toLocaleString('pt-AO')} · Referência bancária: {row.bank_credit_reference}</p>
            <FinancialReceiptArchiveHistory receiptType="payment_reconciliation" entityId={row.reconciliation_id} />
          </div>
        ))}
      </div>
    </section>
  )
}
