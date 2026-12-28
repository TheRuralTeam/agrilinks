-- Expose only masked transaction trace fields to authorized finance administrators.
create or replace function public.admin_get_unitel_kwik_payout_trace(p_payout_id uuid)
returns jsonb language plpgsql stable security definer set search_path=''
as $$
declare v_result jsonb;
begin
 perform public.assert_payment_admin();
 select jsonb_build_object(
   'payout_id',t.payout_id,'originator_conversation_id',t.originator_conversation_id,
   'conversation_id',t.conversation_id,'transaction_id',t.transaction_id,
   'result_type',t.result_type,'result_code',t.result_code,'result_description',t.result_description,
   'outcome',t.outcome,'http_status',t.http_status,'receiver_iban_last4',t.receiver_iban_last4,
   'receiver_name',t.receiver_name,'debtor_iban_last4',t.debtor_iban_last4,
   'requested_at',t.requested_at,'responded_at',t.responded_at,'finalized_at',t.finalized_at
 ) into v_result
 from private.unitel_kwik_b2c_payout_transactions t
 where t.payout_id=p_payout_id order by t.requested_at desc limit 1;
 if v_result is null then raise exception 'UNITEL_KWIK_TRACE_NOT_FOUND' using errcode='P0002'; end if;
 return v_result;
end;
$$;
revoke all on function public.admin_get_unitel_kwik_payout_trace(uuid) from public,anon;
grant execute on function public.admin_get_unitel_kwik_payout_trace(uuid) to authenticated;
