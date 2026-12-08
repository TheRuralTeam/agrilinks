begin;

alter table public.payment_authorized_recipients
  add column if not exists custody_model text not null default 'unverified',
  add column if not exists custody_owner_legal_name text,
  add column if not exists custody_partner_name text,
  add column if not exists custody_authorization_reference text,
  add column if not exists custody_created_by uuid references auth.users(id),
  add column if not exists custody_verified_by uuid references auth.users(id),
  add column if not exists custody_verified_at timestamptz;

do $$
begin
  if not exists(select 1 from pg_constraint where conname='payment_authorized_recipients_custody_model_check') then
    alter table public.payment_authorized_recipients add constraint payment_authorized_recipients_custody_model_check
      check(custody_model in ('unverified','agrilink_account','licensed_partner'));
  end if;
  if not exists(select 1 from pg_constraint where conname='payment_authorized_recipients_custody_identity_check') then
    alter table public.payment_authorized_recipients add constraint payment_authorized_recipients_custody_identity_check
      check((custody_model='unverified' and custody_verified_at is null)
        or (custody_model='agrilink_account' and nullif(btrim(custody_owner_legal_name),'') is not null and nullif(btrim(custody_authorization_reference),'') is not null)
        or (custody_model='licensed_partner' and nullif(btrim(custody_owner_legal_name),'') is not null and nullif(btrim(custody_partner_name),'') is not null and nullif(btrim(custody_authorization_reference),'') is not null));
  end if;
end $$;

create index if not exists payment_authorized_recipients_custody_eligibility_idx
on public.payment_authorized_recipients(active,verified_at,custody_verified_at,sort_order)
where archived_at is null;

create or replace function public.admin_configure_payment_recipient_custody(
 p_recipient_id uuid,p_custody_model text,p_owner_legal_name text,p_partner_name text,p_authorization_reference text)
returns void language plpgsql security definer set search_path=''
as $$
begin
 perform public.assert_payment_admin();
 if p_custody_model not in ('agrilink_account','licensed_partner')
  or nullif(btrim(p_owner_legal_name),'') is null
  or nullif(btrim(p_authorization_reference),'') is null
  or (p_custody_model='licensed_partner' and nullif(btrim(p_partner_name),'') is null) then
  raise exception 'INSTITUTIONAL_CUSTODY_DETAILS_REQUIRED' using errcode='22023';
 end if;
 update public.payment_authorized_recipients set
  custody_model=p_custody_model,custody_owner_legal_name=btrim(p_owner_legal_name),
  custody_partner_name=case when p_custody_model='licensed_partner' then btrim(p_partner_name) else null end,
  custody_authorization_reference=btrim(p_authorization_reference),custody_created_by=auth.uid(),
  custody_verified_by=null,custody_verified_at=null,updated_at=now()
 where id=p_recipient_id;
 if not found then raise exception 'PAYMENT_RECIPIENT_NOT_FOUND' using errcode='P0002'; end if;
end $$;

create or replace function public.admin_verify_payment_recipient_custody(p_recipient_id uuid)
returns void language plpgsql security definer set search_path=''
as $$
declare v_recipient public.payment_authorized_recipients%rowtype;
begin
 perform public.assert_payment_admin();
 select * into v_recipient from public.payment_authorized_recipients where id=p_recipient_id for update;
 if not found then raise exception 'PAYMENT_RECIPIENT_NOT_FOUND' using errcode='P0002'; end if;
 if v_recipient.custody_model not in ('agrilink_account','licensed_partner')
  or v_recipient.custody_created_by is null or v_recipient.custody_created_by=auth.uid()
  or nullif(btrim(v_recipient.custody_owner_legal_name),'') is null
  or nullif(btrim(v_recipient.custody_authorization_reference),'') is null
  or (v_recipient.custody_model='licensed_partner' and nullif(btrim(v_recipient.custody_partner_name),'') is null) then
  raise exception 'INDEPENDENT_CUSTODY_REVIEW_REQUIRED' using errcode='23514';
 end if;
 update public.payment_authorized_recipients set custody_verified_by=auth.uid(),custody_verified_at=now(),updated_at=now()
 where id=p_recipient_id;
