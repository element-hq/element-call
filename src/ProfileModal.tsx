/*
Copyright 2026 Element Creations Ltd.
Copyright 2022-2024 New Vector Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { Form } from "@vector-im/compound-web";
import { logger } from "matrix-js-sdk/lib/logger";
import { type FC, useCallback, useRef, useId, useEffect } from "react";
import { useTranslation } from "react-i18next";

import { AvatarInputField } from "./input/AvatarInputField";
import { ErrorMessage } from "./input/ErrorMessage";
import { Modal } from "./Modal";
import { useProfile } from "./profile/useProfile";
import styles from "./ProfileModal.module.css";
import { type ProfileModalViewModel } from "./state/ProfileModalViewModel";
import { useBehavior } from "./useBehavior";

export interface ProfileModalProps {
  vm: ProfileModalViewModel;
}

export const ProfileModal: FC<ProfileModalProps> = ({ vm }) => {
  const { t } = useTranslation();
  const open = useBehavior(vm.open$);

  return (
    <Modal
      open={open}
      onDismiss={vm.dismiss}
      title={t("common.your_profile")}
      className={styles.modal}
    >
      <ProfileForm vm={vm} />
    </Modal>
  );
};

const ProfileForm: FC<ProfileModalProps> = ({ vm }) => {
  const { t } = useTranslation();
  const avatarFieldId = useId();
  const { error, displayName, avatarUrl, saveProfile } = useProfile(vm.client);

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
    const form = formRef.current;
    // Auto-save on close
    return () => {
      if (form && formChanged.current) {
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
        {displayName && (
          <AvatarInputField
            id={avatarFieldId}
            label={t("common.avatar")}
            avatarUrl={avatarUrl}
            userId={vm.userId}
            displayName={displayName}
            onRemoveAvatar={onRemoveAvatar}
          />
        )}
      </Form.Field>
      <Form.Field name="userId">
        <Form.Label>{t("common.username")}</Form.Label>
        <Form.TextControl readOnly value={vm.userId} />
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
          <ErrorMessage error={error} />
        </Form.Field>
      )}
    </Form.Root>
  );
};
