/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { describe, expect, it } from "vitest";

import { isConfinedBuilt, startsInside } from "./cssConfinement";

describe("startsInside", () => {
  it.each([
    "[data-element-call-css]",
    "[data-element-call-css] h1",
    '[data-element-call-css="root"]',
    "[data-element-call-css=root]",
    '[data-element-call-css="portal"] h1',
    '[data-element-call-css="root"][data-platform=ios]',
    "[data-element-call-css][data-platform=ios]",
    ':where([data-element-call-css="root"])',
    ":where([data-element-call-css]) h1",
    ":where([data-element-call-css])>p",
    ":where([data-element-call-css])\n  button:-moz-focusring",
    ":where([data-element-call-css]).cpd-theme-dark",
    ':where([data-element-call-css="root"], [data-element-call-css="portal"]) h1',
    '[data-element-call-css="root"][data-background=gradient]::before',
  ])("accepts %j", (selector) => {
    expect(startsInside(selector)).toBe(true);
  });

  it.each([
    "h1",
    ":root",
    ".cpd-theme-dark h1",
    "[data-element-call-root] h1",
    "[data-element-call] h1",
    '[data-element-call="root"] h1',
    '[data-element-call-css="host"] h1',
    "[data-element-call-css-x] h1",
    "h1:not([data-element-call-css])",
    "h1 :where([data-element-call-css])",
    ":not([data-element-call-css]) p",
    "[data-element-call-css] + p",
    ":where([data-element-call-css])~p",
    ":where([data-element-call-css], .x) h1",
  ])("rejects %j", (selector) => {
    expect(startsInside(selector)).toBe(false);
  });
});

describe("isConfinedBuilt", () => {
  it.each([
    "._buttons_1aupu_37",
    "._footer_1aupu_8>._buttons_1aupu_37",
    "._a_abcde_3 .cpd-theme-dark",
    '._x_abcde_4[data-y=".z"]',
    ":where([data-element-call-css]):is(.cpd-theme-dark,.cpd-theme-dark-hc) ._buttons_1aupu_37",
  ])("accepts %j", (selector) => {
    expect(isConfinedBuilt(selector)).toBe(true);
  });

  it.each([
    "h2",
    ".cpd-theme-dark ._buttons_1aupu_37",
    ":is(.cpd-theme-dark,.cpd-theme-dark-hc) ._buttons_1aupu_37",
    "._buttons",
  ])("rejects %j", (selector) => {
    expect(isConfinedBuilt(selector)).toBe(false);
  });
});
