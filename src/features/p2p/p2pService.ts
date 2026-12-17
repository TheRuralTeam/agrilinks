import { supabase } from '../../integrations/supabase/client'

export const MAX_P2P_PAYMENT_PROOF_BYTES = 3 * 1024 * 1024

export type P2PPaymentChannel = 'bank_transfer' | 'multicaixa_express' | 'unitel_money' | 'afrimoney' | 'paypay'

export interface P2PApplication {
  id: string
  user_id: string
  status: string
  legal_name: string
  phone: string | null
  requested_channels: string[]
  notes: string | null
  rejection_reason: string | null
  created_at: string
  reviewed_at: string | null
  invited_by: string | null
  user_consent_at: string | null
}

export interface P2PBeneficiary {
  id: string
  user_id: string
  status: string
  verification_level: number
  availability_status: 'online' | 'busy' | 'offline'
  per_transaction_limit: number
  daily_limit: number
  monthly_limit: number
  simultaneous_limit: number
  completion_rate: number
  completed_count: number
  cancelled_count: number
  dispute_count: number
  average_completion_seconds: number
}

export interface P2PAccount {
  id: string
  beneficiary_id: string
  channel: P2PPaymentChannel
  account_identifier: string
  account_holder: string
  currency: string
  instructions: string | null
  max_amount: number
  active: boolean
  verified_at: string | null
}

export interface PendingP2PBankAccount {
  account_id: string
  beneficiary_id: string
  user_id: string
  legal_name: string
  account_holder: string
  account_identifier: string
  currency: string
  max_amount: number
  submitted_at: string
}

export async function fetchP2PManualBankEnabled() {
  const { data, error } = await supabase.rpc('is_p2p_manual_bank_enabled')
  if (error) throw error
  return data === true
}

export async function fetchP2PBeneficiaryOnboardingEnabled() {
  const { data, error } = await supabase.rpc('is_p2p_beneficiary_onboarding_enabled')
  if (error) throw error
  return data === true
}

export async function reviewP2PBeneficiaryApplication(input: {
  applicationId: string
  decision: 'approved' | 'rejected'
  verificationLevel?: 1 | 2 | 3
  evidenceReference?: string
  reason?: string
}) {
  const { data, error } = await supabase.rpc('admin_review_p2p_beneficiary_application_with_level', {
    p_application_id: input.applicationId,
    p_decision: input.decision,
    ...(input.verificationLevel !== undefined ? { p_verification_level: input.verificationLevel } : {}),
    ...(input.evidenceReference !== undefined ? { p_evidence_reference: input.evidenceReference.trim() } : {}),
    ...(input.reason !== undefined ? { p_reason: input.reason.trim() || undefined } : {}),
  })
  if (error) throw error
  return data as string
}

export interface P2PPaymentInstructions {
  id: string
  beneficiary_id: string
  beneficiary_legal_name: string
  channel: P2PPaymentChannel
  account_identifier: string
  account_holder: string
  currency: string
  instructions: string | null
}

export interface P2POrder {
  id: string
  buyer_id: string
  pre_order_id: string | null
  beneficiary_id: string | null
  beneficiary_account_id: string | null
  amount: number
  currency: string
  payment_channel: P2PPaymentChannel
  status: string
  transfer_reference: string | null
  buyer_payment_proof_path: string | null
  buyer_payment_proof_uploaded_at: string | null
  beneficiary_receipt_confirmed_by: string | null
  beneficiary_receipt_confirmed_at: string | null
  expires_at: string
  created_at: string
}

export interface P2PFundTrace {
  p2p_order_id: string
  payment_intent_id: string
  buyer_id: string
  beneficiary_id: string
  beneficiary_account_id: string
  source_bank_name: string | null
  source_account_last4: string | null
  source_holder_declared: string | null
  source_transfer_reference: string
  source_transfer_at: string | null
  source_verification_status: 'declared' | 'unknown'
  destination_account_identifier: string
  destination_account_last4: string
  destination_holder: string
  destination_currency: string
  destination_account_verified_at: string | null
  credit_verification_status: 'pending' | 'confirmed' | 'unknown'
  bank_credit_reference: string | null
  bank_evidence_reference: string | null
  credited_amount: number | null
  credited_at: string | null
  reconciled_by: string | null
  reconciled_at: string | null
}

