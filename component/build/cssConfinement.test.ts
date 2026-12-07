/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { describe, expect, it } from "vitest";

import { isConfinedBuilt, startsInside } from "./cssConfinement";

describe("startsInside", () => {
  it.each([
    "[data-element-call-root]",
    "[data-element-call-root] h1",
    "[data-element-call-root][data-platform=ios]",
    ":where([data-element-call-root])",
    ":where([data-element-call-root], [data-element-call-portal]) h1",
    ":where([data-element-call-root],[data-element-call-portal])>p",
    ":where([data-element-call-root], [data-element-call-portal])\n  button:-moz-focusring",
    ":where([data-element-call-root], [data-element-call-portal]).cpd-theme-dark",
    ":is([data-element-call-root], [data-element-call-portal])[data-platform=ios]",
    "[data-element-call-root][data-background=gradient]::before",
  ])("accepts %j", (selector) => {
    expect(startsInside(selector)).toBe(true);
  });

  it.each([
    "h1",
    ":root",
    ".cpd-theme-dark h1",
    "h1:not([data-element-call-root])",
    "h1 :where([data-element-call-root])",
    ":not([data-element-call-root]) p",
    "[data-element-call-root] + p",
    ":where([data-element-call-root])~p",
    ":where([data-element-call-root], .x) h1",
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
    ":where([data-element-call-root],[data-element-call-portal]):is(.cpd-theme-dark,.cpd-theme-dark-hc) ._buttons_1aupu_37",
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
