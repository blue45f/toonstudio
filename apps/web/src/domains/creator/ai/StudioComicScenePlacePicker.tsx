import { MapPin, RefreshCw, Unlink } from "lucide-react";
import { useId, useRef, useState } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import {
  createStudioWorldPlaceSnapshot,
  isStudioWorldPlaceSnapshotAllowed,
  readStudioWorldPlaces,
  type StudioWorldPlaceSnapshot,
} from "./studio-world-places";
import { applyStudioWorldPlaceToScene } from "./studio-world-places-prompt";

import type { StudioAiVisualBibleDocument } from "./studio-ai-comic-director-session";
import type { ScenarioPreviewItem } from "../studio-scenario-layout";

export interface StudioComicScenePlacePickerProps {
  readonly bible: StudioAiVisualBibleDocument;
  readonly scene: ScenarioPreviewItem;
  readonly disabled?: boolean;
  readonly onChange: (patch: Partial<ScenarioPreviewItem>) => void | Promise<void>;
}

const ACTION = "inline-flex min-h-11 min-w-11 items-center justify-center gap-2 rounded-xl border border-line px-3 text-sm font-medium text-fg hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-50";

/** 라이브러리가 바뀌어도 컷의 복사본은 유지하고, 사용자가 선택한 변경만 전달한다. */
export function StudioComicScenePlacePicker({ bible, scene, disabled = false, onChange }: StudioComicScenePlacePickerProps) {
  const bt = useBilingual("StudioComicScenePlacePicker");
  const selectId = useId();
  const headingId = useId();
  const busyRef = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ readonly scene: ScenarioPreviewItem; readonly message: string } | null>(null);
  const snapshot = scene.worldPlaceSnapshot;
  const places = readStudioWorldPlaces(bible);
  const available = places.filter((place) => place.active && place.rightsStatus === "allowed" && place.canSendToExternalProvider);
  const selected = snapshot ? places.find((place) => place.id === snapshot.placeId) : undefined;
  const currentAllowed = snapshot ? isStudioWorldPlaceSnapshotAllowed(snapshot, bible) : true;
  const latest = snapshot ? createStudioWorldPlaceSnapshot(bible, { selectedPlaceId: snapshot.placeId }) : null;
  const hasUpdate = Boolean(snapshot && latest && JSON.stringify({ ...snapshot, bibleRevision: 0 }) !== JSON.stringify({ ...latest, bibleRevision: 0 }));
  const unavailable = disabled || busy;
  const historicalOnly = Boolean(snapshot && !available.some((place) => place.id === snapshot.placeId));

  async function apply(snapshotToApply: StudioWorldPlaceSnapshot | null) {
    if (disabled || busyRef.current) return;
    const next = applyStudioWorldPlaceToScene(scene, snapshotToApply, bible);
    if (next === scene) return;
    busyRef.current = true;
    setBusy(true);
    setError(null);
    try {
      // 명시적 undefined가 있어야 호출자의 부분 병합에서도 이전 연결과 승인이 지워진다.
      await onChange({
        imagePrompt: next.imagePrompt,
        worldPlaceSnapshot: next.worldPlaceSnapshot,
        approvedImageCandidateId: next.approvedImageCandidateId,
        approvalRevision: next.approvalRevision,
      });
    } catch {
      setError({ scene, message: bt("장소 변경을 완료하지 못했어요. 설정을 확인하고 다시 시도해 주세요.", "Could not finish changing the place. Review the settings and try again.") });
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  function choose(placeId: string) {
    if (unavailable) return;
    if (!placeId) { void apply(null); return; }
    const next = createStudioWorldPlaceSnapshot(bible, { selectedPlaceId: placeId });
    if (!next) {
      setError({ scene, message: bt("이 장소는 현재 새 컷에 사용할 수 없어요. 다른 장소를 선택해 주세요.", "This place is unavailable for new panels. Choose another place.") });
      return;
    }
    void apply(next);
  }

  return (
    <section aria-labelledby={headingId} className="min-w-0 space-y-3 rounded-xl border border-line bg-panel p-3" data-testid="studio-comic-scene-place">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 id={headingId} className="flex items-center gap-2 text-sm font-semibold text-fg"><MapPin size={16} aria-hidden />{bt("이 컷의 장소", "Place in this panel")}</h3>
        {scene.sourceScript && <p className="text-xs text-fg-2">{bt("원본 페이지", "Source page")} {scene.sourceScript.page} · {bt("컷", "panel")} {scene.sourceScript.panel}</p>}
      </div>
      <label htmlFor={selectId} className="block text-sm text-fg">
        {bt("사용할 장소", "Choose a place")}
        <select id={selectId} value={snapshot?.placeId ?? ""} disabled={unavailable} onChange={(event) => choose(event.target.value)} className="mt-1 min-h-11 w-full min-w-0 rounded-xl border border-line bg-panel px-3 py-2 text-sm text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-50">
          <option value="">{bt("장소 연결 없음", "No linked place")}</option>
          {historicalOnly && snapshot && <option value={snapshot.placeId} disabled>{snapshot.name} · {bt("기존 컷 설정", "Captured settings")}</option>}
          {available.map((place) => <option key={place.id} value={place.id}>{place.name}</option>)}
        </select>
      </label>
      {snapshot ? <div className="space-y-2 rounded-lg bg-raised p-3 text-sm">
        <p className="break-words font-medium text-fg">{snapshot.name}</p>
        {snapshot.description && <p className="break-words whitespace-pre-wrap text-fg-2">{snapshot.description}</p>}
        {(snapshot.contextRules.length > 0 || snapshot.worldRules.length > 0) && <details>
          <summary className="min-h-11 cursor-pointer py-2 text-fg">{bt("이 컷에 기록된 규칙", "Rules captured for this panel")}</summary>
          {snapshot.contextRules.length > 0 && <div><p className="font-medium text-fg">{bt("장소의 고정 요소", "Fixed place details")}</p><ul className="mt-1 list-disc space-y-1 break-words pl-5 text-fg-2">{snapshot.contextRules.map((rule) => <li key={rule}>{rule}</li>)}</ul></div>}
          {snapshot.worldRules.length > 0 && <div className="mt-2"><p className="font-medium text-fg">{bt("작품 전체 규칙", "World rules")}</p><ul className="mt-1 list-disc space-y-1 break-words pl-5 text-fg-2">{snapshot.worldRules.map((rule) => <li key={rule}>{rule}</li>)}</ul></div>}
        </details>}
        {!currentAllowed ? <p role="status" className="text-fg">{bt("기존 컷의 설정은 남아 있지만 현재 사용 권한으로는 이 장소를 AI 제작에 보낼 수 없어요. 다른 장소를 선택하거나 연결을 해제해 주세요.", "Captured settings are preserved, but current permissions prevent sending this place to AI generation. Choose another place or clear the link.")}</p>
          : selected && !selected.active ? <p className="text-fg-2">{bt("지금은 쉬는 장소예요. 이 컷에 기록된 설정은 유지돼요.", "This place is resting. Its captured settings remain available in this panel.")}</p>
            : <p className="text-fg-2">{hasUpdate ? bt("장소 설정이 바뀌었어요. 최신 설정을 적용하기 전까지 이 컷은 기록된 설정을 사용해요.", "This place has changed. This panel keeps its captured settings until you apply the latest version.") : bt("라이브러리를 수정해도 이 컷에 기록된 설정은 유지돼요.", "Library edits preserve the settings captured for this panel.")}</p>}
        <div className="flex flex-wrap gap-2">
          <button type="button" className={ACTION} disabled={unavailable || !latest || !hasUpdate} onClick={() => { if (latest) void apply(latest); }}><RefreshCw size={15} aria-hidden />{bt("최신 설정 적용", "Apply latest settings")}</button>
          <button type="button" className={ACTION} disabled={unavailable} onClick={() => void apply(null)}><Unlink size={15} aria-hidden />{bt("장소 연결 해제", "Clear place link")}</button>
        </div>
      </div> : <p className="text-sm text-fg-2">{available.length ? bt("장소를 선택하면 이 컷의 구도와 대사에 장소 설정을 더해요.", "Choose a place to add its details to this panel while keeping its direction and dialogue.") : bt("세계관과 장소에서 사용할 장소를 추가하거나 복원해 주세요.", "Add or restore an available place in World and places.")}</p>}
      {busy && <p role="status" className="text-sm text-fg-2">{bt("장소를 적용하는 중…", "Applying place…")}</p>}
      {error?.scene === scene && <p role="alert" className="rounded-lg border border-danger/30 bg-danger/10 p-3 text-sm text-fg">{error.message}</p>}
    </section>
  );
}
