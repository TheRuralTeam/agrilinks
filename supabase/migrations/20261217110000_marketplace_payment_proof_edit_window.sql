-- Private marketplace proof files and buyer-only ten-minute correction window.
alter table public.payment_intents add column if not exists payment_proof_path text,
 add column if not exists payment_proof_submitted_at timestamptz,
 add column if not exists payment_proof_review_started_at timestamptz,
 add column if not exists payment_proof_review_started_by uuid references auth.users(id);
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types) values('marketplace-payment-proofs','marketplace-payment-proofs',false,3145728,array['application/pdf','image/jpeg','image/png','image/webp'])
on conflict(id) do update set public=false,file_size_limit=3145728,allowed_mime_types=excluded.allowed_mime_types;
create or replace function private.assert_marketplace_payment_proof(p_intent_id uuid,p_path text) returns void language plpgsql security definer set search_path='' as $$
declare v_meta jsonb; v_size bigint; v_mime text;
begin
 if not exists(select 1 from public.payment_intents pi where pi.id=p_intent_id and pi.user_id=auth.uid() for update) then raise exception 'PAYMENT_NOT_FOUND';end if;
 if p_path is null or split_part(p_path,'/',1)<>auth.uid()::text or split_part(p_path,'/',2)<>p_intent_id::text or p_path!~*('^'||auth.uid()::text||'/'||p_intent_id::text||'/[0-9a-f-]{36}\.(pdf|jpg|jpeg|png|webp)$') then raise exception 'PAYMENT_PROOF_PATH_INVALID';end if;
 select metadata into v_meta from storage.objects where bucket_id='marketplace-payment-proofs' and name=p_path;
 if not found then raise exception 'PAYMENT_PROOF_FILE_NOT_FOUND';end if;
 v_mime:=lower(coalesce(v_meta->>'mimetype',''));v_size:=nullif(v_meta->>'size','')::bigint;
 if v_mime not in('application/pdf','image/jpeg','image/png','image/webp') or v_size is null or v_size<=0 or v_size>3145728 then raise exception 'PAYMENT_PROOF_FILE_INVALID';end if;
end $$;
create or replace function public.submit_authorized_recipient_payment_proof_with_file(p_intent_id uuid,p_transfer_reference text,p_note text,p_proof_path text) returns boolean language plpgsql security definer set search_path='' as $$
declare v_ok boolean;
begin
 if auth.uid() is null then raise exception 'AUTH_REQUIRED';end if;
 perform private.assert_marketplace_payment_proof(p_intent_id,p_proof_path);
 v_ok:=public.submit_authorized_recipient_payment_proof(p_intent_id,p_transfer_reference,p_note);
 if not v_ok then return false;end if;
 update public.payment_intents set payment_proof_path=p_proof_path,payment_proof_submitted_at=coalesce(payment_proof_submitted_at,now()),updated_at=now() where id=p_intent_id and user_id=auth.uid() and status='processing';
 if not found then raise exception 'PAYMENT_PROOF_SUBMISSION_FAILED';end if;return true;
