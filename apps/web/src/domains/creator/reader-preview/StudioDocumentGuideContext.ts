import { createContext, useCallback, useContext, useMemo, useState } from "react";

interface DocumentGuideControl {
  readonly projectId: string | null;
  readonly select: (projectId: string | null) => void;
}

export const StudioDocumentGuideContext = createContext<DocumentGuideControl | null>(null);

export function useStudioDocumentGuideControl(scope: string): DocumentGuideControl {
  const [selection, setSelection] = useState<{ scope: string; id: string | null } | null>(null);
  const projectId = selection?.scope === scope ? selection.id : null;
  const select = useCallback((id: string | null) => setSelection({ scope, id }), [scope]);
  return useMemo(() => ({ projectId, select }), [projectId, select]);
}

export function useStudioDocumentGuide() {
  return useContext(StudioDocumentGuideContext);
}
