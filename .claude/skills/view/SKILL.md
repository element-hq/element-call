---
name: view
description: Create or modify a view (a React component, its stylesheet, story and test) in a PR that touches no view model, no call logic and no caller. Use when the task is UI only — "add a view for…", "restyle…", "add a state to the … component".
argument-hint: <the view and what it should show>
---

Task: $ARGUMENTS

A view PR changes how something renders and nothing else. The wiring — the view
model, the parent that mounts the view, the e2e spec — is a separate PR.

Read [code-style.md](../../../docs/agents/code-style.md) and the Storybook part
of [testing.md](../../../docs/agents/testing.md) first. This skill adds the
choices those leave open; where an existing view does it differently, the view
is older, not a precedent.

## What the PR may touch

Only these, for the view `Foo`:

| File                                 | Notes                                               |
| ------------------------------------ | --------------------------------------------------- |
| `Foo.tsx`                            | the view, and its snapshot type                     |
| `Foo.module.css`                     |                                                     |
| `Foo.stories.tsx`                    | required                                            |
| `Foo.test.tsx`, `__snapshots__/`     | only for what a story cannot assert                 |
| `locales/en/app.json`                | through `pnpm i18n`, never by hand in other locales |
| a child view of `Foo`, same file set | when `Foo` is built from it                         |

Nothing else: no `src/state/`, no `*ViewModel.ts`, no `sdk/`, no `component/`,
no `playwright/`, and no file that renders `Foo`. Run `git diff --stat` before
handing over; a path outside the table means the change is not a view PR. Stop
and say which file needed it rather than widening the PR.

## A new input is optional until it is wired

An existing view that needs a new input cannot make it required: its caller and
its view model are out of bounds. Add it as an optional prop next to `vm`, a
plain value rather than a behavior, and mark it:

```tsx
interface Props {
  vm: ViewModel<FooSnapshot>;
  /** Shown under the title while the call is being recorded. */
  // TODO-VIEW-PR: optional only because the PR adding it is view exclusive.
  // Once it is wired up it is a snapshot field.
  recordingLabel?: string;
}
```

- Absent, the view renders exactly as before the PR. A story proves that, and
  one story per state the prop adds.
- The same holds for a new action: `onPin?: () => void`, with the control
  rendered only when it is present.
- Never add an optional field to the snapshot instead. `foo$` would be
  undefined, and a snapshot has no optional fields.
- List every `TODO-VIEW-PR` in the hand-off. The wiring PR removes each one by
  moving it into the snapshot: state as a field, an action as a field that is
  `undefined` when unavailable. It stays a prop, now required, only when the
  parent's layout owns it. `grep -rn TODO-VIEW-PR src` is empty once a feature
  is done.

A new view has no caller, so nothing in it is optional and it carries no marker.

## The shape of a view

Copy `src/components/LowBandwidthIndicator.tsx` and its story.

- **State comes in through `vm: ViewModel<FooSnapshot>`**, read with
  `useBehavior`, one line per field at the top of the component. A new view does
  not take a hand-written interface of `foo$` fields and plain callbacks.
- **`FooSnapshot` is declared and exported in `Foo.tsx`**, named after the
  component, every field with a doc comment. An action is a field too, and
  `undefined` when unavailable; its presence drives the rendering. No
  `canFoo` / `showFoo` flag beside it.
- **Everything the view shows is in the snapshot or a prop.** No
  `useSetting`, `useUrlParams`, `useMediaDevices`, `useClient`, `Config.get`,
  `useHostBridge` and no fetch or save in a view that takes a `vm`. A view that
  needs one of them needs a snapshot field. `useTranslation`,
  `useRootElement` and `useRootSizeMatches` are fine: they are about rendering.
- **Props beside `vm` are what the parent's layout owns**: `className`, `ref`,
  a measured height, a focus target. Call state is never a prop.
- **`useState` only for what no one else cares about** — an open menu, a hover.
- **Declaration.** `export function Foo({ … }: Props): ReactNode`, with a doc
  comment saying what the user sees. Sub-components beneath it as `function`
  declarations. `ref` is a prop; no `forwardRef`, no `displayName`.
- **Props type.** `interface Props`, not exported. A story reaches the view
  through `FooSnapshot`, not through its props.
- **Modifying an older view** — `FC` arrow, `FooProps`, a hand-written view
  model interface, context reads: leave its shape alone and follow it for the
  lines you add. Converting it is its own PR, and usually not a view PR.

## Stylesheet

- `--cpd-*` tokens for colour, spacing, radius and type. A literal colour or a
  px spacing the design gives is a question for the hand-off, not a value to
  paste.
- Logical properties: `inline-size`, `block-size`, `inset-*`,
  `margin-inline`, `padding-block`. Not `width`, `left`, `margin-top`.
- Size against the root: `@container element-call (…)`, `cqw` / `cqh`. No
  `@media (width…)`, no `vw` / `vh`. `@media (hover)` and
  `(prefers-reduced-motion)` are fine.
- Every selector starts from a module class.

## Story

A view PR's proof is its story file; it is what the reviewer opens.

- A `FooStoryWrapper` takes the snapshot's fields as args and builds the `vm`
  with `useStaticViewModel`. Never hand-build a `vm` from `constant()`.
- Defaults in `meta.args`, actions as `fn()`.
- One named story per state: each value of each enum, each action absent, the
  empty and the longest text, and `Mobile`
  (`globals: { viewport: { value: "mobile2" } }`) when the layout changes.
- Every story that can be clicked has a `play` that does so and asserts the
  `fn()` or the DOM, queried by role and accessible name.
- An action that may be `undefined` gets an `argTypes` `select` with a mapping,
  as `cancel` has in `LowBandwidthIndicator.stories.tsx`.
- A view positioned against a parent is shown inside a stand-in for that parent,
  built in the wrapper — not by importing and mounting the parent.

Write `Foo.test.tsx` only for what a story cannot hold: a redraw count, a
`vitest-axe` check, a snapshot of markup that must not drift. Do not repeat a
story's assertions there.

## Naming what tests reach for

Query by role and name. Add a `data-testid` only where no role fits, in
kebab-case after the component: `low-bandwidth-indicator`. Leave existing ids
(`incall_leave`, `videoTile`) as they are — e2e specs depend on them.

## Hand-off

Run the gates in `AGENTS.md`. Then say:

- the files changed, and that `git diff --stat` shows nothing outside the table,
- each story, by export name,
- each `TODO-VIEW-PR` prop, and what the wiring PR has to supply for it,
- what the view needed and could not have without leaving the view — a missing
  snapshot source, a Compound component that did not fit,
- that the e2e spec and the view model's marble tests belong to the wiring PR.
