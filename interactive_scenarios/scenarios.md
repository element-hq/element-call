# Scenarios

```sh
pnpm scenarios          # serve with hot reload on http://localhost:3004
pnpm scenarios:start    # build, then serve the build
```

> **Agents:** read
> [`internal/synchroniseScenarios.md`](./internal/synchroniseScenarios.md)
> before anything else, then come back to this file. It is the specification
> the code under `scenarios/` is kept in sync with. Each scenario file carries
> a `build-from` header with the bullet it was built from: where that still
> equals the bullet below, the scenario is in sync and you skip it.
>
> **Humans:** continue here.

## How to use this file

This file lists the interactive scenarios: situations a call can be in, each
played on a mocked backend so that any call view can be tried in it without a
homeserver or an SFU. You only ever edit this file.

1. Add, change or remove a scenario below.
2. Start Claude Code in the repository and prompt it:
   `follow instructions in interactive_scenarios/scenarios.md`
3. Run `pnpm scenarios`, pick the scenario and a call view, and press
   <kbd>Ctrl</kbd> + <kbd>D</kbd> for the devtools.

### How a scenario is written

One top-level bullet is one scenario. Its text is the name; the line under it
says what it is for. Then up to three lists:

- **Before** — the world as the call finds it: who is in the room, who is
  already in the call.
- **Then** — what happens by itself once the call is on screen, step by step.
  Give times where they matter; steps are about 1.5 s apart otherwise.
- **Actions** — what you can make happen from the devtools. Each becomes a
  button under "Custom actions". Say what to watch for in the call if it is
  not obvious.

"I" is the local user, the one whose call view is on screen. Everyone else is
played by the backend. Write plainly, as you would describe the situation to a
colleague. What you leave out, the agent decides and lists in its report.

What the backend can play: people joining and leaving the room and the call
(with either kind of MatrixRTC membership), microphones, cameras and screen
shares that are published, muted and speaking, cameras of any resolution
(180p to 1080p, or a phone held upright), background effects on my own
camera, raised hands and reactions,
ringing, a renamed room, an unreachable homeserver, a dropped or failed media
connection, a client that crashes, media that cannot be decrypted. Ask for
anything else in the same plain words; the agent extends the backend.

## The scenarios

- **A call fills up**

  I join an empty call and people arrive one after the other.
  - Then
    - After 2 s Alice joins, and speaks for a moment.
    - Bob joins without video.
    - Carol joins.
  - Actions
    - Ten more people join, one every 400 ms: watch the layout rearrange.
    - Everyone speaks in turn, two seconds each.
    - Everyone else leaves.

- **The connection drops**

  I am in a call with Alice and Bob. Nothing goes wrong until I make it.
  - Before
    - Alice and Bob are in the call.
  - Actions
    - The media connection drops for 5 s. The call says it is reconnecting,
      then recovers.
    - The homeserver is unreachable for 10 s. Media keeps flowing.
    - Alice's client crashes: her media goes at once, her membership 8 s
      later.
    - Alice joins again.
    - Bob's media cannot be decrypted.

- **Someone shares their screen**

  I am in a call with Alice and Bob when Alice starts presenting.
  - Before
    - Alice and Bob are in the call.
  - Then
    - After 3 s Alice shares her screen.
  - Actions
    - Alice stops sharing.
    - Alice shares her screen.
    - Bob shares as well: two screens at once.
    - Bob stops sharing.
    - Alice turns her camera off while sharing.
    - Alice leaves while sharing: the screen goes with her.

- **Hands and reactions**

  I am in a call with Alice, Bob and Carol, who raise hands and react when
  asked to.
  - Before
    - Alice and Bob are in the call with video, Carol without.
  - Actions
    - Alice raises her hand.
    - Alice lowers her hand.
    - All three raise their hands, one after the other: the order they are
      shown in is the order they raised in.
    - Everyone lowers their hand.
    - Bob reacts with 👍.
    - A burst of reactions: twelve within three seconds, from all three.
    - Carol leaves with her hand up.
