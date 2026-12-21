/*
Copyright 2026 Element Creations Ltd.
Copyright 2022-2024 New Vector Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import {
  UserProfileIcon,
  UserProfileSolidIcon,
  MicOnIcon,
  VideoCallIcon,
  PreferencesIcon,
  CodeIcon,
  ChatProblemIcon,
} from "@vector-im/compound-design-tokens/assets/web/icons";
import { Menu, MenuItem } from "@vector-im/compound-web";
import { type FC, useState } from "react";
import { useTranslation } from "react-i18next";

import { Avatar, Size } from "./Avatar";
import LoginIcon from "./icons/Login.svg?react";
import LogoutIcon from "./icons/Logout.svg?react";
import styles from "./UserMenu.module.css";

interface Props {
  isPasswordlessUser: boolean;
  userId: string;
  displayName: string;
  avatarUrl?: string;
  showRageshakeModal: () => void;
  showAudioControlsModal: () => void;
  showVideoControlsModal: () => void;
  showProfileModal: (() => void) | null;
  showPreferencesModal: () => void;
  showDeveloperToolsModal: (() => void) | null;
  logout: () => void;
  login: () => void;
}

export const UserMenu: FC<Props> = ({
  isPasswordlessUser,
  userId,
  displayName,
  avatarUrl,
  showRageshakeModal,
  showAudioControlsModal,
  showVideoControlsModal,
  showProfileModal,
  showPreferencesModal,
  showDeveloperToolsModal,
  logout,
  login,
}) => {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);

  return (
    <Menu
      title={t("a11y.user_menu")}
      showTitle={false}
      align="end"
      open={open}
      onOpenChange={setOpen}
      trigger={
        <button
          aria-label={t("common.profile")}
          className={styles.userButton}
          data-testid="usermenu_open"
        >
          {!isPasswordlessUser || avatarUrl ? (
            <Avatar
              id={userId}
              name={displayName}
              size={Size.SM}
              src={avatarUrl}
            />
          ) : (
            <UserProfileSolidIcon width={32} height={32} aria-hidden />
          )}
        </button>
      }
    >
      {showProfileModal && (
        <MenuItem
          Icon={UserProfileIcon}
          label={displayName}
          onSelect={showProfileModal}
        />
      )}
      <MenuItem
        Icon={ChatProblemIcon}
        label={t("rageshake.title")}
        onSelect={showRageshakeModal}
      />
      <MenuItem
        Icon={MicOnIcon}
        label={t("common.audio_controls")}
        onSelect={showAudioControlsModal}
      />
      <MenuItem
        Icon={VideoCallIcon}
        label={t("common.video_controls")}
        onSelect={showVideoControlsModal}
      />
      <MenuItem
        Icon={PreferencesIcon}
        label={t("common.preferences")}
        onSelect={showPreferencesModal}
      />
      {showDeveloperToolsModal && (
        <MenuItem
          Icon={CodeIcon}
          label={t("developer_mode.title")}
          onSelect={showDeveloperToolsModal}
        />
      )}
      {isPasswordlessUser ? (
        <MenuItem
          Icon={LoginIcon}
          label={t("action.sign_in")}
          onSelect={login}
        />
      ) : (
        <MenuItem
          Icon={LogoutIcon}
          label={t("action.sign_out")}
          kind="critical"
          onSelect={logout}
        />
      )}
    </Menu>
  );
};