end $$;

revoke all on function public.admin_configure_payment_recipient_custody(uuid,text,text,text,text) from public,anon;
revoke all on function public.admin_verify_payment_recipient_custody(uuid) from public,anon;
grant execute on function public.admin_configure_payment_recipient_custody(uuid,text,text,text,text) to authenticated;
grant execute on function public.admin_verify_payment_recipient_custody(uuid) to authenticated;

create or replace function public.get_marketplace_payment_recipients(p_pre_order_id uuid)
returns table(id uuid,display_name text,channel text,account_identifier text,account_holder text,instructions text,currency text)
language plpgsql stable security definer set search_path=''
as $$
declare v_order public.pre_orders%rowtype; v_load public.freight_loads%rowtype; v_total numeric;
begin
 select po.* into v_order from public.pre_orders po where po.id=p_pre_order_id and po.user_id=auth.uid();
 if not found then raise exception 'ORDER_NOT_FOUND' using errcode='P0002'; end if;
 if v_order.status<>'accepted' or coalesce(v_order.payment_status,'unpaid')<>'unpaid'
  or exists(select 1 from public.payment_intents pi where pi.pre_order_id=v_order.id and pi.status in ('created','pending','processing'))
  or not exists(select 1 from public.marketplace_payment_terms t where t.pre_order_id=v_order.id) then return; end if;
 select fl.* into v_load from public.freight_loads fl where fl.pre_order_id=v_order.id order by fl.created_at desc limit 1;
 if not found or v_load.driver_id is null or v_load.driver_quote_status is distinct from 'approved'
  or v_load.buyer_quote_approved is distinct from true or v_load.supplier_quote_approved is distinct from true
  or v_load.driver_offered_price is null or v_load.driver_offered_price<=0 then return; end if;
 v_total:=round(v_order.total_price,2)+round(v_load.driver_offered_price,2);
 return query select r.id,r.display_name,r.channel,r.account_identifier,r.account_holder,r.instructions,r.currency
 from public.payment_authorized_recipients r
 where r.active is true and r.verified_at is not null and r.archived_at is null
  and r.custody_model in ('agrilink_account','licensed_partner') and r.custody_verified_at is not null
  and r.custody_verified_by is distinct from r.custody_created_by
  and (r.max_amount is null or r.max_amount>=v_total)
 order by r.sort_order,r.display_name;
end $$;

create table if not exists private.identity_verification_cases(
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null references auth.users(id) on delete restrict,
 provider_key text not null,provider_case_reference text not null,
 document_type text not null check(document_type in ('national_id','passport')),
 issuing_country char(2) not null default 'AO',
 status text not null default 'pending' check(status in ('pending','review_required','verified','rejected','expired')),
 identity_match boolean not null default false,bank_account_match boolean not null default false,
 face_match boolean not null default false,liveness_passed boolean not null default false,
 risk_level text not null default 'unknown' check(risk_level in ('unknown','low','medium','high')),
 provider_result_code text,provider_completed_at timestamptz,
 reviewed_by uuid references auth.users(id),reviewed_at timestamptz,review_note text,
 created_at timestamptz not null default now(),updated_at timestamptz not null default now(),
 unique(provider_key,provider_case_reference),
 check(status<>'verified' or (identity_match and bank_account_match and face_match and liveness_passed and risk_level='low' and provider_completed_at is not null))
);
create index if not exists identity_verification_cases_user_latest_idx on private.identity_verification_cases(user_id,created_at desc);
create index if not exists identity_verification_cases_status_idx on private.identity_verification_cases(status,created_at desc);

