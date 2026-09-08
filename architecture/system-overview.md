# System overview

This describes the architecture as it runs at the snapshot. Legacy pieces are mentioned only where
they explain a decision.

The system is deliberately small in moving parts. There is no microservice topology, no message
broker and no service mesh. There is one long-lived process, a set of short-lived functions, and a
database that carries a large share of the logic.

---

## 1. The four deployable artifacts

The production repository is not a formal monorepo, but it contains four independently deployable
artifacts:

| Artifact | What it is | Runtime |
| --- | --- | --- |
| Client web application | React 19 + Vite + Tailwind single-page application | Static hosting with SPA rewrites |
| Internal admin panel | Separate React application, separate project, separate domain | Static hosting |
| Bot runtime | Single Node process, Express + Telegraf, two channel adapters | Long-lived container |
| Database schema | Versioned SQL migrations, RLS policies, RPC functions, scheduled jobs | Managed PostgreSQL (Supabase) |

There is no API server between the web application and the database. The browser talks to
PostgreSQL through the Supabase client, and every read and write passes through row-level
security. Anything that needs privileges beyond the caller's is a `SECURITY DEFINER` function
invoked as an RPC, or an Edge Function.

## 2. The conversational path

```mermaid
flowchart TD
    A[Channel event: WhatsApp webhook or Telegram update] --> B[Adapter]
    B --> C[Normalized message + surface descriptor]
    C --> D[Per-chat FIFO queue]
    D --> E[Runtime: single orchestrator]
    E --> F[Identity and memberships]
    F --> G[Turn phase]
    G --> H[Global interrupt check]
    H --> I[Resolve business unit]
    I --> J[Effective capabilities]
    J --> K[Write gate and subscription state, derived live]
    K --> L[Rehydrate open dialogue from the database]
    L --> M{Is this turn the answer to the open question?}
    M -->|yes| N[Pure field completer]
    M -->|no| O[AI interpretation, then deterministic policy]
    N --> P[Effects as data]
    O --> P
    P --> Q[Effects shell executes]
    Q --> R[Render, degraded to what the surface supports]
```

Two properties of this path were design decisions:

**Where before what.** The business unit is resolved before the message is interpreted. A message
that cannot be attributed to a unit never reaches the model, because there is nothing to interpret
it against.

**State is persisted, not in memory.** The authority on "is there an open dialogue" is a database
table, not a process-local map. The in-process map is a cache and says so. A restart does not
strand a half-finished conversation.

## 3. The purity boundary

The bot code is split into layers with a rule about who may touch what:

| Layer | Rule |
| --- | --- |
| Pure core | Decides. No database, no network, no channel. Returns data. |
| Effects shell | Executes what the core described. Impure by definition. |
| Domain | Reads and writes external state: identity, units, dialogue, operations, interpretation. |
| Context and caches | The turn context, the queue, the model context, observability, formatting. |
| Surface | Per-channel capability descriptors and rendering. |
| Adapters | The only place where a channel protocol is spoken. |
| Orchestrator | Joins all of the above. |

The core emits effects as plain data and a separate registry of executors runs them. An effect type
that is declared but has no executor throws rather than silently doing nothing: a plan the shell
cannot execute is a bug, not a no-op.

This boundary is enforced by a test, not by convention. See
[evidence 05](../evidence/05-qa-architecture-guards/README.md).

The rule is not held perfectly everywhere: the pure core and the context layer contain no
channel-name branching, while three domain modules and the orchestrator do. That is recorded as
named debt.

## 4. AI in the path

Two model calls exist in the conversational path and one outside it:

- **Interpretation.** A classifier and extractor call that returns a class, a confidence level and
  structured extraction. A deterministic prefilter can answer first for an obvious message and
  skip the call entirely.
- **Vision.** Reading a receipt, an invoice or a cheque from an image, on the image path only.
- **Speech-to-text.** Voice notes are transcribed at the edge, in the adapter, so the core always
  receives text.
- **Summaries**, generated outside the turn, in a separate function.

The calls that run inside the turn (interpretation, vision and speech-to-text) each have an
explicit timeout and zero retries, sized against the turn's end-to-end budget rather than left at
SDK defaults. That is covered in
[evidence 03](../evidence/03-whatsapp-webhook/README.md).

## 5. Database responsibilities

