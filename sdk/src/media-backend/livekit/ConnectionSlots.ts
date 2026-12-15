/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { DuplicateIdentityError } from "../../errors";
import { type ResolvedKey } from "./auth";

interface Claim {
  occupant: object;
  released: Promise<void>;
  release: () => void;
}

/**
 * The gate in front of every connect: one occupant per SFU room and identity,
 * from the moment it asks until it has disconnected. Shared by every
 * connection of a call, so that what the SFU evicted stays remembered when
 * the connections are rebuilt.
 */
export class ConnectionSlots {
  private readonly claims = new Map<ResolvedKey, Claim[]>();
  private readonly evicted = new Set<ResolvedKey>();
  private readonly unclosed = new Map<ResolvedKey, Set<Promise<void>>>();

  /**
   * Claims `key` for `occupant` at once and resolves when every earlier claim
   * on it has been released.
   *
   * @throws {@link DuplicateIdentityError} if the SFU has evicted a connection
   * under `key` during this call: connecting again would evict the session
   * that replaced it in turn.
   */
  public async acquire(key: ResolvedKey, occupant: object): Promise<void> {
    const claims = this.claims.get(key) ?? [];
    this.claims.set(key, claims);
    const earlier = claims.map(async ({ released }) => released);
    let release!: () => void;
    const released = new Promise<void>((resolve) => (release = resolve));
    claims.push({ occupant, released, release });

    await Promise.all(earlier);
    if (this.evicted.has(key)) {
      this.release(key, occupant);
      throw new DuplicateIdentityError();
    }
  }

  /**
   * Gives up the claim of `occupant` on `key`, whether it was waiting or held the slot.
   *
   * @param closing - Given where the occupant gives the slot up before it has
   * disconnected: settles once it has. See {@link closing}.
   */
  public release(
    key: ResolvedKey,
    occupant: object,
    closing?: Promise<unknown>,
  ): void {
    if (closing !== undefined) this.rememberUnclosed(key, closing);
    const claims = this.claims.get(key);
    const index = claims?.findIndex((claim) => claim.occupant === occupant);
    if (claims === undefined || index === undefined || index === -1) return;
    const [claim] = claims.splice(index, 1);
    if (claims.length === 0) this.claims.delete(key);
    claim.release();
  }

  private rememberUnclosed(key: ResolvedKey, closing: Promise<unknown>): void {
    const unclosed = this.unclosed.get(key) ?? new Set();
    this.unclosed.set(key, unclosed);
    const closed = closing.then(
      () => {},
      () => {},
    );
    unclosed.add(closed);
    void closed.then(() => {
      unclosed.delete(closed);
      if (unclosed.size === 0) this.unclosed.delete(key);
    });
  }

  /**
   * Resolves once every occupant that gave `key` up while still disconnecting
   * has disconnected; `null` where there is none. Until then the SFU may see
   * such an occupant join again and close whoever took its place.
   */
  public closing(key: ResolvedKey): Promise<void> | null {
    const unclosed = this.unclosed.get(key);
    if (unclosed === undefined) return null;
    return Promise.all(unclosed).then(() => {});
  }

  /** Records that the SFU closed the connection under `key` for a duplicate identity. */
  public evict(key: ResolvedKey): void {
    this.evicted.add(key);
  }
}
