import { useId, useState } from "react";

import {
  CHARACTER_TURNAROUND_VIEWS,
  type CharacterTurnaroundView,
  type RegionGenerationRequest,
} from "@toonstudio/contracts/layered-stage-pipeline";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { WorkflowIllustration } from "@/shared/components/site-experience/WorkflowIllustration";

import type { RegisteredCharacterSheetEntry } from "./layered-stage-canvas-engine";
import { readLocalImageReference } from "./layered-stage-image-assets";

type Reference = NonNullable<RegionGenerationRequest["references"]>[number];
export interface CharacterSheetSubmission {
  readonly characterId: string | null;
  readonly name: string;
  readonly brief: string;
  readonly mode: "initial" | "feedback";
  readonly views?: readonly CharacterTurnaroundView[];
  readonly references: readonly Reference[];
}
interface Props {
  readonly characters: readonly RegisteredCharacterSheetEntry[];
  readonly selectedCharacterId: string | null;
  readonly locked: boolean;
  readonly generationDisabledReason: string | null;
  readonly onSelectCharacter: (id: string | null) => void;
  readonly onGenerate: (submission: CharacterSheetSubmission) => Promise<void>;
  readonly onSendFaceSheetToComfy?: (character: RegisteredCharacterSheetEntry) => void;
  readonly onSendLayerAndCharacterHybrid?: (character: RegisteredCharacterSheetEntry) => void;
}
const INPUT = "min-h-11 w-full rounded-xl border border-line bg-card px-3 py-2 text-sm text-fg focus-visible:outline-2 focus-visible:outline-accent";
const BUTTON = "min-h-11 rounded-xl border border-line bg-card px-4 text-xs font-bold text-fg hover:bg-raised focus-visible:outline-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-45";

