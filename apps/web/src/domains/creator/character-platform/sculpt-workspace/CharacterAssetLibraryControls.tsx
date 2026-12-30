import { Check, UserRound } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";

import { STUDIO_FOCUS_RING } from "../../studio-panel-ui";
import { characterNameMatches, movePortraitFocus } from "./character-portrait-navigation";
import { readStudioCharacterPreview, subscribeStudioCharacterPreview, type StudioCharacterAsset } from "./studio-character-asset-library";

import type { CharacterAppearancePart } from "../document/character-placement-session";
import type { AppearanceRecallResult } from "./character-saved-appearance";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

export interface CharacterAssetLibraryActions {
  readonly entries: readonly StudioCharacterAsset[];
  readonly activeId?: string;
  readonly error: string | null;
  readonly busy: boolean;
  readonly create: (name: string) => Promise<boolean>;
  readonly select: (asset: StudioCharacterAsset) => Promise<boolean>;
  readonly partModelId?: string;
  readonly applyPart?: (asset: StudioCharacterAsset, part: CharacterAppearancePart, signal: AbortSignal) =>
    Promise<AppearanceRecallResult | "unavailable">;
  readonly reload: () => void;
}

function CharacterAssetThumbnail({ id }: { readonly id: string }) {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    let generation = 0;
    const refresh = () => {
      const current = ++generation;
      void readStudioCharacterPreview(id).then(value => {
        if (current === generation) setSrc(value);
      }).catch(() => { if (current === generation) setSrc(null); });
    };
    const unsubscribe = subscribeStudioCharacterPreview(id, refresh);
    refresh();
    return () => { ++generation; unsubscribe(); };
  }, [id]);
  return <span className="character-library__portrait">{src
    ? <img src={src} alt="" loading="lazy" decoding="async" draggable={false}
      onError={() => setSrc(current => current === src ? null : current)} />
    : <UserRound size={25} aria-hidden />}</span>;
}