export interface P2PDispute {
  id: string
  p2p_order_id: string
  status: 'open' | 'under_review' | 'resolved_buyer' | 'resolved_beneficiary'
  assigned_to: string | null
  assigned_at: string | null
  assigned_by?: string | null
  assignment_note?: string | null
}

export interface P2PDisputeEvidence {
  id: string
  dispute_id: string
  p2p_order_id: string
  uploaded_by: string
  evidence_type: 'buyer_reaffirmation' | 'beneficiary_statement'
  object_path: string
  mime_type: string
  file_size_bytes: number
  note: string | null
  created_at: string
}

export interface P2PMatch {
  id: string
  p2p_order_id: string
  beneficiary_id: string
  score: number
  status: string
  offered_at: string
  responded_at: string | null
}

export async function submitP2PBeneficiaryApplication(input: {
  legalName: string
  phone?: string
  channels: P2PPaymentChannel[]
  notes?: string
}) {
  if (!input.phone?.trim()) throw new Error('O telefone é obrigatório para solicitar a aprovação P2P.')
  const { data, error } = await supabase.rpc('submit_p2p_beneficiary_application', {
    p_legal_name: input.legalName,
    p_phone: input.phone.trim(),
    p_requested_channels: input.channels,
    ...(input.notes !== undefined ? { p_notes: input.notes } : {}),
  })
  if (error) throw error
  return data as string
}

export async function fetchMyP2PApplication() {
  const { data, error } = await supabase
    .from('p2p_beneficiary_applications')
    .select('id,user_id,status,legal_name,phone,requested_channels,notes,rejection_reason,created_at,reviewed_at,invited_by,user_consent_at')
    .order('created_at', { ascending: false })
    .limit(1)
  if (error) throw error
  return (data?.[0] ?? null) as P2PApplication | null
}

export async function fetchMyP2PBeneficiary() {
  const { data, error } = await supabase
    .from('p2p_beneficiaries')
    .select('id,user_id,status,verification_level,availability_status,per_transaction_limit,daily_limit,monthly_limit,simultaneous_limit,completion_rate,completed_count,cancelled_count,dispute_count,average_completion_seconds')
    .limit(1)
    .maybeSingle()
  if (error) throw error
  return data as P2PBeneficiary | null
}

export async function fetchMyP2PAccounts(beneficiaryId: string) {
  const { data, error } = await supabase
    .from('p2p_beneficiary_accounts')
    .select('id,beneficiary_id,channel,account_identifier,account_holder,currency,instructions,max_amount,active,verified_at')
    .eq('beneficiary_id', beneficiaryId)
    .order('created_at', { ascending: false })
  if (error) throw error
  return (data ?? []) as P2PAccount[]
}

export async function fetchMyP2POrders(beneficiaryId?: string) {
  const { data, error } = await supabase.rpc('get_my_p2p_operations')
  if (error) throw error
  const orders = (data ?? []) as P2POrder[]
  return beneficiaryId ? orders.filter((order) => order.beneficiary_id === beneficiaryId) : orders
}

export async function fetchMyP2POrdersPage(input?: {
  limit?: number
  beforeCreatedAt?: string | null
  beforeId?: string | null
}) {
  const { data, error } = await (supabase as any).rpc('get_my_p2p_operations_page', {
    p_limit: input?.limit ?? 50,
    p_before_created_at: input?.beforeCreatedAt ?? null,
    p_before_id: input?.beforeId ?? null,
  })
  if (error) throw error
  return (data ?? []) as P2POrder[]
}

