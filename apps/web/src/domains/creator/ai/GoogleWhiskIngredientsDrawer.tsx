import { Check, ChevronDown, Copy, Download, ExternalLink, Layers } from "lucide-react";
import { useId, useMemo, useState } from "react";

import { copyText } from "@/shared/lib/copy-text";

import {
  GOOGLE_FLOW_URL,
  GOOGLE_WHISK_URL,
  WHISK_INGREDIENTS_POLICY,
  WHISK_INGREDIENTS_PREVIEW_SRC,
  WHISK_SCENE_LIGHTING_OPTIONS,
  WHISK_STYLE_FINISH_OPTIONS,
  WHISK_SUBJECT_SHEET_MODES,
  buildWhiskIngredientsPack,
  type WhiskIngredientSlotKind,
  type WhiskOptionSpec,
  type WhiskSceneLightingId,
  type WhiskStyleFinishId,
  type WhiskSubjectSheetMode,
} from "./google-whisk-ingredients-pack";

const CHIP_BTN_BASE =
  "inline-flex min-h-11 items-center justify-center rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-[background-color,border-color,color,transform] duration-150 enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none";
const ACTION_BTN_BASE =
  "inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border border-line bg-panel px-3 py-2 text-xs font-semibold text-fg transition-[background-color,border-color,color,transform] duration-150 hover:bg-raised enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none";
const INPUT_CLASS =
  "min-h-11 rounded-md border border-line bg-panel px-2.5 py-2 text-xs text-fg outline-none transition-colors placeholder:text-fg-3 focus:border-accent";

function triggerTextDownload(filename: string, content: string, mimeType: string): boolean {
  if (typeof document === "undefined" || typeof URL.createObjectURL !== "function") return false;
  const objectUrl = URL.createObjectURL(new Blob([content], { type: mimeType }));
  try {
    const anchor = document.createElement("a");
    anchor.href = objectUrl;
    anchor.download = filename;
    anchor.style.display = "none";
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    return true;
  } catch {
    return false;
  } finally {
    globalThis.setTimeout(() => URL.revokeObjectURL(objectUrl), 10_000);
  }
}

