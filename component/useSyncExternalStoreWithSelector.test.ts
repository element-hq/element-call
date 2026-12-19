/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { act, renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { useSyncExternalStoreWithSelector } from "./useSyncExternalStoreWithSelector";

describe("useSyncExternalStoreWithSelector", () => {
  it("selects from the snapshot, following the store", () => {
    const store = createStore({ count: 1, label: "a" });
    const { result } = renderHook(() =>
      useSyncExternalStoreWithSelector(
        store.subscribe,
        store.getSnapshot,
        undefined,
        selectCount,
      ),
    );
    expect(result.current).toBe(1);

    act(() => store.set({ count: 2, label: "a" }));
    expect(result.current).toBe(2);
  });

  it("keeps the selection it rendered while isEqual says it is unchanged", () => {
    const store = createStore({ count: 1, label: "a" });
    const { result } = renderHook(() =>
      useSyncExternalStoreWithSelector(
        store.subscribe,
        store.getSnapshot,
        undefined,
        selectCountObject,
        (a, b) => a.count === b.count,
      ),
    );
    const first = result.current;

    // A new snapshot whose count is the same
    act(() => store.set({ count: 1, label: "b" }));
    expect(result.current).toBe(first);

    act(() => store.set({ count: 3, label: "b" }));
    expect(result.current).toEqual({ count: 3 });
  });
});

interface State {
  count: number;
  label: string;
}

// Stable, as callers of the hook keep their selectors
const selectCount = (state: State): number => state.count;
const selectCountObject = (state: State): { count: number } => ({
  count: state.count,
});

function createStore(initial: State): {
  subscribe: (onChange: () => void) => () => void;
  getSnapshot: () => State;
  set: (state: State) => void;
} {
  let state = initial;
  const listeners = new Set<() => void>();
  return {
    subscribe: (onChange): (() => void) => {
      listeners.add(onChange);
      return (): void => {
        listeners.delete(onChange);
      };
    },
    getSnapshot: (): State => state,
    set: (next): void => {
      state = next;
      for (const listener of listeners) listener();
    },
  };
}
