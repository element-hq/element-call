/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import {
  type ReactNode,
  useState,
  type FC,
  type ComponentType,
  type SVGAttributes,
} from "react";
import { useTranslation } from "react-i18next";
import { Menu, OptionMenuItem } from "@vector-im/compound-web";
import {
  GridIcon,
  SpotlightViewIcon,
} from "@vector-im/compound-design-tokens/assets/web/icons";

import {
  type LayoutMode,
  type LayoutSwitchViewModel,
} from "../state/LayoutSwitchViewModel";
import { useBehavior } from "../useBehavior";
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

  const menuItem = (
    value: LayoutMode,
    label: string,
    Icon: ComponentType<SVGAttributes<SVGElement>>,
  ): ReactNode => (
    <OptionMenuItem
      label={label}
      Icon={Icon}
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
      {menuItem("grid", t("layout_grid_label"), GridIcon)}
      {menuItem("spotlight", t("layout_spotlight_label"), SpotlightViewIcon)}
    </Menu>
  );
};
