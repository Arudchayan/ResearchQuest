import { useState, type ReactNode } from "react";

import type { EvidenceRequest } from "./evidenceEntry";
import { EvidenceForm } from "./EvidenceForm";

/**
 * Opens the evidence form over the page. Call `ask` with what is known already:
 * the open paper or note, the open idea, a selected passage. Render `form` anywhere.
 */
export function useEvidenceForm(): { ask: (request: EvidenceRequest) => void; form: ReactNode } {
  const [request, setRequest] = useState<EvidenceRequest | null>(null);
  return { ask: setRequest, form: request && <EvidenceForm request={request} onClose={() => setRequest(null)} /> };
}
