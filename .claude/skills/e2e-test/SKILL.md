---
name: e2e-test
description: Use when adding, changing or running an end-to-end (Playwright) test, or when checking a call-view change in a browser. Decides between the interactive scenarios and the Docker backend.
---

Before writing or running an end-to-end test, decide where it belongs.

## Default: the interactive scenarios

`playwright/scenarios/` plays the call view on a mocked backend. No Docker, no
homeserver, no SFU; a test takes about a second.

```sh
pnpm test:playwright:scenarios              # all of them
pnpm test:playwright:scenarios lobby        # one file
```

Use it for every development iteration and check of call-view behaviour, even
when the final test has to live on the real backend. Copy a spec in
`playwright/scenarios/`; `ScenarioHelpers` in `scenario-helpers.ts` opens a
scenario and drives the world around the call.

## Use the real backend only when the test's subject is

- the app's shell: home page, sign-in, invite links, the screen after a call;
- the transport: JWT service, SFU connection, what goes over the wire;
- media as a second client receives it;
- a host: Element Web (`widget/`), the component (`component/`), the SDK
  harness (`sdk/`). A scenario does not render `<ElementCall>`, so anything
  that could regress in the embedded environment stays in `component/`.

Ask of each assertion: is the code that produces it still real in a scenario
(call view, view models, MatrixRTC SDK, devices, effects pipeline)? If every
answer is yes, the test goes in `playwright/scenarios/`.

## When the backend cannot stage it

Extend the scenario backend rather than fall back to Docker: see
`interactive_scenarios/README.md` and
`interactive_scenarios/internal/scenarioArchitecture.md`.

The full rules are in `docs/agents/testing.md`.
