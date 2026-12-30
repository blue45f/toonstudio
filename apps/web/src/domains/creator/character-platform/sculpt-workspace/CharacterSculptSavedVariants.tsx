import { useEffect, useEffectEvent, useId, useRef, useState } from "react";

import { STUDIO_FOCUS_RING } from "../../studio-panel-ui";

import { createCharacterVariantRequests, type RecallSavedAppearance } from "./character-saved-appearance";
import { characterNameMatches } from "./character-portrait-navigation";
import type { CharacterAppearanceScope } from "../document/character-placement-session";
import type { CharacterOutputHost } from "./character-sculpt-ui-contract";
import type { FullVrmState } from "../../vrm/studio-vrm-poser-utils";
import type { VrmLibraryEntry } from "../../vrm/vrm-library";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

export function CharacterShaperSavedVariants({ h, disabled, onRestore, query = "", visible = true }: {
  readonly h: CharacterOutputHost;
  readonly disabled: boolean;
  readonly onRestore?: () => void;
  readonly query?: string;
  readonly visible?: boolean;
}) {
  const bt = useBilingual("CharacterShaperSavedVariants");
  const id = useId();
  const states: Record<string, FullVrmState> = h.savedFullStates ?? {};
  const names = visible ? Object.keys(states).filter(name => characterNameMatches(name, query)) : [];
  const entries: readonly VrmLibraryEntry[] = h.libraryEntries ?? [];
  const recall: RecallSavedAppearance | undefined = h.recallAppearance;
  const [scope, setScope] = useState<"full" | CharacterAppearanceScope>("full");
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
  const partial = scope !== "full";
  const labels = {
    full: bt("전체", "Everything"),
    appearance: bt("외형만", "Appearance only"),
    hair: bt("헤어만", "Hair only"),
    outfit: bt("의상만", "Outfit only"),
  };
  const hint = {
    full: bt("원본 캐릭터와 포즈까지 모두 불러와요.", "Load the source character, pose and camera."),
    appearance: bt("현재 포즈·표정·구도를 유지해요.", "Keep the current pose, expression and camera."),
    hair: bt("머리 모양과 색만 바꿔요. 장식은 유지해요.", "Change the hairstyle and color. Keep accessories."),
    outfit: bt("옷·신발과 색·무늬만 바꿔요. 장식은 유지해요.", "Change clothes, shoes, colors and patterns. Keep accessories."),
  };
  const locked = Boolean(disabled || request || h.vrmCreativeReadOnly || h.status !== "ready");
  const saving = Boolean(partial && h.appearanceSaving);
  const busy = bt("다른 작업이 끝나면 변형을 다시 선택해 주세요.", "Choose the look again when the current operation finishes.");
  const compatible = (source: FullVrmState) => Boolean(source.modelId && source.modelId === h.activeModelId
    && typeof source.characterDocumentV3 === "string" && source.characterDocumentV3.length > 0);
  const select = (name: string) => {
    if (locked || saving || !Object.hasOwn(states, name)) return;
    setError("");
    setNotice("");
    if (shared.pending || active.current) { setError(busy); return; }
    const source = states[name];
    if (partial) {
      const result = compatible(source) && recall ? recall(name, source, scope) : "incompatible";
      if (result === "busy") { setError(busy); return; }
      if (result === "incompatible") {
        setError(scope === "hair"
          ? bt("헤어를 적용하지 않았어요. 저장한 헤어와 가이드 잠금을 확인해 주세요.", "Hair was not applied. Check the saved hair and locked guides.")
          : scope === "outfit"
            ? bt("의상을 적용하지 않았어요. 저장한 옷과 색·무늬가 이 모델에 맞는지 확인해 주세요.", "Outfit was not applied. Check the saved garments, colors and patterns for this model.")
            : bt("현재 캐릭터와 맞지 않는 외형이에요. 원본과 저장한 파츠를 확인해 주세요.", "This appearance does not match the current character. Check the model and saved parts."));
        return;
      }
      setNotice(result === "unchanged" ? bt("이미 같은 설정이에요.", "These settings are already in use.")
        : scope === "hair" ? bt("헤어만 적용했어요.", "Applied hair only.")
        : scope === "outfit" ? bt("의상만 적용했어요.", "Applied the outfit only.")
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
      {(["full", "appearance", "hair", "outfit"] as const).map(option => <button type="button" key={option} disabled={locked}
        aria-pressed={scope === option}
        onClick={() => { setScope(option); setError(""); setNotice(""); }}
        className={cn("min-h-11 min-w-11 rounded-lg px-1 text-xs font-semibold [overflow-wrap:anywhere] disabled:opacity-50", STUDIO_FOCUS_RING,
          scope === option ? "bg-accent text-on-accent" : "text-fg-2 hover:bg-raised")}>
        {labels[option]}
      </button>)}
    </div>}
    {recall && <span id={id + "-hint"}>{hint[scope]}</span>}
    <select id={id} data-character-variant-select="" value="" disabled={locked || saving} aria-describedby={recall ? id + "-hint" : undefined}
      className={cn("min-h-11 w-full min-w-0 rounded border border-line bg-panel px-2 text-fg disabled:opacity-50", STUDIO_FOCUS_RING)}
      onChange={event => select(event.currentTarget.value)}>
      <option value="">{bt("변형 선택", "Choose a look")}</option>
      {names.map((name) => {
        const model = states[name]?.modelId;
        const other = Boolean(model && model !== h.activeModelId);
        const entry = entries.find((entry) => entry.id === model);
        const source = entry?.name ?? model;
        const unavailable = partial && !compatible(states[name]);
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
