/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

/*
build-from:
  text: |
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
  model: claude-fable-5-2
  date: 2026-12-16
  context: >
    Existing scenario checked against the spec bullet when this header was
    introduced; not rebuilt. Only the description was changed, to the spec's
    line. Had scenarios.md, synchroniseScenarios.md, scenariosArchitecture.md
    and all four scenario files; did not read backend.ts or run the app.
*/

import { person } from "../internal/helper";
import { type Scenario } from "../internal/scenario";

const alice = person("Alice");
const bob = person("Bob");

export const someoneSharesTheirScreen: Scenario = {
  id: "someone-shares-their-screen",
  name: "Someone shares their screen",
  description:
    "I am in a call with Alice and Bob when Alice starts presenting.",
  setup: (backend) => {
    backend.joinCall(alice);
    backend.joinCall(bob);
  },
  run: async ({ backend, wait, step }) => {
    await wait(3000);
    step("Alice shares her screen");
    backend.startScreenShare(alice);
  },
  actions: [
    {
      id: "alice-stops",
      label: "Alice stops sharing",
      run: ({ backend }) => backend.stopScreenShare(alice),
    },
    {
      id: "alice-starts",
      label: "Alice shares her screen",
      run: ({ backend }) => backend.startScreenShare(alice),
    },
    {
      id: "bob-shares-too",
      label: "Bob shares as well",
      description: "Two screens at once.",
      run: ({ backend }) => backend.startScreenShare(bob),
    },
    {
      id: "bob-stops",
      label: "Bob stops sharing",
      run: ({ backend }) => backend.stopScreenShare(bob),
    },
    {
      id: "presenter-camera-off",
      label: "Alice turns her camera off while sharing",
      run: ({ backend }) => backend.mute(alice, "camera", true),
    },
    {
      id: "presenter-leaves",
      label: "Alice leaves while sharing",
      description: "The screen goes with her.",
      run: ({ backend }) => backend.leaveCall(alice),
    },
  ],
};
