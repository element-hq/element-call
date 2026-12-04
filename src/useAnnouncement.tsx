/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { type ReactNode, useCallback, useState } from "react";
import { VisuallyHidden } from "@radix-ui/react-visually-hidden";

/**
 * A polite live region, and the function that has a screen reader read a
 * text out through it.
 */
export function useAnnouncement(): [ReactNode, (text: string) => void] {
  const [text, setText] = useState("");
  const announce = useCallback(
    (next: string) =>
      // A changed text is read out again, the same text is not
      setText((previous) => (previous === next ? `${next} ` : next)),
    [],
  );
  return [<VisuallyHidden aria-live="polite">{text}</VisuallyHidden>, announce];
}
