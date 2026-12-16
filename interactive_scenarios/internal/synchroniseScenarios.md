# Synchronising the scenarios with `scenarios.md`

You were sent here from [`../scenarios.md`](../scenarios.md). That file is the
specification; the code under `../scenarios/` follows it. Your job is to make
the two agree again and to prove it.

Read [`scenarioAgent.md`](./scenarioAgent.md) before writing any code: it is
how a scenario is written. Read
[`scenarioArchitecture.md`](./scenarioArchitecture.md) as well only when the
backend has to learn something new. The repository's own rules in [`AGENTS.md`](../../AGENTS.md) and
[`docs/agents/code-style.md`](../../docs/agents/code-style.md) apply here too.

## What corresponds to what

| In `scenarios.md`          | In code                                                        |
| -------------------------- | -------------------------------------------------------------- |
| A top-level bullet         | One file `scenarios/<camelCaseName>.ts` exporting a `Scenario` |
| Its bold text              | `name`, word for word; `id` is the same in kebab-case          |
| The line under it          | `description`                                                  |
| **Before**                 | `setup(backend)`                                               |
| **Then**                   | `run({ backend, wait, step })`, one `step("…")` per bullet     |
| A bullet under **Actions** | One entry of `actions`, `label` in the spec's wording          |
| The order of the bullets   | The order of `scenarios` in `scenarios/index.ts`               |
| The whole bullet, verbatim | `text` of the file's `build-from` header, below                |

A bullet removed from the spec means its file and its list entry go. A
scenario in code with no bullet is removed too, unless the user says the spec
is what is behind.

## The `build-from` header

Every scenario file says what it was built from, in a block comment directly
under the licence header:

```ts
/*
build-from:
  text: |
    - **Someone shares their screen**

      I am in a call with Alice and Bob when Alice starts presenting.
      - Before
        - Alice and Bob are in the call.
      …
  model: claude-fable-5-2
  date: 2026-12-16
  context: >
    Built in a full synchronisation after the spec gained this scenario. Had
    backend.ts and theConnectionDrops.ts as the pattern. Chose the 3 s delay.
*/
```

| Field     | What goes in it                                                                                                                                                             |
| --------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `text`    | The scenario's whole bullet from `scenarios.md`, copied character for character: from `- **Name**` to the last line of its last list. Never a summary, never tidied.        |
| `model`   | The exact id of the model that wrote or last checked the file, as it is told (`claude-fable-5-2`), not a family name.                                                       |
| `date`    | That day, `YYYY-MM-DD`.                                                                                                                                                     |
| `context` | What the model had to go on, in 150 words at most: the prompt in a phrase, what it read, what it was told beyond the spec, what it decided, what it did not look at or run. |

The header is what lets a synchronisation skip a file. It vouches for one
thing only: that the file was made to match that text.

- **`text` equals the bullet in `scenarios.md`** (differences in indentation
  and line wrapping aside): the scenario is in sync. Do not read the rest of
  the file, do not compare it, do not look at it in the browser.
- **`text` differs, or there is no header**: the scenario is out of sync.
  Compare it in full.
- Write the header in the same edit as the scenario, and rewrite all four
  fields whenever you change the file for the spec. A header whose `text` is
  newer than the code under it makes every later run skip a broken scenario.
- Leave the header alone when you touch a file for another reason (a renamed
  backend method, a lint fix); the spec text it was built from is still the
  same.
- Do not skip when the user says the code is what is wrong, or asks for a
  full synchronisation.

## Steps

1. **Compare.** Read `scenarios.md` and the `build-from` header of every file
   under `scenarios/`; skip the files whose `text` matches their bullet and
   read the others in full. Check `scenarios/index.ts` in any case: a file
   with no bullet, a bullet with no file, and the order. List what differs:
   scenarios added, removed or renamed; steps and actions added, removed,
   reworded or retimed.
2. **Change the scenarios.** Follow the patterns in
   `scenarioAgent.md`. Reuse `backend.ts` and `helper.ts` first; where the
   spec asks for something the backend cannot play yet, extend it as
   `scenarioArchitecture.md` says, with a test. Give every file you write or change its
   `build-from` header.
3. **Run the checks.**

   ```sh
   pnpm vitest run --project=unit interactive_scenarios
   pnpm lint && pnpm format && pnpm i18n:check
   ```

   `scenarios/scenarios.test.ts` plays every scenario and every custom action
   to its end on a real SDK slot that has joined. A script that throws, or
   never ends, fails there.

4. **Look at it.** `pnpm scenarios`, open each changed scenario on the
   Element Call view (`http://localhost:3004/#<scenario-id>/element-call`),
   wait for its opening steps and press each changed action. Check that the
   call shows what the spec says to watch for, and that the timeline names
   every step in the spec's words. Without a browser to hand, drive it with
   Playwright from a script in `agent-workspace/interactive-scenarios/`.
5. **Report.** Say which scenarios you skipped on their header, what changed
   per scenario, what you decided where the spec
   was silent (timings, who has video, which emoji), and anything the spec
   asks for that the call view under test does not show.

## Do not

- Edit `scenarios.md` to match the code. Ask if the spec looks wrong.
- Change the app shell, the runner or the devtools for a scenario. They are
  done; a scenario is data and scripts.
- Touch `src/` or `sdk/`. A scenario that seems to need it has found a bug or
  a missing seam: report it instead.
