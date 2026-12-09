import { lazy, Suspense, useState } from "react";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import type { PlotrDocumentState } from "./plotr-types";

const Editor = lazy(() => import("../../animation/StudioAudioLipSyncPanel").then((module) => ({ default: module.StudioAudioLipSyncPanel })));
export function StoryLipSyncControls({ document, readOnly = false }: { readonly document: PlotrDocumentState; readonly readOnly?: boolean }) {
  const bt = useBilingual("studio.story.lipSync");
  const [open, setOpen] = useState(false); const [selectedCut, setSelectedCut] = useState<string | null>(null);
  const cuts = document.cuts.filter((cut) => cut.generatedImage); const cut = selectedCut === null ? cuts[0] : cuts.find((entry) => entry.id === selectedCut);
  return <section aria-label={bt("컷을 2D 립싱크로", "Animate a panel with 2D lip sync")} className="grid min-w-0 gap-2 rounded-xl border border-line bg-panel p-3 text-sm text-fg [word-break:keep-all]">
    <p className="leading-relaxed text-fg-2">{bt("실제 컷 이미지에 PNG 입모양을 배치하고 음성 파일과 함께 움직이는 영상으로 만들어요.", "Place PNG mouth shapes over an actual panel image and animate them with an audio file.")}</p>
    <label className="grid gap-1">{bt("립싱크 기준 컷", "Base panel for lip sync")}<select aria-label={bt("립싱크 기준 컷", "Base panel for lip sync")} disabled={readOnly} value={cut?.id ?? ""} onChange={(event) => setSelectedCut(event.target.value)} className="min-h-11 min-w-0 rounded-lg border border-line bg-panel px-2 text-fg"><option value="">{bt("기준 이미지 직접 첨부", "Upload a base image")}</option>{cuts.map((item) => <option key={item.id} value={item.id}>{item.orderIndex + 1}. {item.sceneTitle}</option>)}</select></label>
    <button type="button" disabled={readOnly} onClick={() => setOpen((current) => !current)} className="min-h-11 min-w-11 rounded-lg border border-line bg-panel px-3 font-semibold">{open ? bt("립싱크 편집 닫기", "Close lip sync editor") : bt("2D 립싱크 편집 열기", "Open 2D lip sync editor")}</button>
    {open && <Suspense fallback={<p role="status">{bt("립싱크 편집기를 여는 중…", "Opening lip sync editor…")}</p>}><Editor key={`${document.projectId}:${cut?.id ?? "upload"}`} projectId={document.projectId} initialImage={cut?.generatedImage ?? null} readOnly={readOnly} /></Suspense>}
  </section>;
}
