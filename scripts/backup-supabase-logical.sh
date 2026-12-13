#!/usr/bin/env bash
set -Eeuo pipefail

# Creates a private logical backup of the AgriLink Supabase database.
# Storage binary objects and external provider configuration are NOT included.
readonly PROJECT_REF="oqcrfqtlfqwrxxmsjpaf"
readonly BACKUP_ROOT="${AGRILINK_BACKUP_DIR:-${HOME}/agrilink-backups}"

fail() {
  printf 'ERRO: %s\n' "$*" >&2
  exit 1
}

# Reintroduz explicitamente o Node.js do Windows no PATH POSIX do Git Bash.
# O shim npm em node_modules/.bin usa /usr/bin/env node.
if [[ -n "${AGRILINK_NODE_DIR:-}" ]]; then
  command -v cygpath >/dev/null 2>&1 || fail "cygpath não encontrado; não foi possível localizar o Node.js do Windows."
  node_dir_posix="$(cygpath -u "$AGRILINK_NODE_DIR")"
  [[ -d "$node_dir_posix" ]] || fail "Directório do Node.js não encontrado no Git Bash: $node_dir_posix"
  export PATH="$node_dir_posix:$PATH"
fi

command -v node >/dev/null 2>&1 || fail "Node.js não encontrado no PATH do Git Bash."
command -v supabase >/dev/null 2>&1 || fail "Supabase CLI não encontrado."
command -v docker >/dev/null 2>&1 || fail "Docker não encontrado; supabase db dump utiliza Docker."

# Prompt in Bash itself: do not depend on PowerShell -> Git Bash environment
# propagation for a database credential.
if [[ -z "${SUPABASE_DB_URL:-}" ]]; then
  printf 'Connection string do Supabase AgriLink: ' >&2
  IFS= read -r -s SUPABASE_DB_URL
  printf '\n' >&2
  export SUPABASE_DB_URL
fi

[[ -n "${SUPABASE_DB_URL:-}" ]] || fail "A connection string não pode estar vazia."
[[ "$SUPABASE_DB_URL" == *"$PROJECT_REF"* ]] || fail "A ligação não identifica o projecto AgriLink esperado ($PROJECT_REF)."

umask 077
timestamp="$(date -u +'%Y%m%dT%H%M%SZ')"
backup_dir="${BACKUP_ROOT%/}/$PROJECT_REF/$timestamp"
mkdir -p "$(dirname "$backup_dir")"
mkdir "$backup_dir"
chmod 700 "$backup_dir"

manifest="$backup_dir/MANIFEST.txt"
{
  printf 'project_ref=%s\n' "$PROJECT_REF"
  printf 'created_at_utc=%s\n' "$timestamp"
  printf 'status=in_progress\n'
  printf 'supabase_cli=%s\n' "$(supabase --version 2>/dev/null || printf 'unknown')"
  printf 'git_commit=%s\n' "$(git rev-parse HEAD 2>/dev/null || printf 'unknown')"
  printf 'format=plain SQL; split roles/schema/data\n'
  printf 'storage_binary_objects=included:false\n'
  printf 'auth_provider_settings_and_edge_function_secrets=included:false\n'
} > "$manifest"
chmod 600 "$manifest"

finalize_backup() {
  local exit_code=$?
  if [[ -f "$manifest" && "$exit_code" -ne 0 ]]; then
    sed -i 's/^status=.*/status=failed/' "$manifest"
  fi
}
trap finalize_backup EXIT

printf 'A criar backup lógico privado de %s...\n' "$PROJECT_REF"

supabase db dump --db-url "$SUPABASE_DB_URL" -f "$backup_dir/roles.sql" --role-only
supabase db dump --db-url "$SUPABASE_DB_URL" -f "$backup_dir/schema.sql"
supabase db dump --db-url "$SUPABASE_DB_URL" -f "$backup_dir/data.sql" --use-copy --data-only \
  -x "storage.buckets_vectors" -x "storage.vector_indexes"

for file in roles.sql schema.sql data.sql; do
  [[ -s "$backup_dir/$file" ]] || fail "O ficheiro $file está vazio ou não foi criado."
  chmod 600 "$backup_dir/$file"
done

(
  cd "$backup_dir"
  sha256sum roles.sql schema.sql data.sql > SHA256SUMS
)
chmod 600 "$backup_dir/SHA256SUMS"

sed -i 's/^status=.*/status=complete/' "$manifest"
chmod 600 "$manifest"
printf '\nBackup lógico concluído: %s\n' "$backup_dir"
printf 'Verifique SHA256SUMS e copie a pasta para armazenamento privado fora deste computador.\n'
printf 'ATENÇÃO: os ficheiros binários do Supabase Storage e configurações externas exigem backup separado.\n'
