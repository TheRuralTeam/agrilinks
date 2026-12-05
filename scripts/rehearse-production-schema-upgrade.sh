#!/usr/bin/env bash
set -Eeuo pipefail

# READ-ONLY production schema export + disposable local upgrade rehearsal.
# This script never runs db push, migration repair, db reset --linked, or
# any DDL against the production connection.

ROOT="$(git rev-parse --show-toplevel)"
MIGRATION="$ROOT/supabase/migrations/20261205100100_secure_marketplace_release_and_payout_bank_details.sql"

: "${AGRILINK_PRODUCTION_READONLY_DB_URL:?Set AGRILINK_PRODUCTION_READONLY_DB_URL to a read-only production connection string}"
command -v supabase >/dev/null || { echo "Supabase CLI is required." >&2; exit 2; }
command -v docker >/dev/null || { echo "Docker is required." >&2; exit 2; }
command -v psql >/dev/null || { echo "PostgreSQL client (psql) is required." >&2; exit 2; }
command -v git >/dev/null || { echo "Git is required." >&2; exit 2; }
[[ -f "$MIGRATION" ]] || { echo "Candidate migration not found: $MIGRATION" >&2; exit 2; }

docker info >/dev/null

# Refuse privileged roles, write grants, and executable SECURITY DEFINER functions.
# The connection must not be able to mutate data directly or through an RPC.
REMOTE_ACCESS="$(psql "$AGRILINK_PRODUCTION_READONLY_DB_URL" -X -A -t -v ON_ERROR_STOP=1 -c "
  SELECT CASE WHEN
    r.rolsuper OR r.rolcreatedb OR r.rolcreaterole OR r.rolbypassrls OR r.rolreplication
    OR has_database_privilege(current_user, current_database(), 'CREATE')
    OR EXISTS (
      SELECT 1
      FROM pg_namespace n
      WHERE left(n.nspname,3) <> 'pg_'
        AND n.nspname <> 'information_schema'
        AND has_schema_privilege(current_user, n.oid, 'CREATE')
    )
    OR EXISTS (
      SELECT 1
      FROM pg_proc p
      JOIN pg_namespace n ON n.oid = p.pronamespace
      WHERE left(n.nspname,3) <> 'pg_'
        AND n.nspname <> 'information_schema'
        AND p.prosecdef
        AND has_function_privilege(current_user, p.oid, 'EXECUTE')
    )
    OR EXISTS (
      SELECT 1
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE left(n.nspname,3) <> 'pg_'
        AND n.nspname <> 'information_schema'
        AND (
          (c.relkind IN ('r','p','v','m','f') AND (
            has_table_privilege(current_user, c.oid, 'INSERT')
            OR has_table_privilege(current_user, c.oid, 'UPDATE')
            OR has_table_privilege(current_user, c.oid, 'DELETE')
            OR has_table_privilege(current_user, c.oid, 'TRUNCATE')
            OR has_any_column_privilege(current_user, c.oid, 'INSERT')
            OR has_any_column_privilege(current_user, c.oid, 'UPDATE')
          ))
          OR (c.relkind = 'S' AND (
            has_sequence_privilege(current_user, c.oid, 'USAGE')
            OR has_sequence_privilege(current_user, c.oid, 'UPDATE')
          ))
        )
    )
    OR EXISTS (
      SELECT 1
      FROM pg_roles member_role
      WHERE pg_has_role(current_user, member_role.oid, 'MEMBER')
        AND (
          member_role.rolsuper OR member_role.rolcreatedb
          OR member_role.rolcreaterole OR member_role.rolbypassrls
          OR member_role.rolreplication
          OR has_database_privilege(member_role.rolname, current_database(), 'CREATE')
          OR EXISTS (
            SELECT 1 FROM pg_namespace n
            WHERE left(n.nspname,3) <> 'pg_'
              AND n.nspname <> 'information_schema'
              AND has_schema_privilege(member_role.rolname, n.oid, 'CREATE')
          )
          OR EXISTS (
            SELECT 1 FROM pg_proc p
            JOIN pg_namespace n ON n.oid = p.pronamespace
            WHERE left(n.nspname,3) <> 'pg_'
              AND n.nspname <> 'information_schema'
              AND p.prosecdef
              AND has_function_privilege(member_role.rolname, p.oid, 'EXECUTE')
          )
          OR EXISTS (
            SELECT 1 FROM pg_class c
            JOIN pg_namespace n ON n.oid = c.relnamespace
            WHERE left(n.nspname,3) <> 'pg_'
              AND n.nspname <> 'information_schema'
              AND (
                (c.relkind IN ('r','p','v','m','f') AND (
                  has_table_privilege(member_role.rolname, c.oid, 'INSERT')
                  OR has_table_privilege(member_role.rolname, c.oid, 'UPDATE')
                  OR has_table_privilege(member_role.rolname, c.oid, 'DELETE')
                  OR has_table_privilege(member_role.rolname, c.oid, 'TRUNCATE')
                  OR has_any_column_privilege(member_role.rolname, c.oid, 'INSERT')
                  OR has_any_column_privilege(member_role.rolname, c.oid, 'UPDATE')
                ))
                OR (c.relkind = 'S' AND (
                  has_sequence_privilege(member_role.rolname, c.oid, 'USAGE')
                  OR has_sequence_privilege(member_role.rolname, c.oid, 'UPDATE')
                ))
              )
          )
        )
    )
  THEN 'write-capable' ELSE 'read-only' END
  FROM pg_roles r
  WHERE r.rolname = current_user;
