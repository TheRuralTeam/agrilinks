import { supabase } from '../../integrations/supabase/client';

export type FreightProposal = {
  id: string;
  freight_load_id: string;
  pre_order_id: string;
  buyer_id: string;
  supplier_id: string;
  driver_id: string;
  vehicle_id: string;
  driver_display_name: string;
  vehicle_display_name: string;
  product_name: string;
  weight_kg: number;
  origin_label: string;
  destination_label: string;
  currency: string;
  price: number;
  price_method: 'manual' | 'suggested';
  route_distance_km: number;
  route_duration_minutes: number;
  pickup_window_start: string | null;
  pickup_window_end: string | null;
  revision: number;
  status: 'pending' | 'selected' | 'approved' | 'rejected' | 'superseded' | 'withdrawn' | 'legacy_assigned';
  selected_at: string | null;
  supplier_responded_at: string | null;
  created_at: string;
};

async function requireProposalResult<T>(request: PromiseLike<{ data: T | null; error: { message: string } | null }>, code: string): Promise<T> {
  const { data, error } = await request;
  if (error) throw new Error(error.message || code);
  if (data == null) throw new Error(code);
  return data;
}

export async function fetchMyFreightProposals(): Promise<FreightProposal[]> {
  const rows = await requireProposalResult(
    (supabase as any).rpc('get_my_freight_proposals_with_schedule'),
    'FREIGHT_PROPOSALS_UNAVAILABLE'
  );
  return (rows ?? []) as unknown as FreightProposal[];
}

export async function selectFreightProposal(proposalId: string): Promise<void> {
  const rows = await requireProposalResult(
    supabase.rpc('select_freight_proposal' as never, { p_proposal_id: proposalId } as never) as never,
    'FREIGHT_PROPOSAL_SELECTION_NOT_CONFIRMED'
  );
  if (!Array.isArray(rows) || rows.length !== 1 || rows[0]?.status !== 'approved') {
    throw new Error('FREIGHT_PROPOSAL_SELECTION_NOT_CONFIRMED');
  }
}

export async function respondToFreightProposal(proposalId: string, approved: boolean): Promise<void> {
  const rows = await requireProposalResult(
    supabase.rpc('respond_to_freight_proposal' as never, {
      p_proposal_id: proposalId,
      p_approved: approved,
    } as never) as never,
    'FREIGHT_PROPOSAL_RESPONSE_NOT_CONFIRMED'
  );
  const expected = approved ? 'approved' : 'rejected';
  if (!Array.isArray(rows) || rows.length !== 1 || rows[0]?.status !== expected) {
    throw new Error('FREIGHT_PROPOSAL_RESPONSE_NOT_CONFIRMED');
  }
}


export async function rejectFreightProposalByBuyer(proposalId: string): Promise<void> {
  const rows = await requireProposalResult(
    (supabase as any).rpc('reject_freight_proposal_by_buyer', {
      p_proposal_id: proposalId,
    }),
    'FREIGHT_PROPOSAL_REJECTION_NOT_CONFIRMED'
  );
  if (!Array.isArray(rows) || rows.length !== 1 || rows[0]?.status !== 'rejected') {
    throw new Error('FREIGHT_PROPOSAL_REJECTION_NOT_CONFIRMED');
  }
}
