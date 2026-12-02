import { beforeEach, describe, expect, it, vi } from 'vitest'
import { supabase } from '../../integrations/supabase/client'
import { fetchConfirmedPaymentReceipt, fetchConfirmedPaymentReceiptIds } from './confirmedPaymentReceipt'

vi.mock('../../integrations/supabase/client', () => ({
  supabase: { rpc: vi.fn() },
}))

const rpc = vi.mocked(supabase.rpc)

describe('confirmed marketplace payment receipt', () => {
  beforeEach(() => rpc.mockReset())

  it('requests a receipt for the selected purchase from the reconciliation-gated RPC', async () => {
    const receipt = { receipt_number: 'AGR-PAY-123' }
    rpc.mockResolvedValueOnce({ data: receipt, error: null } as never)

    await expect(fetchConfirmedPaymentReceipt('order-1')).resolves.toEqual(receipt)
    expect(rpc).toHaveBeenCalledWith('get_confirmed_authorized_payment_receipt', {
      p_pre_order_id: 'order-1',
    })
  })

  it('surfaces the server rejection when the bank credit is not reconciled', async () => {
    rpc.mockResolvedValueOnce({ data: null, error: new Error('PAYMENT_NOT_RECONCILED') } as never)
    await expect(fetchConfirmedPaymentReceipt('order-1')).rejects.toThrow('PAYMENT_NOT_RECONCILED')
  })

  it('lists only purchases eligible for a reconciled AgriLink receipt', async () => {
    rpc.mockResolvedValueOnce({ data: ['order-1'], error: null } as never)
    await expect(fetchConfirmedPaymentReceiptIds()).resolves.toEqual(['order-1'])
    expect(rpc).toHaveBeenCalledWith('get_my_confirmed_authorized_payment_receipt_ids')
  })
})