export async function fetchP2PPaymentAccount(accountId: string) {
  const { data, error } = await supabase
    .from('p2p_beneficiary_accounts')
    .select('id,beneficiary_id,channel,account_identifier,account_holder,currency,instructions,max_amount,active,verified_at')
    .eq('id', accountId)
    .maybeSingle()
  if (error) throw error
  return data as P2PAccount | null
}

export async function fetchP2POrderPaymentInstructions(orderId: string) {
  const { data, error } = await supabase.rpc('get_p2p_order_payment_instructions', {
    p_p2p_order_id: orderId,
  })
  if (error) throw error
  return (Array.isArray(data) ? data[0] : data) as P2PPaymentInstructions | null
}

export async function confirmP2PDestinationMatch(orderId: string) {
  const { data, error } = await supabase.rpc('confirm_p2p_destination_match', {
    p_p2p_order_id: orderId,
  })
  if (error) throw error
  if (data !== true) throw new Error('P2P_DESTINATION_MATCH_CONFIRMATION_FAILED')
  return true
}

export async function submitP2PBankAccount(input: {
  accountIdentifier: string
  accountHolder: string
  instructions?: string
  maxAmount?: number
}) {
  const { data, error } = await supabase.rpc('submit_p2p_beneficiary_bank_account', {
    p_account_identifier: input.accountIdentifier.trim(),
    p_account_holder: input.accountHolder.trim(),
    ...(input.instructions !== undefined ? { p_instructions: input.instructions.trim() || undefined } : {}),
    p_max_amount: input.maxAmount ?? 0,
  })
  if (error) throw error
  return data as string
}

export async function fetchPendingP2PBankAccounts() {
  const { data, error } = await supabase.rpc('admin_list_pending_p2p_bank_accounts')
  if (error) throw error
  return (data ?? []) as PendingP2PBankAccount[]
}

export async function verifyP2PBankAccount(
  accountId: string,
  evidenceReference: string,
  reviewerNote?: string,
) {
  const { data, error } = await supabase.rpc('admin_verify_p2p_bank_account', {
    p_account_id: accountId,
    p_evidence_reference: evidenceReference.trim(),
    ...(reviewerNote !== undefined ? { p_reviewer_note: reviewerNote.trim() || undefined } : {}),
  })
  if (error) throw error
  if (data !== true) throw new Error('P2P_BANK_ACCOUNT_VERIFICATION_FAILED')
  return true
}

export async function setP2PBeneficiaryAvailability(status: 'online' | 'busy' | 'offline') {
  const { data, error } = await supabase.rpc('set_p2p_beneficiary_availability', { p_status: status })
  if (error) throw error
  if (data !== true) throw new Error('P2P_BENEFICIARY_NOT_ACTIVE')
  return true
}

export async function fetchMyP2PMatches(beneficiaryId: string) {
  const { data, error } = await supabase
    .from('p2p_matches')
    .select('id,p2p_order_id,beneficiary_id,score,status,offered_at,responded_at')
    .eq('beneficiary_id', beneficiaryId)
    .eq('status', 'offered')
    .order('offered_at', { ascending: false })
  if (error) throw error
  return (data ?? []) as P2PMatch[]
}

export async function acceptP2PMatch(matchId: string) {
  const { data, error } = await supabase.rpc('accept_p2p_match', { p_match_id: matchId })
  if (error) throw error
  return data as string
}

export async function confirmP2PPaymentReceived(orderId: string, note?: string) {
  const { data, error } = await supabase.rpc('confirm_p2p_payment_received', {
    p_p2p_order_id: orderId,
    ...(note !== undefined ? { p_note: note } : {}),
  })
  if (error) throw error
  return data as string
}

