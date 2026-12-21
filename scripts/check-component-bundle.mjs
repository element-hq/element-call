/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

/**
 * Checks the component build's output for things we do not want to end up in the
 * component target.
 *
 * A library build inlines every asset it needs as a data URL unless the import
 * says otherwise: if one adds an import without `no-inline` the
 * module grows by the asset (due to encoding a third larger than the original file)
 * that every host then downloads and parses before the first call.
 * MediaPipe's runtime alone is 11 MB, so it should not be inlined.
 * The standalone app's client store worker, which carries a copy of the Matrix SDK
 * and its crypto, is also not needed in a package whose host supplies the client:
 * the bundler packages if it is imported, even if not used (see src/utils/initClient.ts).
 * The stylesheet shares the host's document, and nothing rewrites its selectors
 * at build time, so a rule that is not confined to Element Call's own elements
 * styles the host's page too, and one that depends on a class above them, such
 * as a theme class, changes with the host's page.
 * Bundled CommonJS that calls `require()` for an external module, React say,
 * builds without complaint but throws as soon as the host imports the module.
 * The script makes sure, the build fails on each of those issues.
 */

import { existsSync } from "node:fs";
import { readdir, readFile, stat } from "node:fs/promises";
import { basename, join } from "node:path";
import postcss from "postcss";

import { isConfinedBuilt } from "../component/build/cssConfinement.ts";

const dist = "component/dist";

/** The client store worker, whose chunk is named after this file. */
const workerSource = "src/IndexedDBWorker.ts";

/** The longest data URL a chunk may carry: enough for an icon, not a sound. */
const inlineLimit = 16 * 1024;

/**
 * The module itself, in bytes. Well above where it sits with its assets as
 * files, so that only an asset finding its way back in trips it.
 */
const moduleBudget = 4 * 1024 * 1024;

/**
 * From the error rolldown's stand-in for `require` throws. Matched rather than
 * the stand-in itself, `__require`, which minification renames.
 */
const requireStub = "Calling `require` for";

const problems = [];

// A rename would otherwise turn the worker check off without a word.
if (!existsSync(workerSource))
  problems.push(
    `${workerSource} is gone, so the check for the client store worker ` +
      `cannot recognise its chunk. Point \`workerSource\` in ` +
      `scripts/check-component-bundle.mjs at the worker's new name.`,
  );
const workerName = basename(workerSource, ".ts");

for (const name of await assets())
  if (name.includes(workerName))
    problems.push(
      `${dist}/assets/${name}: the standalone app's client store worker is ` +
        `in the package. Something the component reaches imports the worker; ` +
        `keep it on the standalone app's side (see src/utils/initClient.ts ` +
        `and the \`loadClient\` prop of ClientProvider).`,
    );

for (const file of await modules()) {
  const code = await readFile(file, "utf8");

  // Up to the closing quote rather than the end of the base64 alphabet, since
  // SVGs are inlined URL-encoded rather than as base64.
  for (const [, , type, payload] of code.matchAll(
    /(["'`])data:([a-z0-9/.+-]*)(?:;base64)?,(.*?)\1/g,
  ))
    if (payload.length > inlineLimit)
      problems.push(
        `${file}: a ${type} asset of ${Math.round(payload.length / 1024)} kB ` +
          `is inlined as a data URL. Import it with \`?url&no-inline\` so ` +
          `that it is emitted as a file.`,
      );

  if (code.includes(requireStub))
    problems.push(
      `${file}: bundled CommonJS calls \`require()\` for an external module, ` +
        `which throws as soon as a browser imports this file. Alias the ` +
        `CommonJS module to an ES module in vite-component.config.ts, as ` +
        `\`use-sync-external-store/shim\` is, or make the package that ` +
        `imports it external and a dependency in component/package.json, ` +
        `as \`@base-ui/react\` is. \`pnpm build:component:development\` ` +
        `leaves the call readable, to see which module it is.`,
    );

  for (const [reference] of code.matchAll(/["'`]\/assets\/[^"'`]+["'`]/g))
    problems.push(
      `${file}: ${reference} is an absolute path, which only resolves ` +
        `against an origin that serves the package at its root. The build ` +
        `is meant to render relative references; check \`base\` in ` +
        `vite-component.config.ts.`,
    );
}

for (const file of await stylesheets()) {
  const root = postcss.parse(await readFile(file, "utf8"), { from: file });
  root.walkRules((rule) => {
    if (!rule.nodes.some((node) => node.type === "decl")) return;
    if (inAtRule(rule, /keyframes$|^page$/)) return;
    for (const selector of rule.selectors)
      if (!isConfinedBuilt(selector))
        problems.push(
          `${file}: \`${selector}\` can match the host's page, or match ` +
            `through a class on it. Start with Element Call's root or portal ` +
            `container, as src/base.css does, or use a CSS module class ` +
            `(see docs/agents/code-style.md#css).`,
        );
  });
}

const moduleSize = (await stat(join(dist, "element-call.js"))).size;
if (moduleSize > moduleBudget)
  problems.push(
    `${dist}/element-call.js is ${(moduleSize / 1024 / 1024).toFixed(1)} MB, ` +
      `over its ${moduleBudget / 1024 / 1024} MB budget. Something large ` +
      `has been bundled into the module that a host would rather fetch when ` +
      `it is needed.`,
  );

if (problems.length > 0) {
  console.error(`The component build is not fit to publish:\n`);
  for (const problem of problems) console.error(`  ${problem}\n`);
  process.exit(1);
}

/** The files under `assets/`, none if the build emitted no such directory. */
async function assets() {
  try {
    return await readdir(join(dist, "assets"));
  } catch (e) {
    if (e.code === "ENOENT") return [];
    throw e;
  }
}

/** The stylesheets at the top of the package and under `assets/`. */
async function stylesheets() {
  const top = (await readdir(dist)).map((name) => join(dist, name));
  const nested = (await assets()).map((name) => join(dist, "assets", name));
  return [...top, ...nested].filter((file) => file.endsWith(".css"));
}

function inAtRule(rule, name) {
  for (let parent = rule.parent; parent; parent = parent.parent)
    if (parent.type === "atrule" && name.test(parent.name)) return true;
  return false;
}

/**
 * The modules a host bundles: the entry points and their chunks, at the top of
 * the package. What sits under `assets/` is fetched as it is, by URL.
 */
async function modules() {
  const names = await readdir(dist);
  return names.filter((name) => name.endsWith(".js")).map((n) => join(dist, n));
}
