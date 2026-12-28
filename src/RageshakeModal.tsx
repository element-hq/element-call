/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import {
  CheckIcon,
  CopyIcon,
} from "@vector-im/compound-design-tokens/assets/web/icons";
import {
  Form,
  IconButton,
  Separator,
  TextButton,
} from "@vector-im/compound-web";
import { logger } from "matrix-js-sdk/lib/logger";
import { secureRandomString } from "matrix-js-sdk/lib/randomstring";
import { type SubmitEvent, useState, type FC, type ReactNode } from "react";
import { useTranslation } from "react-i18next";

import { ErrorMessage } from "./input/ErrorMessage";
import { Modal } from "./Modal";
import { useRageshakeRequest, useSubmitRageshake } from "./rageshake/submit";
import styles from "./RageshakeModal.module.css";
import { type RageshakeModalViewModel } from "./state/RageshakeModalViewModel";
import { Toast } from "./Toast";
import { useBehavior } from "./useBehavior";

export interface RageshakeModalProps {
  vm: RageshakeModalViewModel;
}

export const RageshakeModal: FC<RageshakeModalProps> = ({ vm }) => {
  const { t } = useTranslation();
  const open = useBehavior(vm.open$);
  const downloadLogs = useBehavior(vm.downloadLogs$);

  const [copiedToastOpen, setCopiedToastOpen] = useState(false);
  const onClickCopyVersion = (): void => {
    vm.copyVersion();
    setCopiedToastOpen(true);
  };

  let downloadLogsButton: ReactNode;
  switch (downloadLogs.state) {
    case "ready":
      downloadLogsButton = (
        <>
          <TextButton
            className={styles.downloadLogs}
            onClick={downloadLogs.download}
          >
            {t("rageshake.download_logs")}
          </TextButton>
          {downloadLogs.error && (
            <Form.Field name="error">
              <ErrorMessage error={downloadLogs.error} />
            </Form.Field>
          )}
        </>
      );
      break;
    case "downloading":
      downloadLogsButton = (
        <TextButton className={styles.downloadLogs} disabled>
          {t("rageshake.downloading_logs")}
        </TextButton>
      );
      break;
  }

  return (
    <>
      <Modal open={open} onDismiss={vm.dismiss} title={t("rageshake.title")}>
        <div className={styles.info}>
          <div className={styles.infoRow}>
            <p>{t("rageshake.hostname")}</p>
            <p>{vm.hostname || t("rageshake.hostname_unknown")}</p>
          </div>
          <div className={styles.infoRow}>
            <p>
              {t("rageshake.version", {
                productName:
                  import.meta.env.VITE_PRODUCT_NAME || "Element Call",
              })}
            </p>
            <p>
              {vm.version}{" "}
              <IconButton
                className={styles.copy}
                size="28px"
                onClick={onClickCopyVersion}
                tooltip={t("action.copy")}
              >
                <CopyIcon aria-hidden />
              </IconButton>
            </p>
          </div>
          <Form.Root onSubmit={(e) => e.preventDefault()}>
            {downloadLogsButton}
          </Form.Root>
        </div>
        <RageshakeForm vm={vm} />
      </Modal>
      <Toast
        open={copiedToastOpen}
        onDismiss={(): void => setCopiedToastOpen(false)}
        autoDismiss={2000}
        Icon={CheckIcon}
      >
        {t("common.copied")}
      </Toast>
    </>
  );
};

const RageshakeForm: FC<RageshakeModalProps> = ({ vm }) => {
  const { t } = useTranslation();
  const { submitRageshake, sending, sent, error, available } =
    useSubmitRageshake();
  const sendRageshakeRequest = useRageshakeRequest();

  const onSubmit = (e: SubmitEvent<HTMLFormElement>) => {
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
      roomId: vm.roomId,
    }).catch((e) => {
      logger.error("Failed to send rageshake", e);
    });

    if (vm.roomId && sendLogs) {
      sendRageshakeRequest(vm.roomId, rageshakeRequestId);
    }
  };

  return (
    available && (
      <>
        <Separator className={styles.separator} />
        <Form.Root onSubmit={onSubmit}>
          <Form.Field name="description">
            <Form.Label>{t("rageshake.description")}</Form.Label>
            <Form.LongTextControl />
            <Form.HelpMessage>
              {t("rageshake.description_description")}
            </Form.HelpMessage>
          </Form.Field>
          {!sent && (
            <div className={styles.actionRow}>
              <Form.InlineField
                name="sendLogs"
                control={<Form.CheckboxControl defaultChecked />}
              >
                <Form.Label>{t("rageshake.include_debug_logs")}</Form.Label>
              </Form.InlineField>
              <Form.Submit disabled={sending}>
                {sending ? t("submitting") : t("action.submit")}
              </Form.Submit>
            </div>
          )}
          {error && (
            <Form.Field name="error">
              <ErrorMessage error={error} />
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
      </>
    )
  );
};
