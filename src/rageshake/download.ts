/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { type ClientRageshakeParts, collectRageshake } from "./collect";

/**
 * Triggers a download of a tarball containing rageshake metadata and logs.
 */
export async function downloadRageshake(
  client: ClientRageshakeParts,
): Promise<void> {
  const { metadata, logs } = await collectRageshake(client, {
    sendLogs: true,
  });

  const Tar = (await import("tar-js")).default;
  const encoder = new TextEncoder();
  const tape = new Tar();
  tape.append(
    "metadata.txt",
    encoder.encode(
      Object.entries(metadata)
        .map(([key, value]) => `${key} = ${value}\n`)
        .join(""),
    ),
  );
  logs.forEach((log, i) =>
    tape.append(`log-${i}.log`, encoder.encode(log.lines)),
  );

  const blob = new Blob([tape.out as Uint8Array<ArrayBuffer>], {
    type: "application/x-tar",
  });
  const url = URL.createObjectURL(blob);

  // To perform the download, use a temporary anchor tag. This is preferable to
  // window.open since it lets us specify a file name.
  const dl = document.createElement("a");
  dl.href = url;
  dl.download = "rageshake.tar";
  document.body.appendChild(dl);
  dl.click();
  document.body.removeChild(dl);
  URL.revokeObjectURL(url);
}
