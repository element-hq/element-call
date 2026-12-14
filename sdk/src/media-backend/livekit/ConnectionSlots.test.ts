/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { describe, expect, it } from "vitest";

import { DuplicateIdentityError } from "../../errors";
import { flushPromises } from "../../utils/test";
import { type ResolvedKey } from "./auth";
import { ConnectionSlots } from "./ConnectionSlots";

const key = "a key" as ResolvedKey;
const otherKey = "another key" as ResolvedKey;

/** Whether the promise has settled, after everything already queued has run. */
async function settled(promise: Promise<void>): Promise<boolean> {
  let done = false;
  promise.then(
    () => (done = true),
    () => (done = true),
  );
  await flushPromises();
  return done;
}

describe("ConnectionSlots", () => {
  it("lets the first occupant of a key through", async () => {
    const slots = new ConnectionSlots();
    await expect(slots.acquire(key, {})).resolves.toBeUndefined();
  });

  it("holds a second occupant back until the first has released", async () => {
    const slots = new ConnectionSlots();
    const first = {};
    await slots.acquire(key, first);

    const second = slots.acquire(key, {});
    expect(await settled(second)).toBe(false);

    slots.release(key, first);
    await expect(second).resolves.toBeUndefined();
  });

  it("lets only one of two occupants asking in the same tick through", async () => {
    const slots = new ConnectionSlots();
    const first = {};
    const acquired = [slots.acquire(key, first), slots.acquire(key, {})];

    expect(await settled(acquired[0])).toBe(true);
    expect(await settled(acquired[1])).toBe(false);

    slots.release(key, first);
    expect(await settled(acquired[1])).toBe(true);
  });

  it("says while an occupant that gave its slot up is still disconnecting, however that ends", async () => {
    const slots = new ConnectionSlots();
    expect(slots.closing(key)).toBeNull();
    const [first, second] = [{}, {}];
    await slots.acquire(key, first);
    await slots.acquire(otherKey, second);
    const disconnecting = Promise.withResolvers<void>();
    const failing = Promise.withResolvers<void>();

    slots.release(key, first, disconnecting.promise);
    slots.release(otherKey, second, failing.promise);

    const closing = slots.closing(key)!;
    expect(await settled(closing)).toBe(false);
    disconnecting.resolve();
    expect(await settled(closing)).toBe(true);
    expect(slots.closing(key)).toBeNull();

    failing.reject(new Error("already gone"));
    await flushPromises();
    expect(slots.closing(otherKey)).toBeNull();
  });

  it("keeps different keys apart", async () => {
    const slots = new ConnectionSlots();
    await slots.acquire(key, {});
    await expect(slots.acquire(otherKey, {})).resolves.toBeUndefined();
  });

  it("serves the waiters in the order they asked", async () => {
    const slots = new ConnectionSlots();
    const [first, second, third] = [{}, {}, {}];
    await slots.acquire(key, first);
    const secondIn = slots.acquire(key, second);
    const thirdIn = slots.acquire(key, third);

    slots.release(key, first);
    expect(await settled(secondIn)).toBe(true);
    expect(await settled(thirdIn)).toBe(false);

    slots.release(key, second);
    expect(await settled(thirdIn)).toBe(true);
  });

  it("does not hold anyone back for a waiter that gave up", async () => {
    const slots = new ConnectionSlots();
    const [first, second] = [{}, {}];
    await slots.acquire(key, first);
    const secondIn = slots.acquire(key, second);
    const thirdIn = slots.acquire(key, {});

    slots.release(key, second);
    slots.release(key, first);
    await secondIn;
    await expect(thirdIn).resolves.toBeUndefined();
  });

  it("ignores a release by someone who holds no claim", () => {
    const slots = new ConnectionSlots();
    expect(() => slots.release(key, {})).not.toThrow();
  });

  it("refuses an evicted key for good, also once it is free again", async () => {
    const slots = new ConnectionSlots();
    const evictedOccupant = {};
    await slots.acquire(key, evictedOccupant);
    slots.evict(key);

    const waiting = slots.acquire(key, {});
    expect(await settled(waiting)).toBe(false);
    slots.release(key, evictedOccupant);
    await expect(waiting).rejects.toThrow(DuplicateIdentityError);

    await expect(slots.acquire(key, {})).rejects.toThrow(
      DuplicateIdentityError,
    );
    await expect(slots.acquire(otherKey, {})).resolves.toBeUndefined();
  });
});
