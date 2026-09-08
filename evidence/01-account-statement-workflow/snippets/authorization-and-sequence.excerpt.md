# Authorization before allocation, and the allocator itself

Sanitized production excerpts.

Sources, both at the audited source snapshot:

- `supabase/functions/estado-cuenta-pdf/index.ts`
- `supabase/migrations/20260830090000_doc_archivos_y_estado_cuenta.sql`

Selected regions only. Internal task and document references and historical commentary were
removed, and comments were translated to English; code lines are unchanged. These are excerpts for
inspection, not a runnable mirror.

The two regions are one argument in two languages. The first shows that the authorization and
capability gates shown here all run before the first persistent effect. The second shows what that
first persistent effect is: a single statement whose row lock is the concurrency mechanism.

## Authorization before allocation

```ts
// Earlier in the same handler: request validation, caller authentication for both transports,
// and the position-visibility check that resolves `visible` and `usuario_id`. Omitted here —
// all of it is reads. `admin` is the service-role client.

    // 2. The person can WRITE in that unit, not just read it.
    //
    // Step 1 answers "can they see it?" with mis_unidades(), which is the READ predicate. Issuing
    // a statement is not a read: it takes a correlative number that is never recycled, uploads a
    // PDF, and writes to archivo, estado_cuenta_emision and movimientos_historial. Without this
    // step, a membership with 'lectura' capability would issue documents just the same — this
    // function runs with service_role, so the RLS policies that stop writes everywhere else in
    // the system do not reach it.
    //
    // IT GOES HERE, and not further down, because everything done up to this point is reads: the
    // position, the units, and the two in this very step. The first persistent effect is the
    // correlative, and a correlative consumed by a call that is rejected afterwards leaves a
    // permanent gap in that counterparty's series.
    //
    // It covers BOTH TRANSPORT BRANCHES with a single control: both converge on `usuario_id`
    // before this point — the person path takes it from the JWT, the server-caller path from the
    // body — so asking about `usuario_id` answers for both without duplicating the rule.
    //
    // AND IT CANNOT BE WEAKER THAN RLS. The database-side write-state clause used by
    // mis_unidades_carga() is unidad_permite_escritura(n.id), which resolves
    // cuenta_permite_escritura(cuenta_id) AND estado_unidad = 'activa'. Without that clause,
    // this function would let a suspended account or an archived unit issue, which is exactly
    // what RLS forbids them to write by any other route.
    //
    // That database-side clause is invoked rather than rewritten here. Its result is then passed
    // into the membership decision, so it cannot diverge the day it changes.
    const { data: permiteEscritura, error: errPermite } = await admin.rpc('unidad_permite_escritura', {
      p_unidad: visible.negocio_id,
    });
    if (errPermite) {
      return json({ error: `No se pudo resolver el estado de escritura: ${errPermite.message}` }, 500);
    }

    const { data: unidadDePosicion, error: errUnidad } = await admin
      .from('negocios')
      .select('cuenta_id')
      .eq('id', visible.negocio_id)
      .maybeSingle();
    if (errUnidad) {
      return json({ error: `No se pudo resolver la cuenta de la unidad: ${errUnidad.message}` }, 500);
    }

    const { data: membresias, error: errMembresias } = await admin
      .from('cuenta_usuarios')
      .select('cuenta_id, capacidad, alcance, estado, cuenta_usuario_unidades ( negocio_id )')
      .eq('usuario_id', usuario_id);
    if (errMembresias) {
      return json({ error: `No se pudo resolver la membresía: ${errMembresias.message}` }, 500);
    }

    if (!habilitaCarga(membresias, unidadDePosicion?.cuenta_id, visible.negocio_id, permiteEscritura)) {
      return json({ error: 'No podés emitir sobre la unidad de esta posición' }, 403);
    }

    // 3. That unit has the estado_cuenta_pdf capability.
    const { data: caps, error: errCaps } = await admin.rpc('mis_capacidades', {
      p_negocio_id: visible.negocio_id,
    });
    if (errCaps) return json({ error: `No se pudieron leer las capacidades: ${errCaps.message}` }, 500);
    if (!normalizarCapacidades(caps).includes(CAPACIDAD)) {
      return json({ error: 'La unidad no tiene habilitado el estado de cuenta en PDF' }, 403);
    }

    // ---------------------------------------------------------------------
    // Data resolution, then issuance, in that order.
    // ---------------------------------------------------------------------
    const emitido_el = new Date().toISOString().slice(0, 10);
    const resolucion = await resolverDatos(admin, { posicion_id, periodo_desde, periodo_hasta, emitido_el });

    // 1. Correlative. From here on, an error leaves the number consumed and it is NOT
    //    recycled: a gap in the series is a legible fact, and recycling numbers is
    //    exactly what breaks a correlative.
    const { data: numero, error: errNum } = await admin.rpc('estado_cuenta_siguiente_numero', {
      p_posicion_id: posicion_id,
    });
    if (errNum) return json({ error: `No se pudo tomar el número: ${errNum.message}` }, 500);

// Everything after this point — rendering, upload to the private bucket, the file row, the
// emission row, the history entry and the signed URL — is omitted from this excerpt.
```

