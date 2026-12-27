import { useCallback } from "react";
import { useTranslation } from "react-i18next";

export const HERE = "/learn/dictionary";

export const day = (iso) => new Date(iso).toLocaleDateString(undefined, { year: "numeric", month: "long", day: "numeric" });

/** What went wrong, in words. The server's own sentence is used when it gave one. */
export function useReason() {
  const { t } = useTranslation();
  return useCallback(
    (err) => {
      if (!err?.status) return t("signs.noAnswer", "TalkMotion did not answer. Check your connection and try again.");
      if (err.status === 404) return t("signs.gone", "This is no longer there.");
      return err.message;
    },
    [t]
  );
}

export const REASONS = [
  ["wrong_sign", "This is not the sign for this word"],
  ["wrong_meaning", "It is the sign for another meaning"],
  ["wrong_variant", "The region or the kind of sign is wrong"],
  ["hard_to_see", "The sign is hard to see"],
  ["not_allowed", "This video should not be here"],
  ["other", "Something else"],
];