export async function submitP2PPaymentTrace(input: {
  orderId: string
  transferReference: string
  sourceBankName: string
  sourceAccountLast4: string
  sourceHolderDeclared: string
  sourceTransferAt: string
  proofFile: File
  note?: string
}) {
  const sourceTransferAt = new Date(input.sourceTransferAt)
  const allowedProofTypes: Record<string, string> = {
    'application/pdf': 'pdf',
    'image/jpeg': 'jpg',
    'image/png': 'png',
    'image/webp': 'webp',
  }
  if (
    !input.transferReference.trim()
    || !input.sourceBankName.trim()
    || !/^[A-Za-z0-9]{4}$/.test(input.sourceAccountLast4.trim())
    || !input.sourceHolderDeclared.trim()
    || !Number.isFinite(sourceTransferAt.getTime())
    || !input.proofFile
    || !allowedProofTypes[input.proofFile.type]
    || input.proofFile.size <= 0
    || input.proofFile.size > MAX_P2P_PAYMENT_PROOF_BYTES
  ) {
    throw new Error('P2P_SOURCE_TRACE_AND_VALID_PAYMENT_PROOF_REQUIRED: anexe PDF, JPG, PNG ou WebP até 3 MB.')
  }
  await assertDisputeEvidenceFileSignature(input.proofFile)

  const { data: authData, error: authError } = await supabase.auth.getUser()
  if (authError) throw authError
  if (!authData.user) throw new Error('AUTH_REQUIRED')

  const proofPath = `${input.orderId}/${authData.user.id}/${crypto.randomUUID()}.${allowedProofTypes[input.proofFile.type]}`
  const storage = supabase.storage.from('p2p-payment-proofs')
  const { error: uploadError } = await storage.upload(proofPath, input.proofFile, {
    contentType: input.proofFile.type,
    upsert: false,
  })
  if (uploadError) throw uploadError

  const { data, error } = await supabase.rpc('submit_p2p_payment_trace_with_proof', {
    p_p2p_order_id: input.orderId,
    p_transfer_reference: input.transferReference.trim(),
    p_source_bank_name: input.sourceBankName.trim(),
    p_source_account_last4: input.sourceAccountLast4.trim().toUpperCase(),
    p_source_holder_declared: input.sourceHolderDeclared.trim(),
    p_source_transfer_at: sourceTransferAt.toISOString(),
    p_proof_path: proofPath,
    ...(input.note !== undefined ? { p_note: input.note.trim() || undefined } : {}),
  })
  if (error) {
    const { error: cleanupError } = await storage.remove([proofPath])
    if (cleanupError) {
      throw new Error(`${error.message}; o comprovativo enviado não pôde ser removido: ${cleanupError.message}`)
    }
    throw error
  }
  return data as string
}

export async function createP2PPaymentProofLink(proofPath: string) {
  const { data, error } = await supabase.storage
    .from('p2p-payment-proofs')
    .createSignedUrl(proofPath, 60)
  if (error) throw error
  return data.signedUrl
}

export async function fetchP2PFundTrace(orderId: string) {
  const { data, error } = await supabase.rpc('get_p2p_fund_trace', {
    p_p2p_order_id: orderId,
  })
  if (error) throw error
  return (Array.isArray(data) ? data[0] : data) as P2PFundTrace | null
}

export async function openP2PDispute(orderId: string, reason: string) {
  const { data, error } = await supabase.rpc('open_p2p_dispute', {
    p_p2p_order_id: orderId,
    p_reason: reason,
  })
  if (error) throw error
  return data as string
}

export async function fetchP2PDisputeForPurchase(preOrderId: string) {
  const { data: orders, error: orderError } = await (supabase as any)
    .from('p2p_orders')
    .select('id,status')
    .eq('pre_order_id', preOrderId)
    .order('created_at', { ascending: false })
    .limit(1)
  if (orderError) throw orderError
  const order = orders?.[0] as { id: string; status: string } | undefined
  if (!order || order.status !== 'disputed') return null

  const { data, error } = await (supabase as any)
    .from('p2p_disputes')
    .select('id,p2p_order_id,status,assigned_to,assigned_at,assigned_by,assignment_note')
    .eq('p2p_order_id', order.id)
    .maybeSingle()
  if (error) throw error
  return (data ?? null) as P2PDispute | null
}

