import { Suspense, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { getAuthSessionRevision, getAuthUserId, listeners } from "@/domains/auth/public/session/auth-session-state";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { lazyRetry } from "@/shared/lib/lazy-retry";
import type { PlotrDocumentState } from "./story-beat-types";
import type { IncomingGeneratedVideo } from "../../generative/GeneratedClipEditor";
import { storyLipSyncSource } from "./story-lip-sync-source";

const Editor = lazyRetry(() => import("../../animation/StudioAudioLipSyncPanel").then((module) => ({ default: module.StudioAudioLipSyncPanel })), "StudioAudioLipSyncPanel");
const VideoEditor = lazyRetry(() => import("../../generative/GeneratedClipEditor").then((module) => ({ default: module.GeneratedClipEditor })), "GeneratedClipEditor");
const identitySnapshot = () => JSON.stringify([getAuthUserId() ?? "local", getAuthSessionRevision()]), subscribeIdentity = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
export function StoryLipSyncControls({ document, readOnly = false }: { readonly document: PlotrDocumentState; readonly readOnly?: boolean }) {
  const bt = useBilingual("studio.story.lipSync");
  const [open, setOpen] = useState(false); const [selectedCut, setSelectedCut] = useState<string | null>(null);
  const identity = useSyncExternalStore(subscribeIdentity, identitySnapshot, () => "");
  const ownerId = getAuthUserId() ?? "local";
  const scope = useMemo(() => ({ ownerId, projectId: document.projectId }), [ownerId, document.projectId]);
  const latest = useRef({ scope, identity, readOnly }); latest.current = { scope, identity, readOnly };
  const [incoming, setIncoming] = useState<{ scope: typeof scope; identity: string; value: IncomingGeneratedVideo } | null>(null);
  const activeIncoming = incoming?.scope === scope && incoming.identity === identity ? incoming.value : undefined;
  const cuts = document.cuts.filter((cut) => cut.generatedImage); const cut = selectedCut === null ? cuts[0] : cuts.find((entry) => entry.id === selectedCut);
  const initialImage = storyLipSyncSource(cut?.generatedImage);
  return <section aria-label={bt("컷을 립싱크 영상으로", "Turn a panel into a lip sync video")} className="grid min-w-0 gap-2 rounded-xl border border-line bg-panel p-3 text-sm text-fg [word-break:keep-all]">
    <p className="leading-relaxed text-fg-2">{bt("컷 이미지와 음성으로 립싱크 영상을 만들어요. 기기에서 PNG 입모양을 합성하거나 음성 기반 AI 생성을 선택할 수 있어요. 완료 AI 영상은 이 작품의 영상 편집기로 이어집니다.", "Create a lip sync video from a panel and audio. Composite mouth PNGs on your device or choose audio-driven AI generation. Completed AI videos can be added to this project's video editor.")}</p>
    <label className="grid gap-1">{bt("립싱크 기준 컷", "Base panel for lip sync")}<select aria-label={bt("립싱크 기준 컷", "Base panel for lip sync")} disabled={readOnly} value={cut?.id ?? ""} onChange={(event) => setSelectedCut(event.target.value)} className="min-h-11 min-w-0 rounded-lg border border-line bg-panel px-2 text-fg"><option value="">{bt("기준 이미지 직접 첨부", "Upload a base image")}</option>{cuts.map((item) => <option key={item.id} value={item.id}>{item.orderIndex + 1}. {item.sceneTitle}</option>)}</select></label>
    <button type="button" disabled={readOnly} onClick={() => setOpen((current) => !current)} className="min-h-11 min-w-11 rounded-lg border border-line bg-panel px-3 font-semibold">{open ? bt("립싱크 편집 닫기", "Close lip sync editor") : bt("2D 립싱크 편집 열기", "Open 2D lip sync editor")}</button>
    {open && <Suspense fallback={<p role="status">{bt("립싱크 편집기를 여는 중…", "Opening lip sync editor…")}</p>}><Editor key={`${document.projectId}:${cut?.id ?? "upload"}`} projectId={document.projectId} initialImage={initialImage} readOnly={readOnly} onGenerated={(value) => { if (latest.current.scope === scope && latest.current.identity === identity && identitySnapshot() === identity && !latest.current.readOnly) setIncoming({ scope, identity, value }); }} /></Suspense>}
    {activeIncoming && !readOnly && <Suspense fallback={<p role="status">{bt("프로젝트 영상 편집기를 여는 중…", "Opening the project video editor…")}</p>}><VideoEditor key={identity + ":" + document.projectId} scope={scope} incoming={activeIncoming} /></Suspense>}
  </section>;
}
