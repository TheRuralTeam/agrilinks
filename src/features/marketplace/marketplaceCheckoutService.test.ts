import { beforeEach, describe, expect, it, vi } from 'vitest'
import { supabase } from '../../integrations/supabase/client'
import {
  createAuthorizedRecipientPaymentIntent,
  confirmFreightReceipt,
  getMarketplaceCheckoutSummary,
  getMarketplacePaymentRecipients,
  submitAuthorizedRecipientPaymentProof,
} from './marketplaceCheckoutService'

vi.mock('../../integrations/supabase/client', () => ({
  supabase: {
    rpc: vi.fn(),
  },
}))

const rpc = vi.mocked(supabase.rpc)

describe('marketplace checkout contract', () => {
  beforeEach(() => {
    rpc.mockReset()
    window.sessionStorage.clear()
  })

  it('returns the first checkout summary and rejects backend summary errors', async () => {
    rpc.mockResolvedValueOnce({
      data: [{
        pre_order_id: 'pre-order-1',
        product_total: 1000,
        freight_total: 100,
        total: 1100,
        currency: 'AOA',
        payment_ready: false,
        reason: 'WAITING_FREIGHT_NEGOTIATION',
      }],
      error: null,
    } as never)

    await expect(getMarketplaceCheckoutSummary('pre-order-1')).resolves.toMatchObject({
      total: 1100,
      currency: 'AOA',
      payment_ready: false,
      reason: 'WAITING_FREIGHT_NEGOTIATION',
    })
    expect(rpc).toHaveBeenCalledWith('get_marketplace_checkout_summary', {
      p_pre_order_id: 'pre-order-1',
    })

    rpc.mockResolvedValueOnce({ data: null, error: new Error('RPC unavailable') } as never)
    await expect(getMarketplaceCheckoutSummary('pre-order-1')).rejects.toThrow('RPC unavailable')
  })

  it('does not expose recipients unless the RPC returns authorised rows', async () => {
    rpc.mockResolvedValueOnce({ data: [], error: null } as never)
    await expect(getMarketplacePaymentRecipients('pre-order-1')).resolves.toEqual([])
    expect(rpc).toHaveBeenCalledWith('get_marketplace_payment_recipients', {
      p_pre_order_id: 'pre-order-1',
    })

    rpc.mockResolvedValueOnce({ data: null, error: new Error('Recipient lookup denied') } as never)
    await expect(getMarketplacePaymentRecipients('pre-order-1')).rejects.toThrow('Recipient lookup denied')
  })

  it('creates an authorised transfer intent with one stable session idempotency key', async () => {
    rpc.mockResolvedValue({
      data: [{
        intent_id: 'intent-1',
        pre_order_id: 'pre-order-1',
        amount: 1100,
        currency: 'AOA',
        status: 'pending',
        recipient_id: 'recipient-1',
        recipient_name: 'AgriLink',
        account_identifier: 'AO06 0000 0000',
      }],
      error: null,
    } as never)

    await expect(createAuthorizedRecipientPaymentIntent('pre-order-1', 'recipient-1'))
      .resolves.toMatchObject({ intent_id: 'intent-1', amount: 1100, currency: 'AOA' })

    const firstCall = rpc.mock.calls[0]
    const firstKey = (firstCall[1] as { p_idempotency_key: string }).p_idempotency_key
    expect(firstKey).toMatch(/^[0-9a-f-]{36}$/i)

    await createAuthorizedRecipientPaymentIntent('pre-order-1', 'recipient-1')
    const secondKey = (rpc.mock.calls[1][1] as { p_idempotency_key: string }).p_idempotency_key
    expect(secondKey).toBe(firstKey)
  })

  it('rotates the idempotency key when the previous intent is terminal', async () => {
    const intent = {
      intent_id: 'intent-1',
      pre_order_id: 'pre-order-1',
      amount: 1100,
      currency: 'AOA',
      status: 'expired',
      recipient_id: 'recipient-1',
      recipient_name: 'AgriLink',
      account_identifier: 'AO06 0000 0000',
    }

    rpc
      .mockResolvedValueOnce({ data: [intent], error: null } as never)
      .mockResolvedValueOnce({ data: [{ ...intent, intent_id: 'intent-2', status: 'pending' }], error: null } as never)

    await expect(createAuthorizedRecipientPaymentIntent('pre-order-1', 'recipient-1'))
      .resolves.toMatchObject({ intent_id: 'intent-2', status: 'pending' })

    expect(rpc).toHaveBeenCalledTimes(2)
    const firstKey = (rpc.mock.calls[0][1] as { p_idempotency_key: string }).p_idempotency_key
    const retryKey = (rpc.mock.calls[1][1] as { p_idempotency_key: string }).p_idempotency_key
    expect(retryKey).not.toBe(firstKey)
  })

  it('does not create a second intent while the previous intent is processing', async () => {
    rpc.mockResolvedValueOnce({
      data: [{
        intent_id: 'intent-processing',
        pre_order_id: 'pre-order-1',
        amount: 1100,
        currency: 'AOA',
        status: 'processing',
        recipient_id: 'recipient-1',
        recipient_name: 'AgriLink',
        account_identifier: 'AO06 0000 0000',
      }],
      error: null,
    } as never)

    await expect(createAuthorizedRecipientPaymentIntent('pre-order-1', 'recipient-1'))
      .resolves.toMatchObject({ intent_id: 'intent-processing', status: 'processing' })
    expect(rpc).toHaveBeenCalledTimes(1)
  })

  it('submits proof but treats false as an expired intent instead of success', async () => {
    rpc.mockResolvedValueOnce({ data: true, error: null } as never)
    await expect(submitAuthorizedRecipientPaymentProof('intent-1', 'BANK-123', 'Transferência integral'))
      .resolves.toBe(true)
    expect(rpc).toHaveBeenCalledWith('submit_authorized_recipient_payment_proof', {
      p_intent_id: 'intent-1',
      p_transfer_reference: 'BANK-123',
      p_note: 'Transferência integral',
    })

    rpc.mockResolvedValueOnce({ data: false, error: null } as never)
    await expect(submitAuthorizedRecipientPaymentProof('intent-1', 'BANK-123'))
      .rejects.toThrow('PAYMENT_INTENT_EXPIRED')
  })

  it('calls the freight receipt RPC only with the selected load id', async () => {
    rpc.mockResolvedValueOnce({ data: null, error: null } as never)
    await expect(confirmFreightReceipt('freight-load-1')).resolves.toBe(true)
    expect(rpc).toHaveBeenCalledWith('confirm_freight_receipt', {
      p_freight_load_id: 'freight-load-1',
    })

    rpc.mockResolvedValueOnce({ data: null, error: new Error('Only the buyer can confirm receipt') } as never)
    await expect(confirmFreightReceipt('freight-load-1'))
      .rejects.toThrow('Only the buyer can confirm receipt')
  })
})