create table if not exists private.identity_verification_events(
 id uuid primary key default gen_random_uuid(),
 case_id uuid not null references private.identity_verification_cases(id) on delete restrict,
 actor_user_id uuid references auth.users(id),event_type text not null,
 event_metadata jsonb not null default '{}'::jsonb,created_at timestamptz not null default now()
);
create index if not exists identity_verification_events_case_idx on private.identity_verification_events(case_id,created_at);
alter table private.identity_verification_cases enable row level security;
alter table private.identity_verification_events enable row level security;
revoke all on private.identity_verification_cases from public,anon,authenticated,service_role;
revoke all on private.identity_verification_events from public,anon,authenticated,service_role;

create or replace function public.get_my_identity_verification_status()
returns table(status text,document_type text,issuing_country text,identity_match boolean,bank_account_match boolean,face_match boolean,liveness_passed boolean,risk_level text,provider_completed_at timestamptz,updated_at timestamptz)
language plpgsql stable security definer set search_path=''
as $$
begin
 if auth.uid() is null then raise exception 'AUTH_REQUIRED' using errcode='42501'; end if;
 return query select c.status,c.document_type,c.issuing_country,c.identity_match,c.bank_account_match,c.face_match,c.liveness_passed,c.risk_level,c.provider_completed_at,c.updated_at
 from private.identity_verification_cases c where c.user_id=auth.uid() order by c.created_at desc limit 1;
end $$;

create or replace function public.admin_list_identity_verification_cases(p_status text default 'pending')
returns table(case_id uuid,user_id uuid,full_name text,email text,provider_key text,provider_case_reference text,document_type text,issuing_country text,status text,identity_match boolean,bank_account_match boolean,face_match boolean,liveness_passed boolean,risk_level text,provider_result_code text,provider_completed_at timestamptz,reviewed_by uuid,reviewed_at timestamptz,created_at timestamptz)
language plpgsql security definer set search_path=''
as $$
begin
 perform public.assert_payment_admin();
 if p_status is not null and p_status not in ('pending','review_required','verified','rejected','expired','all') then raise exception 'INVALID_KYC_STATUS_FILTER' using errcode='22023'; end if;
 return query select c.id,c.user_id,u.full_name,u.email,c.provider_key,c.provider_case_reference,c.document_type,c.issuing_country,c.status,c.identity_match,c.bank_account_match,c.face_match,c.liveness_passed,c.risk_level,c.provider_result_code,c.provider_completed_at,c.reviewed_by,c.reviewed_at,c.created_at
 from private.identity_verification_cases c join public.users u on u.id=c.user_id
 where p_status is null or p_status='all' or c.status=p_status order by c.created_at desc;
end $$;

create or replace function public.record_identity_provider_result(
 p_user_id uuid,p_provider_key text,p_provider_case_reference text,p_document_type text,p_issuing_country text,
 p_identity_match boolean,p_bank_account_match boolean,p_face_match boolean,p_liveness_passed boolean,
 p_risk_level text,p_provider_result_code text,p_provider_completed_at timestamptz)
