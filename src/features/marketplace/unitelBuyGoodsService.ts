import { supabase } from '../../integrations/supabase/client'

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const unitelKeys = new Map<string, string>()

function getUnitelIdempotencyKey(preOrderId: string, recipientId: string) {
  const storageKey = `agrilink:unitel-buygoods:${preOrderId}:${recipientId}`
  try {
    const stored = window.sessionStorage.getItem(storageKey)
    if (stored && UUID_V4.test(stored)) return stored
  } catch {
    // In-memory fallback below.
  }
  const existing = unitelKeys.get(storageKey)
  if (existing) return existing
  const key = crypto.randomUUID()
  unitelKeys.set(storageKey, key)
  try {
    window.sessionStorage.setItem(storageKey, key)
  } catch {
    // Keep the key for this page lifetime.
  }
  return key
}

export interface UnitelBuyGoodsInitiation {
  status: 'accepted_pending' | 'failed' | 'reconciliation_required' | 'processing' | 'awaiting_agrilink_reconciliation'
  payment_intent_id: string
  originator_conversation_id: string
  conversation_id: string | null
  amount: string | number
  currency: string
  message: string
}

export async function initiateUnitelBuyGoodsPayment(
  preOrderId: string,
  recipientId: string,
  customerMsisdn: string,
) {
  const { data, error } = await supabase.functions.invoke('unitel-buygoods-initiate', {
    body: {
      pre_order_id: preOrderId,
      recipient_id: recipientId,
      idempotency_key: getUnitelIdempotencyKey(preOrderId, recipientId),
      customer_msisdn: customerMsisdn,
    },
  })
  if (error) throw error
  if (!data?.payment_intent_id) throw new Error(data?.error ?? 'UNITEL_PAYMENT_INTENT_NOT_RETURNED')
  return data as UnitelBuyGoodsInitiation
}

export interface UnitelBuyGoodsStatus {
  status: 'processing' | 'awaiting_agrilink_reconciliation' | 'reconciliation_required'
  payment_intent_id: string
  originator_conversation_id: string | null
  unitel_transaction_status: string | null
  receipt_number: string | null
  amount?: string | number
  currency?: string
  message: string
}

export async function checkUnitelBuyGoodsPaymentStatus(paymentIntentId: string) {
  const { data, error } = await supabase.functions.invoke('unitel-buygoods-status', {
    body: { payment_intent_id: paymentIntentId },
  })
  if (error) throw error
  if (!data?.payment_intent_id) throw new Error(data?.error ?? 'UNITEL_STATUS_NOT_RETURNED')
  return data as UnitelBuyGoodsStatus
}
