import React from "react";
import { useFlag } from "../../hooks/useFlag";
import ExplainPage from "./ExplainPage";
import UnderstandPage from "./UnderstandPage";

/**
 * /explain. With the flag document_check (Deaf-first WP14) it is "Understand a document";
 * without it the page is the one from before, unchanged.
 */
export default function ExplainEntry() {
  return useFlag("document_check") ? <UnderstandPage /> : <ExplainPage />;
}
