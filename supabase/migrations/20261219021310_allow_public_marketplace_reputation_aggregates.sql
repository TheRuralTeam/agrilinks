-- Public profile pages expose only aggregate verified-purchase reputation, never review comments or reviewer identities.
revoke all on function public.get_marketplace_reputation(uuid) from public;
grant execute on function public.get_marketplace_reputation(uuid) to anon, authenticated;
