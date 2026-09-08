# Evidence 05: QA as executable architecture

This page covers the executable guards that constrain the codebase: an architecture rule enforced
by a test, a deterministic test harness, a lint gate that ignores inline suppressions, and the
database manifest verifiers.

---

## 1. The rule, and the guard that enforces it

The bot's pure core makes decisions and does not access external state. No database, no network,
no channel. It receives data and returns data.

That rule is enforced by a test that walks every file in the core directory, extracts its static
imports, and fails if any of them resolves to a forbidden module: the database client, the dialogue
store, the operations store, the session cache, the model client, or anything inside the adapters
directory. It also fails on the bare package names that would give the same access by another
route: the database SDK, the model SDKs, and the channel library.

Two properties of the check are stated in the test itself rather than left to be discovered:

- **It is static and direct, not transitive.** It inspects what each core file imports, not its
  transitive dependencies. That limitation and its reason are stated in the test.
- **It only reads files.** It does not execute the bot. It runs from any working directory,
  resolving everything against its own location.

Without it the purity boundary erodes one convenient import at a time. With it, a violation is a
failing test on the commit that introduced it.

The guard is published here as a sanitized production excerpt:
[`snippets/core-purity-test.excerpt.js`](snippets/core-purity-test.excerpt.js). What was removed is
internal task references and historical commentary; the comments and the two test labels were
translated. The forbidden module list, the forbidden package list, the path resolution, the
violation check and both assertions are the production guard's own, unchanged.

It is an excerpt for inspection, not a runnable mirror. It resolves paths against the private
repository's layout and is not wired to run in this one.

## 2. Deterministic test harness with an injected clock

Time is injected at the edge, once, into the turn context, along with the timezone. Nothing deeper
in the system calls the system clock.

That single decision makes date logic testable. The harness builds a turn with a fixed
instant and a fixed timezone and asserts the resulting verdict, which means the test that covers
"due next Tuesday" produces the same answer in January as in July, and at 23:59 as at 00:01. There
is an end-to-end case dedicated to the frozen clock specifically, so that if someone reintroduces
a direct clock call the suite says so.

The harness is hermetic in the same sense as the purity rule: no database, no channel, no network,
no model call. Model interpretation is supplied as a fixture because it sits outside the boundary
under test.

## 3. The test suites

At the snapshot the bot has 95 test files, of which 14 are end-to-end scenario files and the rest
are focused unit and module tests, covering the turn arbiter, the policy gate, field completion,
date resolution, deduplication, the module engine, group routing, effect execution, dialogue
rehydration, race conditions between the dialogue and pending state, rendering degradation per
surface, and channel-specific edge cases.

Among them is a permanent gate of twenty mandatory end-to-end cases that must continue to pass. It
was established at the end of the core migration and serves as a permanent regression set; it is
not presented as a coverage metric.

No coverage figure is stated, because none is measured.

## 4. The deployment lint gate

There is a lint configuration used during development, and a separate deployment gate. The rules
are imported from shared modules, so the two cannot drift into two different rule sets. The
difference between them is one flag: the gate runs with inline suppressions disabled.

A rule turned off with a comment next to a line does not count at the gate. An exception has to
live in the shared rules file with its reason written next to it, which makes it visible in review
rather than local to the line that needed it.

The gate exists because of a specific incident: an identifier that did not exist blanked out a
detail screen in production. It was created the next day with a single rule, undefined identifiers,
and grew from there.

The React-specific plugins are excluded from the gate. With inline suppressions disabled they
would ignore several deliberate suppressions and emit nineteen warnings that the gate does not act
on, so their output would not correspond to anything the gate blocks.

## 5. Database verification as part of QA

The manifest verifiers described in
[evidence 04](../04-supabase-isolation-verification/README.md) are part of the same discipline: the
expected state of the database is declared in the repository, and a check that leaves no
persistent change compares it against what is actually there, in both environments. A schema
change that does not update the manifests fails.

Alongside them, a migration verifier compares the repository's migration files against what the
database records as applied, and a backwards-compatibility verifier checks schema changes for
breaking shapes.

## 6. Guards under AI-assisted development

AI-assisted implementation increases change volume, which makes executable architectural
constraints more valuable: the limiting factor shifts from how fast code can be written to how
reliably a change can be verified.

One observed failure mode: given "the core needs this value", an implementation that imports the
database client into the pure core satisfies the stated requirement, because the architectural
constraint against it was recorded in a document outside the task.

Executable guards encode such constraints where they are checked rather than read, and free review
to ask whether a change solves the right problem instead of re-verifying every structural
invariant by inspection. The purity test, the frozen clock, the suppression-proof lint gate and the
database manifests each encode a decision once and fail when it is broken.

## 7. Scope of these claims

- No code coverage percentage. It is not measured.
- No continuous integration pipeline runs the QA suite. The purity test, the frozen-clock and
  regression suites and the database manifest verifiers are run deliberately, locally, before
  merges and around schema work. Nothing runs them on push, and none of them runs in a
  deployment build.
- One gate is wired, and it is named here so it is not mistaken for the rule above: the deployment
  lint gate of section 4 is part of the build command for the web application, so it runs whenever
  that deployment build runs. That is one lint configuration over the front-end sources, not the
  test suite and not a pipeline. The bot's own lint gate runs with the bot test suite, locally.
- Technical debt is tracked rather than absent. The repository maintains a register of what was
  retired and what replaced it, an inventory of configuration that still lives in code, and named
  open items with their measurements.

---

## Status

In place and in use.