returns uuid language plpgsql security definer set search_path=''
as $$
declare v_case_id uuid; v_status text;
begin
 if coalesce(auth.role(),'')<>'service_role' then raise exception 'SERVICE_ROLE_REQUIRED' using errcode='42501'; end if;
 if p_user_id is null or nullif(btrim(p_provider_key),'') is null or nullif(btrim(p_provider_case_reference),'') is null
  or p_document_type not in ('national_id','passport') or p_issuing_country !~ '^[A-Z]{2}$'
  or p_risk_level not in ('low','medium','high','unknown') or p_provider_completed_at is null or p_provider_completed_at>now()
 then raise exception 'INVALID_PROVIDER_KYC_RESULT' using errcode='22023'; end if;
 v_status:=case when p_identity_match and p_bank_account_match and p_face_match and p_liveness_passed and p_risk_level='low' then 'verified'
  when p_risk_level in ('medium','high') then 'review_required' else 'rejected' end;
 insert into private.identity_verification_cases(user_id,provider_key,provider_case_reference,document_type,issuing_country,status,identity_match,bank_account_match,face_match,liveness_passed,risk_level,provider_result_code,provider_completed_at)
 values(p_user_id,btrim(p_provider_key),btrim(p_provider_case_reference),p_document_type,upper(p_issuing_country),v_status,p_identity_match,p_bank_account_match,p_face_match,p_liveness_passed,p_risk_level,nullif(btrim(p_provider_result_code),''),p_provider_completed_at)
 on conflict(provider_key,provider_case_reference) do update set status=excluded.status,identity_match=excluded.identity_match,bank_account_match=excluded.bank_account_match,face_match=excluded.face_match,liveness_passed=excluded.liveness_passed,risk_level=excluded.risk_level,provider_result_code=excluded.provider_result_code,provider_completed_at=excluded.provider_completed_at,updated_at=now()
 returning id into v_case_id;
 insert into private.identity_verification_events(case_id,event_type,event_metadata)
 values(v_case_id,'provider.result_received',jsonb_build_object('provider_key',p_provider_key,'status',v_status,'risk_level',p_risk_level,'document_type',p_document_type,'identity_match',p_identity_match,'bank_account_match',p_bank_account_match,'face_match',p_face_match,'liveness_passed',p_liveness_passed));
 return v_case_id;
end $$;

revoke all on function public.get_my_identity_verification_status() from public,anon;
grant execute on function public.get_my_identity_verification_status() to authenticated;
revoke all on function public.admin_list_identity_verification_cases(text) from public,anon;
grant execute on function public.admin_list_identity_verification_cases(text) to authenticated;
revoke all on function public.record_identity_provider_result(uuid,text,text,text,text,boolean,boolean,boolean,boolean,text,text,timestamptz) from public,anon,authenticated;
grant execute on function public.record_identity_provider_result(uuid,text,text,text,text,boolean,boolean,boolean,boolean,text,text,timestamptz) to service_role;

create or replace function private.guard_payout_beneficiary_kyc()
returns trigger language plpgsql security definer set search_path=''
as $$
begin
 if new.status='verified' and old.status is distinct from 'verified'
  and not exists(select 1 from private.identity_verification_cases c where c.user_id=new.user_id and c.status='verified')
 then raise exception 'VERIFIED_KYC_REQUIRED_BEFORE_PAYOUT_BENEFICIARY_APPROVAL' using errcode='23514'; end if;
 return new;
end $$;
revoke all on function private.guard_payout_beneficiary_kyc() from public,anon,authenticated,service_role;
drop trigger if exists trg_guard_payout_beneficiary_kyc on public.marketplace_payout_beneficiaries;
create trigger trg_guard_payout_beneficiary_kyc before update of status on public.marketplace_payout_beneficiaries
for each row execute function private.guard_payout_beneficiary_kyc();

create or replace function private.guard_p2p_beneficiary_kyc()
returns trigger language plpgsql security definer set search_path=''
as $$
begin
 if new.status='active' and (tg_op='INSERT' or old.status is distinct from 'active')
  and not exists(select 1 from private.identity_verification_cases c where c.user_id=new.user_id and c.status='verified')
 then raise exception 'VERIFIED_KYC_REQUIRED_FOR_P2P_OPERATOR' using errcode='23514'; end if;
 if new.availability_status='online' and not exists(
  select 1 from public.p2p_beneficiary_accounts a where a.beneficiary_id=new.id and a.active is true and a.verified_at is not null)
 then raise exception 'VERIFIED_BANK_ACCOUNT_REQUIRED_FOR_P2P_AVAILABILITY' using errcode='23514'; end if;
 return new;
end $$;
revoke all on function private.guard_p2p_beneficiary_kyc() from public,anon,authenticated,service_role;
drop trigger if exists trg_guard_p2p_beneficiary_kyc on public.p2p_beneficiaries;
create trigger trg_guard_p2p_beneficiary_kyc before insert or update of status,availability_status on public.p2p_beneficiaries
for each row execute function private.guard_p2p_beneficiary_kyc();

