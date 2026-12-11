/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

// Whether a selector stays inside Element Call when Element Call shares a
// document with its host. Nothing rewrites selectors at build time, so the
// sources are checked with this (src/base.css.test.ts), and so is the built
// stylesheet (scripts/check-component-bundle.mjs).

// `[data-element-call-css]`, or one of its roles; a minifier may drop quotes.
const OWN_ELEMENT = String.raw`\[data-element-call-css(?:="(?:root|portal)"|=(?:root|portal))?\]`;

/**
 * Element Call's root or portal container at the start of a selector, alone or
 * in `:where()` / `:is()`.
 */
const startsWithOwnElement = new RegExp(
  String.raw`^(?:${OWN_ELEMENT}|:(?:where|is)\(\s*${OWN_ELEMENT}(?:\s*,\s*${OWN_ELEMENT})*\s*\))`,
);

/** A class a CSS module renamed at build time, `_local_hash_line`. */
const moduleClass = /\._[\w-]+_[\w-]{5}_\d+(?![\w-])/;

/** The selector up to its first combinator. */
function firstCompound(selector: string): string {
  let depth = 0;
  let quote: string | null = null;
  for (let i = 0; i < selector.length; i++) {
    const char = selector[i];
    if (quote !== null) {
      if (char === quote) quote = null;
    } else if (char === '"' || char === "'") quote = char;
    else if (char === "(" || char === "[") depth++;
    else if (char === ")" || char === "]") depth--;
    else if (depth === 0 && /[\s>+~]/.test(char)) return selector.slice(0, i);
  }
  return selector;
}

/**
 * Whether a selector starts with Element Call's root or portal container and
 * goes on, if at all, to their own attributes or to what is inside them, never
 * to a sibling.
 */
export function startsInside(selector: string): boolean {
  if (!startsWithOwnElement.test(selector)) return false;
  const rest = selector.slice(firstCompound(selector).length).trimStart();
  return !rest.startsWith("+") && !rest.startsWith("~");
}

/**
 * Whether a selector of the built stylesheet matches only inside Element Call
 * and depends on nothing outside it: it starts inside, or it names a CSS module
 * class with no global class on the way there. A global class such as
 * `.cpd-theme-dark` is on the host's page too.
 */
export function isConfinedBuilt(selector: string): boolean {
  if (startsInside(selector)) return true;
  const local = moduleClass.exec(selector);
  if (local === null) return false;
  const before = selector.slice(0, local.index).replace(/\[[^\]]*\]/g, "");
  return !/\.[A-Za-z_-]/.test(before);
}
