/*
Copyright 2022-2024 New Vector Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { Form, Heading, Text } from "@vector-im/compound-web";
import { type FC, type FormEventHandler, useCallback, useState } from "react";
import { Trans, useTranslation } from "react-i18next";

import { PosthogAnalytics } from "../analytics/PosthogAnalytics";
import { LinkButton } from "../button";
import { LeaveToHomeLink } from "../button/LeaveToHomeLink";
import { Header, HeaderLogo, LeftNav, RightNav } from "../Header";
import { type StarRating, StarRatingInput } from "../input/StarRatingInput";
import { useLeaveToHome } from "../LeaveToHomeContext";
import { type ProfileClientParts, useProfile } from "../profile/useProfile";
import styles from "./CallEndedView.module.css";

interface Props {
  client: ProfileClientParts;
  isPasswordlessUser: boolean;
  hideHeader: boolean;
  confineToRoom: boolean;
  endedCallId: string;
}

export const CallEndedView: FC<Props> = ({
  client,
  isPasswordlessUser,
  hideHeader,
  confineToRoom,
  endedCallId,
}) => {
  const { t } = useTranslation();
  const leaveToHome = useLeaveToHome();

  const { displayName } = useProfile(client);
  const [surveySubmitted, setSurveySubmitted] = useState(false);
  const [starRating, setStarRating] = useState<StarRating | undefined>(
    undefined,
  );
  const [submitting, setSubmitting] = useState(false);
  const [submitDone, setSubmitDone] = useState(false);
  const submitSurvey: FormEventHandler<HTMLFormElement> = useCallback(
    (e) => {
      e.preventDefault();
      const data = new FormData(e.target as HTMLFormElement);
      const feedbackText = data.get("feedbackText") as string;

      PosthogAnalytics.instance.eventQualitySurvey.track(
        endedCallId,
        feedbackText,
        starRating ?? 0,
      );

      setSubmitting(true);

      setTimeout(() => {
        setSubmitDone(true);

        setTimeout(() => {
          if (isPasswordlessUser) {
            // setting this renders the callEndedView with the invitation to create an account
            setSurveySubmitted(true);
          } else if (!confineToRoom) {
            // if the user already has an account immediately go back to the home screen
            leaveToHome?.();
          }
        }, 1000);
      }, 1000);
    },
    [endedCallId, leaveToHome, isPasswordlessUser, confineToRoom, starRating],
  );

  const createAccountDialog = isPasswordlessUser && (
    <div className={styles.callEndedContent}>
      <Trans i18nKey="call_ended_view.create_account_prompt">
        <p>Why not finish by setting up a password to keep your account?</p>
        <p>
          You'll be able to keep your name and set an avatar for use on future
          calls
        </p>
      </Trans>
      {/* Only guests of the standalone app are ever passwordless, so this
      route is always the standalone app's own. */}
      <LinkButton className={styles.callEndedButton} to="/register">
        {t("call_ended_view.create_account_button")}
      </LinkButton>
    </div>
  );

  const qualitySurveyDialog = (
    <div className={styles.callEndedContent}>
      <Trans i18nKey="call_ended_view.feedback_prompt">
        <p>
          We'd love to hear your feedback so we can improve your experience.
        </p>
      </Trans>
      <Form.Root onSubmit={submitSurvey}>
        <StarRatingInput value={starRating} onChange={setStarRating} required />
        <Form.Field name="feedbackText">
          <Form.LongTextControl
            aria-label={t("settings.feedback_tab_description_label")}
            placeholder={t("settings.feedback_tab_description_label")}
            rows={3}
          />
        </Form.Field>
        {submitDone ? (
          <Form.Field name="success">
            <Trans i18nKey="call_ended_view.feedback_done">
              <Form.SuccessMessage>
                Thanks for your feedback!
              </Form.SuccessMessage>
            </Trans>
          </Form.Field>
        ) : (
          <Form.Submit
            className={styles.submitButton}
            disabled={starRating === undefined}
            data-testid="home_go"
          >
            {submitting ? t("submitting") : t("action.submit")}
          </Form.Submit>
        )}
      </Form.Root>
    </div>
  );

  return (
    <>
      {!hideHeader && (
        <Header>
          <LeftNav>{!confineToRoom && <HeaderLogo />}</LeftNav>
          <RightNav />
        </Header>
      )}
      <div className={styles.container}>
        <main className={styles.main}>
          <Heading size="xl" weight="semibold" className={styles.headline}>
            {surveySubmitted
              ? t("call_ended_view.headline", { displayName })
              : t("call_ended_view.headline", { displayName }) +
                "\n" +
                t("call_ended_view.survey_prompt")}
          </Heading>
          {(!surveySubmitted || confineToRoom) &&
          PosthogAnalytics.instance.isEnabled()
            ? qualitySurveyDialog
            : createAccountDialog}
        </main>
        {!confineToRoom && (
          <Text className={styles.footer}>
            <LeaveToHomeLink>
              {" "}
              {t("call_ended_view.not_now_button")}{" "}
            </LeaveToHomeLink>
          </Text>
        )}
      </div>
    </>
  );
};
