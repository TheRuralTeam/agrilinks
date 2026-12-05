-- Keep raw connection edges private to their owner. Public profile summaries
-- expose only the total count and at most five connected profile IDs.
DROP POLICY IF EXISTS "Authenticated users can view connection counts"
  ON public.user_connections;
DROP POLICY IF EXISTS "Users can read their own connections"
  ON public.user_connections;

CREATE POLICY "Users can read their own connections"
ON public.user_connections
FOR SELECT TO authenticated
USING (viewer_id = (SELECT auth.uid()));

CREATE OR REPLACE FUNCTION public.get_public_user_connection_summary(
  p_viewer_id uuid
)
RETURNS TABLE (
  connection_count bigint,
  connected_user_ids uuid[]
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT
    count(*)::bigint AS connection_count,
    COALESCE(
      array_agg(connection_id ORDER BY created_at DESC)
        FILTER (WHERE connection_rank <= 5),
      ARRAY[]::uuid[]
    ) AS connected_user_ids
  FROM (
    SELECT
      uc.connected_user_id AS connection_id,
      uc.created_at,
      row_number() OVER (ORDER BY uc.created_at DESC) AS connection_rank
    FROM public.user_connections uc
    WHERE uc.viewer_id = p_viewer_id
  ) AS ranked_connections;
$function$;

REVOKE ALL ON FUNCTION public.get_public_user_connection_summary(uuid)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_public_user_connection_summary(uuid)
  TO authenticated;

COMMENT ON FUNCTION public.get_public_user_connection_summary(uuid) IS
  'Returns a public profile connection count and at most five avatar IDs; raw connection edges remain owner-only.';
