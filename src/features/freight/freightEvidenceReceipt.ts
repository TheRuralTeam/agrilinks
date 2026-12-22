import jsPDF from 'jspdf'
import { supabase } from '../../integrations/supabase/client'
import { addOfficialAgriLinkLogo, downloadPdf } from '../../lib/pdfBranding'

type EvidenceKind = 'handover' | 'delivery'

async function imageAsJpegDataUrl(url: string): Promise<string> {
  const response = await fetch(url)
  if (!response.ok) throw new Error('Não foi possível carregar uma das imagens da prova.')
  const blob = await response.blob()
  const bitmap = await createImageBitmap(blob)
  try {
    const canvas = document.createElement('canvas')
    canvas.width = bitmap.width
    canvas.height = bitmap.height
    const context = canvas.getContext('2d')
    if (!context) throw new Error('Não foi possível preparar a imagem para o PDF.')
    context.drawImage(bitmap, 0, 0)
    return canvas.toDataURL('image/jpeg', 0.9)
  } finally {
    bitmap.close()
  }
}

const dateTime = (value: string | null | undefined) =>
  value ? new Date(value).toLocaleString('pt-AO') : 'Não registado'

async function signedImage(bucketName: string, path: string): Promise<string> {
  const { data, error } = await supabase.storage.from(bucketName).createSignedUrl(path, 300)
  if (error || !data?.signedUrl) throw error ?? new Error('Imagem privada indisponível.')
  return imageAsJpegDataUrl(data.signedUrl)
}

export async function downloadFreightEvidenceReceipt(
  freightLoadId: string,
  kind: EvidenceKind,
): Promise<void> {
  if (!freightLoadId) throw new Error('Carga inválida.')

  const table = kind === 'handover' ? 'freight_handover_evidence' : 'freight_delivery_evidence'
  const bucket = kind === 'handover' ? 'freight-handover-evidence' : 'freight-delivery-evidence'
  const { data: evidence, error } = await (supabase as any)
    .from(table)
    .select('*')
    .eq('freight_load_id', freightLoadId)
    .maybeSingle()
  if (error) throw error
  if (!evidence) throw new Error('Ainda não existe uma prova registada para esta etapa.')

  const { data: load, error: loadError } = await (supabase as any)
    .from('freight_loads')
    .select('product_name,weight_kg,origin_label,destination_label,pre_order_id,buyer_id,supplier_id,driver_id')
    .eq('id', freightLoadId)
    .maybeSingle()
  if (loadError) throw loadError

  const personIds = [load?.buyer_id, load?.supplier_id, load?.driver_id].filter(Boolean)
  const { data: people } = personIds.length
    ? await (supabase as any).from('users').select('id,full_name').in('id', personIds)
    : { data: [] }
  const names = new Map((people ?? []).map((person: { id: string; full_name: string | null }) => [person.id, person.full_name]))

  const photoPath = evidence.photo_path
  const signaturePath = kind === 'handover'
    ? evidence.supplier_signature_path
    : evidence.signature_path
  if (!photoPath || !signaturePath) throw new Error('A prova não contém todas as imagens obrigatórias.')

  const [photo, signature] = await Promise.all([
    signedImage(bucket, photoPath),
    signedImage(bucket, signaturePath),
  ])

  const doc = new jsPDF({ unit: 'mm', format: 'a4' })
  const margin = 16
  const width = 210 - margin * 2
  let y = 18
  await addOfficialAgriLinkLogo(doc, margin, 8, 25, 17)
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(16)
  doc.setTextColor(25, 45, 34)
  doc.text('AgriLink', margin + 30, y)
  y += 7
  doc.setFontSize(11)
  doc.text(kind === 'handover' ? 'Nota de entrega ao motorista' : 'Comprovativo de entrega ao comprador', margin + 30, y)
  y += 10
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(8.5)
  doc.text(`Carga: ${freightLoadId}`, margin, y)
  y += 6
  doc.text(`Documento emitido em: ${dateTime(new Date().toISOString())}`, margin, y)
  y += 8
  doc.setDrawColor(215, 224, 215)
  doc.line(margin, y, 210 - margin, y)
  y += 9

  const addLine = (label: string, value: unknown) => {
    const text = `${label}: ${value == null || value === '' ? '—' : String(value)}`
    const lines = doc.splitTextToSize(text, width) as string[]
    doc.setFont('helvetica', 'bold')
    doc.text(lines, margin, y)
    y += lines.length * 4.6 + 1
  }

  addLine('Produto', load?.product_name ?? '—')
  addLine('Quantidade de referência', load?.weight_kg != null ? `${load.weight_kg} kg` : '—')
  addLine('Origem', load?.origin_label ?? '—')
  addLine('Destino', load?.destination_label ?? '—')
  addLine('Comprador', names.get(load?.buyer_id) || '—')
  addLine('Fornecedor', names.get(load?.supplier_id) || '—')
  addLine('Motorista', names.get(load?.driver_id) || '—')
  addLine('Destinatário / recebedor', evidence.recipient_name)
  if (kind === 'handover') {
    addLine('Quantidade entregue', `${evidence.product_quantity_kg} kg`)
    addLine('Estado / observações', evidence.condition_notes ?? 'Sem observações')
    addLine('Registo do fornecedor', dateTime(evidence.supplier_submitted_at ?? evidence.created_at))
    addLine('Confirmação do motorista', dateTime(evidence.driver_acknowledged_at))
  } else {
    addLine('Entrega comunicada em', dateTime(evidence.delivered_at ?? evidence.created_at))
  }
  addLine('Coordenadas GPS', evidence.latitude != null && evidence.longitude != null
    ? `${Number(evidence.latitude).toFixed(6)}, ${Number(evidence.longitude).toFixed(6)}`
    : 'Não capturadas')
  addLine('Precisão GPS', evidence.accuracy_m != null ? `${Number(evidence.accuracy_m).toFixed(1)} m` : '—')

  y += 5
  if (y + 66 > 280) {
    doc.addPage()
    y = 24
  }
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(10)
  doc.text('Fotografia da prova', margin, y)
  doc.text(kind === 'handover' ? 'Assinatura do fornecedor' : 'Assinatura do destinatário', 108, y)
  y += 4
  doc.addImage(photo, 'JPEG', margin, y, 82, 58, undefined, 'FAST')
  doc.addImage(signature, 'JPEG', 108, y, 82, 58, undefined, 'FAST')
  y += 64
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(7.5)
  doc.setTextColor(90, 100, 94)
  const note = 'Documento gerado pela AgriLink a partir dos registos e ficheiros de evidência guardados na plataforma. A emissão deste PDF não substitui a confirmação final de recepção pelo comprador.'
  doc.text(doc.splitTextToSize(note, width), margin, Math.min(y, 276))

  const suffix = kind === 'handover' ? 'recolha' : 'entrega'
  downloadPdf(doc, `agrilink-${suffix}-${freightLoadId.slice(0, 8)}.pdf`)
}
