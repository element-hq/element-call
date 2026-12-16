/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { type FC, type ReactNode } from "react";
import { afterEach, beforeEach, expect, it } from "vitest";

import {
  createScenarioBackend,
  type ScenarioBackend,
} from "../internal/backend";
import { person } from "../internal/helper";
import { type Scenario } from "../internal/scenario";
import { Devtools } from "./Devtools";
import { useDevtoolsLayout } from "./useDevtoolsLayout";

const alice = person("Alice");

const scenario: Scenario = {
  id: "test",
  name: "Test",
  description: "",
  actions: [
    {
      id: "alice-joins",
      label: "Alice joins",
      run: ({ backend }) => backend.joinCall(alice),
    },
  ],
};

let backend: ScenarioBackend;
let controller: AbortController;

beforeEach(() => {
  localStorage.clear();
  backend = createScenarioBackend();
  controller = new AbortController();
});

afterEach(() => {
  controller.abort();
  backend.dispose();
});

it("shows the custom actions, the timeline and the state at once", () => {
  render(<Harness />);
  for (const pane of ["Custom actions", "Timeline", "State"])
    expect(screen.getByRole("region", { name: pane })).toBeVisible();
  expect(screen.queryByRole("region", { name: "Manual actions" })).toBeNull();
});

it("plays a custom action on the backend, which the timeline and the state show", async () => {
  const user = userEvent.setup();
  render(<Harness />);
  await user.click(screen.getByRole("button", { name: "Alice joins" }));

  const timeline = within(screen.getByRole("region", { name: "Timeline" }));
  expect(await timeline.findByText("■ Alice joins: done")).toBeVisible();
  expect(timeline.getByText("Alice published camera")).toBeVisible();
  const state = within(screen.getByRole("region", { name: "State" }));
  expect(state.getByText("Call memberships (1)")).toBeVisible();
});

it("acts on the backend by hand from the manual actions", async () => {
  const user = userEvent.setup();
  backend.joinCall(alice);
  render(<Harness />);
  await user.click(screen.getByRole("button", { name: "Manual actions" }));
  const manual = within(screen.getByRole("region", { name: "Manual actions" }));
  await user.click(manual.getByRole("button", { name: "Share screen" }));

  expect(
    backend.mediaBackend.snapshot().remotes[0].tracks?.map((t) => t.source),
  ).toContain("screenShare");
});

it("docks where it is told to and remembers it", async () => {
  const user = userEvent.setup();
  const { unmount } = render(<Harness />);
  const devtools = (): HTMLElement =>
    screen.getByRole("complementary", { name: "Scenario devtools" });
  expect(devtools()).toHaveAttribute("data-dock", "bottom");

  await user.click(screen.getByRole("button", { name: "Right" }));
  expect(devtools()).toHaveAttribute("data-dock", "right");

  unmount();
  render(<Harness />);
  expect(devtools()).toHaveAttribute("data-dock", "right");
});

it("switches the real camera on and remembers it", async () => {
  const user = userEvent.setup();
  const { unmount } = render(<Harness />);
  const toggle = (): HTMLElement =>
    screen.getByRole("button", { name: "Real camera" });
  expect(toggle()).toHaveAttribute("aria-pressed", "false");

  await user.click(toggle());
  expect(toggle()).toHaveAttribute("aria-pressed", "true");

  unmount();
  render(<Harness />);
  expect(toggle()).toHaveAttribute("aria-pressed", "true");
});

const Harness: FC = (): ReactNode => {
  const [layout, setLayout] = useDevtoolsLayout();
  return (
    <Devtools
      scenario={scenario}
      backend={backend}
      signal={controller.signal}
      layout={layout}
      onLayoutChange={setLayout}
    />
  );
};
