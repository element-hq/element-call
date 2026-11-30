/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import {
  type AtRule,
  type Container,
  type Document,
  type Plugin,
  type Rule,
} from "postcss";
import selectorParser, {
  type Node,
  type Pseudo,
  type Selector,
} from "postcss-selector-parser";

/**
 * How the stylesheets find Element Call's root element. The attribute is put
 * there by `useTheme`, on the container the host gives the component.
 */
export const ROOT_SELECTOR = "[data-element-call-root]";

/**
 * How the stylesheets find the container that Element Call's menus and
 * tooltips float into, outside the root. `CallPortalRoot` creates it in the
 * host's document; it counts as Element Call's own, the way the root does.
 */
export const PORTAL_SELECTOR = "[data-element-call-portal]";

// Both are `:where()`, which has no specificity of its own, so the rules keep
// exactly the weight they had before being scoped and nothing in Element Call's
// cascade changes — only where it applies.
//
// The root or the portal container, or anything inside either. Appended to the
// element a rule is about, rather than prepended to the whole selector, so that
// a rule about the root itself (its theme class, say) still matches.
const IN_ROOT = `:where(${ROOT_SELECTOR}, ${ROOT_SELECTOR} *, ${PORTAL_SELECTOR}, ${PORTAL_SELECTOR} *)`;
// The root itself, standing in for the document's `html` and `body`. The page's
// own furniture (its height, margin and background) is not the portal's.
const IS_ROOT = `:where(${ROOT_SELECTOR})`;
// The root and the portal container, standing in for `:root`: the custom
// properties declared there are needed by whatever floats out of the root too.
const IS_ROOT_OR_PORTAL = `:where(${ROOT_SELECTOR}, ${PORTAL_SELECTOR})`;

/**
 * Confines a stylesheet to Element Call's root element, for the build of
 * Element Call as a component.
 *
 * As a page of its own, Element Call can style the document: normalize.css and
 * its own base styles speak of `html`, `body` and bare elements, and its custom
 * properties are declared on `:root`. As a component, all of that would land on
 * the host's document too. This rewrites every selector so that it matches only
 * the root or its descendants:
 *
 * - `html` and `body` become the root element, which is what stands in for the
 *   document inside a host. `:root` becomes the root and the portal container
 *   (see `PORTAL_SELECTOR`), so that its custom properties reach both.
 * - Everything else keeps its selector and gains `:where([data-element-call-root],
 *   [data-element-call-root] *, [data-element-call-portal],
 *   [data-element-call-portal] *)` on the element it styles, so that it applies
 *   to the menus and tooltips Compound floats out of the root as well.
 * - Selectors that already name the root or the portal container are left
 *   alone, as are keyframe selectors and rules nested inside another rule,
 *   which are relative to it.
 *
 * CSS modules are scoped by their class names already, so only their selectors
 * without a class anywhere — `pre`, but neither `.pre` nor `.modal pre` — are
 * touched. A module class on an ancestor confines a rule as well as one on the
 * element it styles, and scoping such a rule would break it wherever Compound
 * portals that part of Element Call out of the root, as it does menus.
 *
 * The root's custom properties are still inherited by everything inside it,
 * the way they were from `:root`. Compound's own stylesheet — the design
 * tokens, the component styles, the fonts — is not in this build at all: the
 * host supplies it, unscoped, along with its copy of Compound.
 */
interface Options {
  /** Stylesheets left as they are: a host's own, which it doesn't scope. */
  exclude?: RegExp[];
}

export function scopeStylesToRoot({ exclude = [] }: Options = {}): Plugin {
  return {
    postcssPlugin: "element-call-scope-styles-to-root",
    Once(root) {
      const file = root.source?.input.file ?? "";
      if (exclude.some((pattern) => pattern.test(file))) return;
      const isModule = file.endsWith(".module.css");
      root.walkRules((rule) => {
        if (isRelative(rule)) return;
        rule.selector = (isModule ? scopeBare : scopeAll).processSync(
          rule.selector,
          { lossless: false },
        );
      });
    },
  };
}

/** Whether a rule's selectors are relative to something other than the document. */
function isRelative(rule: Rule): boolean {
  let parent: Container | Document | undefined = rule.parent;
  while (parent !== undefined) {
    if (parent.type === "rule") return true;
    if (parent.type === "atrule") {
      const { name } = parent as AtRule;
      if (name.endsWith("keyframes") || name === "page") return true;
    }
    parent = parent.parent;
  }
  return false;
}

const processor = (isModule: boolean): ReturnType<typeof selectorParser> =>
  selectorParser((selectors) => {
    selectors.each((selector) => {
      scopeSelector(selector, isModule);
    });
    // Mapping `html, body` onto the root leaves the same selector twice
    const seen = new Set<string>();
    selectors.each((selector) => {
      const text = String(selector).trim();
      if (seen.has(text)) selector.remove();
      else seen.add(text);
    });
  });

// Everything, for stylesheets that speak of the document; only what a class
// does not already confine, for CSS modules
const scopeAll = processor(false);
const scopeBare = processor(true);

function scopeSelector(selector: Selector, isModule: boolean): void {
  const text = String(selector);
  if (text.includes(ROOT_SELECTOR) || text.includes(PORTAL_SELECTOR)) return;

  const compounds = splitCompounds(selector);
  if (compounds.length === 0) return;

  // Something said of the document is said of the root instead
  const document = compounds[0].find(isDocumentSelector);
  if (document !== undefined) {
    document.replaceWith(
      pseudo(document.type === "pseudo" ? IS_ROOT_OR_PORTAL : IS_ROOT),
    );
    return;
  }

  if (isModule && compounds.some((c) => c.some((n) => n.type === "class")))
    return;

  const subject = compounds.at(-1)!;

  // Pseudo-elements have to come last in a compound selector
  const pseudoElement = subject.find(isPseudoElement);
  if (pseudoElement === undefined) selector.append(pseudo(IN_ROOT));
  else selector.insertBefore(pseudoElement, pseudo(IN_ROOT));
}

/** The compound selectors making up a complex selector, in order. */
function splitCompounds(selector: Selector): Node[][] {
  const compounds: Node[][] = [[]];
  for (const node of selector.nodes) {
    if (node.type === "combinator") compounds.push([]);
    else if (node.type !== "comment") compounds.at(-1)!.push(node);
  }
  return compounds.filter((compound) => compound.length > 0);
}

function isDocumentSelector(node: Node): boolean {
  return (
    (node.type === "tag" && (node.value === "html" || node.value === "body")) ||
    (node.type === "pseudo" && node.value === ":root")
  );
}

function isPseudoElement(node: Node): node is Pseudo {
  if (node.type !== "pseudo") return false;
  return (
    node.value.startsWith("::") ||
    [":before", ":after", ":first-line", ":first-letter"].includes(node.value)
  );
}

function pseudo(text: string): Pseudo {
  return selectorParser().astSync(text).nodes[0].nodes[0].clone() as Pseudo;
}