More logic lives in PostgreSQL than is typical. It is the only place all three surfaces (web,
admin, bot) pass through.

- **Row-level security on every table.** Policies are anchored on `SECURITY DEFINER` helper
  functions (the caller's units, the caller's writable units, whether the caller administers a
  given account, whether the caller is a platform superadmin), never on ad-hoc comparisons
  scattered through policies.
- **Balances are calculated, never stored.** A position has no balance column. A function computes
  it as of a date. The invariant that a balance equals the sum of its pending items is implemented
  as an executable verification function, not as a convention.
- **The correlative number of an emitted document** is allocated with a single upsert-and-return
  statement, so two concurrent emissions serialize on the row lock instead of racing a
  read-then-write.
- **Schema changes exist only as migrations.** A change that is not a versioned `.sql` file in the
  repository does not exist. It is applied to both environments in the same session and committed
  alongside the code that uses it.

## 6. Edge Functions

Short-lived Deno functions handle the work that needs elevated privileges, a different runtime, or
isolation from the bot process. There are eleven Edge Function directories in the repository,
covering account creation, the admin panel's account-provisioning transaction, support
authentication, account statement PDF rendering, business data export, file purging by retention,
AI summaries, email and invitation delivery, and the SMS/WhatsApp hook that delivers login
one-time passwords.

PDF rendering runs here rather than in the bot for three measured reasons: the bot container has
documented version fragility, and keeping rendering out of it limits the responsibilities carried
by that process; PDF rendering is bursty CPU and the WhatsApp webhook has to acknowledge quickly;
and Edge Functions were already the runtime used for short-lived privileged workloads.

## 7. Storage

The two storage buckets have different access models. The original public bucket holds profile
images. Documents live in a private bucket with a closed MIME allowlist and a size ceiling.

The object path is prefixed by account, then unit, then entity type, then year and month. The
account comes first even though the table's RLS is per unit, because retention, quota and backup
all operate per account, and a prefix listing is cheaper than a full bucket walk. The object is
named by its record id, never by the name the user uploaded; that name is a column, shown to the
person and sent back with the file, and never part of the path.

Storage policies reuse the same helper functions that govern the tables: read for any member of
the unit, write only for someone who can load data into that unit, no update or delete policy for
end users. An object is immutable; a correction is a new file and the old record is annulled.
Purging by retention deletes the object and keeps the row, marked as purged.

Downloads are always short-lived signed URLs generated server-side, never stored in the database
and never sent through a channel that would persist them.

## 8. Background jobs

Two rails, split by responsibility. Database-scheduled jobs determine lifecycle state and enqueue
work; process-level jobs deliver notifications and drain the outbox.

- **Inside PostgreSQL, on the database scheduler:** the subscription lifecycle (which enqueues
  into an outbox), file retention and purging, and identity cleanup.
- **Inside the bot process, on a Node scheduler pinned to the Argentine timezone:** daily
  summaries, due-date alerts, negative-close alerts, monthly summaries, inactivity alerts, and
  draining the outbox the database filled.

The consequence is intentional: if the long-lived process is down, the database continues to
advance lifecycle state, and delivery is delayed rather than lost.

Recipients for proactive messages are built from the membership table, filtered by active status,
write capability and the account's subscription state, expanded across every unit in the person's
scope, then checked per unit against effective capabilities, the opt-in preference and channel
availability.

## 9. External services

| Service | Used for |
| --- | --- |
| Anthropic | Message interpretation and image reading in the bot |
| OpenAI | Speech-to-text on voice notes |
| Meta WhatsApp Cloud API | Capture channel and login one-time passwords |
| Telegram | Capture channel, including group routing |
| Email provider | Transactional email through an Edge Function |
| Mercado Pago | Recurring subscription, now legacy after the commercial change |

## 10. Deployment

The client application and the admin panel deploy as separate static projects with separate
domains. The bot deploys as a container. The database is migrated by hand against both
environments in the same session, verified by the non-persistent manifest verifiers described in
[evidence 04](../evidence/04-supabase-isolation-verification/README.md).

There is no general CI pipeline that runs the QA suite on every push. The bot test suites, the
privilege and policy verifiers against both databases, and the migration and
backwards-compatibility verifiers are invoked manually. The web application's deployment build is
different: its build command includes the lint gate with inline suppressions disabled, so that gate
runs whenever that deployment build runs.
