#!/usr/bin/env node
/**
 * Read-only audit of local Supabase migration names and privileged identity seeds.
 * This script never applies, renames, or edits migrations.
 */
import { readdir, readFile, stat } from "node:fs/promises";
import path from "node:path";
import process from "node:process";

const root = process.cwd();
const migrationsDir = path.join(root, "supabase", "migrations");
const files = [];

async function walk(dir) {
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch (error) {
    if (error?.code === "ENOENT") {
      throw new Error(`Migration directory not found: ${path.relative(root, dir)}`);
    }
    throw error;
  }

  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) await walk(fullPath);
    else if (entry.isFile() && entry.name.endsWith(".sql")) files.push(fullPath);
  }
}

function relative(file) {
  return path.relative(root, file).split(path.sep).join("/");
}

await walk(migrationsDir);
files.sort();

const byVersion = new Map();
const invalidNames = [];
const emptyFiles = [];
const privilegedIdentitySeeds = [];

const uuidLiteral = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const privilegedSeedPatterns = [
  { label: "user_roles fixed UUID VALUES seed", source: `INSERT\\s+INTO\\s+(?:public\\.)?user_roles\\b[\\s\\S]{0,1000}?VALUES\\s*\\(\\s*'${uuidLiteral}'` },
  { label: "admin_permissions fixed UUID VALUES seed", source: `INSERT\\s+INTO\\s+(?:public\\.)?admin_permissions\\b[\\s\\S]{0,1200}?VALUES\\s*\\(\\s*'${uuidLiteral}'` },
  { label: "user_roles email-specific privileged seed", source: `INSERT\\s+INTO\\s+(?:public\\.)?user_roles\\b[\\s\\S]{0,1000}?SELECT[\\s\\S]{0,500}?WHERE[\\s\\S]{0,200}?email\\s*=\\s*'[^']+'` },
  { label: "root flag email-specific promotion", source: `UPDATE\\s+(?:public\\.)?users\\b[\\s\\S]{0,300}?SET[\\s\\S]{0,200}?(?:is_root_admin|is_super_root)\\s*=\\s*true[\\s\\S]{0,300}?WHERE\\s+email\\s*=\\s*'[^']+'` },
  { label: "root flag fixed UUID promotion", source: `UPDATE\\s+(?:public\\.)?users\\b[\\s\\S]{0,400}?SET[\\s\\S]{0,300}?(?:is_root_admin|is_super_root)\\s*=\\s*true[\\s\\S]{0,400}?WHERE\\s+id\\s*=\\s*'${uuidLiteral}'` },
];

for (const file of files) {
  const name = path.basename(file);
  const match = name.match(/^(\d{14})_(.+)\.sql$/);
  if (!match) invalidNames.push(relative(file));
  else {
    const version = match[1];
    const group = byVersion.get(version) ?? [];
    group.push(relative(file));
    byVersion.set(version, group);
  }

  const [contents, fileStat] = await Promise.all([
    readFile(file, "utf8"),
    stat(file),
  ]);
  if (fileStat.size === 0 || contents.trim().length === 0) emptyFiles.push(relative(file));

  for (const pattern of privilegedSeedPatterns) {
    const expression = new RegExp(pattern.source, "gi");
    for (const match of contents.matchAll(expression)) {
      privilegedIdentitySeeds.push({
        file: relative(file),
        line: contents.slice(0, match.index).split("\n").length,
        label: pattern.label,
      });
    }
  }
}

const duplicates = [...byVersion.entries()]
  .filter(([, group]) => group.length > 1)
  .sort(([a], [b]) => a.localeCompare(b));

console.log("AgriLink — auditoria local, somente leitura");
console.log(`Ficheiros SQL encontrados: ${files.length}`);
console.log(`Versões duplicadas: ${duplicates.length}`);
for (const [version, group] of duplicates) {
  console.log(`\nDUPLICADA ${version}`);
  for (const file of group) console.log(`  - ${file}`);
}

console.log(`\nNomes fora do padrão YYYYMMDDHHMMSS_nome.sql: ${invalidNames.length}`);
for (const file of invalidNames) console.log(`  - ${file}`);
console.log(`\nFicheiros vazios: ${emptyFiles.length}`);
for (const file of emptyFiles) console.log(`  - ${file}`);
console.log(`\nSeeds de contas privilegiadas com identidade fixa: ${privilegedIdentitySeeds.length}`);
for (const finding of privilegedIdentitySeeds) {
  console.log(`  - ${finding.file}:${finding.line} — ${finding.label}`);
}

console.log("\nNota: este relatório analisa apenas nomes/conteúdo local; não compara o ledger remoto nem prova se uma migration já foi aplicada.");
if (process.argv.includes("--check") && (duplicates.length || invalidNames.length || emptyFiles.length || privilegedIdentitySeeds.length)) {
  process.exitCode = 1;
}
