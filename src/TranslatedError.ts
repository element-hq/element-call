/*
Copyright 2022-2024 New Vector Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import type { DefaultNamespace, ParseKeys, TFunction, TOptions } from "i18next";

/**
 * An error with messages in both English and the user's preferred language.
 * Use this for errors that need to be displayed inline within another
 * component. For errors that could be given their own screen, prefer
 * {@link RichError}.
 */
// Abstract to force consumers to use the function below rather than calling the
// constructor directly
export abstract class TranslatedError extends Error {
  public constructor(
    message: string,
    /**
     * The error message in the user's preferred language.
     */
    public readonly translatedMessage: string,
  ) {
    super(message);
  }
}

class TranslatedErrorImpl extends TranslatedError {}

// i18next-parser can't detect calls to a constructor, so we expose a bare
// function instead
/**
 * Construct a new {@link TranslatedError}.
 */
export const translatedError = (
  messageKey: ParseKeys<DefaultNamespace, TOptions>,
  t: TFunction<"app", undefined>,
): TranslatedError =>
  new TranslatedErrorImpl(t(messageKey, { lng: "en" }), t(messageKey));

/**
 * Construct a new {@link TranslatedError} by directly specifying the message
 * rather than a translation key. Should only be used in tests.
 */
export const mockTranslatedError = (
  message: string,
  translatedMessage: string,
): TranslatedError => new TranslatedErrorImpl(message, translatedMessage);
