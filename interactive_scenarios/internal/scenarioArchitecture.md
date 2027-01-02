# How the scenarios are built

What is mocked, what is real, and how to change the mocked part. To write a
scenario on the backend as it is, read
[`scenarioAgent.md`](./scenarioAgent.md) instead.

A scenario mocks the **backend**, not the view model. The call view under
test, its view models and the MatrixRTC SDK (with the real js-sdk
`MatrixRTCSession` and membership manager) all run for real. Only the two
things at the very bottom are replaced: the Matrix client and room, and the
media backend. That is why one scenario works for the stock Element Call view
and for any call app alike, and why it shows real behaviour: delayed leave
events, membership resends, reconnection states.

```
call view (src/room/CallView.tsx, or a call app's)        real
  └─ @element-hq/matrixrtc-sdk  (slot, participation)     real
       ├─ CallMatrixBackend  ──►  internal/matrix/         mocked: a homeserver and a room in memory
       └─ MediaBackend       ──►  internal/media/          mocked: LiveKit in memory
```

## The layers

| File                                                           | What it is                                                                                                                                                                                                                                 |
| -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `internal/matrix/MemoryMatrixBackend.ts`                       | The Matrix half, hand-written: room state, timeline, sticky events, delayed events, to-device, room members, sync state. `backend` is the `CallMatrixBackend` the call gets; the other methods are the homeserver's and other users' side. |
| `internal/matrix/events.ts`                                    | The contents of the events a call reads, as other clients send them.                                                                                                                                                                       |
| `internal/media/MockLivekitMediaBackend.ts`                    | The media half: a `MediaBackendFactory` for the call, and `local` / `remote(identity)` controls for the SFU and the other participants.                                                                                                    |
| `internal/media/mockTracks.ts`                                 | Tracks with a drawn picture, so real `<video>` elements play.                                                                                                                                                                              |
| `internal/backend.ts`                                          | `createScenarioBackend()`: both halves on one object, plus `ScenarioActions`, the vocabulary scenarios are written in.                                                                                                                     |
| `internal/helper.ts`                                           | General-purpose pieces: `person()`, `people()`, `identityOf()`, `createWait()`.                                                                                                                                                            |
| `internal/scenario.ts`                                         | The `Scenario`, `CustomAction` and `ScenarioContext` types, and `playScript`.                                                                                                                                                              |
| `internal/log.ts`                                              | The log every mutation is written to: what the devtools timeline shows.                                                                                                                                                                    |
| `scenarios/`                                                   | One file per scenario, and the list.                                                                                                                                                                                                       |
| `index.tsx`, `ScenarioRunner.tsx`, `devtools/`, `callViews.ts` | The app. Done; a scenario never needs to change it.                                                                                                                                                                                        |

The backend object is `{ ...CallMatrixBackend, mediaBackend, matrix, log, me,
...ScenarioActions }`. The call view receives it as `backend` and
`backend.mediaBackend.factory` as its testing-only `mediaBackend` prop.

## What follows from it

- Scenarios are **not** replayable or scrubbable, unlike the scripted sessions
  of `call_app_constructor`. The call talks back (its own membership, its
  delayed leave, its mute state), so there is no pure function from time to
  state. The timeline is a log, not a scrubber.
- The Matrix half is hand-written on purpose: no js-sdk `Room` or
  `MatrixClient`. Events are js-sdk `MatrixEvent`s, because the session calls
  their methods; everything else is plain maps.
- The local camera runs the call's `VideoProcessor` (background blur) for
  real, on the drawing or on the device's own camera, and restarts it when the
  camera shows something else. Remote tracks have no processor.
- The mock media backend is written against the SDK's public `MediaBackend`
  contract, imported from `@element-hq/matrixrtc-sdk`, not against LiveKit.

## Extending the backend

`MemoryMatrixBackend.ts` and `MockLivekitMediaBackend.ts` change only when the
backend cannot play something at all: a client method the call started using,
a new kind of event store, a LiveKit feature the SDK's backend exposes.
Whether a new interaction belongs there, in `backend.ts` or in the scenario
is settled in [`scenarioAgent.md`](./scenarioAgent.md#where-code-goes).

- Every mutation goes through the log. A new backend method calls
  `log.add(origin, kind, summary, detail)`: `app` when the call did it,
  `remote` when the world did.
- The Matrix half implements what
  [`sdk/src/SdkMatrixBackend.ts`](../../sdk/src/SdkMatrixBackend.ts) and
  [`src/CallMatrixBackend.ts`](../../src/CallMatrixBackend.ts) pick; when one
  of them grows, so does it.
- The media half follows
  [`sdk/src/media-backend/api.ts`](../../sdk/src/media-backend/api.ts). When
  that contract changes, the mock changes with it.
- Add a test to `backend.test.ts` that runs a real slot against the change.
  The session recalculates its memberships a promise after the room changes:
  `await vi.advanceTimersByTimeAsync(0)` before asserting on members.

## Adding a call view

`callViews.ts` lists the call views a scenario can be played on. A view
qualifies if it takes the props of `src/room/CallView.tsx`, including the
testing-only `mediaBackend`, and passes that to `slot.join({ mediaBackend })`.
Add it with one import and one entry.
