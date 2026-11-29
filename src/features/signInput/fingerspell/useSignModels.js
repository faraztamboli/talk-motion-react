import { useEffect, useState } from "react";
import { apiFetch } from "../../../api/http";

/**
 * Shared sign models this user's browser should load (GET /api/v1/sign/models). The API only
 * lists a model when its flag is on for the user, so an empty list means "not available".
 */
export default function useSignModels(enabled, fetchModels = () => apiFetch("/sign/models")) {
  const [models, setModels] = useState([]);
  useEffect(() => {
    if (!enabled) {
      setModels([]);
      return undefined;
    }
    let cancelled = false;
    Promise.resolve()
      .then(fetchModels)
      .then(
        (r) => !cancelled && setModels(Array.isArray(r?.models) ? r.models : []),
        () => !cancelled && setModels([])
      );
    return () => {
      cancelled = true;
    };
  }, [enabled]); // fetchModels is a test seam and is not expected to change
  return models;
}

export const fingerspellingModel = (models) => models.find((m) => m.kind === "fingerspelling") || null;
