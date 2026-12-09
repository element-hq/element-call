/*
Copyright 2021-2024 New Vector Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { useTranslation } from "react-i18next";
import { type FC } from "react";

import { useClientSessionState, useLoggedInSpaClient } from "../ClientContext";
import { ErrorPage, LoadingPage } from "../FullScreenView";
import { UnauthenticatedView } from "./UnauthenticatedView";
import { RegisteredView } from "./RegisteredView";
import { type ClientManager } from "../state/ClientSession";
import { usePageTitle } from "../usePageTitle";

interface Props {
  clientManager: ClientManager;
}

export const HomePage: FC<Props> = ({ clientManager }) => {
  const { t } = useTranslation();
  usePageTitle(t("common.home"));

  const session = useClientSessionState();
  const client = useLoggedInSpaClient(clientManager);

  switch (session.state) {
    case "loading":
      return <LoadingPage />;
    case "error":
      return <ErrorPage error={session.error} />;
    case "signedIn":
      return client ? (
        <RegisteredView client={client} clientManager={clientManager} />
      ) : (
        <LoadingPage />
      );
    case "signedOut":
      return <UnauthenticatedView clientManager={clientManager} />;
  }
};