")"
if [[ "$REMOTE_ACCESS" != "read-only" ]]; then
  echo "Refusing production export: the supplied DB role is privileged or has write grants. Use a dedicated read-only role." >&2
  exit 2
fi

TMP_DIR="$(mktemp -d "${TMPDIR:-/tmp}/agrilink-upgrade-rehearsal.XXXXXX")"
PROJECT_DIR="$TMP_DIR/project"
STACK_STARTED=0
PROJECT_ID="agrilink-upgrade-${BASHPID}"

cleanup() {
  if [[ "$STACK_STARTED" == "1" ]]; then
    (cd "$PROJECT_DIR" && supabase stop --no-backup >/dev/null 2>&1) || true
  fi
  rm -rf "$TMP_DIR"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

mkdir -p "$PROJECT_DIR/supabase"
cat > "$PROJECT_DIR/supabase/config.toml" <<TOML
project_id = "$PROJECT_ID"

[api]
port = 56321

[db]
port = 56322
shadow_port = 56320

[studio]
port = 56323

[inbucket]
port = 56324

[analytics]
port = 56327
TOML

echo "Starting a dedicated disposable Supabase stack..."
STACK_STARTED=1
(cd "$PROJECT_DIR" && supabase start -x studio,inbucket,imgproxy,logflare,vector,supavisor)

echo "Exporting production schema only (no production writes; no data dump)..."
supabase db dump --db-url "$AGRILINK_PRODUCTION_READONLY_DB_URL" -f "$TMP_DIR/production-schema.sql"
[[ -s "$TMP_DIR/production-schema.sql" ]] || { echo "Schema dump is empty." >&2; exit 1; }
if grep -Eq '^COPY .* FROM stdin;' "$TMP_DIR/production-schema.sql"; then
  echo "Unexpected table-data COPY statement in schema-only dump; refusing to continue." >&2
  exit 1
fi

# The disposable Supabase database already has its public schema.
# Remove only pg_dump's top-level CREATE SCHEMA statement if present.
sed '/^CREATE SCHEMA public;$/d' "$TMP_DIR/production-schema.sql" > "$TMP_DIR/production-schema-restorable.sql"

LOCAL_DB_URL="postgresql://postgres:postgres@127.0.0.1:56322/postgres"
echo "Restoring the schema snapshot into the disposable local database..."
psql "$LOCAL_DB_URL" -v ON_ERROR_STOP=1 -f "$TMP_DIR/production-schema-restorable.sql" >/dev/null

echo "Applying the candidate forward-only migration to the local snapshot..."
psql "$LOCAL_DB_URL" -v ON_ERROR_STOP=1 -f "$MIGRATION" >/dev/null

echo "Checking post-migration invariants..."
psql "$LOCAL_DB_URL" -v ON_ERROR_STOP=1 <<'SQL'
DO $rehearsal$
DECLARE
  v_table oid;
  v_function oid;
BEGIN
  IF to_regprocedure('public.admin_release_marketplace_allocations_after_delivery(uuid)') IS NULL THEN
    RAISE EXCEPTION 'Missing explicit financial release RPC';
  END IF;

  IF to_regclass('private.marketplace_payout_beneficiary_details') IS NULL THEN
    RAISE EXCEPTION 'Missing private payout bank details table';
  END IF;

  SELECT c.oid INTO v_table
  FROM pg_class c
  JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'private'
    AND c.relname = 'marketplace_payout_beneficiary_details';

  IF v_table IS NULL OR NOT (SELECT relrowsecurity FROM pg_class WHERE oid = v_table) THEN
    RAISE EXCEPTION 'Private payout bank details table must have RLS enabled';
  END IF;

  IF has_schema_privilege('anon', 'private', 'USAGE')
     OR has_schema_privilege('authenticated', 'private', 'USAGE')
     OR has_schema_privilege('service_role', 'private', 'USAGE') THEN
    RAISE EXCEPTION 'Private schema is exposed to an application client role';
  END IF;

  IF has_table_privilege('anon', 'private.marketplace_payout_beneficiary_details', 'SELECT')
     OR has_table_privilege('authenticated', 'private.marketplace_payout_beneficiary_details', 'SELECT')
     OR has_table_privilege('service_role', 'private.marketplace_payout_beneficiary_details', 'SELECT')
     OR has_table_privilege('anon', 'private.marketplace_payout_beneficiary_details', 'INSERT')
     OR has_table_privilege('authenticated', 'private.marketplace_payout_beneficiary_details', 'INSERT')
     OR has_table_privilege('service_role', 'private.marketplace_payout_beneficiary_details', 'INSERT')
     OR has_table_privilege('anon', 'private.marketplace_payout_beneficiary_details', 'UPDATE')
     OR has_table_privilege('authenticated', 'private.marketplace_payout_beneficiary_details', 'UPDATE')
     OR has_table_privilege('service_role', 'private.marketplace_payout_beneficiary_details', 'UPDATE')
     OR has_table_privilege('anon', 'private.marketplace_payout_beneficiary_details', 'DELETE')
     OR has_table_privilege('authenticated', 'private.marketplace_payout_beneficiary_details', 'DELETE')
     OR has_table_privilege('service_role', 'private.marketplace_payout_beneficiary_details', 'DELETE') THEN
    RAISE EXCEPTION 'Private bank details table has an unexpected direct table grant';
  END IF;

  IF has_function_privilege('anon', 'private.is_valid_iban(text)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'private.is_valid_iban(text)', 'EXECUTE')
     OR has_function_privilege('service_role', 'private.is_valid_iban(text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'Private IBAN validator is executable by client roles';
  END IF;

  SELECT p.oid INTO v_function
  FROM pg_proc p
  JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public'
    AND p.proname = 'admin_release_marketplace_allocations_after_delivery'
    AND pg_get_function_identity_arguments(p.oid) = 'p_freight_load_id uuid';

  IF v_function IS NULL
     OR NOT (SELECT prosecdef FROM pg_proc WHERE oid = v_function)
     OR has_function_privilege('anon', v_function, 'EXECUTE')
     OR NOT has_function_privilege('authenticated', v_function, 'EXECUTE') THEN
    RAISE EXCEPTION 'Financial release RPC security/execute grants are incorrect';
  END IF;

  IF EXISTS (
    SELECT 1 FROM pg_trigger
    WHERE NOT tgisinternal
      AND tgname IN (
        'trg_release_marketplace_allocations_after_buyer_receipt',
        'trg_complete_pre_order_after_buyer_receipt',
        'sync_pre_order_after_freight_load_status'
      )
  ) THEN
    RAISE EXCEPTION 'Legacy cross-domain freight triggers remain installed';
  END IF;

  IF to_regprocedure('public.release_marketplace_allocations_after_buyer_receipt()') IS NOT NULL
     OR to_regprocedure('public.complete_pre_order_after_buyer_receipt()') IS NOT NULL
     OR to_regprocedure('public.sync_pre_order_with_freight_load()') IS NOT NULL THEN
    RAISE EXCEPTION 'Legacy cross-domain trigger functions remain installed';
  END IF;
END;
$rehearsal$;
SQL

echo "PASS: production-schema snapshot restored and candidate migration passed local postflight checks."
echo "The production database and its migration ledger were not modified."