end $$;
create or replace function public.replace_authorized_recipient_payment_proof(p_intent_id uuid,p_transfer_reference text,p_note text,p_new_proof_path text default null) returns boolean language plpgsql security definer set search_path='' as $$
declare v public.payment_intents%rowtype;
begin
 if auth.uid() is null then raise exception 'AUTH_REQUIRED';end if;
 select * into v from public.payment_intents where id=p_intent_id and user_id=auth.uid() for update;
 if not found then raise exception 'PAYMENT_NOT_FOUND';end if;
 if v.provider_id<>'agrilink_authorized_recipient' or v.status<>'processing' or v.succeeded_at is not null or v.payment_proof_submitted_at is null or v.payment_proof_submitted_at<=now()-interval '10 minutes'
 or v.payment_proof_review_started_at is not null
 or exists(select 1 from public.authorized_payment_reconciliations r where r.payment_intent_id=v.id) then raise exception 'PAYMENT_PROOF_EDIT_WINDOW_CLOSED';end if;
 if p_transfer_reference is null or length(btrim(p_transfer_reference)) not between 3 and 255 or(p_note is not null and length(p_note)>500) then raise exception 'PAYMENT_PROOF_DATA_INVALID';end if;
 if p_new_proof_path is not null then perform private.assert_marketplace_payment_proof(p_intent_id,p_new_proof_path);end if;
 update public.payment_intents set provider_reference=btrim(p_transfer_reference),provider_payload=coalesce(provider_payload,'{}'::jsonb)||jsonb_build_object('payer_note',left(coalesce(p_note,''),500)),payment_proof_path=coalesce(p_new_proof_path,payment_proof_path),updated_at=now() where id=v.id;
 update public.payment_attempts set request_payload=coalesce(request_payload,'{}'::jsonb)||jsonb_build_object('transfer_reference',btrim(p_transfer_reference),'payer_note',left(coalesce(p_note,''),500)),updated_at=now() where payment_intent_id=v.id and attempt_number=1 and status='processing';
 return true;
end $$;
create or replace function public.get_my_marketplace_payment_proofs(p_pre_order_ids uuid[]) returns table(payment_intent_id uuid,pre_order_id uuid,status text,transfer_reference text,note text,proof_path text,submitted_at timestamptz,review_started_at timestamptz) language sql stable security definer set search_path='' as $$
 select pi.id,pi.pre_order_id,pi.status,pi.provider_reference,nullif(pi.provider_payload->>'payer_note',''),pi.payment_proof_path,pi.payment_proof_submitted_at,pi.payment_proof_review_started_at from public.payment_intents pi where pi.user_id=(select auth.uid()) and pi.provider_id='agrilink_authorized_recipient' and pi.purpose='order_payment' and pi.pre_order_id=any(coalesce(p_pre_order_ids,'{}'::uuid[])) order by pi.created_at desc
$$;
revoke all on function private.assert_marketplace_payment_proof(uuid,text) from public,anon,authenticated;
revoke all on function public.submit_authorized_recipient_payment_proof_with_file(uuid,text,text,text) from public,anon;
revoke all on function public.replace_authorized_recipient_payment_proof(uuid,text,text,text) from public,anon;
revoke all on function public.get_my_marketplace_payment_proofs(uuid[]) from public,anon;
grant execute on function public.submit_authorized_recipient_payment_proof_with_file(uuid,text,text,text) to authenticated;
grant execute on function public.replace_authorized_recipient_payment_proof(uuid,text,text,text) to authenticated;
grant execute on function public.get_my_marketplace_payment_proofs(uuid[]) to authenticated;
drop policy if exists "Marketplace buyers upload payment proofs" on storage.objects;
create policy "Marketplace buyers upload payment proofs" on storage.objects for insert to authenticated with check(bucket_id='marketplace-payment-proofs' and (storage.foldername(name))[1]=(select auth.uid())::text and lower(coalesce(metadata->>'mimetype','')) in('application/pdf','image/jpeg','image/png','image/webp') and exists(select 1 from public.payment_intents pi where pi.id=((storage.foldername(name))[2])::uuid and pi.user_id=(select auth.uid()) and pi.provider_id='agrilink_authorized_recipient' and pi.purpose='order_payment' and pi.status in('pending','processing') and(pi.expires_at is null or pi.expires_at>now()) and(pi.payment_proof_submitted_at is null or pi.payment_proof_submitted_at>now()-interval '10 minutes')));
drop policy if exists "Marketplace payment proof participants read" on storage.objects;
create policy "Marketplace payment proof participants read" on storage.objects for select to authenticated using(bucket_id='marketplace-payment-proofs' and exists(select 1 from public.payment_intents pi left join public.pre_orders po on po.id=pi.pre_order_id left join public.products pr on pr.id=po.product_id left join public.freight_loads fl on fl.pre_order_id=pi.pre_order_id where pi.payment_proof_path=objects.name and(pi.user_id=(select auth.uid()) or pr.user_id=(select auth.uid()) or fl.driver_id=(select auth.uid()) or public.is_root_admin((select auth.uid())) or public.has_admin_permission((select auth.uid()),'manage_payments'::public.admin_permission))));
drop policy if exists "Marketplace buyers delete replaced payment proofs" on storage.objects;
create policy "Marketplace buyers delete replaced payment proofs" on storage.objects for delete to authenticated using(bucket_id='marketplace-payment-proofs' and(storage.foldername(name))[1]=(select auth.uid())::text and not exists(select 1 from public.payment_intents pi where pi.payment_proof_path=objects.name));

