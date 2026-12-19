import { supabase } from '../../integrations/supabase/client'

export interface FreightDeliveryEvidenceInput {
  freightLoadId: string
  recipientName: string
  photoPath: string
  signaturePath: string
  latitude: number | null
  longitude: number | null
  accuracyMeters: number | null
}

/**
 * @deprecated A supplier handover is no longer a timestamp-only action.
 * Use SupplierHandoverEvidenceForm to upload the photo, quantity and signature,
 * then let the assigned driver acknowledge the evidence.
 */
export async function confirmSupplierHandover(_freightLoadId: string): Promise<never> {
  throw new Error('SUPPLIER_HANDOVER_EVIDENCE_REQUIRED')
}

/** Persists delivery evidence and transitions the load to delivered atomically. */
export async function submitFreightDeliveryEvidence(input: FreightDeliveryEvidenceInput) {
  if (!input.freightLoadId || !input.recipientName.trim() || !input.photoPath || !input.signaturePath) {
    throw new Error('DELIVERY_EVIDENCE_FIELDS_REQUIRED')
  }

  const hasLatitude = input.latitude !== null && Number.isFinite(input.latitude)
  const hasLongitude = input.longitude !== null && Number.isFinite(input.longitude)
  if (hasLatitude !== hasLongitude) throw new Error('DELIVERY_GPS_COORDINATES_INCOMPLETE')
  if (hasLatitude && (input.latitude! < -90 || input.latitude! > 90 || input.longitude! < -180 || input.longitude! > 180)) {
    throw new Error('DELIVERY_GPS_COORDINATES_INVALID')
  }
  if (input.accuracyMeters !== null && (!Number.isFinite(input.accuracyMeters) || input.accuracyMeters < 0 || input.accuracyMeters > 100000)) {
    throw new Error('DELIVERY_GPS_ACCURACY_INVALID')
  }

  const { data, error } = await (supabase as any).rpc('submit_freight_delivery_evidence', {
    p_freight_load_id: input.freightLoadId,
    p_recipient_name: input.recipientName.trim(),
    p_photo_path: input.photoPath,
    p_signature_path: input.signaturePath,
    p_latitude: hasLatitude ? input.latitude : null,
    p_longitude: hasLongitude ? input.longitude : null,
    p_accuracy_m: input.accuracyMeters,
  })

  if (error) throw error
  if (!data) throw new Error('DELIVERY_EVIDENCE_NOT_CONFIRMED')
  return data as string
}