create table if not exists public.legal_document_versions(
 id uuid primary key default gen_random_uuid(),document_key text not null,version text not null,title text not null,
 body_markdown text not null,content_sha256 text,status text not null default 'draft' check(status in ('draft','published','retired')),
 legal_reviewed_by text,legal_reviewed_at timestamptz,published_at timestamptz,created_at timestamptz not null default now(),
 unique(document_key,version),check(content_sha256 is null or content_sha256 ~ '^[0-9a-f]{64}$'),
 check(status<>'published' or (content_sha256 is not null and legal_reviewed_by is not null and legal_reviewed_at is not null and published_at is not null))
);
create index if not exists legal_document_versions_published_idx on public.legal_document_versions(document_key,published_at desc) where status='published';
create table if not exists public.legal_document_acceptances(
 id uuid primary key default gen_random_uuid(),user_id uuid not null references auth.users(id) on delete restrict,
 document_version_id uuid not null references public.legal_document_versions(id) on delete restrict,
 document_key text not null,version text not null,content_sha256 text not null check(content_sha256 ~ '^[0-9a-f]{64}$'),
 accepted_at timestamptz not null default now(),unique(user_id,document_version_id)
);
create index if not exists legal_document_acceptances_user_idx on public.legal_document_acceptances(user_id,accepted_at desc);
alter table public.legal_document_versions enable row level security;
alter table public.legal_document_acceptances enable row level security;
revoke all on public.legal_document_versions from public,anon,authenticated;
revoke all on public.legal_document_acceptances from public,anon,authenticated;
grant select on public.legal_document_versions to anon,authenticated;
create policy legal_documents_published_read on public.legal_document_versions for select to anon,authenticated using(status='published');

create or replace function public.get_current_legal_documents()
returns table(document_key text,version text,title text,body_markdown text,content_sha256 text,published_at timestamptz)
language sql stable security definer set search_path=''
as $$
 select d.document_key,d.version,d.title,d.body_markdown,d.content_sha256,d.published_at
 from public.legal_document_versions d where d.status='published'
 and not exists(select 1 from public.legal_document_versions newer where newer.document_key=d.document_key and newer.status='published' and newer.published_at>d.published_at)
 order by d.document_key;
$$;
create or replace function public.accept_legal_document(p_document_key text,p_version text,p_content_sha256 text)
returns uuid language plpgsql security definer set search_path=''
as $$
declare v_doc public.legal_document_versions%rowtype; v_acceptance uuid;
begin
 if auth.uid() is null then raise exception 'AUTH_REQUIRED' using errcode='42501'; end if;
 select * into v_doc from public.legal_document_versions where document_key=p_document_key and version=p_version and status='published' for share;
 if not found then raise exception 'LEGAL_DOCUMENT_NOT_PUBLISHED' using errcode='22023'; end if;
 if v_doc.content_sha256 is distinct from lower(p_content_sha256) then raise exception 'LEGAL_DOCUMENT_VERSION_HASH_MISMATCH' using errcode='23514'; end if;
 insert into public.legal_document_acceptances(user_id,document_version_id,document_key,version,content_sha256)
 values(auth.uid(),v_doc.id,v_doc.document_key,v_doc.version,v_doc.content_sha256)
 on conflict(user_id,document_version_id) do update set accepted_at=public.legal_document_acceptances.accepted_at
 returning id into v_acceptance;
 return v_acceptance;
end $$;
revoke all on function public.get_current_legal_documents() from public;
grant execute on function public.get_current_legal_documents() to anon,authenticated;
revoke all on function public.accept_legal_document(text,text,text) from public,anon;
grant execute on function public.accept_legal_document(text,text,text) to authenticated;

