import { supabase } from '../../integrations/supabase/client'

export interface MarketplaceCheckoutSummary {
  pre_order_id: string
  product_total: number
  freight_total: number
  total: number
  currency: string
  payment_ready: boolean
  reason: string
}

const fallbackIdempotencyKeys = new Map<string, string>()
const UUID_V4_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

function marketplacePaymentStorageKey(preOrderId: string, providerId: string) {
  return `agrilink:marketplace-payment:${providerId}:${preOrderId}`
}

function getMarketplacePaymentIdempotencyKey(preOrderId: string, providerId: string) {
  const storageKey = marketplacePaymentStorageKey(preOrderId, providerId)
  try {
    const storedKey = window.sessionStorage.getItem(storageKey)
    if (storedKey && UUID_V4_PATTERN.test(storedKey)) return storedKey
  } catch {
    // Keep an in-memory fallback when browser storage is unavailable.
  }

  const fallbackKey = fallbackIdempotencyKeys.get(storageKey)
  if (fallbackKey) return fallbackKey

  const key = crypto.randomUUID()
  fallbackIdempotencyKeys.set(storageKey, key)
  try {
    window.sessionStorage.setItem(storageKey, key)
  } catch {
    // The in-memory key still protects retries within this page lifetime.
  }
  return key
}

function rotateMarketplacePaymentIdempotencyKey(preOrderId: string, providerId: string) {
  const storageKey = marketplacePaymentStorageKey(preOrderId, providerId)
  const key = crypto.randomUUID()
  fallbackIdempotencyKeys.set(storageKey, key)
  try {
    window.sessionStorage.setItem(storageKey, key)
  } catch {
    // The in-memory key remains available for the next retry.
  }
  return key
}

export async function getMarketplaceCheckoutSummary(preOrderId: string) {
  const { data, error } = await supabase.rpc('get_marketplace_checkout_summary', {
    p_pre_order_id: preOrderId,
  })
  if (error) throw error
  return (Array.isArray(data) ? data[0] : data) as MarketplaceCheckoutSummary | null
}

export async function createMarketplacePaymentIntent(
  preOrderId: string,
  providerId: string,
) {
  const { data, error } = await supabase.functions.invoke(
    'create-marketplace-payment-intent',
    {
      body: {
        pre_order_id: preOrderId,
        provider_id: providerId,
        idempotency_key: getMarketplacePaymentIdempotencyKey(preOrderId, providerId),
      },
    },
  )

  if (error) throw error
  return data as {
    intent_id: string
    pre_order_id: string
    amount: string
    currency: string
    status: string
    checkout_url: string | null
  }
}


export interface AuthorizedPaymentRecipient {
  id: string
  display_name: string
  channel: 'bank_transfer' | 'multicaixa_express' | 'unitel_money' | 'afrimoney' | 'paypay'
  account_identifier: string
  account_holder: string
  instructions: string | null
  currency: string
}

export async function getMarketplacePaymentRecipients(preOrderId: string) {
  const { data, error } = await supabase.rpc('get_marketplace_payment_recipients', {
    p_pre_order_id: preOrderId,
  })
  if (error) throw error
  return (data ?? []) as AuthorizedPaymentRecipient[]
}

export async function createAuthorizedRecipientPaymentIntent(
  preOrderId: string,
  recipientId: string,
) {
  const providerId = `agrilink_authorized_recipient:${recipientId}`
  const request = (idempotencyKey: string) =>
    supabase.rpc('create_authorized_recipient_payment_intent', {
      p_pre_order_id: preOrderId,
      p_recipient_id: recipientId,
      p_idempotency_key: idempotencyKey,
    })

  let result = await request(getMarketplacePaymentIdempotencyKey(preOrderId, providerId))
  if (result.error) throw result.error

  let intent = (Array.isArray(result.data) ? result.data[0] : result.data) as {
    intent_id: string
    pre_order_id: string
    amount: number
    currency: string
    status: string
    recipient_id: string
    recipient_name: string
    account_identifier: string
  } | null

  // The server correctly returns an existing intent for an idempotency key.
  // Rotate only terminal intents so an expired/failed transfer can be retried,
  // while pending/processing requests remain protected from duplicate creation.
  const terminalStatuses = new Set(['expired', 'failed', 'cancelled', 'canceled'])
  if (intent && terminalStatuses.has(intent.status.toLowerCase())) {
    result = await request(rotateMarketplacePaymentIdempotencyKey(preOrderId, providerId))
    if (result.error) throw result.error
    intent = (Array.isArray(result.data) ? result.data[0] : result.data) as typeof intent
  }

  if (!intent) throw new Error('PAYMENT_INTENT_NOT_RETURNED')
  return intent
}

export async function submitAuthorizedRecipientPaymentProof(
  intentId: string,
  transferReference: string,
  note?: string,
) {
  const { data, error } = await supabase.rpc('submit_authorized_recipient_payment_proof', {
    p_intent_id: intentId,
    p_transfer_reference: transferReference,
    ...(note !== undefined ? { p_note: note } : {}),
  })
  if (error) throw error
  if (data !== true) throw new Error('PAYMENT_INTENT_EXPIRED')
  return data as boolean
}

export async function confirmFreightReceipt(freightLoadId: string) {
  const { error } = await supabase.rpc('confirm_freight_receipt', {
    p_freight_load_id: freightLoadId,
  })
  if (error) throw error
  return true
}
