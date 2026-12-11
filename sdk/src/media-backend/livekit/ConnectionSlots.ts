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

  /** Gives up the claim of `occupant` on `key`, whether it was waiting or held the slot. */
  public release(key: ResolvedKey, occupant: object): void {
    const claims = this.claims.get(key);
    const index = claims?.findIndex((claim) => claim.occupant === occupant);
    if (claims === undefined || index === undefined || index === -1) return;
    const [claim] = claims.splice(index, 1);
    if (claims.length === 0) this.claims.delete(key);
    claim.release();
  }

  /** Records that the SFU closed the connection under `key` for a duplicate identity. */
  public evict(key: ResolvedKey): void {
    this.evicted.add(key);
  }
}
