# Interactive scenarios

Try a call view in a situation that is hard to stage with real people: a call
filling up, a connection dropping, two screens shared at once. Each scenario
is a **mocked backend** — a Matrix room and an SFU in memory — and the call
view runs on it unchanged, with the real MatrixRTC SDK in between. No
homeserver, no LiveKit, no second browser.

The mock is one more implementation of the backend the call view is written
against, beside the matrix-js-sdk one the app and the component use, the way a
Matrix Rust SDK one would be. Nothing above it is replaced:

![The standalone app, the component and the scenarios all render the same CallView. Below it and the MatrixRTC SDK is the backend interface, which the scenario backend implements in memory in place of matrix-js-sdk and LiveKit.](./stack.svg)

```sh
pnpm scenarios          # http://localhost:3004, hot reloading
pnpm scenarios:start    # build, then serve the build
```

Every pull request from a branch of this repository also gets them as a preview,
at `https://pr<N>-interactive-scenarios--element-call.netlify.app`.

Pick a call view and a scenario. Press <kbd>Ctrl</kbd> + <kbd>D</kbd> for the
devtools: the scenario's custom actions, a timeline of everything that
happened on the backend, its current state, and manual controls for all of it.

## End-to-end tests on a scenario

The specs in [`playwright/scenarios/`](../playwright/scenarios) play the call
view on a scenario in place of a homeserver and an SFU:

```sh
pnpm test:playwright:scenarios
```

A spec opens a scenario by its id and drives the world around the call through
`window.scenario`, which the runner sets while a scenario plays: the backend,
`person()` and `play(actionId)` for the scenario's custom actions.
`ScenarioHelpers` wraps them for Playwright.

- `#<scenario-id>/element-call?lobby` starts in the lobby, as the standalone
  app does.
- `an-empty-call` is a scenario for tests only, with nobody else in the call
  and nothing scripted. It is not in the list; it is reached by its id.
- `window.scenarioSetup`, set before the page loads, runs on the backend
  before the call view mounts.

## What is in this folder

| Path                                                                     | For    | What it is                                               |
| ------------------------------------------------------------------------ | ------ | -------------------------------------------------------- |
| [`scenarios.md`](./scenarios.md)                                         | Humans | The scenarios, described in words. The one file to edit. |
| [`internal/synchroniseScenarios.md`](./internal/synchroniseScenarios.md) | Agents | How to bring the code back in sync with `scenarios.md`   |
| [`internal/scenarioAgent.md`](./internal/scenarioAgent.md)               | Agents | How a scenario file is written, and where its code goes  |
| [`internal/scenarioArchitecture.md`](./internal/scenarioArchitecture.md) | Both   | What is mocked, what is real, how to extend the backend  |
| `scenarios/`                                                             | Agents | One file per scenario, each with a `build-from` header   |
| `internal/`                                                              | Agents | The mocked backend and what scenarios are written with   |
| `internal/testHandle.ts`, `internal/anEmptyCall.ts`                      | Both   | What the end-to-end tests drive a scenario with          |
| `index.tsx`, `ScenarioRunner.tsx`, `devtools/`                           | Both   | The app                                                  |
| `callViews.ts`                                                           | Both   | The call views a scenario can be played on               |
