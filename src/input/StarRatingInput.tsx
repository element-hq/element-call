/*
Copyright 2023, 2024 New Vector Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import classNames from "classnames";
import { useState, type JSX } from "react";
import { useTranslation } from "react-i18next";

import StarIcon from "../icons/Star.svg?react";
import StarSolidIcon from "../icons/StarSolid.svg?react";
import styles from "./StarRatingInput.module.css";

const starCount = 5;
export type StarRating = 1 | 2 | 3 | 4 | 5;

interface Props {
  /**
   * The selected star rating (1–5, or undefined if not yet selected).
   */
  value: StarRating | undefined;
  onChange: (value: StarRating) => void;
  required?: boolean;
  className?: string;
}

export function StarRatingInput({
  value,
  onChange,
  required,
  className,
}: Props): JSX.Element {
  const [hover, setHover] = useState(0);
  const { t } = useTranslation();
  return (
    <div className={classNames(className, styles.starRating)}>
      {[...Array(starCount)].map((_star, index) => {
        index += 1;
        const filled = index <= (hover || value || 0);
        return (
          <div
            className={styles.inputContainer}
            onMouseEnter={(): void => setHover(index)}
            onMouseLeave={(): void => setHover(0)}
            key={index}
          >
            <input
              className={styles.hideElement}
              type="radio"
              id={"starInput" + String(index)}
              value={String(index) + "Star"}
              checked={value === index}
              name="star rating"
              onChange={(): void => onChange(index as StarRating)}
              required={required}
            />
            <label
              className={styles.hideElement}
              id={"starInvisibleLabel" + String(index)}
              htmlFor={"starInput" + String(index)}
            >
              {t("star_rating_input_label", {
                count: index,
              })}
            </label>
            <label
              className={styles.star}
              id={"starIcon" + String(index)}
              htmlFor={"starInput" + String(index)}
            >
              {filled ? (
                <StarSolidIcon
                  // The gradient fill is designed to use light theme colors
                  className={classNames(styles.star, "cpd-theme-light")}
                  aria-hidden
                />
              ) : (
                <StarIcon className={styles.star} aria-hidden />
              )}
            </label>
          </div>
        );
      })}
    </div>
  );
}
