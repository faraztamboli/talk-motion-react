import { useCallback, useEffect, useState } from "react";
import { listPhrases } from "./api";

/** Set names as the board shows them; unknown sets show their own name. */
export const SET_LABELS = {
  mine: "My phrases",
  general: "Everyday",
  doctor: "Doctor",
  pharmacy: "Pharmacy",
  bank: "Bank",
  phone: "Phone call",
  work: "Work",
};

/** Groups phrases by set in the order the server sent them (own sets first). */
export function groupPhrases(items = []) {
  const groups = [];
  const byKey = new Map();
  items.forEach((p) => {
    if (!byKey.has(p.phrase_set)) {
      const group = { key: p.phrase_set, label: SET_LABELS[p.phrase_set] || p.phrase_set, items: [] };
      byKey.set(p.phrase_set, group);
      groups.push(group);
    }
    byKey.get(p.phrase_set).items.push(p);
  });
  return groups;
}

/**
 * The phrases this person can speak with one tap. Guests get the built-in ones.
 * `enabled` false skips the request (e.g. until the board is first opened).
 */
export default function useQuickPhrases({ signedIn, enabled = true }) {
  const [items, setItems] = useState(null);
  const [error, setError] = useState(null);

  const reload = useCallback(() => {
    setError(null);
    return listPhrases({ signedIn })
      .then((res) => setItems(res.items || []))
      .catch((err) => {
        setItems((current) => current || []);
        setError(err.message);
      });
  }, [signedIn]);

  useEffect(() => {
    if (enabled && items === null) reload();
  }, [enabled, items, reload]);

  return { items: items || [], loading: enabled && items === null, error, reload, setItems };
}
