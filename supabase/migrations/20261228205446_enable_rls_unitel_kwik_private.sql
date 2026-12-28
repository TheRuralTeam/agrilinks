-- Private provider transaction ledger is accessible only to the Edge Function service role.
alter table private.unitel_kwik_b2c_payout_transactions enable row level security;
revoke all on private.unitel_kwik_b2c_payout_transactions from public,anon,authenticated;
grant select,insert,update on private.unitel_kwik_b2c_payout_transactions to service_role;
