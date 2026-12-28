/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import {
  CloseIcon,
  InfoSolidIcon,
  WarningIcon,
} from "@vector-im/compound-design-tokens/assets/web/icons";
import { Toast, VisualList, VisualListItem } from "@vector-im/compound-web";
import { type TFunction } from "i18next";
import { type FC, useState } from "react";
import { useTranslation } from "react-i18next";

import { Popover } from "./Popover";
import styles from "./ServiceInterruptions.module.css";
import {
  type Service,
  type ServiceInterruptionsViewModel,
} from "./state/ServiceInterruptionsViewModel";
import { useBehavior } from "./useBehavior";

export interface ServiceInterruptionsProps {
  vm: ServiceInterruptionsViewModel;
}

export const ServiceInterruptions: FC<ServiceInterruptionsProps> = ({ vm }) => {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const unavailable = useBehavior(vm.unavailable$);

  return (
    <Popover
      open={open}
      onOpenChange={setOpen}
      title={t("service_interruptions.title")}
      trigger={
        <Toast
          Icon={InfoSolidIcon}
          aria-haspopup="dialog"
          tooltip={t("common.more_info")}
        >
          {t("service_interruptions.title")}
        </Toast>
      }
    >
      <p>{t("service_interruptions.description")}</p>
      <VisualList className={styles.services}>
        {unavailable.map((service) => {
          let destructive = true;
          let Icon = CloseIcon;
          if ("severity" in service && service.severity === "warn") {
            // Use a warning icon for lower-severity interruptions. Technically
            // this distinction won't be visible in the accessibility tree, but
            // oh well.
            destructive = false;
            Icon = WarningIcon;
          }
          return (
            <VisualListItem
              key={service.name}
              className={styles.service}
              destructive={destructive}
              Icon={Icon}
            >
              {serviceLabel(t, service)}
            </VisualListItem>
          );
        })}
      </VisualList>
    </Popover>
  );
};

function serviceLabel(t: TFunction, service: Service): string {
  switch (service.name) {
    case "encryption-keys":
      return t("service_interruptions.encryption_keys");
    case "reactions":
      return t("service_interruptions.reactions");
    case "screen-sharing":
      return t("service_interruptions.screen_sharing");
    case "local-media":
      return t("service_interruptions.local_media");
    case "remote-media":
      return t("service_interruptions.remote_media", { count: service.count });
  }
}