export function CharacterAssetLibraryControls({ assets, disabled, query, matches, showSave = true }: {
  readonly showSave?: boolean;
  readonly assets: CharacterAssetLibraryActions;
  readonly disabled: boolean;
  readonly query: string;
  readonly matches?: readonly StudioCharacterAsset[];
}) {
  const bt = useBilingual("CharacterAssetLibraryControls");
  const [name, setName] = useState("");
  const [mode, setMode] = useState<"open" | CharacterAppearancePart>("open");
  const [feedback, setFeedback] = useState<{ message: string; error?: boolean } | null>(null);
  const [reading, setReading] = useState(false);
  const request = useRef<AbortController | null>(null);
  const locked = disabled || assets.busy || reading;
  const part = assets.applyPart && mode !== "open" ? mode : null;
  const available = (asset: StudioCharacterAsset) => asset.documentId !== assets.activeId && asset.modelId === assets.partModelId;
  const entries = matches ?? assets.entries.filter(asset => characterNameMatches(asset.name, query));
  const labels = { open: bt("원고 열기", "Open"), hair: bt("머리만", "Hair only"), outfit: bt("의상만", "Outfit only") };
  useLayoutEffect(() => {
    setReading(false);
    setFeedback(null);
    return () => {
      request.current?.abort();
      request.current = null;
    };
  }, [assets.activeId, assets.entries, assets.partModelId, query, mode]);
  const select = async (asset: StudioCharacterAsset) => {
    if (locked || request.current) return;
    if (!part) return assets.select(asset);
    if (!assets.applyPart || !available(asset)) return;
    const controller = new AbortController();
    request.current = controller;
    setReading(true);
    setFeedback(null);
    const result = await assets.applyPart(asset, part, controller.signal).catch(() => "unavailable");
    if (request.current !== controller) return;
    request.current = null;
    setReading(false);
    if (result === "applied") setFeedback({ message: part === "hair"
      ? bt("머리 모양과 색을 적용했어요.", "Hairstyle and color applied.")
      : bt("의상과 신발을 적용했어요.", "Clothes and shoes applied.") });
    else if (result === "unchanged") setFeedback({ message: bt("이미 같은 외형이에요.", "This look is already applied.") });
    else setFeedback({ error: true, message: result === "busy"
      ? bt("편집 상태가 바뀌었어요. 다시 선택해 주세요.", "The edit changed. Choose the character again.")
      : result === "incompatible"
      ? bt("가져올 수 없는 부위예요. 원본 모델과 잠금을 확인해 주세요.", "Check model compatibility and part locks.")
      : bt("원고를 읽지 못했어요. 목록을 다시 읽어 주세요.", "Could not read the character. Reload the list.") });
  };
  const saveLabel = bt("현재 외형을 새 원고로 저장", "Save this look as a new character");
  const nameLabel = bt("새 캐릭터 이름", "New character name");
  return <section aria-label={bt("저장한 3D 캐릭터", "Saved 3D characters")} aria-busy={assets.busy || reading}>
    {showSave && <form className="character-library__save" aria-label={saveLabel} onSubmit={async event => {
      event.preventDefault();
      if (!locked && name.trim() && await assets.create(name)) {
        setName(current => current === name ? "" : current);
      }
    }}>
      <span>{saveLabel}</span>
      <input type="text" aria-label={nameLabel} placeholder={bt("캐릭터 이름", "Character name")} maxLength={80} autoComplete="off"
        value={name} onChange={event => setName(event.currentTarget.value)}
        onKeyDown={event => { if (event.key === "Enter" && event.nativeEvent.isComposing) event.preventDefault(); }} />
      <button type="submit" className="character-library__import" aria-label={saveLabel} title={saveLabel}
        disabled={locked || !name.trim()}>
        {bt("저장", "Save")}
      </button>
    </form>}
    {assets.error && <div role="alert" className="px-2 py-1 text-xs text-bad [overflow-wrap:anywhere]">{assets.error}
      <button type="button" className="block min-h-11 min-w-11 underline" disabled={assets.busy || reading} onClick={assets.reload}>{bt("목록 다시 읽기", "Reload list")}</button>
    </div>}
    {entries.length > 0 && <>
      <h4 className="character-library__section-title">{part ? bt("외형 가져오기", "Borrow a look") : bt("원고 이어하기", "Continue editing")}</h4>
      {assets.applyPart && <div className="grid min-w-0 gap-1 px-1 text-xs leading-relaxed text-fg-2 [word-break:keep-all]">
        <div role="group" aria-label={bt("저장한 원고 사용 방법", "Use saved characters")}
          className="grid min-w-0 grid-cols-3 gap-1 rounded-xl border border-line bg-card p-1">
          {(["open", "hair", "outfit"] as const).map(option => <button key={option} type="button"
            disabled={locked} aria-pressed={mode === option} onClick={() => setMode(option)}
            className={`min-h-11 min-w-11 rounded-lg px-1 font-semibold [overflow-wrap:anywhere] disabled:opacity-50 ${STUDIO_FOCUS_RING} ${mode === option ? "bg-accent text-on-accent" : "hover:bg-raised"}`}>
            {labels[option]}
          </button>)}
        </div>
        {part && <p>{!entries.some(available)
          ? bt("같은 모델로 만든 다른 원고가 필요해요.", "Choose another character made from this model.")
          : bt("가져올 원고를 고르세요. 체형·포즈·표정은 그대로예요.", "Choose a source. Body, pose and expression stay the same.")}</p>}
        {reading && <button type="button" className="min-h-11 min-w-11 underline" onClick={() => {
          request.current?.abort();
          request.current = null;
          setReading(false);
        }}>{bt("가져오기 취소", "Cancel import")}</button>}
        {feedback && !assets.error && <p role={feedback.error ? "alert" : "status"}>{feedback.message}
          {feedback.error && <button type="button" disabled={locked} className="block min-h-11 min-w-11 underline"
            onClick={assets.reload}>{bt("목록 다시 읽기", "Reload list")}</button>}
        </p>}
      </div>}
      <ul className="character-library__list" aria-label={bt("저장한 원고", "Saved characters")}>
        {entries.map(asset => <li key={asset.documentId}>
          <button type="button" onKeyDown={movePortraitFocus} aria-pressed={part ? undefined : assets.activeId === asset.documentId}
            disabled={locked || Boolean(part && !available(asset))}
            aria-label={part ? `${asset.name} · ${labels[part]}` : undefined}
            onClick={() => void select(asset)} title={asset.name}>
            <CharacterAssetThumbnail id={asset.documentId} />
            <span className="character-library__name"><strong>{asset.name}</strong></span>
            {assets.activeId === asset.documentId && <Check size={14} aria-hidden className="character-library__check" />}
          </button>
        </li>)}
      </ul>
    </>}
  </section>;
}
