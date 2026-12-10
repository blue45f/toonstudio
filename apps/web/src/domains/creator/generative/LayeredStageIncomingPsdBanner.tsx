import { useEffect, useRef, useState } from "react";
import { LAYERED_PSD_LIMITS } from "@toonstudio/studio-format-gateway/layered-psd-roundtrip";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import type { WorkbenchDocumentState } from "./layered-stage-canvas-engine";
import { addLayeredPsdGroup, assertLayeredPsdImportBudget } from "./layered-stage-import-group";

export interface IncomingLayeredPsd {
  readonly id: string;
  readonly file: File;
}
interface Props {
  readonly incoming?: IncomingLayeredPsd;
  readonly document: WorkbenchDocumentState;
  readonly documentIdentity: string;
  readonly revision: number;
  readonly retainedBytes?: number;
  readonly disabled: boolean;
  readonly onImportDocument: (document: WorkbenchDocumentState, revision: number, identity: string, assertCurrent?: () => void) => Promise<void>;
  readonly onDismiss?: (id: string) => void;
}
const BUTTON = "min-h-11 min-w-11 rounded-xl border border-line bg-panel px-3 text-sm font-semibold text-fg focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-45";

export function LayeredStageIncomingPsdBanner(props: Props) {
  const bt = useBilingual("LayeredStageIncomingPsdBanner");
  const latest = useRef(props); latest.current = props;
  const pending = useRef<AbortController | null>(null);
  const mounted = useRef(true);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ readonly id: string; readonly error: string } | null>(null);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; pending.current?.abort(); }; }, []);
  useEffect(() => { pending.current?.abort(); setBusy(false); }, [props.incoming?.id]);
  if (!props.incoming) return null;
  const incoming = props.incoming;
  const apply = async () => {
    if (props.disabled || pending.current && !pending.current.signal.aborted) return;
    const controller = new AbortController(); pending.current = controller;
    const issued = props;
    const assertCurrent = () => {
      controller.signal.throwIfAborted();
      if (!mounted.current || latest.current.incoming?.id !== incoming.id
        || latest.current.documentIdentity !== issued.documentIdentity || latest.current.revision !== issued.revision) {
        throw new Error(bt("원고나 프로젝트가 바뀌어 레이어 추가를 멈췄어요. 기존 원고는 유지돼요.", "Layer import stopped because the artwork or project changed. Existing artwork is preserved."));
      }
    };
    setBusy(true); setFeedback(null);
    try {
      assertCurrent();
      if (!/\.(psd|psb)$/iu.test(incoming.file.name) || incoming.file.size === 0 || incoming.file.size > LAYERED_PSD_LIMITS.maxBytes) {
        throw new Error(bt("지원하는 크기의 PSD·PSB 원고를 전달해 주세요.", "Provide a PSD or PSB within the supported size limit."));
      }
      assertLayeredPsdImportBudget(issued.document, incoming.file.size, issued.retainedBytes);
      const bytes = new Uint8Array(await incoming.file.arrayBuffer());
      assertCurrent();
      const next = addLayeredPsdGroup(issued.document, bytes, incoming.file.name, issued.retainedBytes);
      assertCurrent();
      await issued.onImportDocument(next, issued.revision, issued.documentIdentity, assertCurrent);
      if (mounted.current && !controller.signal.aborted && latest.current.incoming?.id === incoming.id) latest.current.onDismiss?.(incoming.id);
    } catch (cause) {
      if (mounted.current && !controller.signal.aborted && latest.current.incoming?.id === incoming.id) {
        setFeedback({ id: incoming.id, error: cause instanceof Error ? cause.message : bt("레이어를 추가하지 못했어요.", "Could not add the layers.") });
      }
    } finally {
      if (pending.current === controller) {
        pending.current = null;
        if (mounted.current) setBusy(false);
      }
    }
  };
  return <section aria-label={bt("분리한 레이어 가져오기", "Import separated layers")} className="mt-3 rounded-2xl border border-accent/40 bg-panel p-4 [word-break:keep-all]">
    <p className="break-words text-sm font-semibold text-fg">{incoming.file.name}</p>
    <p className="mt-1 text-xs leading-5 text-fg-2">{bt("기존 원고 위에 새 그룹으로 추가해요. 원본 레이어와 크기를 유지하며, 필요하면 캔버스를 넓혀요.", "Add a new group above the existing artwork. Original layers and dimensions are preserved; the canvas expands when needed.")}</p>
    <div className="mt-3 flex flex-wrap gap-2">
      <button type="button" className={BUTTON} disabled={props.disabled || busy} onClick={() => void apply()}>{busy ? bt("레이어 보관 중…", "Saving layers…") : bt("원고에 레이어 추가", "Add layers to artwork")}</button>
      <button type="button" className={BUTTON} onClick={() => { pending.current?.abort(); props.onDismiss?.(incoming.id); }}>{bt("닫기", "Dismiss")}</button>
    </div>
    {busy ? <p role="status" className="mt-2 text-xs text-fg-2">{bt("레이어와 저장 상태를 확인하고 있어요.", "Checking the layers and saved state.")}</p> : null}
    {feedback?.id === incoming.id ? <p role="alert" className="mt-2 text-sm text-bad">{feedback.error}</p> : null}
  </section>;
}
