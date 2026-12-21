/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { type Behavior, type ObservableScope } from "@element-hq/matrixrtc-sdk";
import { map, merge, type Observable, Subject } from "rxjs";

import { PosthogAnalytics } from "../analytics/PosthogAnalytics";
import { type StarRating } from "../input/StarRatingInput";

export interface FeedbackSubmission {
  starRating: StarRating;
  feedback: string;
}

export interface FeedbackModalViewModel {
  open$: Behavior<boolean>;
  dismiss: () => void;
  /**
   * Open a rageshake modal to report an issue instead of sending feedback.
   */
  reportIssue: () => void;
  submit: (submission: FeedbackSubmission) => void;
}

interface Props {
  scope: ObservableScope;
  /**
   * Emits whenever the user wishes to show the modal.
   */
  show$: Observable<void>;
  roomId: string;
}

export function createFeedbackModalViewModel({ scope, show$, roomId }: Props):
  | {
      /**
       * Emits whenever a rageshake modal should be shown.
       */
      showRageshakeModal$: Observable<void>;
      vm: FeedbackModalViewModel;
    }
  | undefined {
  if (!PosthogAnalytics.instance.isEnabled()) return undefined;

  const dismiss$ = new Subject<void>();
  const reportIssue$ = new Subject<void>();
  const submissions$ = new Subject<FeedbackSubmission>();

  submissions$
    .pipe(scope.bind())
    .subscribe(({ starRating, feedback }) =>
      PosthogAnalytics.instance.eventQualitySurvey.track(
        roomId,
        feedback,
        starRating,
      ),
    );

  return {
    showRageshakeModal$: reportIssue$,
    vm: {
      open$: scope.behavior(
        merge(
          show$.pipe(map(() => true)),
          merge(dismiss$, reportIssue$, submissions$).pipe(map(() => false)),
        ),
        false,
      ),
      dismiss: () => dismiss$.next(),
      reportIssue: () => reportIssue$.next(),
      submit: (submission) => submissions$.next(submission),
    },
  };
}
