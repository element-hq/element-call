/*
Copyright 2022-2024 New Vector Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { type FC, useEffect, type SubmitEvent } from "react";
import { useTranslation } from "react-i18next";
import { Form, Text } from "@vector-im/compound-web";

import { Modal, type Props as ModalProps } from "../Modal";
import { useSubmitRageshake } from "../settings/submit-rageshake";
import { TranslatedError } from "../TranslatedError";

interface Props extends Omit<ModalProps, "title" | "children"> {
  rageshakeRequestId: string;
  roomId: string;
  open: boolean;
  onDismiss: () => void;
}

export const RageshakeRequestModal: FC<Props> = ({
  rageshakeRequestId,
  roomId,
  open,
  onDismiss,
}) => {
  const { t } = useTranslation();
  const { submitRageshake, sending, sent, error } = useSubmitRageshake();

  useEffect(() => {
    if (sent) onDismiss();
  }, [sent, onDismiss]);

  return (
    <Modal
      title={t("rageshake_request_modal.title")}
      open={open}
      onDismiss={onDismiss}
    >
      <Text>{t("rageshake_request_modal.body")}</Text>
      <Form.Root
        onSubmit={(e: SubmitEvent<HTMLFormElement>): void => {
          e.preventDefault();
          void submitRageshake({
            sendLogs: true,
            rageshakeRequestId,
            roomId,
          });
        }}
      >
        <Form.Submit disabled={sending}>
          {sending ? t("rageshake_sending_logs") : t("rageshake_send_logs")}
        </Form.Submit>
        {error && (
          <Form.Field name="error">
            <Form.ErrorMessage>
              {error instanceof TranslatedError
                ? error.translatedMessage
                : error.message}
            </Form.ErrorMessage>
          </Form.Field>
        )}
      </Form.Root>
    </Modal>
  );
};
