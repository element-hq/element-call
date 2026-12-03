/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { globSync } from "node:fs";
import { readFile } from "node:fs/promises";
import postcss, {
  type AtRule,
  type Container,
  type Document,
  type Rule,
} from "postcss";
import { describe, expect, it } from "vitest";

// As a component, Element Call's stylesheets share a document with the host's,
// and nothing rewrites their selectors at build time. The base styles speak of
// bare elements and custom properties, so each of their rules has to name the
// root itself; a CSS module rule is confined by a class of the module's own.
const ROOT = "[data-element-call-root]";
/** The root or the portal container. */
const OWN = "[data-element-call-";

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

/** Whether a selector names a class of the module's own, not a `:global` one. */
function hasLocalClass(selector: string): boolean {
  const local = selector
    .replace(/:global\([^)]*\)/g, "")
    .replace(/\[[^\]]*\]/g, "");
  return /\.[A-Za-z_-]/.test(local);
}

/** Whether a module rule, or one it is nested in, is confined to the module. */
function isConfined(rule: Rule): boolean {
  return [rule, ...ancestors(rule)].some(
    (node) =>
      node.type === "rule" && (node as Rule).selectors.every(hasLocalClass),
  );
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

describe("CSS modules", () => {
  const modules = globSync("{src,component}/**/*.module.css");

  it("confine every rule with a class of their own", async () => {
    const unscoped: string[] = [];
    for (const file of modules) {
      const root = postcss.parse(await readFile(file, "utf8"), { from: file });
      root.walkRules((rule) => {
        const declares = rule.nodes.some((node) => node.type === "decl");
        const keyframe = [...ancestors(rule)].some(isKeyframes);
        if (declares && !keyframe && !isConfined(rule))
          unscoped.push(
            `${file}:${rule.source?.start?.line}: ${rule.selector}`,
          );
      });
    }
    expect(unscoped).toEqual([]);
  });

  // A global class, such as Compound's theme classes, is on the host's page
  // too, so a rule that depends on one would also match through the host's.
  it("name Element Call's elements wherever they use a global class", async () => {
    const unscoped: string[] = [];
    for (const file of modules) {
      const root = postcss.parse(await readFile(file, "utf8"), { from: file });
      root.walkRules((rule) => {
        for (const selector of rule.selectors)
          if (selector.includes(":global(") && !selector.includes(OWN))
            unscoped.push(`${file}:${rule.source?.start?.line}: ${selector}`);
      });
    }
    expect(unscoped).toEqual([]);
  });
});
