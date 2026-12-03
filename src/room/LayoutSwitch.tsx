/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { type ReactNode, useState, type FC } from "react";

import {
  type LayoutMode,
  type LayoutSwitchViewModel,
} from "../state/LayoutSwitchViewModel";
import { useBehavior } from "../useBehavior";
import { useTranslation } from "react-i18next";
import { Menu, RadioMenuItem } from "@vector-im/compound-web";
import { LayoutSwitchButton } from "../button";

interface LayoutSwitchProps {
  vm: LayoutSwitchViewModel;
  className?: string;
  size?: "md" | "lg";
}

export const LayoutSwitch: FC<LayoutSwitchProps> = ({ vm, ...props }) => {
  const { t } = useTranslation();
  const layout = useBehavior(vm.layout$);
  const [open, setOpen] = useState(false);

  const menuItem = (label: string, value: LayoutMode): ReactNode => (
    <RadioMenuItem
      label={label}
      checked={layout === value}
      onSelect={() => vm.setLayout(value)}
    />
  );

  return (
    <Menu
      title={t("action.adjust_view")}
      open={open}
      onOpenChange={setOpen}
      trigger={<LayoutSwitchButton layout={layout} {...props} />}
    >
      {menuItem(t("layout_grid_label"), "grid")}
      {menuItem(t("layout_spotlight_label"), "spotlight")}
    </Menu>
  );
};