export async function fetchP2PDisputesForOrders(orderIds: string[]) {
  if (orderIds.length === 0) return [] as P2PDispute[]
  const { data, error } = await (supabase as any)
    .from('p2p_disputes')
    .select('id,p2p_order_id,status,assigned_to,assigned_at,assigned_by,assignment_note')
    .in('p2p_order_id', orderIds)
  if (error) throw error
  return (data ?? []) as P2PDispute[]
}

export async function fetchP2PDisputeEvidence(disputeId: string) {
  const { data, error } = await (supabase as any)
    .from('p2p_dispute_evidence')
    .select('id,dispute_id,p2p_order_id,uploaded_by,evidence_type,object_path,mime_type,file_size_bytes,note,created_at')
    .eq('dispute_id', disputeId)
    .order('created_at', { ascending: true })
  if (error) throw error
  return (data ?? []) as P2PDisputeEvidence[]
}

export async function createP2PDisputeEvidenceLink(objectPath: string) {
  const { data, error } = await supabase.storage
    .from('p2p-dispute-evidence')
    .createSignedUrl(objectPath, 90)
  if (error) throw error
  return data.signedUrl
}

async function readProofBlob(blob: Blob): Promise<ArrayBuffer> {
  if (typeof blob.arrayBuffer === 'function') return blob.arrayBuffer();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => reader.result instanceof ArrayBuffer ? resolve(reader.result) : reject(new Error('Não foi possível ler o ficheiro.'));
    reader.onerror = () => reject(reader.error ?? new Error('Não foi possível ler o ficheiro.'));
    reader.readAsArrayBuffer(blob);
  });
}

async function assertDisputeEvidenceFileSignature(file: File) {
  const bytes = new Uint8Array(await readProofBlob(file.slice(0, 12)))
  const startsWith = (...signature: number[]) => signature.every((value, index) => bytes[index] === value)
  let valid = false
  if (file.type === 'application/pdf') valid = new TextDecoder().decode(bytes.slice(0, 5)) === '%PDF-'
  else if (file.type === 'image/jpeg') valid = startsWith(0xff, 0xd8, 0xff)
  else if (file.type === 'image/png') valid = startsWith(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)
  else if (file.type === 'image/webp') valid = new TextDecoder().decode(bytes.slice(0, 4)) === 'RIFF'
    && new TextDecoder().decode(bytes.slice(8, 12)) === 'WEBP'
  if (!valid) throw new Error('O conteúdo do ficheiro não corresponde ao formato declarado.')
}

export async function submitP2PDisputeEvidence(input: {
  disputeId: string
  evidenceType: P2PDisputeEvidence['evidence_type']
  file: File
  note?: string
}) {
  const extensions: Record<string, string> = {
    'application/pdf': 'pdf',
    'image/jpeg': 'jpg',
    'image/png': 'png',
    'image/webp': 'webp',
  }
  const extension = extensions[input.file.type]
  if (!extension || input.file.size <= 0 || input.file.size > 10 * 1024 * 1024) {
    throw new Error('Anexe um PDF, JPG, PNG ou WebP até 10 MB.')
  }
  if (input.note && input.note.length > 1000) throw new Error('A nota não pode exceder 1.000 caracteres.')
  await assertDisputeEvidenceFileSignature(input.file)

  const { data: authData, error: authError } = await supabase.auth.getUser()
  if (authError) throw authError
  if (!authData.user) throw new Error('AUTH_REQUIRED')

  const objectPath = `${input.disputeId}/${authData.user.id}/${crypto.randomUUID()}.${extension}`
  const storage = supabase.storage.from('p2p-dispute-evidence')
  const { error: uploadError } = await storage.upload(objectPath, input.file, {
    contentType: input.file.type,
    upsert: false,
  })
  if (uploadError) throw uploadError

  const { data, error } = await (supabase as any).rpc('submit_p2p_dispute_evidence', {
    p_dispute_id: input.disputeId,
    p_evidence_type: input.evidenceType,
    p_object_path: objectPath,
    p_mime_type: input.file.type,
    p_file_size_bytes: input.file.size,
    ...(input.note?.trim() ? { p_note: input.note.trim() } : {}),
  })
  if (error) {
    const { error: cleanupError } = await storage.remove([objectPath])
    if (cleanupError) {
      throw new Error(`${error.message}; o ficheiro enviado não pôde ser removido: ${cleanupError.message}`)
    }
    throw error
  }
  return data as string
}

