# Platform and client model

One shared production codebase and one shared database, delivered through several shared
deployable artifacts. Client-specific state lives primarily in data and configuration.

This page defines what "reusable" means here, and what is not configurable today.

---

## 1. The model, stated exactly

There is no per-client fork of the production code, and no runtime branching on client identity.
No module asks which client this is. A capability built for one implementation is a capability of
the platform, enabled for an account through its contract, and available to the next account whose
contract enables it.

The structure carries it: capabilities are rows, contracts are rows, the sidebar filters its
destinations by effective capability, and the gate the bot applies is a capability check, never a
client check and never a plan check.

## 2. The hierarchy

| Level | What it is | Role |
| --- | --- | --- |
| Account | The client company | Pays, holds the contract, and is the isolation boundary |
| Unit | A branch, site, project, vehicle, or business location | Where every movement is booked. Has its own lifecycle |
| Movement | An income or expense record | Hangs off a unit |

The tenant column is not called `tenant_id`. The boundary is the account entity, and access
policies anchor there.

One distinction is important to the isolation model. Between accounts, the isolation is a database
boundary. Within an account, whether a person sees one unit and not another is a permission, not a
boundary. The statement "each company is isolated at the database level, not by screen
permissions" holds at the account level and does not hold at the unit level, and the schema
supports the claim only at the account level.

## 3. Layer by layer

| Layer | Examples | Client-specific? |
| --- | --- | --- |
| Shared platform core | Account isolation, identity resolution, conversational pipeline, turn arbiter, policy, effects shell, rendering | No |
| Contract and entitlement model | Contracts, capability catalog, capability grants, effective capability resolution | No, the mechanism is shared |
| Reusable operational capabilities | Current accounts and positions, payment allocation, cheque lifecycle, composed operations, cash boxes, attachments, account statement PDF, group routing, reconciliation | No, they live in the shared core |
| Account record | Name, industry, unit label in singular and plural | Yes, as data |
| Contract | Type, product, cycle, price, scope, which capabilities it grants | Yes, as data |
| Enabled capabilities | Which of the catalog rows the account's contract grants | Yes, as data |
| Units | The client's branches, sites, projects | Yes, as data |
| People and permissions | Four independent dimensions per person: write capability, unit scope, account administration, visibility of financial totals | Yes, as data |
| Counterparties and products | Registry with multiple aliases and multiple roles per counterparty | Yes, as data |
| Group routing | Which chat group maps to which unit and what semantics it carries | Yes, as data |
| Document letterhead | An image referenced from the account row | Yes, as data |
| Opening balances | Loaded at cutover, reconciled against the client's previous source | Yes, as data |

## 4. How entitlement resolves

Runtime resolution has exactly two branches. Effective capabilities for a unit are the union of
the capability rows attached to the account's active contracts, and the active per-unit overrides.
There is no third branch reading a plan template at request time.

The plan template still exists, but it acts earlier and in one direction only. When a contract is
created, or its template is changed, the template's rows are seeded into that contract's own
capability rows. After that the contract carries its capabilities itself.

```text
plan template  -> seeds contract capability rows   (at contract creation or template change)
runtime        -> active contract capability rows + active per-unit overrides
```

That ordering is the result of a migration, not the original design. The plan template used to be
a live third branch of resolution. The rows were seeded first, the resulting capability set per
unit was compared against what the three branches had produced, and the branch was removed only
after that comparison came back identical, with a check that it left no trace in the function
body. Parity was verified before the branch was withdrawn, not assumed after.

Two rules govern how capabilities are meant to be attached. They are model and commercial rules
today, not constraints the schema enforces:

1. **The recurring subscription contract is where capability rows are intended to live.** A
   one-time implementation contract should grant none. The failure mode this avoids: capabilities
   hanging off a one-time contract, which is closed by definition once it is invoiced, silently
   switching an account off weeks later while it is still paying its monthly fee. No error, no
   warning, the screens just go back to saying the module is not enabled. Resolution itself does
   not distinguish contract types: it reads the capability rows of every active contract, so this
   rule holds through how contracts are set up rather than through a database constraint.
2. **At most one active subscription contract per account.** Extending scope closes the current
   subscription and opens its successor, with the new set of capabilities and the new amount. This
   leaves a single active subscription contract as the effective commercial configuration, while
   previous contracts are preserved as history.

Turning these into database invariants is designed and scheduled behind the current client
cutover. Until then they are stated as what they are: rules the setup process holds, with one of
them covered by a verifier.

## 5. Current boundaries

**There is no workflow engine as data.** Workflows are shared application code. A new operational
capability is built, not configured. What configuration decides is whether an account has it, not
what it does.

**There is no per-client channel infrastructure.** One bot token, one WhatsApp phone number, for
everyone. The tenant is resolved from the sender's phone number or chat id, through the person
record, to the account. Supporting a dedicated client number would require an architectural
change. Making the token a per-account setting with a default is designed, not built.

**Branding is limited.** No per-client logo, color, typography or domain in the application. The
only client-branded artifact is the letterhead on the generated account statement PDF, and it came
from a client requirement rather than a theming system. An account with no letterhead still gets a
valid document, with a text header.

**Some configuration still lives in source code.** The inventory: capability labels shown to
clients, the bot's fallback category lists, support contact details, the retention and deletion
windows from the data policy, lifecycle email copy, and the WhatsApp template catalog. Each has a
known reason for being there and a known cost: changing a notification text is currently a
deployment.

**Per-account fine-grained capability tuning exists as structure and is currently used in a limited
number of account configurations.** The table that lets a single capability be switched on for one
account outside its template exists and is used by the current implementation's contract; the
older accounts all carry exactly what their template seeded.

**There is no self-service.** Every account is created by someone at Lokebox through the admin
panel. Even adding a data-entry user requires intervention, which the architecture identifies as a
ceiling on how many clients one operator can carry, and which is the scope of a front that is
designed but not built.

**There is no data import in the product.** Every new client starts at zero. The opening-balance
load for the current implementation is done with a structured template and an internal script:
tooling, not a feature, and described as such.

## 6. Design rationale

The commercial model is implementations, not subscriptions. Its economics depend entirely on the
second implementation of a given shape being cheaper than the first, and that only happens if what
was built for the first client is a capability of the platform rather than a branch of it.

So the rule is written into how requirements are classified before anything is quoted: a request
is either an existing capability (configure it), a new reusable capability (developed for the
implementation and retained in the shared platform), a specific extension (accepted only if it
isolates cleanly and the price covers its future maintenance), or out of scope (declined).

The current implementation is the first application of that rule. Every operational capability it
required was built into the shared core, and nothing carries the client's name.
