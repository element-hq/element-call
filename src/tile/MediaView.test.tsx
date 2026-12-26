/*
Copyright 2024 New Vector Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { TooltipProvider } from "@vector-im/compound-web";
import { type ComponentProps } from "react";
import { describe, expect, it, test } from "vitest";
import { axe } from "vitest-axe";

import { mockVideoTrack } from "../utils/test";
import { MediaView } from "./MediaView";

describe("MediaView", () => {
  const track = mockVideoTrack({ source: "camera" });

  const baseProps: ComponentProps<typeof MediaView> = {
    displayName: "some name",
    videoEnabled: true,
    targetWidth: 300,
    targetHeight: 200,
    mirror: false,
    unencryptedWarning: false,
    showNameTags: true,
    video: track,
    userId: "@alice:example.com",
    mxcAvatarUrl: undefined,
    focusable: true,
  };

  test("is accessible", async () => {
    const { container } = render(<MediaView {...baseProps} />);
    expect(await axe(container)).toHaveNoViolations();
  });

  describe("with no video", () => {
    it("shows avatar", () => {
      render(<MediaView {...baseProps} video={undefined} />);
      expect(
        screen.getByRole("img", { name: "@alice:example.com" }),
      ).toBeVisible();
      expect(screen.queryByTestId("video")).toBe(null);
    });
  });

  describe("with video", () => {
    it("labels the video element with the track source", () => {
      render(
        <MediaView
          {...baseProps}
          video={mockVideoTrack({ source: "screenShare" })}
        />,
      );
      expect(screen.getByTestId("video")).toHaveAttribute(
        "data-source",
        "screenShare",
      );
    });
  });

  describe("name tag", () => {
    test("is shown with name", () => {
      render(<MediaView {...baseProps} displayName="Bob" />);
      expect(screen.getByTestId("name_tag")).toHaveTextContent("Bob");
    });
  });

  describe("waitingForMedia", () => {
    test("defaults to false", () => {
      render(<MediaView {...baseProps} />);
      expect(screen.queryAllByText("Waiting for media…").length).toBe(0);
    });
    test("shows and is accessible", async () => {
      const { container } = render(
        <TooltipProvider>
          <MediaView {...baseProps} waitingForMedia={true} />
        </TooltipProvider>,
      );
      expect(await axe(container)).toHaveNoViolations();
      expect(screen.getByText("Waiting for media…")).toBeVisible();
    });
  });

  describe("reconnecting", () => {
    test("defaults to false", () => {
      render(<MediaView {...baseProps} />);
      expect(screen.queryByRole("img", { name: "Reconnecting…" })).toBe(null);
    });

    test("puts a spinner in the name tag in place of the leading icon", async () => {
      const { container } = render(
        <MediaView
          {...baseProps}
          reconnecting
          nameTagLeadingIcon={<span data-testid="leading_icon" />}
        />,
      );
      const spinner = screen.getByRole("img", { name: "Reconnecting…" });
      expect(spinner.nextElementSibling).toBe(screen.getByTestId("name_tag"));
      expect(screen.queryByTestId("leading_icon")).toBe(null);
      expect(await axe(container)).toHaveNoViolations();
    });

    test("shows the spinner in place of the video when the name tag is hidden", async () => {
      const { container } = render(
        <MediaView {...baseProps} reconnecting showNameTags={false} />,
      );
      const spinner = screen.getByRole("img", { name: "Reconnecting…" });
      expect(spinner).toBeVisible();
      expect(screen.getByTestId("reconnecting_cover")).toBeInTheDocument();
      expect(screen.queryByTestId("name_tag")).toBe(null);
      expect(await axe(container)).toHaveNoViolations();
    });

    test("shows the spinner over a dimmed avatar when the name tag is hidden", () => {
      render(
        <MediaView
          {...baseProps}
          reconnecting
          showNameTags={false}
          video={undefined}
        />,
      );
      expect(screen.getByRole("img", { name: "Reconnecting…" })).toBeVisible();
      expect(screen.queryByTestId("reconnecting_cover")).toBe(null);
      expect(
        screen.getByRole("img", { name: "@alice:example.com" }),
      ).toHaveAttribute("data-style", "translucent");
    });

    test.each([
      ["in the name tag", true],
      ["over the media", false],
    ])(
      "explains the spinner %s in a tooltip on hover",
      async (_where, showNameTags) => {
        const user = userEvent.setup();
        const { container } = render(
          <TooltipProvider>
            <MediaView
              {...baseProps}
              reconnecting
              reconnectingTooltip="Bob lost their connection"
              showNameTags={showNameTags}
            />
          </TooltipProvider>,
        );
        await user.hover(screen.getByRole("img", { name: "Reconnecting…" }));
        expect(await screen.findByRole("tooltip")).toHaveTextContent(
          "Bob lost their connection",
        );
        expect(await axe(container)).toHaveNoViolations();
      },
    );

    test("has no tooltip unless given one", async () => {
      const user = userEvent.setup();
      render(
        <TooltipProvider>
          <MediaView {...baseProps} reconnecting />
        </TooltipProvider>,
      );
      await user.hover(screen.getByRole("img", { name: "Reconnecting…" }));
      expect(screen.queryByRole("tooltip")).toBe(null);
    });

    test("leaves the avatar as it is when the spinner is in the name tag", () => {
      render(<MediaView {...baseProps} reconnecting video={undefined} />);
      expect(
        screen.getByRole("img", { name: "@alice:example.com" }),
      ).toHaveAttribute("data-style", "solid");
    });

    test("shows the spinner alone when the tile is too narrow for a name tag", () => {
      render(<MediaView {...baseProps} reconnecting targetWidth={88} />);
      expect(screen.getByRole("img", { name: "Reconnecting…" })).toBeVisible();
      expect(screen.queryByTestId("name_tag")).toBe(null);
    });
  });

  describe("unencryptedWarning", () => {
    test("is shown and accessible", async () => {
      const { container } = render(
        <TooltipProvider>
          <MediaView {...baseProps} unencryptedWarning={true} />
        </TooltipProvider>,
      );
      expect(await axe(container)).toHaveNoViolations();
      expect(screen.getByRole("img", { name: "Not encrypted" })).toBeTruthy();
    });

    test("is shown and accessible even with name tag hidden", async () => {
      const { container } = render(
        <TooltipProvider>
          <MediaView {...baseProps} unencryptedWarning showNameTags={false} />
        </TooltipProvider>,
      );
      expect(await axe(container)).toHaveNoViolations();
      screen.getByRole("img", { name: "Not encrypted" });
    });

    test("is not shown", () => {
      render(
        <TooltipProvider>
          <MediaView {...baseProps} unencryptedWarning={false} />
        </TooltipProvider>,
      );
      expect(
        screen.queryAllByRole("img", { name: "Not encrypted" }).length,
      ).toBe(0);
    });
  });
});
