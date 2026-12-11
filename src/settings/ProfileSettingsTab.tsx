/*
Copyright 2022-2024 New Vector Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { type FC, useCallback, useEffect, useMemo, useRef } from "react";
import { useTranslation } from "react-i18next";
import { logger } from "matrix-js-sdk/lib/logger";
import { Form } from "@vector-im/compound-web";

import { type ProfileClientParts, useProfile } from "../profile/useProfile";
import { AvatarInputField } from "../input/AvatarInputField";
import styles from "./ProfileSettingsTab.module.css";
import { TranslatedError } from "../TranslatedError";

interface Props {
  client: ProfileClientParts;
}
export const ProfileSettingsTab: FC<Props> = ({ client }) => {
  const { t } = useTranslation();
  const { error, displayName, avatarUrl, saveProfile } = useProfile(client);
  const userId = useMemo(() => client.getUserId(), [client]);

  const formRef = useRef<HTMLFormElement | null>(null);

  const formChanged = useRef(false);
  const onFormChange = useCallback(() => {
    formChanged.current = true;
  }, []);

  const removeAvatar = useRef(false);
  const onRemoveAvatar = useCallback(() => {
    removeAvatar.current = true;
    formChanged.current = true;
  }, []);

  useEffect(() => {
    const form = formRef.current!;
    // Auto-save when the user dismisses this component
    return (): void => {
      if (formChanged.current) {
        const data = new FormData(form);
        const displayNameDataEntry = data.get("displayName");
        const avatar = data.get("avatar");

        const avatarSize =
          typeof avatar == "string" ? avatar.length : (avatar?.size ?? 0);
        const displayName =
          typeof displayNameDataEntry == "string"
            ? displayNameDataEntry
            : (displayNameDataEntry?.name ?? null);

        if (!displayName) {
          return;
        }

        saveProfile({
          displayName,
          // eslint-disable-next-line @typescript-eslint/ban-ts-comment
          // @ts-ignore
          avatar: avatar && avatarSize > 0 ? avatar : undefined,
          removeAvatar: removeAvatar.current && (!avatar || avatarSize === 0),
        }).catch((e) => {
          logger.error("Failed to save profile", e);
        });
      }
    };
  }, [saveProfile]);

  return (
    <Form.Root onChange={onFormChange} ref={formRef} className={styles.content}>
      <Form.Field name="avatar" className={styles.avatarField}>
        {userId && displayName && (
          <AvatarInputField
            label={t("common.avatar")}
            avatarUrl={avatarUrl}
            userId={userId}
            displayName={displayName}
            onRemoveAvatar={onRemoveAvatar}
          />
        )}
      </Form.Field>
      <Form.Field name="userId">
        <Form.Label>{t("common.username")}</Form.Label>
        <Form.TextControl readOnly value={client.getUserId()!} />
      </Form.Field>
      <Form.Field name="displayName">
        <Form.Label>{t("common.display_name")}</Form.Label>
        <Form.TextControl
          required
          autoComplete="off"
          defaultValue={displayName}
          data-testid="profile_displayname"
        />
      </Form.Field>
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
  );
};
