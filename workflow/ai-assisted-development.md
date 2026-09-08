# AI-assisted development

Claude Code and Codex are daily implementation tools in this project. A large share of the current
codebase has been implemented with them, and they participate in design, inspection, debugging,
review and testing.

This page describes the working model around that: how work is scoped, what is verified before a
change is accepted, and where final ownership sits.

---

## 1. The unit of work is a scoped implementation block

Implementation work is divided into scoped blocks rather than open-ended feature requests. The
unit of work is a block with a written brief, and the brief defines the implementation boundary.

A block declares:

- **The problem**, stated operationally. Not "add a column", but what breaks today for the person
  doing the work.
- **What already exists**, measured. Not remembered, and not assumed from documentation. A block
  that will touch the database opens by verifying the current schema against the catalog; a
  block that will touch code opens by grepping for every consumer of what it is about to change.
  This step exists because a brief written from memory produces work built on a schema that changed
  three weeks ago.
- **The scope**, including what is explicitly out of it.
- **Whether it touches the schema.** Schema work is a single serial lane across the entire system,
  regardless of which front it belongs to, because migrations are not reverted and two blocks
  migrating at once is how environments diverge.
- **Its contact zone**: the files it edits and the tables it reads or writes. Two blocks can run in
  two parallel sessions if and only if their contact zones are disjoint. If they share a file, they
  queue, without exception and without "it is a small change".
- **Acceptance criteria** that can be checked, not admired.

The brief defines the boundary of the change before implementation starts, which is what makes the
implementation step itself narrow.

## 2. The loop

```text
Operational problem, from production use or a client requirement
  -> decision: is this an existing capability, a new reusable capability,
     a client-specific extension, or out of scope
  -> architecture, when the answer is "build it"
  -> scoped block with measured starting state and acceptance criteria
  -> Claude Code / Codex implements
  -> review against the diff, the scope and the acceptance criteria
  -> tests, database verification, runtime checks
  -> commit, deploy
  -> observe in production, iterate
```

Three roles run in a pipeline rather than at once: one front in design, one in implementation, one
in validation. The limiting factor is human context switching rather than machine capacity.
Parallel sessions are used only when their contact zones are disjoint; overlapping work is
serialized.

## 3. Agent strengths and observed failure modes

**Strengths:** implementing against a precise brief, refactoring across many files consistently,
writing tests for behavior that was described to them, tracing every consumer of a symbol,
producing migrations that match a specified schema, and doing the tedious verification work that a
human skips when tired.

**Observed failure modes, and their mitigations:**

- **Scope drift.** A request to fix one item frequently returns adjacent unrequested changes.
  Those changes were not measured and are not covered by the block's acceptance criteria.
- **Satisfying the letter of the brief.** An agent will import the database client into the pure
  core to get a value, because that does solve the stated problem. The architectural reason not to
  lives in a document it was not asked to read. This is why the rule is enforced by a test rather
  than by documentation.
- **Confident wrong assumptions about existing state.** The mitigation is structural: a block that
  changes something must first measure what is there, and that measurement is part of the brief
  rather than part of the implementation.
- **Documentation that describes intent instead of reality.** More than one internal document has
  had to be rewritten against the actual code because it described a design that was never built.
  The current rule: nothing is asserted about a file that was not opened.

## 4. What I retain ownership of

The tools take part in architecture, analysis, review, testing and planning. What does not move is
where final ownership and approval sit:

- Defining what the problem actually is, which is usually not what was first described.
- Deciding whether a client request becomes a platform capability, a contained extension, or a
  declined request. That single call is what determines whether the business model works.
- The business requirements and the scope of each block, including what is explicitly out of it.
- Architecture decisions, and the ones inside them that have consequences years out: balances
  calculated rather than stored, effects as data, the account as the isolation boundary,
  entitlement from contracts rather than plans.
- The acceptance criteria a block is measured against.
- Review and approval. Every block is reviewed against its diff, its scope and its acceptance
  criteria before it is approved. AI tools assist that inspection; the approval is mine.
- Validation and QA in the running application, in the browser and in the chat.
- Deployment, and whether a change ships at all.
- Acceptance, which for a client implementation is not a date or a signature but the balances
  reconciling against their previous source.

## 5. The verification layer

The gates scale with the volume of change. They are described in
[evidence 05](../evidence/05-qa-architecture-guards/README.md): an executable purity guard, a
deterministic harness with an injected clock, a lint gate that ignores inline suppressions, and
declarative database manifests checked against the catalog in both environments.

The pattern behind all of them: encode a decision once, in something that fails loudly, so it
cannot be undone silently.

## 6. Traceability

Every block leaves a record. Closing one is a scripted step, not a habit: it writes the changelog
entry, files the block's document, and updates the task history. The changelog is the single
source of what shipped; the front board is the single source of which front is in which state; the
queue file holds only what is next, and a row is deleted when it closes rather than struck through.

At this rate of change, internal documents drift out of agreement faster than code accumulates
bugs, and a stale document is consumed as if it were current. Several rounds of work went into
removing documents that described a design that no longer existed.

A register of everything retired from the repository records the date, why it had no consumer, and
what does that work today, to prevent deliberately retired behavior from being reintroduced later.

## 7. Scale at the snapshot

As of the September 7, 2026 snapshot, in the private repository: over 1,300 commits since 19 May
2026, 212 versioned migration files, eleven Edge Function directories, 95 bot test files of which
14 are end-to-end scenario files, and over 600 archived implementation-block briefs.

The categories are named on purpose: migration files are not migrations the database records as
applied, Edge Function directories are not a deployment count, and an archived brief is a closed
block, not a feature.

These describe the volume the working method handles. Commit counts measure activity, not value.

## 8. Working model

AI coding agents substantially increase implementation capacity. Deciding what should be built, why
it should be built that way, and whether the resulting change meets its requirements remains where
it was.

What changed is the ratio. Far more time goes into understanding the problem, defining the boundary
of the work and verifying the result, and far less into typing. This working model allows product
development and client implementation work to proceed in parallel while keeping scope and
verification explicit.