## Concurrency-safe allocator

```sql
CREATE TABLE public.estado_cuenta_contador (
  posicion_id   uuid PRIMARY KEY REFERENCES public.posicion(id),
  negocio_id    uuid NOT NULL REFERENCES public.negocios(id),
  ultimo_numero int NOT NULL DEFAULT 0
);

-- RLS enablement, grants and policies for this table omitted from the excerpt.

-- ---------------------------------------------------------------------------
-- Correlative — SECURITY INVOKER
--
--    The ON CONFLICT DO UPDATE is the mechanism, not a matter of style: it takes
--    the row lock and serializes two concurrent emissions without an explicit
--    block. Reading the maximum and adding one passes the tests and only fails
--    under concurrency, which is exactly when the correlative matters.
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.estado_cuenta_siguiente_numero(p_posicion_id uuid)
RETURNS int
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path TO 'public','pg_temp'
AS $$
DECLARE
  v_negocio uuid;
  v_numero  int;
BEGIN
  SELECT negocio_id INTO v_negocio FROM public.posicion WHERE id = p_posicion_id;
  IF v_negocio IS NULL THEN
    RAISE EXCEPTION 'estado_cuenta_siguiente_numero: posicion % inexistente o fuera de alcance', p_posicion_id;
  END IF;

  INSERT INTO public.estado_cuenta_contador (posicion_id, negocio_id, ultimo_numero)
  VALUES (p_posicion_id, v_negocio, 1)
  ON CONFLICT (posicion_id)
  DO UPDATE SET ultimo_numero = estado_cuenta_contador.ultimo_numero + 1
  RETURNING ultimo_numero INTO v_numero;

  RETURN v_numero;
END $$;

-- REVOKE/GRANT statements for this function omitted from the excerpt.
```

## What this excerpt proves / does not prove

It proves the ordering and the allocation mechanism, and nothing beyond them.

**Proves**

- The write-capability check, the membership check and the feature-capability check all run
  before the correlative RPC is called. Every rejection branch in those gates returns, so a
  request rejected by any of them does not reach the allocator.
- The database-side write-state clause is not reimplemented here: `unidad_permite_escritura` is
  called, and its result is passed into `habilitaCarga` as an input to the membership decision.
- The counter is keyed per position, by primary key.
- The number is taken in one statement — `INSERT … ON CONFLICT (posicion_id) DO UPDATE …
  RETURNING` — so the row lock serializes concurrent emissions, with no read-then-write and no
  `MAX(numero) + 1`.
- The function is `SECURITY INVOKER` with a pinned `search_path`.

**Does not prove**

- Not end-to-end transactionality. The workflow is deliberately not transactional.
- Not gap-free numbering. A failure after allocation may consume a number and leave a gap; that
  is the designed behaviour, and numbers are not recycled.
- Not exactly-once emission, and not the absence of all race conditions.
- No distributed locking infrastructure is claimed; the serialization is a PostgreSQL row lock.
- Nothing about the bodies of `mis_unidades`, `mis_unidades_carga`, `unidad_permite_escritura`,
  `mis_capacidades` or `habilitaCarga`; the excerpt shows only that they are called, and in what
  order.
- Nothing about the correctness of the RLS policies themselves.
- Nothing about rendering, storage, delivery or PDF byte-identity; none of that is in scope here.
