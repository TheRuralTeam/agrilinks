import { supabase } from '../../integrations/supabase/client'

export interface AdminP2PBeneficiaryRecord {
  application_id: string | null
  user_id: string
  legal_name: string
  phone: string | null
  application_status: string
  requested_channels: string[]
  notes: string | null
  rejection_reason: string | null
  application_created_at: string
  beneficiary_id: string | null
  beneficiary_status: string
  control_status: 'active' | 'suspended' | 'banned' | null
  control_reason: string | null
  verification_level: number | null
  active_bank_accounts: number
}

export interface P2PBeneficiaryControlEvent {
  id: string
  actor_id: string
  action: 'suspended' | 'banned' | 'reinstated'
  reason: string
  created_at: string
}

export async function fetchAdminP2PBeneficiaries() {
  const { data, error } = await supabase.rpc('admin_list_p2p_beneficiaries')
  if (error) throw error
  return (data ?? []) as AdminP2PBeneficiaryRecord[]
}

export async function createP2PBeneficiaryApplicationForUser(userId: string) {
  const { data, error } = await supabase.rpc('admin_create_p2p_beneficiary_application', {
    p_user_id: userId,
  })
  if (error) throw error
  if (typeof data !== 'string' || !data) {
    throw new Error('O servidor não confirmou a criação da candidatura P2P.')
  }
  return data
}

export async function setP2PBeneficiaryControl(input: {
  beneficiaryId: string
  action: 'suspend' | 'ban' | 'reinstate'
  reason: string
}) {
  const { data, error } = await supabase.rpc('admin_set_p2p_beneficiary_control', {
    p_beneficiary_id: input.beneficiaryId,
    p_action: input.action,
    p_reason: input.reason.trim(),
  })
  if (error) throw error
  if (data !== true) throw new Error('A alteração administrativa não foi confirmada.')
}

export async function fetchP2PBeneficiaryControlHistory(beneficiaryId: string) {
  const { data, error } = await supabase.rpc('admin_list_p2p_beneficiary_control_events', {
    p_beneficiary_id: beneficiaryId,
  })
  if (error) throw error
  return (data ?? []) as P2PBeneficiaryControlEvent[]
}
