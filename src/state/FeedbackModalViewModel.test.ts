/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { NEVER, Subject } from "rxjs";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { PosthogAnalytics } from "../analytics/PosthogAnalytics";
import { testScope, withTestScheduler } from "../utils/test";
import { createFeedbackModalViewModel } from "./FeedbackModalViewModel";

const yesNo = {
  y: true,
  n: false,
};

beforeEach(() => {
  vi.spyOn(PosthogAnalytics.instance, "isEnabled").mockReturnValue(true);
});

afterEach(() => {
  vi.restoreAllMocks();
});

test("no feedback modal if PostHog is disabled", () => {
  vi.spyOn(PosthogAnalytics.instance, "isEnabled").mockReturnValue(false);
  expect(
    createFeedbackModalViewModel({
      scope: testScope(),
      show$: NEVER,
      roomId: "!room:example.org",
    }),
  ).toBe(undefined);
});

test("feedback modal closes and opens rageshake modal when reporting an issue", () => {
  withTestScheduler(({ scope, hot, schedule, expectObservable }) => {
    const showMarbles = "              -x";
    const reportIssueMarbles = "       --x";
    const openMarbles = "              nyn";
    const showRageshakeModalMarbles = "--x";

    const { showRageshakeModal$, vm } = createFeedbackModalViewModel({
      scope,
      show$: hot(showMarbles),
      roomId: "!room:example.org",
    })!;

    schedule(reportIssueMarbles, { x: () => vm.reportIssue() });
    expectObservable(vm.open$).toBe(openMarbles, yesNo);
    expectObservable(showRageshakeModal$).toBe(showRageshakeModalMarbles, {
      x: undefined,
    });
  });
});

test("feedback modal submits PostHog event", () => {
  withTestScheduler(({ scope, hot, schedule, expectObservable }) => {
    const showMarbles = "        -x";
    const submitMarbles = "      --x";
    // Modal should close upon submission
    const openMarbles = "        nyn";
    const posthogEventMarbles = "--x";

    const { vm } = createFeedbackModalViewModel({
      scope,
      show$: hot(showMarbles),
      roomId: "!room:example.org",
    })!;
    const posthogEvents$ = new Subject<{
      callId: string;
      feedback: string;
      stars: number;
    }>();
    vi.spyOn(
      PosthogAnalytics.instance.eventQualitySurvey,
      "track",
    ).mockImplementation((callId, feedback, stars) =>
      posthogEvents$.next({ callId, feedback, stars }),
    );

    schedule(submitMarbles, {
      x: () => vm.submit({ starRating: 5, feedback: "Keep it up!" }),
    });
    expectObservable(vm.open$).toBe(openMarbles, yesNo);
    expectObservable(posthogEvents$).toBe(posthogEventMarbles, {
      x: { callId: "!room:example.org", feedback: "Keep it up!", stars: 5 },
    });
  });
});
