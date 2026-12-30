/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

/*
build-from:
  text: |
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

export const theConnectionDrops: Scenario = {
  id: "the-connection-drops",
  name: "The connection drops",
  description:
    "I am in a call with Alice and Bob. Nothing goes wrong until I make it.",
  setup: (backend) => {
    backend.joinCall(alice);
    backend.joinCall(bob);
  },
  actions: [
    {
      id: "media-drops",
      label: "The media connection drops for 5 s",
      description: "The call says it is reconnecting, then recovers.",
      run: async ({ backend, wait }) => {
        backend.dropMediaConnection(5000);
        await wait(5000);
      },
    },
    {
      id: "homeserver-unreachable",
      label: "The homeserver is unreachable for 10 s",
      description: "Sync stops and every request fails; media keeps flowing.",
      run: async ({ backend, wait }) => {
        backend.goOffline();
        try {
          await wait(10_000);
        } finally {
          backend.comeOnline();
        }
      },
    },
    {
      id: "alice-crashes",
      label: "Alice's client crashes",
      description:
        "Her media goes at once; her membership only when her delayed leave fires, 8 s later.",
      run: async ({ backend, wait, step }) => {
        backend.vanish(alice);
        await wait(8000);
        step("Alice's delayed leave fires");
        backend.removeRTCMembership(alice);
      },
    },
    {
      id: "alice-returns",
      label: "Alice joins again",
      run: ({ backend }) => backend.joinCall(alice),
    },
    {
      id: "bob-cannot-be-decrypted",
      label: "Bob's media cannot be decrypted",
      run: ({ backend }) =>
        backend.mediaBackend
          .remote(`${bob.userId}:${bob.deviceId}`)
          .failEncryption("MissingKey"),
    },
  ],
};