create or replace function public.admin_start_marketplace_payment_proof_review(p_intent_id uuid)
returns boolean language plpgsql security definer set search_path=''
as $$
declare v public.payment_intents%rowtype;
begin
 perform public.assert_payment_admin();
 select * into v from public.payment_intents where id=p_intent_id for update;
 if not found then raise exception 'PAYMENT_NOT_FOUND';end if;
 if v.status<>'processing' or v.provider_id<>'agrilink_authorized_recipient' then raise exception 'PAYMENT_NOT_READY_FOR_REVIEW';end if;
 if v.user_id=auth.uid() then raise exception 'PAYER_CANNOT_REVIEW_OWN_PAYMENT';end if;
 update public.payment_intents set payment_proof_review_started_at=coalesce(payment_proof_review_started_at,now()),
  payment_proof_review_started_by=coalesce(payment_proof_review_started_by,auth.uid()),updated_at=now() where id=v.id;
 return true;
end $$;

create or replace function public.admin_get_marketplace_payment_proofs(p_intent_ids uuid[])
returns table(payment_intent_id uuid,proof_path text,note text,submitted_at timestamptz,review_started_at timestamptz)
language plpgsql stable security definer set search_path=''
as $$
begin
 perform public.assert_payment_admin();
 return query select pi.id,pi.payment_proof_path,nullif(pi.provider_payload->>'payer_note',''),
  pi.payment_proof_submitted_at,pi.payment_proof_review_started_at
 from public.payment_intents pi where pi.id=any(coalesce(p_intent_ids,'{}'::uuid[]))
  and pi.provider_id='agrilink_authorized_recipient' and pi.purpose='order_payment';
end $$;

create or replace function public.admin_list_pending_manual_payment_reconciliations()
returns table(payment_intent_id uuid,pre_order_id uuid,buyer_id uuid,amount numeric,currency text,buyer_transfer_reference text,financial_snapshot jsonb,submitted_at timestamptz)
language plpgsql stable security definer set search_path=''
as $$
begin
 perform public.assert_payment_admin();
 return query select pi.id,pi.pre_order_id,pi.user_id,pi.amount,pi.currency::text,pi.provider_reference,pi.financial_snapshot,
  coalesce(pi.payment_proof_submitted_at,pi.updated_at)
 from public.payment_intents pi where pi.provider_id='agrilink_authorized_recipient' and pi.purpose='order_payment'
  and pi.status='processing' and pi.provider_reference is not null
 order by coalesce(pi.payment_proof_submitted_at,pi.updated_at) asc;
end $$;

revoke all on function public.admin_start_marketplace_payment_proof_review(uuid) from public,anon;
revoke all on function public.admin_get_marketplace_payment_proofs(uuid[]) from public,anon;
grant execute on function public.admin_start_marketplace_payment_proof_review(uuid) to authenticated;
grant execute on function public.admin_get_marketplace_payment_proofs(uuid[]) to authenticated;

-- The legacy RPC must not remain callable by buyers without attaching a proof.
-- The new SECURITY DEFINER wrapper invokes it as the function owner after validating the private file.
revoke all on function public.submit_authorized_recipient_payment_proof(uuid,text,text) from public,anon,authenticated;
