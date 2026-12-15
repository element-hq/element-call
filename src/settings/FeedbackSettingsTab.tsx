/*
Copyright 2022-2024 New Vector Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { Form, Text } from "@vector-im/compound-web";
import { logger } from "matrix-js-sdk/lib/logger";
import { secureRandomString } from "matrix-js-sdk/lib/randomstring";
import { type ChangeEvent, type FC, useCallback } from "react";
import { Trans, useTranslation } from "react-i18next";

import { AnalyticsNotice } from "../analytics/AnalyticsNotice";
import { TranslatedError } from "../TranslatedError";
import styles from "./FeedbackSettingsTab.module.css";
import { useOptInAnalytics } from "./settings";
import { useSubmitRageshake, useRageshakeRequest } from "./submit-rageshake";

interface Props {
  roomId?: string;
}

export const FeedbackSettingsTab: FC<Props> = ({ roomId }) => {
  const { t } = useTranslation();
  const { submitRageshake, sending, sent, error, available } =
    useSubmitRageshake();
  const sendRageshakeRequest = useRageshakeRequest();

  const onSubmitFeedback = useCallback(
    // eslint-disable-next-line @typescript-eslint/ban-ts-comment
    // @ts-ignore
    (e) => {
      e.preventDefault();
      const data = new FormData(e.target);
      const descriptionData = data.get("description");
      const description =
        typeof descriptionData === "string" ? descriptionData : "";
      const sendLogs = Boolean(data.get("sendLogs"));
      const rageshakeRequestId = secureRandomString(16);

      submitRageshake({
        description,
        sendLogs,
        rageshakeRequestId,
        roomId,
      }).catch((e) => {
        logger.error("Failed to send feedback rageshake", e);
      });

      if (roomId && sendLogs) {
        sendRageshakeRequest(roomId, rageshakeRequestId);
      }
    },
    [submitRageshake, roomId, sendRageshakeRequest],
  );

  const [optInAnalytics, setOptInAnalytics] = useOptInAnalytics();
  const optInDescription = (
    <Trans i18nKey="settings.opt_in_description">
      <AnalyticsNotice />
      <br />
      You may withdraw consent by unchecking this box. If you are currently in a
      call, this setting will take effect at the end of the call.
    </Trans>
  );

  // in the embedded package the widget host is responsible for analytics consent
  const analyticsConsentBlock =
    import.meta.env.VITE_PACKAGE === "embedded" ? null : (
      <div>
        <h4>{t("common.analytics")}</h4>
        <Form.Root onSubmit={(e) => e.preventDefault()}>
          <Form.InlineField
            name="optInAnalytics"
            control={
              <Form.CheckboxControl
                aria-label={t("common.analytics")}
                checked={optInAnalytics ?? undefined}
                onChange={(event: ChangeEvent<HTMLInputElement>): void => {
                  setOptInAnalytics?.(event.target.checked);
                }}
              />
            }
          >
            <Form.HelpMessage>{optInDescription}</Form.HelpMessage>
          </Form.InlineField>
        </Form.Root>
      </div>
    );

  const feedbackBlock = available ? (
    <div>
      <h4>{t("settings.feedback_tab_h4")}</h4>
      <Text>{t("settings.feedback_tab_body")}</Text>
      <Form.Root onSubmit={onSubmitFeedback}>
        <Form.Field name="description">
          <Form.Label>
            {t("settings.feedback_tab_description_label")}
          </Form.Label>
          <Form.LongTextControl disabled={sending || sent} rows={3} />
        </Form.Field>
        {!sent && (
          <div className={styles.row}>
            <Form.InlineField
              name="sendLogs"
              control={<Form.CheckboxControl defaultChecked />}
            >
              <Form.Label>
                {t("settings.feedback_tab_send_logs_label")}
              </Form.Label>
            </Form.InlineField>
            <Form.Submit disabled={sending}>
              {sending ? t("submitting") : t("action.submit")}
            </Form.Submit>
          </div>
        )}
        {error && (
          <Form.Field name="error">
            <Form.ErrorMessage>
              {error instanceof TranslatedError
                ? error.translatedMessage
                : error.message}
            </Form.ErrorMessage>
          </Form.Field>
        )}
        {sent && (
          <Form.Field name="success">
            <Form.SuccessMessage>
              {t("settings.feedback_tab_thank_you")}
            </Form.SuccessMessage>
          </Form.Field>
        )}
      </Form.Root>
    </div>
  ) : null;

  return (
    <div className={styles.feedback}>
      {analyticsConsentBlock}
      {feedbackBlock}
    </div>
  );
};
