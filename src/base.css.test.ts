/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { readFile } from "node:fs/promises";
import postcss, {
  type AtRule,
  type Container,
  type Document,
  type Rule,
} from "postcss";
import { describe, expect, it } from "vitest";

// As a component, Element Call's stylesheets share a document with the host's.
// The base styles speak of bare elements and custom properties, so each of
// their rules has to name the root itself.
const ROOT = "[data-element-call-root]";

function* ancestors(rule: Rule): Generator<Container | Document> {
  let parent: Container | Document | undefined = rule.parent;
  for (; parent; parent = parent.parent) yield parent;
}

const isKeyframes = (node: Container | Document): boolean =>
  node.type === "atrule" && (node as AtRule).name.endsWith("keyframes");

/** Whether a rule is relative to something other than the document. */
function isRelative(rule: Rule): boolean {
  for (const parent of ancestors(rule)) {
    if (parent.type === "rule" || isKeyframes(parent)) return true;
    if (parent.type === "atrule" && (parent as AtRule).name === "page")
      return true;
  }
  return false;
}

describe.each(["src/base.css", "src/normalize.css"])("%s", (file) => {
  it("confines every rule to Element Call's root", async () => {
    const root = postcss.parse(await readFile(file, "utf8"), { from: file });
    const unscoped: string[] = [];
    root.walkRules((rule) => {
      if (isRelative(rule)) return;
      for (const selector of rule.selectors)
        if (!selector.includes(ROOT))
          unscoped.push(`${rule.source?.start?.line}: ${selector}`);
    });
    expect(unscoped).toEqual([]);
  });
});