export async function assignP2PDisputeSupport(input: {
  disputeId: string
  agentId: string | null
  note: string
}) {
  const { data, error } = await (supabase as any).rpc('assign_p2p_dispute_support', {
    p_dispute_id: input.disputeId,
    p_agent_id: input.agentId,
    p_assignment_note: input.note.trim(),
  })
  if (error) throw error
  return data as string
}

export interface P2PSupportCase {
  dispute_id: string
  p2p_order_id: string
  dispute_status: string
  reason: string
  opened_by: string
  assigned_to: string | null
  assigned_at: string | null
  assignment_note: string | null
  created_at: string
  updated_at: string
  amount: number
  currency: string
  payment_channel: string
  order_status: string
  buyer_id: string
  beneficiary_id: string | null
  bank_reconciled_at: string | null
  bank_credit_reference: string | null
  bank_evidence_reference: string | null
  bank_credited_amount: number | null
  bank_credited_at: string | null
}

export async function fetchP2PSupportCaseQueue() {
  const { data, error } = await (supabase as any).rpc('get_p2p_support_case_queue_v2')
  if (error) throw error
  return (data ?? []) as P2PSupportCase[]
}

export async function fetchP2PSupportAgents() {
  const { data, error } = await (supabase as any).rpc('admin_list_p2p_support_agents')
  if (error) throw error
  return (data ?? []) as { agent_id: string; full_name: string }[]
}

export async function reconcileDisputedP2POrder(input: {
  orderId: string
  bankCreditReference: string
  creditedAmount: number
  creditedAt: string
  evidenceReference: string
  reviewerNote?: string
}) {
  const { data, error } = await (supabase as any).rpc('admin_reconcile_disputed_p2p_order', {
    p_p2p_order_id: input.orderId,
    p_bank_credit_reference: input.bankCreditReference.trim(),
    p_credited_amount: input.creditedAmount,
    p_credited_at: input.creditedAt,
    p_evidence_reference: input.evidenceReference.trim(),
    ...(input.reviewerNote?.trim() ? { p_reviewer_note: input.reviewerNote.trim() } : {}),
  })
  if (error) throw error
  return data as string
}

export async function resolveP2PDispute(input: {
  disputeId: string
  resolution: 'buyer' | 'beneficiary'
  resolutionNote: string
  refundReference?: string
}) {
  const { data, error } = await (supabase as any).rpc('resolve_p2p_dispute', {
    p_dispute_id: input.disputeId,
    p_resolution: input.resolution,
    p_resolution_note: input.resolutionNote.trim(),
    ...(input.refundReference?.trim() ? { p_refund_reference: input.refundReference.trim() } : {}),
  })
  if (error) throw error
  return data as string
}

export async function createP2POrder(preOrderId: string, channel: P2PPaymentChannel) {
  const { data, error } = await supabase.rpc('create_p2p_order', {
    p_pre_order_id: preOrderId,
    p_payment_channel: channel,
  })
  if (error) throw error
  return data as string
}


export async function reconcileAndCompleteP2POrder(input: {
  orderId: string
  bankCreditReference: string
  creditedAmount: number
  creditedAt: string
  evidenceReference: string
  reviewerNote?: string
}) {
  const { data, error } = await supabase.rpc('admin_reconcile_complete_p2p_order', {
    p_p2p_order_id: input.orderId,
    p_bank_credit_reference: input.bankCreditReference.trim(),
    p_credited_amount: input.creditedAmount,
    p_credited_at: input.creditedAt,
    p_evidence_reference: input.evidenceReference.trim(),
    ...(input.reviewerNote !== undefined ? { p_reviewer_note: input.reviewerNote.trim() || undefined } : {}),
  })
  if (error) throw error
  return data as string
}
