import { useCallback } from "react";
import { useTranslation } from "react-i18next";

export const HERE = "/community/posts";

export const day = (iso) => new Date(iso).toLocaleDateString(undefined, { year: "numeric", month: "long", day: "numeric" });
export const moment = (iso) => new Date(iso).toLocaleString(undefined, { year: "numeric", month: "long", day: "numeric", hour: "numeric", minute: "2-digit" });

/** What went wrong, in words. The server's own sentence is used when it gave one. */
export function useReason() {
  const { t } = useTranslation();
  return useCallback(
    (err) => {
      if (!err?.status) return t("community.noAnswer", "TalkMotion did not answer. Check your connection and try again.");
      if (err.status === 404) return t("community.gone", "This is no longer there.");
      if (err.status === 422 && !/^[A-Z]/.test(err.message || "")) return t("community.notRight", "Something in this form is not right.");
      return err.message;
    },
    [t]
  );
}

/** What a person can report, in the order they are offered. */
export const REASONS = [
  ["respect", "Insults, threats or bullying"],
  ["hate", "Hate against people for who they are"],
  ["sexual", "Sexual content"],
  ["child_safety", "A child may be at risk"],
  ["violence", "Violence"],
  ["self_harm", "Someone may hurt themselves"],
  ["private_info", "Someone's private details, or a video of someone who did not agree"],
  ["spam", "Advertising, a scam, or asking for money"],
  ["other", "Something else"],
];

/** Someone may be in danger now, and a moderator may only look tomorrow. */
export const DANGER = ["child_safety", "violence", "self_harm"];
