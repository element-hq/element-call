/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

/**
 * The js-sdk for the component: the package's own entry points
 * (`lib/index.js`, `lib/browser-index.js`) throw when the host's copy has
 * already loaded one, and `browser-index` also writes the host's globals.
 * `lib/matrix` is the same API without either. The client this exports
 * refuses the few calls that would collide with the host's js-sdk: a sync
 * loop, crypto, and the IndexedDB stores both would open by the same name.
 */

import { IndexedDBStore, MatrixClient } from "matrix-js-sdk/lib/matrix";

function refuse<C extends { prototype: object }>(
  cls: C,
  name: string,
  methods: (keyof C["prototype"] & string)[],
): void {
  for (const method of methods)
    Object.defineProperty(cls.prototype, method, {
      value() {
        throw new Error(
          `${name}.${method} is not available in the Element Call component: the host's client does this`,
        );
      },
    });
}

refuse(MatrixClient, "MatrixClient", [
  "startClient",
  "initRustCrypto",
  "clearStores",
]);
refuse(IndexedDBStore, "IndexedDBStore", ["startup"]);

export * from "matrix-js-sdk/lib/matrix";
