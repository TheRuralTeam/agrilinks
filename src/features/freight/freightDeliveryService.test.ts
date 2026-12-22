import { beforeEach, describe, expect, it, vi } from 'vitest'
import { supabase } from '../../integrations/supabase/client'
import {
  confirmSupplierHandover,
  submitFreightDeliveryEvidence,
} from './freightDeliveryService'

vi.mock('../../integrations/supabase/client', () => ({
  supabase: { rpc: vi.fn() },
}))

const rpc = vi.mocked(supabase.rpc)

describe('freight delivery service contract', () => {
  beforeEach(() => rpc.mockReset())

  it('rejects the legacy timestamp-only supplier handover action', async () => {
    await expect(confirmSupplierHandover('load-1')).rejects.toThrow('SUPPLIER_HANDOVER_EVIDENCE_REQUIRED')
    expect(rpc).not.toHaveBeenCalled()
  })

  it('submits recipient, evidence paths and GPS through one atomic RPC', async () => {
    rpc.mockResolvedValueOnce({ data: 'evidence-1', error: null } as never)

    await expect(submitFreightDeliveryEvidence({
      freightLoadId: 'load-1',
      recipientName: '  Destinatário  ',
      photoPath: 'load-1/driver-1/photo.jpg',
      signaturePath: 'load-1/driver-1/signature.png',
      latitude: -8.838333,
      longitude: 13.234444,
      accuracyMeters: 12,
    })).resolves.toBe('evidence-1')

    expect(rpc).toHaveBeenCalledWith('submit_freight_delivery_evidence', {
      p_freight_load_id: 'load-1',
      p_recipient_name: 'Destinatário',
      p_photo_path: 'load-1/driver-1/photo.jpg',
      p_signature_path: 'load-1/driver-1/signature.png',
      p_latitude: -8.838333,
      p_longitude: 13.234444,
      p_accuracy_m: 12,
    })
  })

  it('allows the proof to be submitted when GPS is unavailable', async () => {
    rpc.mockResolvedValueOnce({ data: 'evidence-2', error: null } as never)

    await expect(submitFreightDeliveryEvidence({
      freightLoadId: 'load-1',
      recipientName: 'Destinatário',
      photoPath: 'load-1/driver-1/photo.jpg',
      signaturePath: 'load-1/driver-1/signature.png',
      latitude: null,
      longitude: null,
      accuracyMeters: null,
    })).resolves.toBe('evidence-2')

    expect(rpc).toHaveBeenCalledWith('submit_freight_delivery_evidence', {
      p_freight_load_id: 'load-1',
      p_recipient_name: 'Destinatário',
      p_photo_path: 'load-1/driver-1/photo.jpg',
      p_signature_path: 'load-1/driver-1/signature.png',
      p_latitude: null,
      p_longitude: null,
      p_accuracy_m: null,
    })
  })

  it('rejects invalid GPS before contacting the database', async () => {
    await expect(submitFreightDeliveryEvidence({
      freightLoadId: 'load-1',
      recipientName: 'Destinatário',
      photoPath: 'load-1/driver-1/photo.jpg',
      signaturePath: 'load-1/driver-1/signature.png',
      latitude: 91,
      longitude: 13,
      accuracyMeters: null,
    })).rejects.toThrow('DELIVERY_GPS_COORDINATES_INVALID')

    expect(rpc).not.toHaveBeenCalled()
  })
})
