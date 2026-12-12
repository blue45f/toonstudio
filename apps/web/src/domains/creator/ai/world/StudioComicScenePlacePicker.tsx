import { useEffect, useRef, useState } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { useApp } from "@/shared/lib/store";
import type { StudioComicWorldSelection } from "@toonstudio/contracts/studio-comic-world";
import { captureStudioComicAuthScope, studioComicAuthScopeIsCurrent } from "../studio-comic-auth-scope";
import { createStudioComicPlaceSnapshot, inspectStudioComicPlaceSnapshot, matchStudioComicWorldPlace,
  studioComicWorldScenePatch, type StudioComicScenePlaceSnapshot, type StudioComicWorldLibrary } from "./studio-comic-world-scene";

interface Scene { readonly imagePrompt: string; readonly summary?: string; readonly worldPlaceSnapshot?: StudioComicScenePlaceSnapshot; readonly continuity?: { readonly location?: string | null } }
export type StudioComicWorldScenePatch = ReturnType<typeof studioComicWorldScenePatch>;
const BUTTON = "min-h-11 min-w-11 rounded-lg border border-line bg-card px-3 text-sm focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-50";

export function StudioComicScenePlacePicker({ library, scene, disabled, onChange, selection }: {
  readonly library: StudioComicWorldLibrary;
  readonly scene: Scene;
  readonly disabled?: boolean;
  readonly selection?: StudioComicWorldSelection;
  readonly onChange: (patch: StudioComicWorldScenePatch) => void | Promise<void>;
}) {
  const bt = useBilingual("StudioComicScenePlacePicker");
  const authGeneration = useApp(state => state.authGeneration);
  const sessionToken = useApp(state => state.sessionToken);
  const [busy, setBusy] = useState<"reading" | "saving" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const request = useRef<AbortController | null>(null);
  const latest = useRef({ library, scene, selection }); latest.current = { library, scene, selection };
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true; setBusy(null); setError(null);
    return () => { mounted.current = false; request.current?.abort(); request.current = null; };
  }, [library.ownerId, authGeneration, sessionToken]);
  const snapshot = scene.worldPlaceSnapshot;
  const accountSnapshot = snapshot && "ownerId" in snapshot ? snapshot : null;
  const legacySnapshot = snapshot && "bibleRevision" in snapshot ? snapshot : null;
  const inspection = accountSnapshot ? inspectStudioComicPlaceSnapshot(accountSnapshot, library) : null;
  const places = selection ? library.document.places.filter(place => selection.ownerId === library.ownerId && selection.places.some(binding => binding.id === place.id && binding.instanceId === place.instanceId)) : library.document.places;
  const suggestion = !snapshot ? matchStudioComicWorldPlace({ ...library.document, places }, scene.continuity?.location ?? "", [scene.summary ?? "", scene.imagePrompt]) : null;

  async function select(placeId: string | null) {
    if (disabled || request.current) return;
    const abort = new AbortController(); request.current = abort;
    const scope = captureStudioComicAuthScope();
    const issued = latest.current;
    const current = () => mounted.current && !abort.signal.aborted && scope.userId === issued.library.ownerId && studioComicAuthScopeIsCurrent(scope)
      && latest.current.library.ownerId === issued.library.ownerId && latest.current.scene.imagePrompt === issued.scene.imagePrompt
      && latest.current.scene.worldPlaceSnapshot === issued.scene.worldPlaceSnapshot && JSON.stringify(latest.current.selection) === JSON.stringify(issued.selection);
    setBusy("reading"); setError(null);
    try {
      if (!current()) return;
      if (placeId && !places.some(place => place.id === placeId)) throw new Error(bt("대본 단계에서 이 작품에 사용할 장소를 먼저 선택해 주세요.", "Select this comic's place in the script step first."));
      const next = placeId ? await createStudioComicPlaceSnapshot(issued.library, placeId, abort.signal) : null;
      if (!current()) return;
      if (next) {
        const check = inspectStudioComicPlaceSnapshot(next, latest.current.library);
        if (check.status !== "ready") throw new Error(bt("선택하는 동안 장소가 바뀌었어요. 다시 선택해 주세요.", "The place changed while selecting it. Please select it again."));
      }
      setBusy("saving");
      await onChange(studioComicWorldScenePatch(issued.scene, next));
    } catch (cause) {
      if (current()) setError(cause instanceof Error ? cause.message : bt("장소를 저장하지 못했어요. 다시 시도해 주세요.", "Could not save the place. Please retry."));
    } finally { if (request.current === abort) { request.current = null; if (mounted.current) setBusy(null); } }
  }

  return <section aria-label={bt("이 컷의 장소", "Place for this panel")} className="space-y-2 rounded-lg border border-line bg-panel p-3 [word-break:keep-all]">
    <label className="block text-sm font-semibold">{bt("이 컷의 장소", "Place for this panel")}
      <select className="mt-1 min-h-11 w-full min-w-0 rounded-lg border border-line bg-card px-2" value={accountSnapshot?.placeId ?? ""}
        disabled={disabled || busy !== null} onChange={event => void select(event.target.value || null)}>
        <option value="">{bt("지정하지 않음", "No place selected")}</option>
        {accountSnapshot && !places.some(place => place.id === accountSnapshot.placeId) && <option value={accountSnapshot.placeId}>{accountSnapshot.name} — {bt("선택 확인 필요", "Review selection")}</option>}
        {places.map(place => <option key={place.id} value={place.id} disabled={!place.active || place.rightsStatus !== "allowed" || !place.canSendToExternalProvider
          || library.ownerId !== null && library.confirmedInstances?.[place.id] !== place.instanceId}>
          {place.name}{place.locked ? ` · ${bt("고정", "Locked")}` : ""}{!place.active || place.rightsStatus !== "allowed" || !place.canSendToExternalProvider ? ` · ${bt("권한 확인 필요", "Permission required")}` : ""}
        </option>)}
      </select>
    </label>
    {accountSnapshot && <p className="text-xs text-fg-2">{accountSnapshot.name} · {bt("저장된 장소 버전", "Saved place revision")} {accountSnapshot.placeRevision}</p>}
    {legacySnapshot && <p className="text-xs text-fg-2">{legacySnapshot.name} · {bt("원고에 저장된 장소. 자료실 참조를 쓰려면 장소를 선택해 주세요.", "Place saved in this manuscript. Select a place to use library references.")}</p>}
    {inspection?.status === "stale" && <p className="text-sm text-fg-2">{bt("자료실의 묘사가 바뀌었어요. 이 컷에는 저장한 설정을 유지해요.", "The library description changed. This panel keeps its saved settings.")}</p>}
    {inspection?.status === "blocked" && <p role="alert" className="text-sm text-warn">{inspection.message}</p>}
    <div className="flex flex-wrap gap-2">
      {accountSnapshot && <button type="button" className={BUTTON} disabled={disabled || busy !== null || inspection?.status === "blocked"} onClick={() => void select(accountSnapshot.placeId)}>{bt("최신 장소로 갱신", "Update to the latest place")}</button>}
      {snapshot && <button type="button" className={BUTTON} disabled={disabled || busy !== null} onClick={() => void select(null)}>{bt("장소 해제", "Clear place")}</button>}
      {suggestion && <button type="button" className={BUTTON} disabled={disabled || busy !== null} onClick={() => void select(suggestion.id)}>{bt("원고의 장소 적용", "Use the manuscript place")}: {suggestion.name}</button>}
      {busy === "reading" && <button type="button" className={BUTTON} onClick={() => request.current?.abort()}>{bt("취소", "Cancel")}</button>}
    </div>
    {busy && <p role="status" className="text-sm text-fg-2">{busy === "reading" ? bt("장소 참조 확인 중…", "Checking the place reference…") : bt("컷에 장소 저장 중…", "Saving the panel's place…")}</p>}
    <p className="text-xs text-fg-2">{bt("대본 단계에서 이 작품에 선택한 규칙은 장소를 지정하지 않은 컷에도 적용해요.", "Rules selected for this comic in the script step also apply to panels without a place.")}</p>
    {error && <p role="alert" className="break-words text-sm text-bad">{error}</p>}
  </section>;
}
