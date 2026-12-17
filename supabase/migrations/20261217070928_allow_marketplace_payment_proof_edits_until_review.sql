-- Allow buyers to correct an uploaded proof for as long as financial review has not started.
-- The first submission timestamp remains immutable; only the artificial ten-minute cutoff is removed.
create or replace function public.replace_authorized_recipient_payment_proof(
  p_intent_id uuid,
  p_transfer_reference text,
  p_note text,
  p_new_proof_path text default null
) returns boolean
language plpgsql
security definer
set search_path=''
as $$
declare
  v public.payment_intents%rowtype;
begin
  if auth.uid() is null then raise exception 'AUTH_REQUIRED'; end if;

  select * into v
  from public.payment_intents
  where id=p_intent_id and user_id=auth.uid()
  for update;

  if not found then raise exception 'PAYMENT_NOT_FOUND'; end if;

  if v.provider_id<>'agrilink_authorized_recipient'
     or v.purpose<>'order_payment'
     or v.status<>'processing'
     or v.succeeded_at is not null
     or v.payment_proof_submitted_at is null
     or v.payment_proof_review_started_at is not null
     or exists(
       select 1 from public.authorized_payment_reconciliations r
       where r.payment_intent_id=v.id
     )
  then
    raise exception 'PAYMENT_PROOF_EDIT_LOCKED_AFTER_REVIEW';
  end if;

  if p_transfer_reference is null
     or length(btrim(p_transfer_reference)) not between 3 and 255
     or (p_note is not null and length(p_note)>500)
  then
    raise exception 'PAYMENT_PROOF_DATA_INVALID';
  end if;

  if p_new_proof_path is not null then
    perform private.assert_marketplace_payment_proof(p_intent_id,p_new_proof_path);
  end if;

  update public.payment_intents
  set provider_reference=btrim(p_transfer_reference),
      provider_payload=coalesce(provider_payload,'{}'::jsonb)
        || jsonb_build_object('payer_note',left(coalesce(p_note,''),500)),
      payment_proof_path=coalesce(p_new_proof_path,payment_proof_path),
      updated_at=now()
  where id=v.id;

  update public.payment_attempts
  set request_payload=coalesce(request_payload,'{}'::jsonb)
        || jsonb_build_object(
          'transfer_reference',btrim(p_transfer_reference),
          'payer_note',left(coalesce(p_note,''),500)
        ),
      updated_at=now()
  where payment_intent_id=v.id
    and attempt_number=1
    and status='processing';

  return true;
end;
$$;

drop policy if exists "Marketplace buyers upload payment proofs" on storage.objects;
create policy "Marketplace buyers upload payment proofs"
on storage.objects
for insert to authenticated
with check (
  bucket_id='marketplace-payment-proofs'
  and (storage.foldername(name))[1]=(select auth.uid())::text
  and lower(coalesce(metadata->>'mimetype','')) in ('application/pdf','image/jpeg','image/png','image/webp')
  and exists (
    select 1
    from public.payment_intents pi
    where pi.id=((storage.foldername(name))[2])::uuid
      and pi.user_id=(select auth.uid())
      and pi.provider_id='agrilink_authorized_recipient'
      and pi.purpose='order_payment'
      and pi.status in ('pending','processing')
      and (pi.expires_at is null or pi.expires_at>now())
      and pi.payment_proof_review_started_at is null
  )
);
