# Lokebox

Business operations platform for messaging-driven workflows, internal tools and a shared
multi-tenant data model.

Businesses capture and review their day-to-day operational and financial activity through a chat
bot on WhatsApp or Telegram, using ordinary language, text, voice notes, photos of receipts and
documents. What is sent is converted into structured records and made available in a React
operational application, where it is corrected, reconciled and reported on. An internal admin
application handles account, contract and capability setup. Application state is stored in
PostgreSQL through Supabase, with row-level security as the isolation mechanism and operational
capabilities enabled per account through contracts.

The first version was built in May 2026, with documented production usage from June 2026. The
current implementation is for a fuel distribution business, and its requirements were built into
the shared codebase rather than into a client fork.

This repository documents selected architecture decisions, product evolution, implementation
patterns and technical evidence from the private production codebase.

Technical status snapshot: September 7, 2026.

![The Lokey bot on WhatsApp, with demo data: a payment, a cheque and a receipt photo become records](assets/assistant-chat-demo.png)

*Demo data from a fictional business. When the amount is above the business threshold, the entry
affects a third party's account or the model is not confident, the bot asks for confirmation
("Sí, guardar", save) before writing anything.*

---

## What it is

Lokebox is an operations platform for small and mid-sized Argentine businesses.

The capture surface is messaging. People send what happened as they would describe it to a
colleague, and the system turns that into structured records. The review surface is the web
application: everything captured from chat is immediately visible there, where it can be
corrected, allocated, reconciled and turned into documents and reports.

Around that core there is an internal administration application used to set up accounts,
contracts and capabilities, plus background jobs, notifications, document generation and private
file storage.

The delivery model is a shared platform:

- All client accounts live in the same production codebase and the same database, separated by
  row-level isolation. The product is delivered through several shared deployable artifacts,
  not through client-specific forks.
- Operational capabilities are built into that shared core and enabled per account through
  contracts.
- The production repository is private. This repository holds the public technical record.

## Where it came from

Lokebox originated from operational workflows I had to manage directly, where information was
distributed across messages, spreadsheets, paper records and disconnected tools, and reconciling
it fell to whoever had the least time available.

The first version was built in May 2026. Within four days it covered income records, expense
records and a dashboard; three days after the first commit a Telegram bot was capturing movements
end to end from a chat. Messaging came first because it is where the data already was, and it
remains the primary capture surface for the same reason.

What followed was shaped by contact with operations: production use from June 2026, a self-service
commercial phase, a redesign of the bot runtime, and a change in commercial model that reshaped
the codebase.

## What I built

### Conversational workflows

WhatsApp and Telegram, both in production. Text, voice notes, images and documents. Multi-turn
interactions with persisted conversation state, so a dialogue survives a process restart. Per-chat
serialization so two messages from the same person never race each other over the same pending
operation. Group chat routing on Telegram, where a message posted in an operational group is
captured with the semantics of that group.

### Operational workflows

Income and expense records as the unit of the ledger. Current accounts with calculated balances
(never stored, always derived). Payment allocation against pending items. Cheques and electronic
cheques with a lifecycle recorded as events rather than inferred from dates. Composed operations
that group many lines into one business event. Own cash boxes with calculated balances and
transfers between them. A reconciliation screen that compares the balance Lokebox derives against
the balance the client declared in their previous source, position by position.

### Documents

Receipt and cheque capture from a photo. Attachments anchored to a movement, an operation, a
counterparty or a position. Deterministic PDF generation for account statements, with a
correlative number per position, stored in private object storage, delivered through short-lived
signed URLs. Retention and purge policy where the object is deleted and the record survives.

### AI

