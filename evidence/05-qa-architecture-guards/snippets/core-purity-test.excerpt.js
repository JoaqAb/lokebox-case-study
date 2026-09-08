'use strict';
// Sanitized production excerpt.
// Source: bot/tests/pureza.test.js, at the audited source snapshot.
// Internal task references and historical commentary were removed, and comments
// and test labels were translated to English. The logic below is otherwise
// preserved from the production guard.
//
// This is an excerpt for inspection, not a runnable mirror: it resolves paths
// against the private repository's layout and is not wired to run here.

// Purity test for the bot's core. The cardinal rule: no file under bot/nucleo/ may
// import (DIRECT require) supabase, the dialogue store, the operations store, the
// session cache, the model client or an adapter — nor their equivalent SDKs
// (@supabase/supabase-js, @anthropic-ai/sdk, openai, telegraf). The check is STATIC
// and DIRECT (NOT transitive): it looks at each core file's own requires, not at what
// those requires drag in (a core -> handlers/dominio import is legal as long as it is
// not one of the forbidden ones). Pure: it only READS files, it does not execute the
// bot. It runs from any working directory, resolving everything against __dirname.
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const BOT_DIR = path.join(__dirname, '..');
const NUCLEO_DIR = path.join(BOT_DIR, 'nucleo');

// Bot modules forbidden in the core (RELATIVE require), by canonical path identity.
const REL_PROHIBIDOS = [
  path.join(BOT_DIR, 'supabase.js'),
  path.join(BOT_DIR, 'dominio', 'hilo.js'),
  path.join(BOT_DIR, 'dominio', 'operaciones.js'),
  path.join(BOT_DIR, 'core', 'session.js'),
  path.join(BOT_DIR, 'claude.js'),
];
// Any require that resolves INSIDE adapters/ is an adapter -> forbidden.
const ADAPTERS_DIR = path.join(BOT_DIR, 'adapters') + path.sep;

// npm packages that give away DB/network/channel access (BARE require). An adapter never
// arrives by bare name, but its SDK does.
const PKG_PROHIBIDOS = new Set(['@supabase/supabase-js', '@anthropic-ai/sdk', 'openai', 'telegraf']);

// Recursive listing of *.js under a directory.
function listarJs(dir) {
  const out = [];
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, ent.name);
    if (ent.isDirectory()) out.push(...listarJs(p));
    else if (ent.isFile() && p.endsWith('.js')) out.push(p);
  }
  return out;
}

// Extracts the targets of require('X') / require("X") from a source (static require of a
// string literal).
function requiresDe(src) {
  const out = [];
  const re = /require\(\s*['"]([^'"]+)['"]\s*\)/g;
  let m;
  while ((m = re.exec(src)) !== null) out.push(m[1]);
  return out;
}

// Resolves a relative require to a canonical .js path (appends .js when no extension).
function resolverRel(fileDir, target) {
  let abs = path.resolve(fileDir, target);
  if (!abs.endsWith('.js')) abs += '.js';
  return abs;
}

// Returns the violation label if the require is forbidden, or null if it is legal.
function violacion(fileDir, target) {
  if (target.startsWith('.')) {
    const abs = resolverRel(fileDir, target);
    if (REL_PROHIBIDOS.includes(abs)) return path.relative(BOT_DIR, abs);
    if (abs.startsWith(ADAPTERS_DIR)) return path.relative(BOT_DIR, abs);
    return null;
  }
  if (PKG_PROHIBIDOS.has(target)) return target;
  return null;
}

const archivos = listarJs(NUCLEO_DIR);
const violaciones = [];
for (const f of archivos) {
  const src = fs.readFileSync(f, 'utf8');
  const fileDir = path.dirname(f);
  for (const target of requiresDe(src)) {
    const hit = violacion(fileDir, target);
    if (hit) violaciones.push(`${path.relative(BOT_DIR, f)} -> require('${target}') [${hit}]`);
  }
}

let pass = 0, fail = 0;
function t(n, fn) { try { fn(); pass++; console.log(`  ok   ${n}`); } catch (e) { fail++; console.error(`  FAIL ${n}: ${e.message}`); } }

// Anti-false-green guard: if the file walk breaks and scans nothing, the test must NOT
// pass in silence.
t('P1 the core files were scanned', () => {
  assert.ok(archivos.length >= 10, `expected >=10 files in nucleo/, got ${archivos.length} (broken walk?)`);
});
t('P2 no core file imports supabase/hilo/operaciones/session/claude/adapter nor their SDKs', () => {
  assert.strictEqual(violaciones.length, 0, `forbidden imports in nucleo/:\n    ${violaciones.join('\n    ')}`);
});

console.log(`\n${archivos.length} files of nucleo/ scanned`);
console.log(`${pass} ok, ${fail} fail`);
process.exit(fail === 0 ? 0 : 1);
