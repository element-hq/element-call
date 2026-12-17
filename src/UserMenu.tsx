/*
Copyright 2022-2024 New Vector Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { Menu, MenuItem } from "@vector-im/compound-web";
import { type FC, useState } from "react";
import { useTranslation } from "react-i18next";

import { Avatar, Size } from "./Avatar";
import LoginIcon from "./icons/Login.svg?react";
import LogoutIcon from "./icons/Logout.svg?react";
import SettingsIcon from "./icons/Settings.svg?react";
import UserIcon from "./icons/User.svg?react";
import styles from "./UserMenu.module.css";

interface Props {
  isPasswordlessUser: boolean;
  userId: string;
  displayName: string;
  avatarUrl?: string;
  onAction: (value: string) => void;
}

export const UserMenu: FC<Props> = ({
  isPasswordlessUser,
  userId,
  displayName,
  avatarUrl,
  onAction,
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
            <UserIcon />
          )}
        </button>
      }
    >
      <MenuItem
        Icon={UserIcon}
        label={displayName}
        data-testid="usermenu_user"
        onSelect={() => onAction("user")}
      />
      <MenuItem
        Icon={SettingsIcon}
        label={t("common.settings")}
        onSelect={() => onAction("settings")}
      />
      {isPasswordlessUser ? (
        <MenuItem
          Icon={LoginIcon}
          label={t("action.sign_in")}
          data-testid="usermenu_login"
          onSelect={() => onAction("login")}
        />
      ) : (
        <MenuItem
          Icon={LogoutIcon}
          label={t("action.sign_out")}
          data-testid="usermenu_logout"
          onSelect={() => onAction("logout")}
        />
      )}
    </Menu>
  );
};
