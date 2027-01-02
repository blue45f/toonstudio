import { Suspense, useState } from "react";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { lazyRetry } from "@/shared/lib/lazy-retry";
import type { PlotrDocumentState } from "./story-beat-types";

const ColorWorkbench = lazyRetry(() => import("./StoryColorWorkbench"), "StoryColorWorkbench");

/** 채색 작업실은 실제 컷 편집 화면에서 사용자가 열 때만 불러온다. */
export function StoryColorControls({ document, disabled = false }: { readonly document: PlotrDocumentState; readonly disabled?: boolean }) {
  const bt = useBilingual("studio.story.coloring");
  const [opened, setOpened] = useState(false);
  return <section aria-label={bt("원본 선화 채색", "Color original line art")} className="grid min-w-0 gap-3 rounded-xl border border-line bg-panel p-3 text-fg [word-break:keep-all]">
    <p className="text-sm leading-relaxed text-fg-2">{bt("선화와 A–F 참조를 가져와 여러 원고를 채색하고 PNG·레이어 PSD로 저장해요. 기기에 보관한 결과는 작업실을 다시 열어 이어갈 수 있어요.", "Import line art and A–F references, color multiple originals, and save PNGs or layered PSDs. Reopen the workbench to continue with results saved on this device.")}</p>
    <button type="button" aria-expanded={opened} disabled={disabled} onClick={() => setOpened(value => !value)} className="min-h-11 min-w-11 rounded-lg border border-line bg-panel px-3 py-2 text-sm font-semibold hover:bg-raised focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-50">
      {opened ? bt("채색 작업실 닫기", "Close coloring workbench") : bt("채색 작업실 열기 · PNG/PSD", "Open coloring workbench · PNG/PSD")}
    </button>
    {opened && <Suspense fallback={<p role="status" className="text-sm text-fg-2">{bt("채색 작업실을 여는 중…", "Opening the coloring workbench…")}</p>}><ColorWorkbench document={document} disabled={disabled} /></Suspense>}
  </section>;
}
