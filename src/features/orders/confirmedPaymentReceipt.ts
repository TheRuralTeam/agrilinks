import jsPDF from 'jspdf'
import { supabase } from '../../integrations/supabase/client'
import { addOfficialAgriLinkLogo, downloadPdf } from '../../lib/pdfBranding'

export interface ConfirmedPaymentReceipt {
  receipt_number: string
  validation_hash: string
  generated_at: string
  payment_intent_id: string
  pre_order_id: string
  buyer_name: string
  amount: number
  currency: string
  transfer_reference: string
  bank_credit_reference: string
  credited_at: string
  reconciled_at: string
  recipient: {
    name: string
    bank_name: string | null
    account_last_four: string | null
  }
}

export async function fetchConfirmedPaymentReceiptIds() {
  const { data, error } = await supabase.rpc('get_my_confirmed_authorized_payment_receipt_ids')
  if (error) throw error
  return (data ?? []) as string[]
}

export async function fetchConfirmedPaymentReceipt(preOrderId: string) {
  const { data, error } = await supabase.rpc('get_confirmed_authorized_payment_receipt', {
    p_pre_order_id: preOrderId,
  })
  if (error) throw error
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw new Error('O servidor não devolveu um comprovativo válido.')
  }
  return data as unknown as ConfirmedPaymentReceipt
}

const dateTime = (value: string) => new Date(value).toLocaleString('pt-AO')
const money = (value: number, currency: string) =>
  new Intl.NumberFormat('pt-AO', { style: 'currency', currency, maximumFractionDigits: 2 }).format(value)

export async function downloadConfirmedPaymentReceipt(preOrderId: string) {
  const receipt = await fetchConfirmedPaymentReceipt(preOrderId)
  const doc = new jsPDF({ unit: 'mm', format: 'a4' })
  const margin = 16
  const width = 210 - margin * 2
  let y = 18

  await addOfficialAgriLinkLogo(doc, margin, 8, 25, 17)
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(16)
  doc.text('AgriLink', margin + 30, y)
  y += 7
  doc.setFontSize(11)
  doc.text('Comprovativo de pagamento confirmado', margin + 30, y)
  y += 7
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(9)
  doc.text(`Nº ${receipt.receipt_number}`, margin, y)
  doc.text(`Emitido em ${dateTime(receipt.generated_at)}`, 126, y)
  y += 8
  doc.line(margin, y, 210 - margin, y)
  y += 10

  const addLine = (label: string, value: string) => {
    const text = `${label}: ${value}`
    const lines = doc.splitTextToSize(text, width) as string[]
    doc.text(lines, margin, y)
    y += lines.length * 5 + 2
  }

  addLine('Estado', 'Crédito recebido e conciliado pela AgriLink')
  addLine('Comprador', receipt.buyer_name)
  addLine('Montante recebido', money(Number(receipt.amount), receipt.currency))
  addLine('Beneficiário autorizado', receipt.recipient.name)
  addLine('Banco de destino', receipt.recipient.bank_name ?? '—')
  addLine('Conta de destino', receipt.recipient.account_last_four ? `terminada em ${receipt.recipient.account_last_four}` : 'identificador ocultado')
  addLine('Referência da transferência', receipt.transfer_reference)
  addLine('Referência do crédito bancário', receipt.bank_credit_reference)
  addLine('Crédito registado em', dateTime(receipt.credited_at))
  addLine('Conciliação AgriLink em', dateTime(receipt.reconciled_at))
  addLine('Pré-compra', receipt.pre_order_id)
  addLine('Intent de pagamento', receipt.payment_intent_id)
  y += 4
  doc.setFont('helvetica', 'bold')
  doc.text('Validação', margin, y)
  y += 6
  doc.setFont('helvetica', 'normal')
  addLine('Hash de validação', receipt.validation_hash)
  const disclaimer = 'Documento emitido pela AgriLink com base no registo de reconciliação bancária. Não substitui o comprovativo emitido pelo banco e não é um documento bancário ou fiscal.'
  const disclaimerLines = doc.splitTextToSize(disclaimer, width) as string[]
  doc.setFontSize(8)
  doc.setTextColor(90)
  doc.text(disclaimerLines, margin, y + 3)

  downloadPdf(doc, `${receipt.receipt_number}.pdf`)
}
