'use strict';
// Sanitized production excerpt.
// Source: bot/nucleo/intencion/prefiltro.js, at the audited source snapshot.
// Two selected regions from that one production source file, shown in source order.
// Internal task and phase references and historical commentary were removed, and comments
// were translated to English. The pattern definitions are deliberately omitted.
//
// This is an excerpt for inspection, not a runnable mirror: it is not wired to run here.

// PATRONES_CAPTURA_OBVIA is imported from the rules module of the same directory. It holds the
// two patterns both functions below consult, `verbo` and `monto`. Their definitions are
// deliberately omitted from this excerpt: what is published here is the control flow around
// them, not the language rules themselves.

// ---------------------------------------------------------------------------
// Region 1 of 2 — the deterministic fast path, ahead of any model call.
// ---------------------------------------------------------------------------

/**
 * Deterministic shortcut for an obvious capture.
 * Returns capture/high only when there is a clear financial action verb + a parseable amount.
 * Invariant: no DB access, not async, does not touch the channel, decides neither capability
 * nor plan.
 *
 * @param {string} texto
 * @returns {{ clase: 'captura' | null, confianza: 'alta' | 'baja' }}
 */
function clasificarRapido(texto) {
  if (!texto || typeof texto !== 'string') return { clase: null, confianza: 'baja' };
  const { verbo, monto } = PATRONES_CAPTURA_OBVIA;
  if (verbo.test(texto) && monto.test(texto)) return { clase: 'captura', confianza: 'alta' };
  return { clase: null, confianza: 'baja' };
}

// ---------------------------------------------------------------------------
// Region 2 of 2 — the deterministic group-direction override.
// ---------------------------------------------------------------------------

/**
 * A message with no money verb receives the direction of the group's configured label before it
 * reaches the classifier, but an explicit verb against it wins: that is why this function returns
 * null the moment it finds a verb — the verb, when present, always wins and is never overridden,
 * not even when it contradicts the label (the contradiction itself is flagged separately, further
 * down the pipeline). It only signs when the message has NO verb AND has an amount AND the label
 * imposes a direction; labels that impose no direction sign nothing. Pure: the same
 * PATRONES_CAPTURA_OBVIA that clasificarRapido already uses, no DB, not async.
 *
 * @param {string} texto
 * @param {string|null} etiqueta - the group's configured label, or null
 * @returns {'ingreso'|'egreso'|null}
 */
function signoDeGrupo(texto, etiqueta) {
  if (!texto || typeof texto !== 'string') return null;
  if (etiqueta !== 'ingreso' && etiqueta !== 'egreso') return null;
  const { verbo, monto } = PATRONES_CAPTURA_OBVIA;
  if (verbo.test(texto)) return null;
  if (!monto.test(texto)) return null;
  return etiqueta;
}

// ---------------------------------------------------------------------------
// Remaining regions of the source file omitted: the module's import statement, the global
// interrupt classifier and its normalization helper, and the module exports. They are unrelated
// to the two guardrails shown above.
// ---------------------------------------------------------------------------
