-- Stop creating marketplace payment orders against third-party P2P beneficiaries.
-- Buyer purchases must use the official AgriLink recipient checkout and bank reconciliation path.

revoke all on function public.create_p2p_order(uuid,text) from public,anon,authenticated;
