# Writing a scenario

How a scenario file is written, and where its code goes. This is all you need
for a scenario the backend can already play. How the backend itself is built,
and how to extend it, is in
[`scenarioArchitecture.md`](./scenarioArchitecture.md): read that only when the
spec asks for something `backend.ts` cannot do yet.

A scenario is data and scripts on a mocked backend. The call view, its view
models and the MatrixRTC SDK run for real, so a script only says what the rest
of the world does: who joins, who speaks, what breaks.

## A scenario

```ts
export const theConnectionDrops: Scenario = {
  id: "the-connection-drops",
  name: "The connection drops", // the spec's wording
  description: "I am in a call with Alice and Bob. …",
  params: { skipLobby: false }, // optional: how the call view is started
  setup: (backend) => {
    // Before: runs before the call view mounts
    backend.joinCall(alice);
    backend.joinCall(bob);
  },
  run: async ({ backend, wait, step }) => {
    // Then: plays by itself once the call is on screen
    await wait(3000);
    step("Alice shares her screen");
    backend.startScreenShare(alice);
  },
  actions: [/* custom actions, below */],
};
```

- The file opens, under the licence header, with a `build-from` comment: the
  exact spec text it was built from, the model, the date and a short note on
  the context. Its format and rules are in
  [`synchroniseScenarios.md`](./synchroniseScenarios.md#the-build-from-header).
  A scenario file without it is treated as out of sync.
- People are module-level constants: `const alice = person("Alice")`.
- `wait(ms)` is the only way to let time pass. It rejects when the scenario is
  closed or the action cancelled, which ends the script. Never `setTimeout`,
  never a bare promise: a script that outlives its scenario acts on a backend
  that is gone. Clean up in `finally` where a step has to be undone (see
  "The homeserver is unreachable" in `theConnectionDrops.ts`).
- `step("…")` writes a headline to the timeline, in the spec's words. Use one
  per bullet of **Then**; an action's label is written for you.
- A new scenario is exported from its own file and added to `scenarios` in
  `scenarios/index.ts`, at the place its bullet has in the spec.

## Custom actions

A custom action is a sub-scenario the user starts by hand: a button under
"Custom actions" in the devtools that plays a script on the running backend,
so that one can watch how the UI behaves.

```ts
actions: [
  {
    id: "alice-crashes",
    label: "Alice's client crashes", // the button, in the spec's wording
    description: "Her media goes at once; her membership 8 s later.", // what to watch for
    run: async ({ backend, wait, step }) => {
      backend.vanish(alice);
      await wait(8000);
      step("Alice's delayed leave fires");
      backend.removeRTCMembership(alice);
    },
  },
];
```

- `run` gets the same context as the scenario's own `run`. It may be a single
  call or a script of many steps.
- An action must work whenever it is pressed, in any order, more than once.
  Read the state it needs from the backend (`backend.inCall()`,
  `backend.people()`) instead of assuming what an earlier step left behind,
  and make it harmless when there is nothing to do.
- Several actions can play at once; each has its own cancel button.
- Order them as the spec does. The most telling one first.

## Where code goes

- **A scenario file** holds only what is that scenario's own: its people, its
  timings, the order of events.
- **`helper.ts`** gets anything general-purpose that does not touch the
  backend: naming people, ids, timing, picking at random.
- **`backend.ts`** (`ScenarioActions`) gets a backend interaction when
  - a second scenario needs it, or
  - it is one real-world event that touches both halves (joining is a
    membership _and_ a connection _and_ publications), or
  - it needs bookkeeping across calls (a raised hand remembers its event to
    redact it later).
- **Build it inline in the scenario** when it is used once and is a single
  call on one half: `backend.mediaBackend.remote(identityOf(bob)).failEncryption("MissingKey")`,
  `backend.matrix.setTransports([...])`, `backend.matrix.failNext("sendStateEvent", error)`.
  Move it to `backend.ts` the day a second scenario wants it.
- **Anything below that** — the memory Matrix backend, the mock media
  backend — changes only when the backend cannot play something at all. See
  [Extending the backend](./scenarioArchitecture.md#extending-the-backend).

## Rules

- Scenarios talk to `ScenarioBackend` only. They never import from `sdk/src`,
  `livekit-client`, the devtools or the runner, and never reach into the
  stores of the memory backend.
- A scenario never changes the app shell, the runner or the devtools, and
  never `src/` or `sdk/`.
- Text is plain English, not translated: a review tool, like Storybook.
