import jsPDF from 'jspdf'
import { supabase } from '../../integrations/supabase/client'
import { addOfficialAgriLinkLogo, downloadPdf } from '../../lib/pdfBranding'
import { archiveFinancialReceipt } from './financialReceiptArchive'

type PaymentReconciliationReceipt = {
  receipt_type: 'payment_reconciliation'
  reconciliation_id: string
  payment_intent_id: string
  buyer_id: string
  buyer_name: string
  reviewer_id: string
  buyer_transfer_reference: string
  bank_credit_reference: string
  amount: number
  currency: string
  recipient_id: string
  credited_at: string
  evidence_reference: string
  reviewer_note: string | null
  reconciled_at: string
  payment_status: string
  purpose: string
  pre_order_id: string | null
  recipient_snapshot: { display_name?: string; channel?: string; bank_name?: string | null; account_identifier?: string; account_holder?: string; currency?: string; instructions?: string | null }
}

type MarketplacePayoutReceipt = {
  receipt_type: 'marketplace_payout'
  payout_id: string
  recipient_user_id: string
  payout_type: 'seller' | 'driver'
  amount: number
  currency: string
  status: 'paid'
  payout_reference: string
  provider_reference: string | null
  paid_at: string
  paid_by: string
  proof_url: string
  created_at: string
  payment_allocation_id: string
  payment_intent_id: string
  beneficiary_account: { channel: string; account_holder: string; masked_account_label: string; currency: string } | null
}

const dateTime = (value: string | null | undefined) => value ? new Date(value).toLocaleString('pt-AO') : '—'
const money = (value: number, currency: string) => new Intl.NumberFormat('pt-AO', { style: 'currency', currency, maximumFractionDigits: 2 }).format(value)

async function createPdf(title: string, receiptNumber: string, rows: Array<[string, string]>) {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' })
  const margin = 16
  let y = 18
  await addOfficialAgriLinkLogo(doc, margin, 8, 25, 17)
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(16)
  doc.text('AgriLink', margin + 30, y)
  y += 7
  doc.setFontSize(11)
  doc.text(title, margin + 30, y)
  y += 9
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(9)
  doc.text(`Documento Nº ${receiptNumber}`, margin, y)
  doc.text(`Emitido em ${dateTime(new Date().toISOString())}`, 126, y)
  y += 8
  doc.line(margin, y, 194, y)
  y += 9
  for (const [label, value] of rows) {
    if (y > 270) { doc.addPage(); y = 18 }
    doc.setFont('helvetica', 'bold')
    doc.text(label, margin, y)
    doc.setFont('helvetica', 'normal')
    const lines = doc.splitTextToSize(value || '—', 118) as string[]
    doc.text(lines, 72, y)
    y += Math.max(6, lines.length * 4.5)
  }
  y += 5
  doc.setFontSize(8)
  doc.setTextColor(90)
  doc.text('Documento gerado a partir dos registos financeiros da AgriLink. Não substitui o comprovativo bancário emitido pela instituição financeira.', margin, y, { maxWidth: 178 })
  return doc
}

export async function downloadPaymentReconciliationReceipt(paymentIntentId: string) {
  const { data, error } = await (supabase as any).rpc('get_payment_reconciliation_receipt', { p_payment_intent_id: paymentIntentId })
  if (error) throw error
  const receipt = data as PaymentReconciliationReceipt
  const receiptNumber = `AGR-PAY-${receipt.reconciliation_id.replace(/-/g, '').slice(0, 12).toUpperCase()}`
  const doc = await createPdf('Comprovativo de pagamento recebido e reconciliado', receiptNumber, [
    ['Estado', receipt.payment_status],
    ['Finalidade', receipt.purpose],
    ['Comprador', receipt.buyer_name],
    ['Valor creditado', money(Number(receipt.amount), receipt.currency)],
    ['Referência indicada pelo comprador', receipt.buyer_transfer_reference],
    ['Referência do crédito bancário', receipt.bank_credit_reference],
    ['Referência de evidência', receipt.evidence_reference],
    ['Beneficiário / conta AgriLink', receipt.recipient_snapshot.display_name ?? receipt.recipient_id],
    ['Instituição / canal', [receipt.recipient_snapshot.bank_name, receipt.recipient_snapshot.channel].filter(Boolean).join(' · ') || '—'],
    ['Titular da conta', receipt.recipient_snapshot.account_holder ?? '—'],
    ['Identificador da conta', receipt.recipient_snapshot.account_identifier ?? '—'],
    ['Moeda da conta', receipt.recipient_snapshot.currency ?? receipt.currency],
    ['Instruções de pagamento', receipt.recipient_snapshot.instructions ?? '—'],
    ['Crédito registado em', dateTime(receipt.credited_at)],
    ['Reconciliação confirmada em', dateTime(receipt.reconciled_at)],
    ['ID da intenção de pagamento', receipt.payment_intent_id],
    ['ID da pré-compra', receipt.pre_order_id ?? '—'],
    ['Revisor responsável', receipt.reviewer_id],
    ['Nota de revisão', receipt.reviewer_note ?? '—'],
  ])
  const pdf = doc.output('blob')
  downloadPdf(doc, `${receiptNumber}.pdf`)
  try {
    await archiveFinancialReceipt({ receiptType: 'payment_reconciliation', entityId: receipt.reconciliation_id, receiptNumber, pdf })
  } catch (error) {
    console.error('[AgriLink] O comprovativo foi descarregado, mas não foi possível arquivar a cópia privada:', error)
  }
}

export async function downloadMarketplacePayoutReceipt(payoutId: string) {
  const { data, error } = await (supabase as any).rpc('get_marketplace_payout_receipt', { p_payout_id: payoutId })
  if (error) throw error
  const receipt = data as MarketplacePayoutReceipt
  const receiptNumber = `AGR-OUT-${receipt.payout_id.replace(/-/g, '').slice(0, 12).toUpperCase()}`
  const doc = await createPdf(
    receipt.payout_type === 'seller' ? 'Comprovativo de libertação de fundos — fornecedor' : 'Comprovativo de libertação de fundos — motorista',
    receiptNumber,
    [
      ['Estado', receipt.status],
      ['Beneficiário', receipt.recipient_user_id],
      ['Meio de recebimento', receipt.beneficiary_account?.channel ?? '—'],
      ['Titular da conta', receipt.beneficiary_account?.account_holder ?? '—'],
      ['Conta utilizada', receipt.beneficiary_account?.masked_account_label ?? '—'],
      ['Moeda da conta', receipt.beneficiary_account?.currency ?? receipt.currency],
      ['Montante transferido', money(Number(receipt.amount), receipt.currency)],
      ['Referência da transferência', receipt.payout_reference],
      ['Referência do prestador', receipt.provider_reference ?? '—'],
      ['Data da transferência', dateTime(receipt.paid_at)],
      ['Responsável pela confirmação', receipt.paid_by],
      ['Comprovativo bancário privado', receipt.proof_url],
      ['ID da alocação', receipt.payment_allocation_id],
      ['ID do pagamento de origem', receipt.payment_intent_id],
    ],
  )
  const pdf = doc.output('blob')
  downloadPdf(doc, `${receiptNumber}.pdf`)
  try {
    await archiveFinancialReceipt({ receiptType: 'marketplace_payout', entityId: receipt.payout_id, receiptNumber, pdf })
  } catch (error) {
    console.error('[AgriLink] O comprovativo foi descarregado, mas não foi possível arquivar a cópia privada:', error)
  }
}