function PresetButtonGroup<TId extends string>({
  legend,
  options,
  selectedId,
  testIdPrefix,
  columnsClass,
  onSelect,
}: {
  readonly legend: string;
  readonly options: readonly WhiskOptionSpec<TId>[];
  readonly selectedId: TId;
  readonly testIdPrefix: string;
  readonly columnsClass: string;
  readonly onSelect: (id: TId) => void;
}) {
  return (
    <fieldset className="flex flex-col gap-1.5">
      <legend className="font-semibold text-fg">{legend}</legend>
      <div className={`grid gap-1.5 ${columnsClass}`}>
        {options.map((option) => {
          const active = selectedId === option.id;
          return (
            <button
              key={option.id}
              type="button"
              aria-pressed={active}
              data-testid={`${testIdPrefix}-${option.id}`}
              onClick={() => onSelect(option.id)}
              className={`${CHIP_BTN_BASE} ${
                active ? "border-accent bg-accent text-on-accent" : "border-line bg-panel text-fg-2 hover:bg-raised"
              }`}
            >
              {option.shortKo}
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}

export interface GoogleWhiskIngredientsDrawerProps {
  readonly initialCharacterName?: string;
  readonly initialCharacterNotes?: string;
}

/**
 * Google Whisk & Flow `/image` 3슬롯 재료(Subject · Scene · Style) 일관성 팩 접이식 서랍.
 * 기본 접힘 상태로 패널 레이아웃을 유지하며, 네트워크 호출·브라우저 저장소 쓰기를 하지 않는다.
 */
export function GoogleWhiskIngredientsDrawer({
  initialCharacterName,
  initialCharacterNotes,
}: GoogleWhiskIngredientsDrawerProps) {
  const nameInputId = useId();
  const notesInputId = useId();
  const sceneInputId = useId();

  const [nameOverride, setNameOverride] = useState<string | null>(null);
  const [notesOverride, setNotesOverride] = useState<string | null>(null);
  const [sceneDescription, setSceneDescription] = useState<string>(
    "오래된 목재 서가와 높은 아치형 창문이 놓인 조용한 북카페 골목",
  );
  const [sheetMode, setSheetMode] = useState<WhiskSubjectSheetMode>("4-view-turnaround");
  const [lighting, setLighting] = useState<WhiskSceneLightingId>("morning-sunlit");
  const [style, setStyle] = useState<WhiskStyleFinishId>("korea-ink-gouache");
  const [previewHidden, setPreviewHidden] = useState<boolean>(false);
  const [copiedTarget, setCopiedTarget] = useState<WhiskIngredientSlotKind | "combined" | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const characterNameValue = nameOverride ?? (initialCharacterName ?? "");
  const characterNotesValue = notesOverride ?? (initialCharacterNotes ?? "");

  const pack = useMemo(
    () => buildWhiskIngredientsPack({
      characterName: characterNameValue,
      characterNotes: characterNotesValue,
      sheetMode,
      sceneDescription,
      lighting,
      style,
    }),
    [characterNameValue, characterNotesValue, sheetMode, sceneDescription, lighting, style],
  );

  async function handleCopyPrompt(target: WhiskIngredientSlotKind | "combined", text: string, labelKo: string) {
    const ok = await copyText(text);
    setCopiedTarget(ok ? target : null);
    setStatusMessage(
      ok
        ? `${labelKo} 프롬프트를 클립보드에 복사했어요.`
        : "클립보드 복사를 브라우저가 차단했어요. 아래 영문 프롬프트를 직접 선택해 복사하세요.",
    );
  }

  function handleDownloadPack(kind: "md" | "json") {
    const filename = kind === "md" ? "toonstudio-whisk-ingredients-pack.md" : "toonstudio-whisk-ingredients-pack.json";
    const ok = triggerTextDownload(
      filename,
      kind === "md" ? pack.markdownExport : pack.jsonExport,
      kind === "md" ? "text/markdown;charset=utf-8" : "application/json;charset=utf-8",
    );
    setStatusMessage(ok ? `${filename} 파일을 내려받았어요.` : "이 환경에서는 파일 내려받기를 시작할 수 없어요.");
  }

  return (
    <details
      data-testid="whisk-ingredients-drawer"
      className="group rounded-lg border border-line bg-card/70 [word-break:keep-all]"
    >
      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 px-2.5 py-2 text-xs font-bold text-fg outline-none transition-colors hover:bg-raised/60 focus-visible:ring-2 focus-visible:ring-accent/45 [&::-webkit-details-marker]:hidden">
        <span className="inline-flex items-center gap-1.5">
          <Layers size={14} className="shrink-0 text-accent" aria-hidden />
          <span>Whisk · Flow 3슬롯 재료 일관성 팩</span>
        </span>
        <span className="inline-flex shrink-0 items-center gap-1.5 text-fg-3">
          <span className="rounded border border-line bg-panel px-1.5 py-0.5 text-[11px] font-semibold text-fg-2">
            계획 전용
          </span>
          <ChevronDown
            size={14}
            className="transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none"
            aria-hidden
          />
        </span>
      </summary>

      <div className="flex flex-col gap-2.5 border-t border-line p-2.5 text-xs text-fg-2">
        <p data-testid="whisk-policy-notice" className="rounded-md border border-line bg-panel/80 p-2 leading-relaxed text-fg-3">
          {WHISK_INGREDIENTS_POLICY.noticeKo}
        </p>

        {!previewHidden ? (
          <img
            src={WHISK_INGREDIENTS_PREVIEW_SRC}
            alt="Whisk와 Flow 3슬롯 재료(피사체·배경·화풍) 조합 예시"
            loading="lazy"
            data-testid="whisk-ingredients-preview-img"
            onError={() => setPreviewHidden(true)}
            className="w-full rounded-md object-cover outline-1 -outline-offset-1 outline-black/10 dark:outline-white/10"
          />
        ) : null}

        <div className="grid grid-cols-1 gap-2">
          <label htmlFor={nameInputId} className="flex flex-col gap-1">
            <span className="font-semibold text-fg">캐릭터 이름 (성인 오리지널 기준)</span>
            <input id={nameInputId} type="text" data-testid="whisk-character-name-input" value={characterNameValue} onChange={(e) => setNameOverride(e.target.value.slice(0, 60))} placeholder="예: 주인공 서진" className={INPUT_CLASS} />
          </label>
          <label htmlFor={notesInputId} className="flex flex-col gap-1">
            <span className="font-semibold text-fg">외형 · 의상 · 소품 고정 메모</span>
            <input id={notesInputId} type="text" data-testid="whisk-character-notes-input" value={characterNotesValue} onChange={(e) => setNotesOverride(e.target.value.slice(0, 240))} placeholder="예: 흑발 6:4 가르마, 올리브 롱코트, 왼손목 시계" className={INPUT_CLASS} />
          </label>
          <label htmlFor={sceneInputId} className="flex flex-col gap-1">
            <span className="font-semibold text-fg">배경 장소 설명 (2점 투시 빈 무대)</span>
            <input id={sceneInputId} type="text" data-testid="whisk-scene-input" value={sceneDescription} onChange={(e) => setSceneDescription(e.target.value.slice(0, 200))} placeholder="예: 오래된 목재 서가와 높은 창문이 놓인 북카페 골목" className={INPUT_CLASS} />
          </label>
        </div>

        <PresetButtonGroup legend="1. 피사체 시트 모드" options={WHISK_SUBJECT_SHEET_MODES} selectedId={sheetMode} testIdPrefix="whisk-sheet-mode" columnsClass="grid-cols-1 sm:grid-cols-3" onSelect={setSheetMode} />
        <PresetButtonGroup legend="2. 배경 시간대 조명" options={WHISK_SCENE_LIGHTING_OPTIONS} selectedId={lighting} testIdPrefix="whisk-lighting" columnsClass="grid-cols-2" onSelect={setLighting} />
        <PresetButtonGroup legend="3. 웹툰 화풍 마감" options={WHISK_STYLE_FINISH_OPTIONS} selectedId={style} testIdPrefix="whisk-style" columnsClass="grid-cols-2" onSelect={setStyle} />

        <div className="flex flex-col gap-2">
          {pack.slots.map((slot) => {
            const isCopied = copiedTarget === slot.kind;
            return (
              <section
                key={slot.kind}
                data-testid={`whisk-slot-${slot.kind}`}
                className="flex flex-col gap-1.5 rounded-lg border border-line bg-panel/70 p-2"
              >
                <div className="flex flex-wrap items-center justify-between gap-1">
                  <span className="font-bold text-fg">{slot.badgeLabel}</span>
                  <span className="rounded border border-line bg-card px-1.5 py-0.5 text-[11px] font-medium text-fg-3">
                    {slot.presetLabelKo}
                  </span>
                </div>
                <p className="leading-relaxed text-fg-3">{slot.guidanceKo}</p>
                <pre className="overflow-x-auto whitespace-pre-wrap rounded border border-line/80 bg-card/80 p-2 font-mono text-[11px] leading-relaxed text-fg">
                  {slot.promptEn}
                </pre>
                <button
                  type="button"
                  data-testid={`whisk-copy-slot-${slot.kind}`}
                  onClick={() => void handleCopyPrompt(slot.kind, slot.promptEn, slot.badgeLabel)}
                  className={ACTION_BTN_BASE}
                >
                  {isCopied ? <Check size={14} className="text-accent" aria-hidden /> : <Copy size={14} aria-hidden />}
                  <span>{isCopied ? `${slot.badgeLabel} 복사됨` : `${slot.badgeLabel} 프롬프트 복사`}</span>
                </button>
              </section>
            );
          })}
        </div>

        <button
          type="button"
          data-testid="whisk-copy-combined-btn"
          onClick={() => void handleCopyPrompt("combined", pack.combinedContinuityPromptEn, "Flow /image 통합")}
          className="inline-flex min-h-11 w-full items-center justify-center gap-1.5 rounded-lg bg-accent px-3 py-2 text-xs font-semibold text-on-accent transition-[background-color,transform] duration-150 hover:bg-accent/90 enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none"
        >
          {copiedTarget === "combined" ? <Check size={14} aria-hidden /> : <Copy size={14} aria-hidden />}
          <span>Flow /image 통합 연속성 프롬프트 복사</span>
        </button>

        <div className="grid grid-cols-2 gap-1.5">
          <button type="button" data-testid="whisk-download-md-btn" onClick={() => handleDownloadPack("md")} className={ACTION_BTN_BASE}>
            <Download size={14} aria-hidden />
            <span>.md 팩 저장</span>
          </button>
          <button type="button" data-testid="whisk-download-json-btn" onClick={() => handleDownloadPack("json")} className={ACTION_BTN_BASE}>
            <Download size={14} aria-hidden />
            <span>.json 팩 저장</span>
          </button>
        </div>

        <div className="grid grid-cols-2 gap-1.5">
          <a href={GOOGLE_WHISK_URL} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer" data-testid="whisk-external-link" className={ACTION_BTN_BASE}>
            <ExternalLink size={14} aria-hidden />
            <span>Google Whisk 열기</span>
          </a>
          <a href={GOOGLE_FLOW_URL} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer" data-testid="flow-external-link" className={ACTION_BTN_BASE}>
            <ExternalLink size={14} aria-hidden />
            <span>Google Flow 열기</span>
          </a>
        </div>

        {statusMessage ? (
          <p role="status" aria-live="polite" data-testid="whisk-drawer-status" className="rounded-md border border-accent/30 bg-accent/10 px-2.5 py-1.5 text-xs font-medium text-fg">
            {statusMessage}
          </p>
        ) : null}
      </div>
    </details>
  );
}
