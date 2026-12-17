-- Unified, admin-only financial activity feed. It is a read model over the existing ledgers;
-- it does not create or mutate financial transactions.
create or replace function public.admin_list_financial_transactions(p_limit integer default 100)
returns table(
  transaction_code text,
  transaction_type text,
  amount numeric,
  currency text,
  status text,
  occurred_at timestamptz,
  participant_name text,
  source text,
  reference_id uuid
)
language plpgsql
stable
security definer
set search_path=''
as $$
begin
  perform public.assert_payment_admin();

  return query
  with financial_events as (
    select
      'TX-' || upper(substr(replace(t.id::text,'-',''),1,8)) as transaction_code,
      coalesce(t.type::text,'wallet_operation') as transaction_type,
      t.amount,
      coalesce(nullif(t.metadata->>'currency',''),'AOA') as currency,
      t.status::text as status,
      coalesce(t.completed_at,t.created_at) as occurred_at,
      coalesce(nullif(u.full_name,''),'Utilizador') as participant_name,
      'Carteira'::text as source,
      coalesce(t.reference_id,t.payment_intent_id,t.operation_id) as reference_id
    from public.transactions t
    left join public.wallets w on w.id=t.wallet_id
    left join public.users u on u.id=w.user_id

    union all

    select
      'TX-' || upper(substr(replace(pi.id::text,'-',''),1,8)),
      case
        when pi.purpose='order_payment' then 'compra'
        when pi.purpose='withdrawal' then 'levantamento'
        else coalesce(pi.purpose,'pagamento')
      end,
      pi.amount,
      pi.currency::text,
      pi.status,
      coalesce(pi.completed_at,pi.succeeded_at,pi.updated_at,pi.created_at),
      coalesce(nullif(u.full_name,''),'Utilizador'),
      'Pagamento',
      pi.id
    from public.payment_intents pi
    left join public.users u on u.id=pi.user_id
    where not exists(select 1 from public.transactions t where t.payment_intent_id=pi.id)
      and not exists(select 1 from public.p2p_orders p where p.payment_intent_id=pi.id)

    union all

    select
      'TX-' || upper(substr(replace(p.id::text,'-',''),1,8)),
      'pagamento_p2p',
      p.amount,
      p.currency::text,
      p.status,
      coalesce(p.completed_at,p.updated_at,p.created_at),
      coalesce(nullif(u.full_name,''),'Utilizador'),
      'P2P',
      p.id
    from public.p2p_orders p
    left join public.users u on u.id=p.buyer_id

    union all

    select
      'TX-' || upper(substr(replace(mp.id::text,'-',''),1,8)),
      case when mp.payout_type='driver' then 'repasse_motorista' else 'repasse_fornecedor' end,
      mp.amount,
      mp.currency::text,
      mp.status,
      coalesce(mp.paid_at,mp.updated_at,mp.created_at),
      coalesce(nullif(u.full_name,''),'Utilizador'),
      'Repasse',
      mp.id
    from public.marketplace_payouts mp
    left join public.users u on u.id=mp.recipient_user_id

    union all

    select
      'TX-' || upper(substr(replace(pa.id::text,'-',''),1,8)),
      case
        when pa.allocation_type='driver' then 'alocacao_motorista'
        when pa.allocation_type='seller' then 'alocacao_fornecedor'
        else 'comissao_plataforma'
      end,
      pa.amount,
      pa.currency::text,
      pa.status,
      coalesce(pa.released_at,pa.created_at),
      coalesce(nullif(u.full_name,''),'Utilizador'),
      'Alocação financeira',
      pa.payment_intent_id
    from public.payment_allocations pa
    left join public.users u on u.id=pa.recipient_user_id
  )
  select *
  from financial_events
  order by occurred_at desc nulls last, transaction_code desc
  limit greatest(1,least(coalesce(p_limit,100),500));
end;
$$;

revoke all on function public.admin_list_financial_transactions(integer) from public,anon;
grant execute on function public.admin_list_financial_transactions(integer) to authenticated;
comment on function public.admin_list_financial_transactions(integer) is
  'Unified read-only financial activity feed for administrators with manage_payments permission.';
