import { LockKeyhole, MapPin, Pencil, Plus, RotateCcw, UnlockKeyhole } from "lucide-react";
import { useId, useRef, useState, type FormEvent } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { createSecureRandomUuid } from "@/shared/lib/secure-random-id";
import { cn } from "@/shared/lib/utils";

import {
  putStudioWorldPlace,
  readStudioWorldPlaces,
  setStudioWorldPlaceState,
  setStudioWorldRules,
  STUDIO_WORLD_PLACE_LIMITS,
  StudioWorldPlaceError,
  type StudioWorldPlace,
} from "./studio-world-places";

import type { StudioAiVisualBibleDocument } from "./studio-ai-comic-director-session";

export interface StudioWorldPlacesPanelProps {
  readonly bible: StudioAiVisualBibleDocument;
  /** 저장을 마친 뒤 상태를 바꾼다. expectedRevision으로 외부 변경과의 충돌을 확인한다. */
  readonly onChange: (next: StudioAiVisualBibleDocument, expectedRevision: number) => void | Promise<void>;
  readonly selectedPlaceId?: string | null;
  readonly onSelect?: (id: string | null) => void | Promise<void>;
  readonly disabled?: boolean;
  readonly resolveThumbnail?: (assetId: string) => string | undefined;
}

interface PlaceDraft {
  readonly id: string | null;
  readonly name: string;
  readonly aliases: string;
  readonly description: string;
  readonly rules: string;
  readonly revision: number;
}

const ACTION = "inline-flex min-h-11 min-w-11 items-center justify-center gap-2 rounded-xl border border-line px-3 text-sm font-medium text-fg transition-colors hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-50";
const INPUT = "min-h-11 w-full min-w-0 rounded-xl border border-line bg-panel px-3 py-2 text-sm text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-50";

function lines(value: string): string[] {
  return value.split(/\r?\n/u).map((line) => line.trim()).filter(Boolean);
}

