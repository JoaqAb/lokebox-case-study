// Sanitized production excerpt.
// Source: scripts/verificar_politicas.mjs, at the audited source snapshot.
// Internal task references and unrelated wiring were removed, and comments were translated
// to English. Two regions of that same source file are shown, in source order, separated by
// an explicit omission marker; the logic between them is unchanged.
//
// This is an excerpt for inspection, not a runnable mirror: connection setup, manifest
// resolution and the reporting layer are omitted, and it is not wired to run here.

// ---------------------------------------------------------------------------
// Region 1 of 2 — the canonicalization step.
// ---------------------------------------------------------------------------

function normalizar(sql) {
  return sql.replace(/\s+/g, ' ').replace(/\(\s*/g, '(').replace(/\s*\)/g, ')').trim().toLowerCase();
}

// Postgres rewrites every policy expression when it stores it: it aliases set-returning
// functions ("mis_unidades() AS mis_unidades"), qualifies columns with the table name, and
// adds parentheses. Comparing the text the generator emits against pg_policies never matches,
// not even with the most aggressive textual normalization — and loosening it until it does is
// worse, because an isolation verifier that produces false greens is of no use at all.
//
// The only honest comparison is stored-against-stored: the EXPECTED policy is created inside a
// transaction, how Postgres left it is read back, and only then is it compared against the real
// one. Both sides came out of the same parser, so normalizing whitespace is enough.
// The transaction ALWAYS ends in ROLLBACK: this script still leaves no trace behind.
// It canonicalizes ALL of a table's expected expressions in a single trip: the temporary
// policies are created together, read together and dropped together. Doing it one at a time is
// ~1500 round trips per run and the script never finishes.
async function canonizarTabla(client, tabla, pendientesDeCanonizar) {
  if (!pendientesDeCanonizar.length) return;
  const PREFIJO = '__verif_pol_';
  const crea = pendientesDeCanonizar.map(({ verbo, esp }, i) => {
    const clausula = verbo === 'insert' ? `WITH CHECK (${esp.sql})` : `USING (${esp.sql})`;
    return `CREATE POLICY "${PREFIJO}${i}" ON public.${tabla} FOR ${verbo.toUpperCase()} TO authenticated ${clausula};`;
  }).join('\n');

  await client.query('SAVEPOINT sp_norm');
  try {
    await client.query(crea);
    const { rows } = await client.query(
      `SELECT policyname, qual, with_check FROM pg_policies
        WHERE schemaname='public' AND tablename=$1 AND policyname LIKE '${PREFIJO}%'`, [tabla]
    );
    const porNombre = new Map(rows.map((r) => [r.policyname, r]));
    pendientesDeCanonizar.forEach(({ verbo, esp }, i) => {
      const r = porNombre.get(`${PREFIJO}${i}`);
      if (!r) return;
      const canonica = verbo === 'insert' ? r.with_check : r.qual;
      if (canonica) esp.sql = canonica;
    });
    await client.query('ROLLBACK TO SAVEPOINT sp_norm');
  } catch {
    // An expression that does not compile against this environment is not "drift": it is a table
    // or a column that does not exist here yet. The generator's text is left as is and the caller
    // classifies it.
    await client.query('ROLLBACK TO SAVEPOINT sp_norm');
  }
  await client.query('RELEASE SAVEPOINT sp_norm');
}

// ---------------------------------------------------------------------------
// Unrelated regions omitted: the manifest-to-expected-expression resolver, the catalog reads,
// and the comparison step that applies normalizar() to the canonicalized expectation and to the
// stored expression read from pg_policies, classifying each row as pending, green or drift.
//
// Region 2 of 2 — the transaction frame the canonicalization runs inside.
// ---------------------------------------------------------------------------

async function auditarEntorno(nombre, dbUrl, manifest) {
  // Connection setup and the unverified-environment branch omitted. The connection and its
  // teardown are wrapped in their own try/finally, inside which the block below runs.
    const filas = [];
    // The transaction leaves no persistent schema change: canonicalization creates and drops
    // temporary policies so that Postgres normalizes them, and everything is discarded in the
    // final ROLLBACK.
    await client.query('BEGIN');
    try {
      for (const [tabla, tablaDef] of Object.entries(manifest.tablas)) {
        const esperado = esperadoParaTabla(manifest, tabla, tablaDef, columnasPorTabla, funcionesDisponibles);
        const aCanonizar = [];
        for (const verbo of VERBOS) {
          for (const esp of esperado[verbo]) {
            if (!esp.pendiente && esp.sql) aCanonizar.push({ verbo, esp });
          }
        }
        await canonizarTabla(client, tabla, aCanonizar);
        filas.push(...compararTabla(tabla, esperado, realesPorTablaVerbo));
      }
    } finally {
      await client.query('ROLLBACK');
    }
  // Return of the collected rows and connection teardown omitted.
}
