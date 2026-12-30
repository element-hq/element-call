/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

/*
build-from:
  text: |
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
  model: claude-fable-5-2
  date: 2026-12-16
  context: >
    Existing scenario checked against the spec bullet when this header was
    introduced; not rebuilt and not changed. Had scenarios.md,
    synchroniseScenarios.md, scenariosArchitecture.md and all four scenario
    files; did not read backend.ts or run the app.
*/

import { person } from "../internal/helper";
import { type Scenario } from "../internal/scenario";

const alice = person("Alice");
const bob = person("Bob");
const carol = person("Carol");

export const handsAndReactions: Scenario = {
  id: "hands-and-reactions",
  name: "Hands and reactions",
  description:
    "I am in a call with Alice, Bob and Carol, who raise hands and react when asked to.",
  setup: (backend) => {
    backend.joinCall(alice);
    backend.joinCall(bob);
    backend.joinCall(carol, { video: false });
  },
  actions: [
    {
      id: "alice-raises",
      label: "Alice raises her hand",
      run: ({ backend }) => backend.raiseHand(alice),
    },
    {
      id: "alice-lowers",
      label: "Alice lowers her hand",
      run: ({ backend }) => backend.lowerHand(alice),
    },
    {
      id: "queue",
      label: "All three raise their hands, one after the other",
      description: "The order they are shown in is the order they raised in.",
      run: async ({ backend, wait }) => {
        for (const who of [bob, carol, alice]) {
          backend.raiseHand(who);
          await wait(1200);
        }
      },
    },
    {
      id: "hands-down",
      label: "Everyone lowers their hand",
      run: ({ backend }) => {
        for (const who of [alice, bob, carol]) backend.lowerHand(who);
      },
    },
    {
      id: "bob-reacts",
      label: "Bob reacts with 👍",
      run: ({ backend }) => backend.sendReaction(bob, "👍", "thumbsup"),
    },
    {
      id: "burst",
      label: "A burst of reactions",
      description: "Twelve reactions within three seconds, from all three.",
      run: async ({ backend, wait }) => {
        const reactions = [
          ["👏", "clap"],
          ["🎉", "party"],
          ["❤️", "heart"],
          ["😂", "laugh"],
        ];
        for (let index = 0; index < 12; index++) {
          const [emoji, name] = reactions[index % reactions.length];
          backend.sendReaction([alice, bob, carol][index % 3], emoji, name);
          await wait(250);
        }
      },
    },
    {
      id: "raised-hand-leaves",
      label: "Carol leaves with her hand up",
      run: ({ backend }) => {
        backend.raiseHand(carol);
        backend.leaveCall(carol);
      },
    },
  ],
};
