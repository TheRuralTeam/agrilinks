-- Prevent hard deletion of users whose identity is part of marketplace,
-- payment, payout, P2P, freight, wallet, or audit history.
-- Account closure for these users must use a reviewed deactivation/anonymization flow.

create or replace function public.user_has_retained_marketplace_history(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select p_user_id is not null and (
    exists (select 1 from public.audit_logs a where a.user_id = p_user_id)
    or exists (select 1 from public.commissions c where c.user_id = p_user_id)
    or exists (
      select 1
      from public.wallets w
      where w.user_id = p_user_id
        and (
          w.available_balance <> 0
          or w.blocked_balance <> 0
          or w.total_earned <> 0
          or w.total_spent <> 0
          or w.total_withdrawn <> 0
          or exists (select 1 from public.transactions t where t.wallet_id = w.id)
          or exists (select 1 from public.payment_intents pi where pi.wallet_id = w.id)
        )
    )
    or exists (select 1 from public.transactions t where t.related_user_id = p_user_id)
    or exists (select 1 from public.payment_intents pi where pi.user_id = p_user_id)
    or exists (select 1 from public.payment_refunds pr where pr.created_by = p_user_id)
    or exists (select 1 from public.payment_allocations pa where pa.recipient_user_id = p_user_id)
    or exists (
      select 1 from public.payment_authorized_recipients r
      where r.verified_by = p_user_id or r.updated_by = p_user_id
         or r.created_by = p_user_id or r.activated_by = p_user_id
         or r.custody_created_by = p_user_id or r.custody_verified_by = p_user_id
    )
    or exists (
      select 1 from public.authorized_payment_reconciliations r
      where r.buyer_id = p_user_id or r.reviewer_id = p_user_id
    )
    or exists (select 1 from public.marketplace_payouts mp where mp.recipient_user_id = p_user_id or mp.paid_by = p_user_id)
    or exists (select 1 from public.marketplace_payout_audit mpa where mpa.actor_id = p_user_id)
    or exists (select 1 from public.marketplace_payout_beneficiaries mpb where mpb.user_id = p_user_id or mpb.verified_by = p_user_id)
    or exists (select 1 from public.p2p_beneficiaries b where b.approved_by = p_user_id or b.verified_by = p_user_id)
    or exists (select 1 from public.p2p_beneficiary_controls c where c.updated_by = p_user_id)
    or exists (select 1 from public.p2p_beneficiary_control_events e where e.actor_id = p_user_id)
    or exists (select 1 from public.p2p_beneficiary_accounts a where a.verified_by = p_user_id)
    or exists (select 1 from public.p2p_beneficiary_applications a where a.reviewed_by = p_user_id)
    or exists (select 1 from public.pre_orders po where po.user_id = p_user_id)
    or exists (select 1 from public.orders o where o.user_id = p_user_id)
    or exists (select 1 from public.freight_delivery_evidence e where e.driver_id = p_user_id)
    or exists (select 1 from public.order_transaction_events e where e.actor_id = p_user_id)
    or exists (select 1 from public.freight_load_events e where e.actor_id = p_user_id)
    or exists (select 1 from public.freight_tracking_locations l where l.driver_id = p_user_id)
    or exists (
      select 1 from public.freight_settlements s
      where s.driver_id = p_user_id or s.paid_by = p_user_id
    )
    or exists (select 1 from public.delivery_tracking dt where dt.assistant_id = p_user_id)
    or exists (
      select 1 from public.driver_licenses dl
      where dl.driver_id = p_user_id or dl.reviewed_by = p_user_id
    )
    or exists (select 1 from public.driver_vehicles dv where dv.driver_id = p_user_id)
    or exists (
      select 1 from public.freight_loads fl
      where fl.created_by = p_user_id or fl.driver_id = p_user_id
         or fl.supplier_id = p_user_id or fl.buyer_id = p_user_id
    )
    or exists (select 1 from public.p2p_beneficiaries b where b.user_id = p_user_id)
    or exists (select 1 from public.p2p_orders po where po.buyer_id = p_user_id)
    or exists (select 1 from public.p2p_transaction_events e where e.actor_id = p_user_id)
    or exists (select 1 from public.p2p_audit_logs a where a.actor_id = p_user_id)
    or exists (select 1 from public.p2p_disputes d where d.opened_by = p_user_id or d.resolved_by = p_user_id)
    or exists (select 1 from public.futures_contracts fc where fc.buyer_id = p_user_id or fc.producer_id = p_user_id)
    or exists (select 1 from public.sourcing_requests sr where sr.user_id = p_user_id)
  );
$function$;

revoke all on function public.user_has_retained_marketplace_history(uuid) from public, anon, authenticated;

create or replace function public.prevent_user_delete_with_retained_history()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if public.user_has_retained_marketplace_history(old.id) then
    raise exception 'USER_HAS_RETAINED_FINANCIAL_OR_AUDIT_HISTORY_USE_DEACTIVATION'
      using errcode = '23503';
  end if;
  return old;
end;
$function$;

drop trigger if exists trg_prevent_user_delete_with_retained_history on public.users;
create trigger trg_prevent_user_delete_with_retained_history
before delete on public.users
for each row execute function public.prevent_user_delete_with_retained_history();

-- Preserve the existing admin-only deletion flow only for accounts with no
-- retained marketplace or financial history. The guard runs before any DELETE.
create or replace function public.admin_delete_user(p_user_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if auth.uid() is null or not public.has_role(auth.uid(), 'admin'::public.app_role) then
    raise exception 'Unauthorized: Only admins can delete users'
      using errcode = '42501';
  end if;

  if p_user_id is null or p_user_id = auth.uid() then
    raise exception 'A valid non-self user id is required' using errcode = '22023';
  end if;

  perform 1 from public.users u where u.id = p_user_id for update;
  if not found then
    return false;
  end if;

  if public.user_has_retained_marketplace_history(p_user_id) then
    raise exception 'USER_HAS_RETAINED_FINANCIAL_OR_AUDIT_HISTORY_USE_DEACTIVATION'
      using errcode = '23503';
  end if;

  delete from public.comment_likes where user_id = p_user_id;
  delete from public.comment_replies where user_id = p_user_id;
  delete from public.product_comments where user_id = p_user_id;
  delete from public.product_likes where user_id = p_user_id;
  delete from public.agent_referrals where referred_user_id = p_user_id or agent_id = p_user_id;
  delete from public.notifications where user_id = p_user_id;
  delete from public.messages where sender_id = p_user_id or receiver_id = p_user_id;
  delete from public.conversations
  where user_id = p_user_id or participant_id = p_user_id or peer_user_id = p_user_id;
  delete from public.delivery_tracking where assistant_id = p_user_id;
  delete from public.orders where user_id = p_user_id;
  delete from public.pre_orders where user_id = p_user_id;
  delete from public.products where user_id = p_user_id;
  delete from public.commissions where user_id = p_user_id;
  delete from public.transactions
  where wallet_id in (select w.id from public.wallets w where w.user_id = p_user_id);
  delete from public.wallets where user_id = p_user_id;
  delete from public.user_roles where user_id = p_user_id;
  delete from public.admin_permissions where user_id = p_user_id;
  delete from public.support_messages where user_id = p_user_id;
  delete from public.fichas_recebimento where user_id = p_user_id;
  delete from public.work_sessions where user_id = p_user_id;
  delete from public.push_subscriptions where user_id = p_user_id;
  delete from public.email_verification_codes where user_id = p_user_id;
  delete from public.sourcing_requests where user_id = p_user_id;
  delete from public.audit_logs where user_id = p_user_id;

  delete from public.users where id = p_user_id;

  insert into public.audit_logs(event_type, action, user_id, details)
  values (
    'USER_DELETED',
    'USER_DELETED',
    auth.uid(),
    jsonb_build_object('deleted_user_id', p_user_id, 'deleted_at', now())
  );

  return true;
end;
$function$;

notify pgrst, 'reload schema';