export function StudioWorldPlacesPanel({ bible, onChange, selectedPlaceId, onSelect, disabled = false, resolveThumbnail }: StudioWorldPlacesPanelProps) {
  const bt = useBilingual("StudioWorldPlacesPanel");
  const headingId = useId();
  const formId = useId();
  const [showResting, setShowResting] = useState(false);
  const [draft, setDraft] = useState<PlaceDraft | null>(null);
  const [rulesDraft, setRulesDraft] = useState<{ readonly text: string; readonly revision: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const places = readStudioWorldPlaces(bible);
  const shown = places.filter((place) => showResting || place.active);
  const unavailable = disabled || busy;

  function reportError(cause: unknown): string {
    if (cause instanceof StudioWorldPlaceError) {
      switch (cause.code) {
        case "locked": return bt("잠금을 해제한 뒤 장소를 수정해 주세요.", "Unlock this place before editing it.");
        case "conflict": return bt("장소 설정이 다른 곳에서 바뀌었어요. 다시 열어 최신 설정을 확인해 주세요.", "The place settings changed elsewhere. Reopen them to review the latest version.");
        case "missing": return bt("이 장소를 찾을 수 없어요. 목록을 다시 확인해 주세요.", "This place could not be found. Check the list again.");
        case "limit": return bt("장소는 64개, 별칭은 8개, 규칙은 각각 5개까지 저장할 수 있어요.", "Save up to 64 places, 8 aliases, and 5 rules per group.");
        default: return bt("이름과 글자 수를 확인해 주세요. 규칙 한 줄은 240자까지예요.", "Check the name and text lengths. Each rule supports up to 240 characters.");
      }
    }
    return bt("저장하지 못했어요. 입력을 유지했으니 다시 시도해 주세요.", "Could not save. Your input is kept so you can try again.");
  }

  async function perform(action: () => Promise<void>, success: string) {
    if (disabled || busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await action();
      setNotice(success);
    } catch (cause) {
      setError(reportError(cause));
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  function startDraft(place?: StudioWorldPlace) {
    setError(null);
    setNotice(null);
    setDraft({
      id: place?.id ?? null,
      name: place?.name ?? "",
      aliases: place?.aliases.join("\n") ?? "",
      description: place?.description ?? "",
      rules: place?.contextRules.join("\n") ?? "",
      revision: bible.revision,
    });
  }

  function savePlace(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft) return;
    void perform(async () => {
      if (draft.revision !== bible.revision) throw new StudioWorldPlaceError("conflict");
      const next = putStudioWorldPlace(bible, {
        id: draft.id ?? `place-${createSecureRandomUuid()}`,
        name: draft.name,
        aliases: lines(draft.aliases),
        description: draft.description,
        contextRules: lines(draft.rules),
      });
      await onChange(next, bible.revision);
      setDraft(null);
    }, bt("장소를 저장했어요.", "Place saved."));
  }

  return (
    <section aria-labelledby={headingId} className="min-w-0 space-y-4 rounded-2xl border border-line bg-panel p-3 [word-break:keep-all] sm:p-4" data-testid="studio-world-places">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 id={headingId} className="flex items-center gap-2 text-base font-semibold text-fg"><MapPin size={18} aria-hidden />{bt("세계관과 장소", "World and places")}</h3>
        <button type="button" className={ACTION} disabled={unavailable || places.length >= STUDIO_WORLD_PLACE_LIMITS.places} onClick={() => startDraft()}><Plus size={16} aria-hidden />{bt("장소 추가", "Add place")}</button>
      </div>
      <p className="text-sm text-fg-2">{bt("컷마다 선택한 장소의 구조와 분위기를 유지해요. 장소를 고쳐도 기존 컷의 설정은 남아 있어요.", "Keep each selected place consistent. Updating a place preserves settings already captured in your panels.")}</p>
      <details className="rounded-xl border border-line p-3">
        <summary className="min-h-11 cursor-pointer py-2 text-sm font-medium text-fg">{bt("작품 전체 규칙 · 최대 5개", "World rules · up to 5")}</summary>
        <label htmlFor={`${formId}-world-rules`} className="mb-2 block text-sm text-fg-2">{bt("시대, 기술, 마법, 분위기처럼 모든 장소에서 지킬 규칙을 한 줄에 하나씩 적어 주세요.", "Write one rule per line for the era, technology, magic, or mood shared by your places.")}</label>
        <textarea id={`${formId}-world-rules`} className={INPUT} rows={4} disabled={unavailable} value={rulesDraft?.text ?? (bible.worldRules ?? []).join("\n")} maxLength={1_220} onChange={(event) => setRulesDraft({ text: event.target.value, revision: rulesDraft?.revision ?? bible.revision })} />
        <button type="button" className={cn(ACTION, "mt-2")} disabled={unavailable || !rulesDraft} onClick={() => void perform(async () => {
          if (!rulesDraft || rulesDraft.revision !== bible.revision) throw new StudioWorldPlaceError("conflict");
          await onChange(setStudioWorldRules(bible, lines(rulesDraft.text)), bible.revision);
          setRulesDraft(null);
        }, bt("작품 규칙을 저장했어요.", "World rules saved."))}>{bt("규칙 저장", "Save rules")}</button>
      </details>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={ACTION} aria-pressed={showResting} disabled={unavailable} onClick={() => setShowResting(!showResting)}>{bt("쉬는 장소 보기", "Show resting places")}</button>
        {onSelect && selectedPlaceId && <button type="button" className={ACTION} disabled={unavailable} onClick={() => void perform(async () => { await onSelect(null); }, bt("컷의 장소 연결을 해제했어요.", "Place removed from this panel."))}>{bt("컷 장소 해제", "Clear panel place")}</button>}
      </div>
      {shown.length === 0 ? <p className="rounded-xl bg-raised p-4 text-sm text-fg-2">{bt("반복해서 등장하는 장소를 추가해 보세요.", "Add a recurring place to keep its details consistent.")}</p> : (
        <ul className="grid min-w-0 gap-3 sm:grid-cols-2" aria-label={bt("장소 목록", "Places")}>
          {shown.map((place) => {
            const thumbnailId = place.referenceAssetIds[0];
            const thumbnail = thumbnailId ? resolveThumbnail?.(thumbnailId) : undefined;
            return <li key={place.id} className={cn("min-w-0 space-y-3 rounded-xl border border-line p-3", selectedPlaceId === place.id && "border-accent bg-accent/5")}>
              <div className="flex min-w-0 gap-3">
                {thumbnail ? <img src={thumbnail} alt={place.name} className="size-16 shrink-0 rounded-lg object-cover" /> : <div className="grid size-16 shrink-0 place-items-center rounded-lg bg-raised text-fg-2"><MapPin size={22} aria-hidden /></div>}
                <div className="min-w-0 flex-1"><h4 className="break-words font-medium text-fg">{place.name}</h4><p className="line-clamp-2 break-words text-sm text-fg-2">{place.description || bt("설명을 추가하면 같은 장소를 알아보기 쉬워요.", "Add details to make this place recognizable.")}</p><p className="mt-1 text-xs text-fg-2">{place.active ? bt("사용 중", "Active") : bt("쉬는 중", "Resting")}{place.locked ? ` · ${bt("잠김", "Locked")}` : ""}</p></div>
              </div>
              {(place.rightsStatus !== "allowed" || !place.canSendToExternalProvider) && <p className="text-xs text-fg-2">{bt("참조 사용 권한을 확인한 장소만 AI 제작에 사용할 수 있어요.", "Only places cleared for external use can be sent to image generation.")}</p>}
              <div className="flex flex-wrap gap-2">
                {onSelect && <button type="button" className={ACTION} aria-pressed={selectedPlaceId === place.id} disabled={unavailable || !place.active || place.rightsStatus !== "allowed" || !place.canSendToExternalProvider} onClick={() => void perform(async () => { await onSelect(place.id); }, bt("이 컷에 장소를 적용했어요.", "Place applied to this panel."))}>{selectedPlaceId === place.id ? bt("이 컷에 적용됨", "Applied to panel") : bt("이 컷에 사용", "Use in panel")}</button>}
                <button type="button" className={ACTION} disabled={unavailable || place.locked} aria-label={`${place.name} ${bt("수정", "Edit")}`} onClick={() => startDraft(place)}><Pencil size={15} aria-hidden />{bt("수정", "Edit")}</button>
                <button type="button" className={ACTION} disabled={unavailable} aria-label={`${place.name} ${place.locked ? bt("잠금 해제", "Unlock") : bt("잠그기", "Lock")}`} onClick={() => void perform(async () => { await onChange(setStudioWorldPlaceState(bible, place.id, { locked: !place.locked }), bible.revision); }, bt("잠금 상태를 저장했어요.", "Lock updated."))}>{place.locked ? <UnlockKeyhole size={16} aria-hidden /> : <LockKeyhole size={16} aria-hidden />}</button>
                <button type="button" className={ACTION} disabled={unavailable} onClick={() => void perform(async () => { await onChange(setStudioWorldPlaceState(bible, place.id, { active: !place.active }), bible.revision); }, place.active ? bt("기존 컷은 유지하고 장소를 쉬게 했어요.", "Place rested. Existing panels are preserved.") : bt("장소를 다시 사용할 수 있어요.", "Place restored."))}>{!place.active && <RotateCcw size={15} aria-hidden />}{place.active ? bt("쉬게 하기", "Rest") : bt("복원", "Restore")}</button>
              </div>
            </li>;
          })}
        </ul>
      )}
      {draft && <form onSubmit={savePlace} className="space-y-3 rounded-xl border border-accent/30 bg-raised p-3" aria-label={bt("장소 편집", "Edit place")}>
        <label htmlFor={`${formId}-name`} className="block text-sm text-fg">{bt("장소 이름", "Place name")}<input id={`${formId}-name`} className={cn(INPUT, "mt-1")} required maxLength={100} value={draft.name} disabled={unavailable} onChange={(event) => setDraft({ ...draft, name: event.target.value })} /></label>
        <label htmlFor={`${formId}-aliases`} className="block text-sm text-fg">{bt("다른 이름 · 한 줄에 하나", "Aliases · one per line")}<textarea id={`${formId}-aliases`} className={cn(INPUT, "mt-1")} rows={2} maxLength={810} value={draft.aliases} disabled={unavailable} onChange={(event) => setDraft({ ...draft, aliases: event.target.value })} /></label>
        <label htmlFor={`${formId}-description`} className="block text-sm text-fg">{bt("외관과 분위기", "Appearance and mood")}<textarea id={`${formId}-description`} className={cn(INPUT, "mt-1")} rows={3} maxLength={1_000} value={draft.description} disabled={unavailable} onChange={(event) => setDraft({ ...draft, description: event.target.value })} /></label>
        <label htmlFor={`${formId}-rules`} className="block text-sm text-fg">{bt("고정 요소 · 최대 5개, 한 줄에 하나", "Fixed details · up to 5, one per line")}<textarea id={`${formId}-rules`} className={cn(INPUT, "mt-1")} rows={3} maxLength={1_220} value={draft.rules} disabled={unavailable} onChange={(event) => setDraft({ ...draft, rules: event.target.value })} /></label>
        <div className="flex flex-wrap gap-2"><button type="submit" className={ACTION} disabled={unavailable}>{busy ? bt("저장 중…", "Saving…") : bt("장소 저장", "Save place")}</button><button type="button" className={ACTION} disabled={busy} onClick={() => setDraft(null)}>{bt("닫기", "Close")}</button></div>
      </form>}
      {error && <p role="alert" className="rounded-xl border border-danger/30 bg-danger/10 p-3 text-sm text-fg">{error}</p>}
      {notice && <p role="status" className="text-sm text-fg-2">{notice}</p>}
    </section>
  );
}