export function LayeredStageCharacterSheetPanel(props: Props) {
  const bt = useBilingual("LayeredStageCharacterSheetPanel");
  const id = useId();
  const [name, setName] = useState("");
  const [brief, setBrief] = useState("");
  const [feedbackDrafts, setFeedbackDrafts] = useState<Readonly<Record<string, {
    readonly text: string; readonly views: readonly CharacterTurnaroundView[];
  }>>>({});
  const [references, setReferences] = useState<readonly Reference[]>([]);
  const [referenceNames, setReferenceNames] = useState<readonly string[]>([]);
  const [reading, setReading] = useState(false);
  const [referenceError, setReferenceError] = useState<string | null>(null);
  const selected = props.characters.find((character) => character.characterId === props.selectedCharacterId) ?? null;
  const feedback = selected ? feedbackDrafts[selected.characterId]?.text ?? "" : "";
  const feedbackViews = selected ? feedbackDrafts[selected.characterId]?.views ?? CHARACTER_TURNAROUND_VIEWS : CHARACTER_TURNAROUND_VIEWS;
  const locked = props.locked || reading;
  const disabled = locked || props.generationDisabledReason !== null;
  const label = (view: CharacterTurnaroundView) => view === "front" ? bt("정면", "Front")
    : view === "side" ? bt("측면", "Side") : bt("후면", "Back");

  const readReferences = async (files: readonly File[]) => {
    if (files.length > 4) {
      setReferenceError(bt("현재 제공자는 참고 이미지를 최대 4장까지 지원해요.", "The current provider supports up to four reference images."));
      return;
    }
    setReading(true);
    setReferenceError(null);
    try {
      const values = await Promise.all(files.map(readLocalImageReference));
      setReferences(values);
      setReferenceNames(files.map((file) => file.name));
    } catch (cause) {
      setReferenceError(cause instanceof Error ? cause.message : bt("참고 이미지를 읽지 못했어요.", "Could not read the reference image."));
    } finally { setReading(false); }
  };

  return (
    <section className="min-w-0 border-t border-line pt-4" aria-labelledby={id + "-heading"}>
      <h3 id={id + "-heading"} className="text-base font-bold text-fg">{bt("캐릭터 시트", "Character sheets")}</h3>
      {props.characters.length > 0 ? <label className="mt-3 block space-y-1 text-xs text-fg-2">
        <span>{bt("생성 영역에 캐릭터 지정", "Character for the selected region")}</span>
        <select className={INPUT} value={props.selectedCharacterId ?? ""} disabled={locked}
          onChange={(event) => props.onSelectCharacter(event.target.value || null)}>
          <option value="">{bt("캐릭터 지정 안 함", "No character selected")}</option>
          {props.characters.map((character) => <option key={character.characterId} value={character.characterId}>{character.name}</option>)}
        </select>
      </label> : null}
      {selected ? (
        <div className="mt-4 space-y-3">
          <p className="text-sm font-bold text-fg">{selected.name} · {selected.assets.length}/6 {bt("이미지 전달", "images delivered")}</p>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            {CHARACTER_TURNAROUND_VIEWS.map((view) => (
              <section key={view} className="min-w-0 p-2">
                <h4 className="text-center text-sm font-bold text-fg">{label(view)}</h4>
                <div className="mt-2 grid grid-cols-2 gap-2">
                  {(["lineart", "color"] as const).map((modality) => {
                    const asset = selected.assets.find((image) => image.view === view && image.modality === modality);
                    const title = label(view) + " " + (modality === "lineart" ? bt("선화", "line art") : bt("채색", "color"));
                    return <figure key={modality} className="min-w-0">
                      {asset ? <img src={"data:" + asset.contentType + ";base64," + asset.base64}
                        alt={selected.name + " " + title} width={asset.width} height={asset.height}
                        className="aspect-square w-full rounded-lg bg-white object-contain" />
                        : <div className="flex aspect-square items-center justify-center rounded-lg border border-dashed border-line p-2 text-center text-xs text-fg-2">{bt("미전달", "Not delivered")}</div>}
                      <figcaption className="mt-1 text-center text-xs text-fg-2">{title}</figcaption>
                    </figure>;
                  })}
                </div>
              </section>
            ))}
          </div>
          {selected.assets.length > 0 &&
          (props.onSendFaceSheetToComfy || props.onSendLayerAndCharacterHybrid) ? (
            <div className="flex flex-wrap gap-2">
              {props.onSendFaceSheetToComfy ? (
                <button
                  type="button"
                  data-testid="character-sheet-send-faceid-btn"
                  disabled={locked}
                  onClick={() => props.onSendFaceSheetToComfy?.(selected)}
                  className="min-h-11 rounded-xl border border-accent/45 bg-card px-3.5 text-xs font-bold text-accent hover:bg-raised focus-visible:outline-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-45"
                >
                  {bt("정면 시트 → IPAdapter FaceID 전송", "Send Front Sheet to IPAdapter FaceID")}
                </button>
              ) : null}
              {props.onSendLayerAndCharacterHybrid ? (
                <button
                  type="button"
                  data-testid="character-sheet-send-hybrid-bundle-btn"
                  disabled={locked}
                  onClick={() => props.onSendLayerAndCharacterHybrid?.(selected)}
                  className="min-h-11 rounded-xl bg-accent px-3.5 text-xs font-bold text-on-accent hover:opacity-90 focus-visible:outline-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-45"
                >
                  {bt("현재 레이어 + 정면 시트 → 선화·얼굴 복합(Hybrid) 동시 전송", "Send Layer + Front Sheet for Hybrid Lock")}
                </button>
              ) : null}
            </div>
          ) : null}
          <p className="text-xs leading-5 text-fg-2">{selected.commercialRights.rightsNoticeKo}</p>
          <label className="block space-y-1 text-xs text-fg-2">
            <span>{bt("선택 캐릭터 수정 요청", "Changes to this character")}</span>
            <textarea className={INPUT} rows={2} maxLength={1500} value={feedback} disabled={locked}
              onChange={(event) => {
                const text = event.target.value;
                setFeedbackDrafts((previous) => ({ ...previous, [selected.characterId]: { text, views: feedbackViews } }));
              }} />
          </label>
          <fieldset className="flex flex-wrap gap-3" disabled={locked}>
            <legend className="mb-1 text-xs font-semibold text-fg-2">{bt("수정할 구도", "Views to update")}</legend>
            {CHARACTER_TURNAROUND_VIEWS.map((view) => <label key={view} className="inline-flex min-h-11 min-w-11 items-center gap-2 text-sm text-fg">
              <input type="checkbox" checked={feedbackViews.includes(view)}
                onChange={(event) => {
                  const checked = event.target.checked;
                  setFeedbackDrafts((previous) => ({ ...previous, [selected.characterId]: { text: feedback,
                    views: checked ? [...feedbackViews, view] : feedbackViews.filter((item) => item !== view) } }));
                }} />
              {label(view)}
            </label>)}
          </fieldset>
          <p className="text-xs leading-5 text-fg-2">{bt("피드백에는 선택한 캐릭터의 기존 시트만 참고 이미지로 사용해요.", "Feedback uses only the selected character’s existing sheet as a reference.")}</p>
          <button type="button" className={BUTTON} disabled={disabled || !feedback.trim() || feedbackViews.length === 0}
            onClick={() => void props.onGenerate({
              characterId: selected.characterId, name: selected.name, brief: feedback.trim(),
              mode: "feedback", views: feedbackViews, references: [],
            })}>
            {bt("선택 구도 피드백 생성", "Generate feedback for selected views")}
          </button>
        </div>
      ) : <div className="mt-3 flex items-center gap-4">
        <div className="h-24 w-28 shrink-0">
          <WorkflowIllustration kind="character" decorative className="h-full" />
        </div>
        <p className="min-w-0 flex-1 text-sm text-fg-2">{bt("같은 인물로 이어 그려요.", "Keep your character consistent.")}</p>
      </div>}
      <details className="mt-3 border-t border-line">
        <summary className="min-h-11 cursor-pointer rounded-lg py-3 text-sm font-bold text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">{bt("새 캐릭터", "New character")}</summary>
        <div className="space-y-3 pt-2">
          <label className="block space-y-1 text-xs text-fg-2"><span>{bt("새 캐릭터 이름", "New character name")}</span>
            <input className={INPUT} value={name} maxLength={80} disabled={locked} onChange={(event) => setName(event.target.value)} />
          </label>
          <label className="block space-y-1 text-xs text-fg-2"><span>{bt("새 캐릭터 외형과 성격 설명", "New character appearance and personality")}</span>
            <textarea className={INPUT} rows={3} value={brief} maxLength={1500} disabled={locked}
              onChange={(event) => setBrief(event.target.value)} />
          </label>
          <label className="block space-y-1 text-xs text-fg-2"><span>{bt("선화·채색 참고 이미지 (최대 4장)", "Line-art or color references (up to four)")}</span>
            <input type="file" multiple accept="image/png,image/jpeg,image/webp" disabled={locked}
              className="min-h-11 w-full min-w-0 text-xs"
              onChange={(event) => {
                const files = Array.from(event.target.files ?? []);
                if (files.length > 0) void readReferences(files);
                event.currentTarget.value = "";
              }} />
          </label>
          {referenceNames.length > 0 ? <div className="flex flex-wrap items-center gap-2 text-xs text-fg-2">
            <span className="break-all">{referenceNames.join(" · ")}</span>
            <button type="button" className={BUTTON} disabled={locked}
              onClick={() => { setReferences([]); setReferenceNames([]); }}>{bt("참고 비우기", "Clear references")}</button>
          </div> : null}
          {referenceError ? <p role="alert" className="text-xs text-bad">{referenceError}</p> : null}
          <button type="button" className={BUTTON} disabled={disabled || !name.trim() || !brief.trim()}
            onClick={() => void props.onGenerate({
              characterId: null, name: name.trim(), brief: brief.trim(), mode: "initial", references,
            })}>{bt("3구도 시트 생성", "Generate three-view sheet")}</button>
        </div>
      </details>
      {props.generationDisabledReason ? <p className="mt-3 text-xs leading-5 text-fg-2">{props.generationDisabledReason}</p> : null}
    </section>
  );
}
