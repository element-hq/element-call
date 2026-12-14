/*
Copyright 2024 New Vector Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { InlineSpinner } from "@vector-im/compound-web";
import { type FC } from "react";
import { useTranslation } from "react-i18next";

import { Avatar, type Props as AvatarProps } from "../Avatar";
import styles from "./TileAvatar.module.css";

interface Props extends AvatarProps {
  size: number;
  loading?: boolean;
}

export const TileAvatar: FC<Props> = ({ size, loading, ...props }) => {
  const { t } = useTranslation();
  return (
    <div>
      {loading && (
        <div className={styles.loading}>
          <InlineSpinner size={size / 3} aria-label={t("common.loading")} />
        </div>
      )}
      <Avatar size={size} {...props} />
    </div>
  );
};
