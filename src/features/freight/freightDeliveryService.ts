import { supabase } from '../../integrations/supabase/client'

export interface FreightDeliveryEvidenceInput {
  freightLoadId: string
  recipientName: string
  photoPath: string
  signaturePath: string
  latitude: number
  longitude: number
  accuracyMeters: number | null
}

/**
 * Records the supplier's physical handover through the server-side state machine.
 * The database remains authoritative for identity, payment and load-state checks.
 */
export async function confirmSupplierHandover(freightLoadId: string) {
  if (!freightLoadId) throw new Error('FREIGHT_LOAD_ID_REQUIRED')

  const { data, error } = await (supabase as any).rpc('confirm_supplier_handover', {
    p_freight_load_id: freightLoadId,
  })

  if (error) throw error
  return data as string | null
}

/**
 * Persists delivery evidence and transitions the load to delivered atomically.
 * File upload is performed by the caller before this RPC is invoked.
 */
export async function submitFreightDeliveryEvidence(input: FreightDeliveryEvidenceInput) {
  if (!input.freightLoadId || !input.recipientName.trim() || !input.photoPath || !input.signaturePath) {
    throw new Error('DELIVERY_EVIDENCE_FIELDS_REQUIRED')
  }

  if (
    !Number.isFinite(input.latitude) ||
    input.latitude < -90 ||
    input.latitude > 90 ||
    !Number.isFinite(input.longitude) ||
    input.longitude < -180 ||
    input.longitude > 180
  ) {
    throw new Error('DELIVERY_GPS_COORDINATES_INVALID')
  }

  const { data, error } = await (supabase as any).rpc('submit_freight_delivery_evidence', {
    p_freight_load_id: input.freightLoadId,
    p_recipient_name: input.recipientName.trim(),
    p_photo_path: input.photoPath,
    p_signature_path: input.signaturePath,
    p_latitude: input.latitude,
    p_longitude: input.longitude,
    p_accuracy_m: input.accuracyMeters,
  })

  if (error) throw error
  if (!data) throw new Error('DELIVERY_EVIDENCE_NOT_CONFIRMED')
  return data as string
}
