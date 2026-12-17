import { supabase } from '../../integrations/supabase/client'

export type FinancialReceiptType = 'p2p' | 'payment_reconciliation' | 'marketplace_payout'

async function sha256Hex(blob: Blob) {
  const bytes = await blob.arrayBuffer()
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes)
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('').toUpperCase()
}

/**
 * Archives a generated PDF in the private financial-receipts bucket.
 * The archive row is created only after Storage confirms the upload.
 */
export async function archiveFinancialReceipt(input: {
  receiptType: FinancialReceiptType
  entityId: string
  receiptNumber: string
  pdf: Blob
}) {
  if (input.pdf.type !== 'application/pdf') throw new Error('O arquivo do comprovativo deve ser PDF.')

  const { data: authData, error: authError } = await supabase.auth.getUser()
  if (authError) throw authError
  const userId = authData.user?.id
  if (!userId) throw new Error('Inicie sessão para arquivar o comprovativo.')

  const safeReceiptNumber = input.receiptNumber.replace(/[^a-zA-Z0-9_-]/g, '_')
  const digest = await sha256Hex(input.pdf)
  const storagePath = `${userId}/${input.receiptType}/${input.entityId}/${safeReceiptNumber}-${digest.slice(0, 12)}-${crypto.randomUUID()}.pdf`

  const { error: uploadError } = await supabase.storage
    .from('financial-receipts')
    .upload(storagePath, input.pdf, {
      contentType: 'application/pdf',
      upsert: false,
      cacheControl: '3600',
    })
  if (uploadError) throw uploadError

  const { data, error } = await (supabase as any).rpc('archive_financial_receipt', {
    p_receipt_type: input.receiptType,
    p_entity_id: input.entityId,
    p_storage_path: storagePath,
    p_sha256: digest,
  })
  if (error) {
    // The bucket policy permits the owner to remove only an object that was not archived.
    await supabase.storage.from('financial-receipts').remove([storagePath]).catch(() => undefined)
    throw error
  }
  return { archiveId: data as string, storagePath, sha256: digest }
}

/** Returns a short-lived URL after Storage RLS validates the caller's relationship. */
export async function getArchivedFinancialReceiptUrl(storagePath: string) {
  const { data, error } = await supabase.storage
    .from('financial-receipts')
    .createSignedUrl(storagePath, 60)
  if (error) throw error
  return data.signedUrl
}

export async function listArchivedFinancialReceipts(receiptType: FinancialReceiptType, entityId: string) {
  const { data, error } = await (supabase as any)
    .from('financial_receipt_archives')
    .select('id,receipt_type,entity_id,storage_path,sha256,created_at')
    .eq('receipt_type', receiptType)
    .eq('entity_id', entityId)
    .order('created_at', { ascending: false })
  if (error) throw error
  return data ?? []
}

export async function downloadArchivedFinancialReceipt(storagePath: string, fileName = 'agrilink-comprovativo.pdf') {
  const { data, error } = await supabase.storage.from('financial-receipts').download(storagePath)
  if (error) throw error
  const url = URL.createObjectURL(data)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = fileName
  anchor.style.display = 'none'
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 30_000)
}
