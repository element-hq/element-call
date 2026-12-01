/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

/**
 * This is a custom js-sdk target.
 * The index.ts exported by the js-sdk on npm will throw if it is imported
 * twice. (This would happen in component mode as EW imports it and EC)
 *
 * This "wrapper" skips the index.ts and imports matrix.ts directly.
 * Additionally it also throws "is not available" on any function Call
 * that would actually collide with EW's js-sdk.
 *
 * In our components vite-component.config.ts we route use `alias` to
 * use this js-sdk wrapper file instead of the the npm exported index.ts.
 *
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
