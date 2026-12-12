import { useEffect, useEffectEvent, useId, useRef, useState } from "react";

import { STUDIO_FOCUS_RING } from "../studio-panel-ui";

import { createCharacterVariantRequests, type RecallSavedAppearance } from "./character-saved-appearance";
import type { StudioVrmPoserHost } from "../vrm/StudioVrmPoserHost";
import type { FullVrmState } from "../vrm/studio-vrm-poser-utils";
import type { VrmLibraryEntry } from "../vrm/vrm-library";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

export function CharacterShaperSavedVariants({ h, disabled, onRestore, query = "" }: {
  readonly h: StudioVrmPoserHost;
  readonly disabled: boolean;
  readonly onRestore?: () => void;
  readonly query?: string;
}) {
  const bt = useBilingual("CharacterShaperSavedVariants");
  const id = useId();
  const states: Record<string, FullVrmState> = h.savedFullStates ?? {};
  const names = Object.keys(states).filter((name) => name.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()));
  const entries: readonly VrmLibraryEntry[] = h.libraryEntries ?? [];
  const recall: RecallSavedAppearance | undefined = h.recallAppearance;
  const [scope, setScope] = useState<"full" | "appearance">("full");
  const [request, setRequest] = useState<{ name: string; source: FullVrmState; modelId: string } | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const active = useRef(request);
  const [local] = useState(createCharacterVariantRequests);
  const shared: ReturnType<typeof createCharacterVariantRequests> = h.variantRequests ?? local;
  const restore = useEffectEvent(async (selected: NonNullable<typeof request>) => {
    let restored: boolean;
    try { restored = await h.handleLoadFullLocal(selected.name) === true; }
    catch { restored = false; }
    if (active.current !== selected || shared.pending !== selected) return;
    active.current = null;
    shared.finish(selected);
    setRequest(null);
    if (restored) onRestore?.();
    else setError(bt("저장한 변형을 불러오지 못했어요. 다시 선택해 주세요.", "Could not restore the saved look. Choose it again."));
  });
  const started = useRef(request);
  useEffect(() => {
    if (!request) return;
    if (h.activeModelId !== request.modelId || h.savedFullStates?.[request.name] !== request.source || h.status === "error") {
      shared.finish(request);
      active.current = null;
      setRequest(null);
      setError(bt("원본 캐릭터를 확인하지 못해 변형을 적용하지 않았어요.", "The source character could not be verified. The look was not applied."));
      return;
    }
    if (h.status !== "ready" || h.vrmCreativeReadOnly || disabled || started.current === request) return;
    started.current = request;
    void restore(request);
  }, [bt, disabled, h.activeModelId, h.savedFullStates, h.status, h.vrmCreativeReadOnly, request, shared]);
  useEffect(() => () => {
    shared.finish(active.current);
    active.current = null;
  }, [shared]);

  if (names.length === 0 && !request && !error) return null;
  const appearance = scope === "appearance";
  const locked = Boolean(disabled || request || h.vrmCreativeReadOnly || h.status !== "ready");
  const saving = Boolean(appearance && h.appearanceSaving);
  const busy = bt("다른 작업이 끝나면 변형을 다시 선택해 주세요.", "Choose the look again when the current operation finishes.");
  const compatible = (source: FullVrmState) => Boolean(source.modelId && source.modelId === h.activeModelId
    && typeof source.characterDocumentV3 === "string" && source.characterDocumentV3.length > 0);
  const select = (name: string) => {
    if (locked || saving || !Object.hasOwn(states, name)) return;
    setError("");
    setNotice("");
    if (shared.pending || active.current) { setError(busy); return; }
    const source = states[name];
    if (appearance) {
      const result = compatible(source) && recall ? recall(name, source) : "incompatible";
      if (result === "busy") { setError(busy); return; }
      if (result === "incompatible") {
        setError(bt("현재 캐릭터와 맞지 않는 외형이에요. 원본과 저장한 파츠를 확인해 주세요.", "This appearance does not match the current character. Check the model and saved parts."));
        return;
      }
      setNotice(result === "unchanged" ? bt("같은 외형을 사용 중이에요.", "This appearance is already in use.")
        : bt("포즈와 표정을 유지하고 외형을 적용했어요.", "Applied the appearance and kept the pose and expression."));
      onRestore?.();
      return;
    }
    const modelId = source.modelId ?? h.activeModelId;
    const original = entries.find((entry) => entry.id === modelId);
    if (!modelId || (modelId !== h.activeModelId && !original)) return;
    const selected = { name, source, modelId };
    if (!shared.start(selected)) { setError(busy); return; }
    active.current = selected;
    setRequest(selected);
    if (original && modelId !== h.activeModelId) h.loadModelFromLibraryEntry(original);
  };

  return <div className="grid min-w-0 grid-cols-1 gap-1.5 px-1 py-2 text-xs font-medium leading-relaxed text-fg-2 [word-break:keep-all]">
    <label htmlFor={id}>{bt("저장한 변형 열기", "Open a saved look")}</label>
    {recall && <div role="group" aria-label={bt("변형 적용 범위", "Apply saved look to")} className="grid min-w-0 grid-cols-2 gap-1 rounded-xl border border-line bg-card p-1">
      {(["full", "appearance"] as const).map(option => <button type="button" key={option} disabled={locked}
        aria-pressed={scope === option}
        onClick={() => { setScope(option); setError(""); setNotice(""); }}
        className={cn("min-h-11 min-w-11 rounded-lg px-1 text-xs font-semibold disabled:opacity-50", STUDIO_FOCUS_RING,
          scope === option ? "bg-accent text-on-accent" : "text-fg-2 hover:bg-raised")}>
        {option === "full" ? bt("전체", "Everything") : bt("외형만", "Appearance only")}
      </button>)}
    </div>}
    {appearance && <span id={id + "-hint"}>{bt("현재 포즈·표정·구도를 유지해요.", "Keep the current pose, expression and camera.")}</span>}
    <select id={id} value="" disabled={locked || saving} aria-describedby={appearance ? id + "-hint" : undefined}
      className={cn("min-h-11 w-full min-w-0 rounded border border-line bg-panel px-2 text-fg disabled:opacity-50", STUDIO_FOCUS_RING)}
      onChange={event => select(event.currentTarget.value)}>
      <option value="">{bt("변형 선택", "Choose a look")}</option>
      {names.map((name) => {
        const model = states[name]?.modelId;
        const other = Boolean(model && model !== h.activeModelId);
        const entry = entries.find((entry) => entry.id === model);
        const source = entry?.name ?? model;
        const unavailable = appearance && !compatible(states[name]);
        return <option key={name} value={name} disabled={unavailable || (other && !entry)}>
          {other ? `${name} · ${bt("원본 모델", "Source model")} ${source}` : unavailable ? `${name} · ${bt("전체만", "Full only")}` : name}
        </option>;
      })}
    </select>
    {request && <span role="status">{bt("원본과 저장한 변형을 불러오는 중…", "Loading the source character and saved look…")}</span>}
    {saving && !notice && <span role="status">{bt("현재 작업을 저장하고 있어요.", "Saving your changes…")}</span>}
    {notice && <span role="status">{notice}</span>}
    {error && <span role="alert">{error}</span>}
  </div>;
}
