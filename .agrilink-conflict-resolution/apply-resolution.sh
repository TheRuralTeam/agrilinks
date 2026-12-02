#!/usr/bin/env bash
set -euo pipefail
ROOT="$(git rev-parse --show-toplevel)"
cd "$ROOT"
SRC="$ROOT/.agrilink-conflict-resolution"
for f in "$SRC/README.md" "$SRC/src-App.tsx" "$SRC/src-pages-P2PBeneficiary.tsx"; do
  test -s "$f" || { echo "Ficheiro de resolução em falta: $f" >&2; exit 1; }
done
# Refuse to overwrite unless all three files are still unmerged.
for f in README.md src/App.tsx src/pages/P2PBeneficiary.tsx; do
  git ls-files -u -- "$f" | grep -q . || { echo "O ficheiro já não está em conflito: $f" >&2; exit 1; }
done
cp "$SRC/README.md" README.md
cp "$SRC/src-App.tsx" src/App.tsx
cp "$SRC/src-pages-P2PBeneficiary.tsx" src/pages/P2PBeneficiary.tsx
if grep -nE '^(<<<<<<<|=======|>>>>>>>)' README.md src/App.tsx src/pages/P2PBeneficiary.tsx; then
  echo 'Foram encontrados marcadores de conflito; não foi feito git add.' >&2
  exit 1
fi
# Stage only the three resolved conflict files. No commit, push, migration or deploy.
git add README.md src/App.tsx src/pages/P2PBeneficiary.tsx
echo 'Conflitos resolvidos e três ficheiros staged.'
echo 'Agora execute: git status --short --branch'
echo 'Não foi criado commit nem feito push/deploy.'
