/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

/*
build-from:
  text: |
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
  model: claude-fable-5-2
  date: 2026-12-16
  context: >
    Existing scenario checked against the spec bullet when this header was
    introduced; not rebuilt. Only the description was changed, to the spec's
    line. Had scenarios.md, synchroniseScenarios.md, scenariosArchitecture.md
    and all four scenario files; did not read backend.ts or run the app.
*/

import { people, person } from "../internal/helper";
import { type Scenario } from "../internal/scenario";

const alice = person("Alice");
const bob = person("Bob");
const carol = person("Carol");

export const aCallFillsUp: Scenario = {
  id: "a-call-fills-up",
  name: "A call fills up",
  description: "I join an empty call and people arrive one after the other.",
  run: async ({ backend, wait, step }) => {
    await wait(2000);
    step("Alice joins and speaks");
    backend.joinCall(alice);
    await wait(1000);
    backend.setSpeaking(alice, true);
    await wait(2500);
    backend.setSpeaking(alice, false);

    step("Bob joins without video");
    backend.joinCall(bob, { video: false });
    await wait(1500);

    step("Carol joins");
    backend.joinCall(carol);
  },
  actions: [
    {
      id: "ten-more",
      label: "Ten more people join",
      description: "One every 400 ms: watch the layout rearrange.",
      run: async ({ backend, wait }) => {
        // Numbered on from whoever is here, so that the action can be repeated
        for (const guest of people(10, backend.inCall().length + 1)) {
          backend.joinCall(guest, { video: Math.random() > 0.3 });
          await wait(400);
        }
      },
    },
    {
      id: "pass-the-word",
      label: "Everyone speaks in turn",
      description: "Two seconds each: the speaker indicator moves along.",
      run: async ({ backend, wait }) => {
        for (const speaker of backend.inCall()) {
          backend.setSpeaking(speaker, true);
          await wait(2000);
          backend.setSpeaking(speaker, false);
        }
      },
    },
    {
      id: "all-leave",
      label: "Everyone else leaves",
      run: async ({ backend, wait }) => {
        for (const leaver of backend.inCall()) {
          backend.leaveCall(leaver);
          await wait(300);
        }
      },
    },
  ],
};
