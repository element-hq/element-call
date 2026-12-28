/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { CheckIcon } from "@vector-im/compound-design-tokens/assets/web/icons";
import { Form, TextButton } from "@vector-im/compound-web";
import { type SubmitEvent, useState, type FC } from "react";
import { Trans, useTranslation } from "react-i18next";

import styles from "./FeedbackModal.module.css";
import { type StarRating, StarRatingInput } from "./input/StarRatingInput";
import { Modal } from "./Modal";
import { type FeedbackModalViewModel } from "./state/FeedbackModalViewModel";
import { Toast } from "./Toast";
import { useBehavior } from "./useBehavior";

export interface FeedbackModalProps {
  vm: FeedbackModalViewModel;
}

export const FeedbackModal: FC<FeedbackModalProps> = ({ vm }) => {
  const { t } = useTranslation();
  const open = useBehavior(vm.open$);
  const [sentToastOpen, setSentToastOpen] = useState(false);

  return (
    <>
      <Modal
        open={open}
        onDismiss={vm.dismiss}
        title={t("feedback.title")}
        className={styles.feedback}
      >
        <FeedbackForm vm={vm} onSubmit={() => setSentToastOpen(true)} />
      </Modal>
      <Toast
        open={sentToastOpen}
        onDismiss={(): void => setSentToastOpen(false)}
        autoDismiss={2000}
        Icon={CheckIcon}
      >
        {t("feedback.sent")}
      </Toast>
    </>
  );
};

interface FeedbackFormProps extends FeedbackModalProps {
  onSubmit: () => void;
}

const FeedbackForm: FC<FeedbackFormProps> = ({
  vm,
  onSubmit: onSubmitProp,
}) => {
  const { t } = useTranslation();
  const [starRating, setStarRating] = useState<StarRating | undefined>(
    undefined,
  );
  const onSubmit = (e: SubmitEvent<HTMLFormElement>): void => {
    e.preventDefault();
    const data = new FormData(e.target);
    vm.submit({
      starRating: starRating!,
      feedback: data.get("feedback") as string,
    });
    onSubmitProp();
  };

  return (
    <Form.Root onSubmit={onSubmit}>
      <StarRatingInput
        value={starRating}
        onChange={setStarRating}
        required
        className={styles.starRating}
      />
      <Form.Field name="feedback" className={styles.feedbackField}>
        <Form.Label>{t("feedback.general_feedback")}</Form.Label>
        <Form.LongTextControl />
        <Form.HelpMessage>
          <Trans i18nKey="feedback.report_issue">
            If you’re experiencing problems,{" "}
            <TextButton onClick={vm.reportIssue} className={styles.reportIssue}>
              report an issue
            </TextButton>{" "}
            instead.
          </Trans>
        </Form.HelpMessage>
      </Form.Field>
      <Form.Submit disabled={starRating === undefined}>
        {t("feedback.send")}
      </Form.Submit>
    </Form.Root>
  );
};