insert into public.legal_document_versions(document_key,version,title,body_markdown,status)
values('marketplace-p2p','2026-12-09-draft','Termos de Utilização e Responsabilidades — Marketplace P2P',
$terms$
# AgriLink — Termos de Utilização e Responsabilidades do Marketplace P2P
**Estado: minuta para revisão jurídica. Não constitui ainda versão contratual publicada.**

## 1. Finalidade
O AgriLink disponibiliza uma plataforma tecnológica para aproximar compradores, fornecedores, produtores, motoristas, agentes e participantes elegíveis em operações comerciais e de pagamento relacionadas com o mercado agrícola.

## 2. Identidade e veracidade
O utilizador deve fornecer informações verdadeiras, completas e atualizadas, usar documentos legítimos e não utilizar contas bancárias ou identidades de terceiros sem fundamento legal. O AgriLink pode solicitar BI ou Passaporte, confirmação de titularidade bancária, validação facial com prova de vida e documentação adicional, quando necessária e legalmente permitida.

## 3. Contas bancárias e elegibilidade
Fornecedores, motoristas, agentes, beneficiários e participantes que recebem ou movimentam valores devem manter coordenadas bancárias próprias, válidas e verificadas. A aprovação de uma conta não garante solvência, saldo disponível ou ausência de risco.

## 4. Pagamentos e coordenadas
O comprador deve pagar apenas para as coordenadas institucionais ou do parceiro financeiro autorizado apresentadas pelo AgriLink para aquela operação, utilizando a referência única indicada. É proibido substituir o destino por instruções recebidas fora dos canais oficiais sem confirmação independente.

## 5. Confirmação e retenção
O comprovativo enviado pelo comprador não constitui, por si só, confirmação de crédito. O pagamento só é considerado recebido após confirmação financeira independente. Os valores ficam sujeitos ao mecanismo de salvaguarda/custódia efetivamente disponibilizado pela entidade financeira responsável. O AgriLink não declara deter custódia direta quando esta é prestada por terceiro.

## 6. Fornecedor, motorista e entrega
A confirmação financeira não substitui a prova de recolha, trânsito ou entrega. As parcelas do fornecedor, motorista e plataforma são reconciliadas separadamente e só podem ser libertadas quando os requisitos financeiros, comerciais e de entrega forem cumpridos.

## 7. Proibições
São proibidos documentos falsos, comprovativos adulterados, fraude, apropriação indevida, triangulação não autorizada, manipulação de referências, ocultação de titularidade, branqueamento de capitais, financiamento de atividades ilícitas, coação e qualquer uso criminoso da plataforma.

## 8. Monitorização, bloqueios e disputas
O AgriLink pode solicitar evidências adicionais, suspender operações, restringir contas e manter valores em disputa quando existam indícios fundamentados de fraude ou incumprimento, observando a lei, a proporcionalidade, a comunicação possível ao utilizador e os mecanismos de contestação.

## 9. Dados pessoais e biometria
Os dados de identificação, bancários e os resultados de validação serão tratados para finalidades determinadas de segurança, prevenção de fraude, execução de operações e cumprimento legal. Documentos originais e dados biométricos não devem ser armazenados em áreas públicas ou logs da aplicação. O tratamento deverá usar prestadores especializados, acessos restritos, encriptação, retenção limitada e os procedimentos legais aplicáveis.

## 10. Cooperação com autoridades
Perante indícios de fraude ou outros ilícitos, o AgriLink poderá preservar registos e cooperar com autoridades competentes, nos termos e mediante os procedimentos previstos na legislação aplicável. A determinação de responsabilidade criminal cabe às autoridades e tribunais competentes.

## 11. Suspensão e encerramento
O AgriLink poderá suspender ou encerrar contas por violação destes termos, falsidade de informação, incumprimento ou risco para os participantes. A preservação de registos e valores deverá respeitar os limites legais e as obrigações aplicáveis.

## 12. Aceitação e alterações
A aceitação será registada por utilizador, versão, hash do conteúdo e data/hora. Alterações materiais exigirão nova aceitação quando aplicável. O utilizador poderá exercer os direitos que lhe assistem nos termos da legislação aplicável.

**AgriLink — Conexão de mercado.**
$terms$,'draft')
on conflict(document_key,version) do nothing;

commit;