Intent classification, structured extraction from free-form language, document and receipt vision,
speech-to-text, and generated summaries. See [AI in Lokebox](#ai-in-lokebox) for where the line is
drawn.

### Integrations

WhatsApp Cloud API (webhook, media download, message templates, OTP delivery through the auth
hook), Telegram, transactional email, and a Mercado Pago subscription integration that is now
legacy after the commercial change described below.

### Internal tools

An internal administration panel, deployed separately from the client application, behind
mandatory multi-factor authentication that is revalidated server-side against a table rather than
trusted from a token claim. It covers account setup, contract setup, capability management,
person and permission management, invitations, metrics, and a support lens that inspects a client
account read-only, without impersonating the client's session and without swapping the operator's
own session.

### Data and platform

Supabase and PostgreSQL. Row-level security on every table. Business logic in `SECURITY DEFINER`
functions invoked as RPCs. Versioned SQL migrations as the only legitimate way a schema change
exists. Private storage buckets with policies anchored on the same functions that govern the
tables. Scheduled jobs split across two rails: the database decides, the long-lived process
delivers.

### QA and delivery

An executable architecture guard that fails the bot test suite if the pure core imports anything
impure. A deployment lint gate that runs with inline suppressions disabled, so an exception has to
be declared centrally with a reason instead of silenced next to the line. Test suites for the bot
including end-to-end cases with an injected frozen clock. Declarative manifests of expected
database privileges and policies, with verifiers that compare them against the actual state of the
development and production databases and leave no persistent change behind.

## From product to implementation platform

The commercial model changed in August 2026, and the codebase moved with it.

The early product was messaging-first: capture from chat, review on the web. From June to July
2026 it was pushed toward self-service SaaS, with conversational signup through the bot, plan
selection, subscription infrastructure and recurring payment through Mercado Pago, with
entitlements derived from the plan a business had selected.

That direction was replaced in August 2026 by a commercial decision. The unit sold stopped being a
subscription and became an implemented solution: assessment, configuration, development of what is
missing, opening balances, training and an acceptance milestone, plus a monthly maintenance fee.
Lokebox shifted from a self-service subscription product to a platform used to deliver scoped
client implementations.

That decision changed the code:

- Contracts became the commercial unit. Plans survive only as contract templates, not as a public
  offer.
- Entitlement moved from plan-derived to contract-derived. Capabilities now resolve from the
  active contracts' own rows plus per-unit overrides; the plan template seeds a contract rather
  than being read at request time.
- The account, unit and movement hierarchy was introduced. The account is the client company and
  the isolation boundary; a unit is a branch, site, project or vehicle; a movement hangs off a
  unit.
- The self-service acquisition path was retired rather than frozen: conversational signup and
  automatic subscription onboarding are legacy, and the screens that served them were removed
  from the application with a written record of what replaced each one.

## Client implementation: fuel distribution

The current implementation is for a fuel distribution business in Argentina. The client is not
named here.

Their operation before Lokebox: work spread across spreadsheets and WhatsApp groups; one purchase
feeding several sales; current-account balances carried through spreadsheet formulas that broke
when a row was inserted; cheques circulating between counterparties; operational detail living
inside cell comments and chat messages; the same counterparty written three to five different
ways; documents and movements reconciled by hand.

### Existing platform capabilities reused

The conversational pipeline, both channels, language interpretation with deterministic guardrails,
account-level isolation, the contract and capability model, per-person permissions, the dashboard
and web surfaces, notification infrastructure, and the internal administration panel. None of it
was rebuilt for this client.

### Reusable capabilities created

Built for this implementation, built into the shared platform, and available to any account whose
contract enables them:

| Capability | State |
| --- | --- |
| Current accounts with calculated balances and positions per counterparty and role | Deployed to production |
| Payment allocation against pending items, automatic by age and redoable by hand | Deployed to production |
| Cheque and electronic cheque lifecycle recorded as events | Deployed to production |
| Composed operations grouping many lines into one business event | Deployed to production |
| Own cash boxes with calculated balances and transfers | Deployed to production |
| Counterparty registry with multiple aliases and multiple roles | Deployed to production |
| Attachments anchored to domain entities, in private storage | Deployed to production |
| Account statement PDF with correlative numbering and audit record | Deployed to production |
| Reconciliation screen comparing derived balance against declared balance | Deployed to production |
| Group chat routing on Telegram | Deployed to production, client-side activation pending |
| Opening-balance import from a structured template | In progress |

### Client configuration and data

What is specific to this client is data and configuration, not code: which capabilities their
contract enables, their units, their people and each person's four independent permission
dimensions, their counterparties and products with aliases, their group routing, their letterhead
for generated documents, and their opening balances.

### Implementation status

An account exists in production, created in September 2026. Several capabilities are built,
deployed and verified. The opening-balance import and the reconciliation against the client's
previous source are still in progress, and data-entry users are not invited until the reconciled
opening data is loaded.

Deployed to production, activated by the client, and accepted are three different states, and the
table above keeps them apart. At this snapshot the implementation is not complete and has not been
accepted. Acceptance here is not a date or a signature: it is the balances reconciling against the
client's previous source, on the reconciliation screen.

## Shared platform and client configuration

One shared production codebase and one shared database. Clients are represented through data and
configuration rather than source-code forks. There is no per-client branch, and runtime behavior
is not conditioned on client identity.

Details, including the layer-by-layer table of what is and is not client-specific, are in
[architecture/platform-and-client-model.md](architecture/platform-and-client-model.md).

### Current boundaries

- There is no no-code or configurable workflow engine. Workflows are shared application code.
- There is no per-client channel infrastructure. The current deployment uses one shared Telegram
  bot and one shared WhatsApp number across accounts; the tenant is resolved from the sender's
  identity.
- Branding is limited. No per-client theme or domain. The only client-branded artifact is the
  letterhead on generated PDFs.
- Some configuration still lives in source code rather than in data, and is inventoried as such.

## Architecture at a glance

```mermaid
flowchart TD
    WA[WhatsApp Cloud API] --> AD[Channel adapters]
    TG[Telegram] --> AD
    AD --> NM[Normalized message]
    NM --> RT[Conversational runtime]
    RT --> AI[AI interpretation]
    RT --> CORE[Pure deterministic core: arbiter and policy]
    AI --> CORE
    CORE --> FX[Effects shell]
    FX --> DB[(Supabase / PostgreSQL)]
    WEB[React web app] --> DB
    ADM[Internal admin panel] --> EF[Edge Functions]
    EF --> DB
    DB --> ST[(Private Storage)]
    JOBS[Scheduled jobs] --> DB
    JOBS --> FX
```

The runtime is a single Node process, not a distributed system. Server-side logic lives in three
places: PostgreSQL functions invoked as RPCs, Deno Edge Functions, and that process. There is no
separate API service between the web application and the database.

More detail in [architecture/system-overview.md](architecture/system-overview.md).

## AI in Lokebox

| AI handles | Deterministic code handles |
| --- | --- |
| Interpreting ordinary language | Which fields are required |
| Extracting structured fields from a message | Financial validation and balances |
| Reading receipts, cheques and documents from an image | Permissions and authorization |
| Speech-to-text on voice notes | System state and what gets executed |
| Generating summaries and readable text | Routing and policy decisions |

The design rule: AI where language is ambiguous, deterministic rules where money, permissions and
system state are involved.

Concretely, the model has no tool use, does not write to the database, and does not decide or
execute a workflow. It receives a bounded context and returns structured output; application code
validates it, applies a fixed sequence of gates, and produces effects as data that a separate
shell executes. A deterministic prefilter can settle an obvious message before the model is called
at all.

Worked through in [evidence/02-ai-deterministic-guardrails](evidence/02-ai-deterministic-guardrails/README.md).

## Selected technical evidence

1. **[End-to-end account statement workflow](evidence/01-account-statement-workflow/README.md)**
   A document requested from a chat, authorized before a number is allocated, numbered with a
   concurrency-safe correlative, rendered deterministically, stored privately and delivered through
   a short-lived signed URL. The service neither calculates balances nor takes a recipient.

2. **[AI interpretation with deterministic guardrails](evidence/02-ai-deterministic-guardrails/README.md)**
   The full path from a raw message to an executed effect: prefilter, structured interpretation,
   post-interpretation checks, turn arbiter, deterministic policy, effects. The model interprets;
   the application decides.

3. **[Production WhatsApp webhook](evidence/03-whatsapp-webhook/README.md)**
   Meta's verification challenge, HMAC-SHA256 signature verification over the raw request body
   with a timing-safe comparison, acknowledge-then-process, and explicit per-hop timeouts chosen
   against a measured turn budget.

4. **[Supabase multi-tenant isolation verification](evidence/04-supabase-isolation-verification/README.md)**
   Row-level security plus declarative manifests of expected policies and privileges, and
   non-persistent verifiers that compare them against both databases. Written after measuring that
   most tables had diverged between environments.

5. **[QA as executable architecture](evidence/05-qa-architecture-guards/README.md)**
   An architecture rule enforced by a test rather than by convention, a deployment lint gate that
   ignores inline suppressions, and a deterministic harness with an injected clock.

## Development workflow

```text
Operational problem
  -> scoped implementation block with acceptance criteria
  -> Claude Code / Codex
  -> review against the diff, the scope and the acceptance criteria
  -> tests, database verification, runtime checks
  -> commit and deploy
  -> observe and iterate
```

Claude Code and Codex are daily implementation tools, and they assist inspection and review as
well as implementation. What I retain ownership of: defining the problem, the requirements and the
scope of each block, the architecture and the product decisions, the acceptance criteria,
validation and QA, deployment, and whether a change ships.

The full method is in [workflow/ai-assisted-development.md](workflow/ai-assisted-development.md).

## Product evolution

Eight stages from the first financial modules in May 2026 to the current state, with a record of
what is legacy, what was replaced and what is planned.

See [evolution/product-evolution.md](evolution/product-evolution.md).

## Repository note

The production repository is private, and so are the client implementation materials. This
repository is intentionally scoped to selected architecture, implementation patterns and sanitized
technical evidence, and excludes anything that identifies the client or their data.

Selected evidence pages include sanitized production excerpts alongside the architecture
narrative. Deeper technical review can be discussed if needed.
