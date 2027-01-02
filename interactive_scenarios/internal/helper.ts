/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

// General-purpose pieces every scenario may use. Nothing in here knows about
// the backend: what talks to it belongs in `backend.ts`.

/** Someone who can be in the room and in the call, on one device. */
export interface Person {
  userId: string;
  deviceId: string;
  displayName: string;
}

export const SERVER_NAME = "scenario.example";

/** A person named `name`, with a user id and a device made from it. */
export function person(name: string, device = "DEVICE"): Person {
  const localpart = name.toLowerCase().replace(/[^a-z0-9]+/g, "-");
  return {
    userId: `@${localpart}:${SERVER_NAME}`,
    deviceId: `${localpart.toUpperCase()}-${device}`,
    displayName: name,
  };
}

/** `count` people, named "Guest <first>" onwards. */
export function people(count: number, first = 1): Person[] {
  return Array.from({ length: count }, (_, index) =>
    person(`Guest ${first + index}`),
  );
}

/** How a person is known on the SFU. */
export function identityOf({
  userId,
  deviceId,
}: Pick<Person, "userId" | "deviceId">): string {
  return `${userId}:${deviceId}`;
}

/** Thrown by `wait` once the scenario it belongs to has been closed. */
export class ScenarioEnded extends Error {
  public constructor() {
    super("The scenario has ended");
  }
}

/**
 * A `wait(ms)` that rejects with `ScenarioEnded` when `signal` aborts, so a
 * script stops at its next step instead of acting on a backend that is gone.
 */
export function createWait(signal: AbortSignal): (ms: number) => Promise<void> {
  return async (ms) =>
    new Promise((resolve, reject) => {
      if (signal.aborted) {
        reject(new ScenarioEnded());
        return;
      }
      const onAbort = (): void => {
        clearTimeout(timer);
        reject(new ScenarioEnded());
      };
      const timer = setTimeout(() => {
        signal.removeEventListener("abort", onAbort);
        resolve();
      }, ms);
      signal.addEventListener("abort", onAbort, { once: true });
    });
}
