# Evidence 04: Supabase multi-tenant isolation and its verification

Every client lives in the same PostgreSQL database, separated by row-level security. Because
tenant isolation depends on database policy state, the expected configuration is verified
repeatedly against both environments, before and after schema work, rather than assumed from the
migrations that produced it.

---

## 1. The isolation model

The boundary is the account. Row-level security is enabled on every table without exception, and
policies anchor on `SECURITY DEFINER` helper functions rather than on comparisons written inline:
the caller's units, the caller's writable units, whether the caller administers a given account,
and whether the caller is a platform superadmin.

Anchoring on functions instead of inline predicates keeps the model auditable. There is one
definition of "the units this person can write to", every policy that needs it calls that one, and
changing it changes it everywhere. Duplicated policy logic would let those definitions diverge
between policies, with no single place to correct them.

Two conventions of this architecture follow from that, and they are decisions rather than rules of
PostgreSQL. Policy helper functions are `SECURITY DEFINER` so that evaluating a policy can resolve
membership and permissions without depending on the caller's own policies on the tables it reads,
which is what would otherwise make a policy recurse into itself. Privileged RPCs are
`SECURITY DEFINER` only where the operation intentionally needs server-side authority beyond the
caller's direct table privileges; where it does not, the function runs as the caller and the
table's policies apply to it like any other statement.

Storage follows the same model. The private document bucket's policies reuse the same helper
functions: read for any member of the unit, write only for someone who can load data into that
unit, and no update or delete policy for end users at all.

## 2. Why verification became necessary

In August 2026 the two environments were compared directly. Most tables had diverged in their
table-level privileges between development and production.

The divergence presented as neither an outage nor a reported error. In production, two of the
database roles lacked grants that their own code assumed. PostgreSQL returns a permission-denied
error for that, and the calling code was swallowing it. The result was a set of features that were
quietly degraded: automatic summaries, a configuration path, a data export missing a dozen tables,
several logging tables, and a few others. No data was lost, no essential path was blocked, and the
applications reported no error.

Privilege drift can degrade functionality without producing an obvious application-level failure.

The internal admin panel was unaffected, because it performs no direct table reads: it goes
through RPCs.

## 3. Declarative manifests

Two JSON manifests in the repository declare the expected state of the database:

**A privilege manifest.** For every table, the expected table-level privileges for each of the
three database roles (the anonymous role, the authenticated role, and the server-side role),
expressed through named profiles rather than repeated verb lists. Each entry also records which
RLS policies govern the table and which parts of the system consume it, so a table's declared
privileges can be read against its actual consumers.

It also carries an explicit allowlist of `SECURITY DEFINER` functions that legitimately accept
execution from the anonymous role, because they are invoked without a session by design. Anything
outside that allowlist appearing with anonymous execute permission is drift by definition.

**A policy manifest.** For every table and verb, the expected shape of the row-level security
policy.

Both manifests are versioned with the code. A schema change that does not update them fails
verification: the manifest declares the expected state rather than recording the observed one.

## 4. The verifiers

Two Node scripts compare each manifest against reality, in both the development and production
databases.

Their most important shared property: **neither leaves a persistent change behind.** Neither has
ever issued a grant or a revoke, and neither writes a policy that survives the run. A tool that
both detects drift and corrects it will eventually correct it in the wrong direction. Correcting
drift is a migration, written by hand, reviewed, and applied to both environments.

They differ in how. The privilege verifier is read-only: it queries catalogs and compares. The
policy verifier is not, for the reason below.

**The privilege verifier** queries the effective privilege per table, role and verb, covering the
complete privilege set. It exits non-zero on drift, on a table that exists in the database but is
not declared in the manifest, or on an environment it could not verify. It began life as a report-
only tool and was promoted to blocking once the drift it found had been cleared.

**The policy verifier** requires an additional canonicalization step. PostgreSQL rewrites every
policy expression when it stores it: it aliases set-returning functions, qualifies columns with
the table name, and inserts parentheses. Comparing the text a generator emits against what the
catalog returns never matches, and loosening the normalization until it does produces false
greens, which is the one result an isolation verifier cannot be allowed to produce.

The workable comparison is stored-against-stored, and getting there requires rollback-only
canonicalization. The verifier creates the expected policy as a temporary policy inside a
transaction, lets PostgreSQL normalize it, reads back the stored form, compares that against the
real one, and always ends in a rollback, so nothing it created outlives the check. Both sides then
came out of the same parser, so normalizing whitespace is enough. It canonicalizes all of a
table's expected expressions in one batched pass rather than one policy at a time, because doing
it individually is roughly fifteen hundred separate canonicalizations.

The policy verifier is not read-only: it performs temporary DDL inside a transaction and rolls it
back before completion. The property that holds is that verification never leaves the schema
different from how it found it.

That step is published here as a sanitized production excerpt:
[`snippets/policy-canonicalization-rollback.excerpt.mjs`](snippets/policy-canonicalization-rollback.excerpt.mjs).
It shows the stored-against-stored technique in full: the temporary policies are created only
inside the savepoint, the stored form is read back from the catalog, and both the success path and
the failure path return through a rollback, with the enclosing transaction ending in a rollback of
its own in a `finally`. Nothing the verifier creates survives the check. The excerpt omits
environment wiring, manifest resolution, the reporting layer and internal references; it is an
excerpt for inspection, not a runnable public mirror.

It distinguishes three states rather than two: pending (the table or column does not exist yet),
green (matches), and drift (differs). Collapsing pending into drift makes the report noisy enough
to stop being read.

## 5. What the verifiers provide

- **A measured drift figure.** "Zero drift in both environments" is a statement about the catalog
  at the time of the run, not about intent.
- **A check on the manual migration process.** Migrations are applied by hand to both environments
  in the same session. The verifiers turn a lapse into a failed check rather than a feature that
  silently stops working.
- **An auditable description of tenant isolation.** How one account's data is separated from
  another's can be answered with a mechanism plus its verification.

## 6. Related verifiers

The same posture produced two more catalog checks, both read-only: one that compares the migration
files against what the database records as applied (and which explicitly declares the database's
own migration registry non-authoritative, after it was measured to disagree with the repository),
and one that checks backwards compatibility of schema changes.

One case from the migration tooling. A deployment gate once blocked merges for five days by
comparing the raw checksum of function source text: three lines of comment were enough to make two
functionally identical functions hash differently, and both were already applied. No gate is built
on that comparison anymore, and the reason is documented alongside the verifier.

## 7. Scope of these claims

No row counts from production, identifiers, connection strings or credentials. The role names
mentioned here are PostgreSQL's standard roles in this stack.

There is no continuous integration pipeline running these verifiers on every push. They are run
deliberately, before and after schema work and before a merge to production.

---

## Status

In place and in use. The privilege manifest is in blocking mode.
