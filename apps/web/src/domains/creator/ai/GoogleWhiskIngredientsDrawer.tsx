import { Check, ChevronDown, Copy, Download, ExternalLink, Layers } from "lucide-react";
import { useId, useMemo, useState } from "react";

import { copyText } from "@/shared/lib/copy-text";
import { useI18n } from "@/shared/lib/i18n";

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
  "inline-flex min-h-11 items-center justify-center rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-[background-color,border-color,color,transform] duration-150 enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";
const ACTION_BTN_BASE =
  "inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border border-line bg-panel px-3 py-2 text-xs font-semibold text-fg transition-[background-color,border-color,color,transform] duration-150 hover:bg-raised enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";
const INPUT_CLASS =
  "min-h-11 rounded-md border border-line bg-panel px-2.5 py-2 text-xs text-fg outline-none transition-colors placeholder:text-fg-3 focus:border-accent";

const OPTION_LABELS_EN: Readonly<Record<string, string>> = Object.freeze({
  "4-view-turnaround": "4-View Sheet",
  "6-expression-sheet": "6 Expressions",
  "action-key-poses": "3 Action Poses",
  "morning-sunlit": "Morning Sun",
  "golden-sunset": "Golden Sunset",
  "twilight-lantern": "Twilight Lantern",
  "rainy-night": "Rainy Night",
  "korea-ink-gouache": "Ink Gouache",
  "modern-cel-webtoon": "Modern Cel",
  "painterly-rofan": "Painterly",
  "noir-monochrome-ink": "Noir Ink",
});

const SLOT_LABELS_EN: Readonly<Record<WhiskIngredientSlotKind, string>> = Object.freeze({
  subject: "1. Subject",
  scene: "2. Scene",
  style: "3. Style",
});

const POLICY_NOTICE_EN =
  "Local plan-only pack. Zero auth, billing, or network calls. Flow /image uses 0 video credits; check your daily image allowance in Flow.";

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
  ko,
  onSelect,
}: {
  readonly legend: string;
  readonly options: readonly WhiskOptionSpec<TId>[];
  readonly selectedId: TId;
  readonly testIdPrefix: string;
  readonly columnsClass: string;
  readonly ko: boolean;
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
              {ko ? option.shortKo : (OPTION_LABELS_EN[option.id] ?? option.id)}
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
  const lang = useI18n((state) => state.lang);
  const ko = lang.startsWith("ko");
  const t = (koText: string, enText: string) => (ko ? koText : enText);

  const nameInputId = useId();
  const notesInputId = useId();
  const sceneInputId = useId();
  const drawerIdPrefix = useId();

  const [nameOverride, setNameOverride] = useState<string | null>(null);
  const [notesOverride, setNotesOverride] = useState<string | null>(null);
  const [sceneOverride, setSceneOverride] = useState<string | null>(null);
  const [sheetMode, setSheetMode] = useState<WhiskSubjectSheetMode>("4-view-turnaround");
  const [lighting, setLighting] = useState<WhiskSceneLightingId>("morning-sunlit");
  const [style, setStyle] = useState<WhiskStyleFinishId>("korea-ink-gouache");
  const [copiedTarget, setCopiedTarget] = useState<WhiskIngredientSlotKind | "combined" | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [openPromptSlots, setOpenPromptSlots] = useState<Readonly<Record<WhiskIngredientSlotKind, boolean>>>({
    subject: false,
    scene: false,
    style: false,
  });
  const [policyOpen, setPolicyOpen] = useState(false);

  const characterNameValue = nameOverride ?? (initialCharacterName ?? "");
  const characterNotesValue = notesOverride ?? (initialCharacterNotes ?? "");
  const sceneDescription =
    sceneOverride ?? (ko ? "목재 서가와 아치형 창문이 놓인 북카페 골목" : "Quiet bookshop alley with oak shelves and arched windows");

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

  async function handleCopyPrompt(target: WhiskIngredientSlotKind | "combined", text: string, label: string) {
    const ok = await copyText(text);
    setCopiedTarget(ok ? target : null);
    setStatusMessage(
      ok
        ? t(`${label} 프롬프트를 복사했어요.`, `Copied ${label} prompt.`)
        : t("클립보드 복사가 차단됐어요. 아래 프롬프트를 직접 복사하세요.", "Clipboard blocked. Copy the prompt below manually."),
    );
  }

  function handleDownloadPack(kind: "md" | "json") {
    const filename = kind === "md" ? "toonstudio-whisk-ingredients-pack.md" : "toonstudio-whisk-ingredients-pack.json";
    const ok = triggerTextDownload(
      filename,
      kind === "md" ? pack.markdownExport : pack.jsonExport,
      kind === "md" ? "text/markdown;charset=utf-8" : "application/json;charset=utf-8",
    );
    setStatusMessage(
      ok
        ? t(`${filename} 저장됨`, `Saved ${filename}`)
        : t("파일 저장을 시작할 수 없어요.", "Could not start file download."),
    );
  }

  return (
    <details
      data-testid="whisk-ingredients-drawer"
      className="group rounded-lg border border-line bg-card/70 [word-break:keep-all]"
    >
      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 px-2.5 py-2 text-xs font-bold text-fg outline-none transition-colors hover:bg-raised/60 focus-visible:ring-2 focus-visible:ring-accent/45 [&::-webkit-details-marker]:hidden">
        <span className="inline-flex items-center gap-1.5">
          <Layers size={14} className="shrink-0 text-accent" aria-hidden />
          <span>{t("Whisk · Flow 3슬롯 재료 팩", "Whisk & Flow 3-Slot Pack")}</span>
        </span>
        <span className="inline-flex shrink-0 items-center gap-1.5 text-fg-3">
          <span className="rounded bg-accent-soft px-1.5 py-0.5 text-xs font-bold text-accent">
            {t("3슬롯 고정", "3-Slot Lock")}
          </span>
          <ChevronDown
            size={14}
            className="transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none"
            aria-hidden
          />
        </span>
      </summary>

      <div className="flex flex-col gap-2.5 overscroll-contain border-t border-line p-2.5 text-xs text-fg-2">
        <span
          aria-hidden="true"
          data-testid="whisk-ingredients-banner"
          className="mb-3 block h-28 w-full rounded-2xl bg-raised bg-cover bg-center sm:h-32"
          style={{ backgroundImage: `url('${WHISK_INGREDIENTS_PREVIEW_SRC}')` }}
        />

        <div className="flex flex-wrap items-center justify-between gap-1.5">
          <p className="font-medium text-fg">
            {t("피사체·배경·화풍 3슬롯 프롬프트를 한 번에 묶어요.", "Lock Subject, Scene, and Style prompts in one pack.")}
          </p>
          <div className="flex flex-wrap gap-1">
            <span className="rounded-full bg-accent-soft px-2 py-0.5 text-xs font-bold text-accent">
              {t("3슬롯 고정", "3-Slot Lock")}
            </span>
            <span className="rounded-full border border-line bg-panel px-2 py-0.5 text-xs font-semibold text-fg-2 tabular-nums">
              {t("영상 크레딧 0", "0 Video Credits")}
            </span>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-2">
          <label htmlFor={nameInputId} className="flex flex-col gap-1">
            <span className="font-semibold text-fg">{t("캐릭터 이름", "Character Name")}</span>
            <input id={nameInputId} type="text" data-testid="whisk-character-name-input" value={characterNameValue} onChange={(e) => setNameOverride(e.target.value.slice(0, 60))} placeholder={t("예: 서진", "e.g., Seojin")} className={INPUT_CLASS} />
          </label>
          <label htmlFor={notesInputId} className="flex flex-col gap-1">
            <span className="font-semibold text-fg">{t("외형 · 의상 메모", "Appearance & Outfit")}</span>
            <input id={notesInputId} type="text" data-testid="whisk-character-notes-input" value={characterNotesValue} onChange={(e) => setNotesOverride(e.target.value.slice(0, 240))} placeholder={t("예: 흑발, 올리브 롱코트, 손목시계", "e.g., Dark hair, olive coat, watch")} className={INPUT_CLASS} />
          </label>
          <label htmlFor={sceneInputId} className="flex flex-col gap-1">
            <span className="font-semibold text-fg">{t("배경 장소", "Scene Backdrop")}</span>
            <input id={sceneInputId} type="text" data-testid="whisk-scene-input" value={sceneDescription} onChange={(e) => setSceneOverride(e.target.value.slice(0, 200))} placeholder={t("예: 목재 서가가 놓인 북카페 골목", "e.g., Bookshop alley with oak shelves")} className={INPUT_CLASS} />
          </label>
        </div>

        <PresetButtonGroup legend={t("1. 피사체", "1. Subject")} options={WHISK_SUBJECT_SHEET_MODES} selectedId={sheetMode} testIdPrefix="whisk-sheet-mode" columnsClass="grid-cols-1 sm:grid-cols-3" ko={ko} onSelect={setSheetMode} />
        <PresetButtonGroup legend={t("2. 조명", "2. Lighting")} options={WHISK_SCENE_LIGHTING_OPTIONS} selectedId={lighting} testIdPrefix="whisk-lighting" columnsClass="grid-cols-2" ko={ko} onSelect={setLighting} />
        <PresetButtonGroup legend={t("3. 화풍", "3. Style")} options={WHISK_STYLE_FINISH_OPTIONS} selectedId={style} testIdPrefix="whisk-style" columnsClass="grid-cols-2" ko={ko} onSelect={setStyle} />

        <div className="flex flex-col gap-2">
          {pack.slots.map((slot) => {
            const isCopied = copiedTarget === slot.kind;
            const slotLabel = ko ? slot.badgeLabel : SLOT_LABELS_EN[slot.kind];
            const promptOpen = openPromptSlots[slot.kind];
            const promptBodyId = `${drawerIdPrefix}-slot-prompt-${slot.kind}`;
            return (
              <section
                key={slot.kind}
                data-testid={`whisk-slot-${slot.kind}`}
                className="flex flex-col gap-1.5 rounded-lg border border-line bg-panel/70 p-2"
              >
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <span className="font-bold text-fg">{slotLabel}</span>
                  <button
                    type="button"
                    data-testid={`whisk-copy-slot-${slot.kind}`}
                    onClick={() => void handleCopyPrompt(slot.kind, slot.promptEn, slotLabel)}
                    className={ACTION_BTN_BASE}
                  >
                    {isCopied ? <Check size={14} className="text-accent" aria-hidden /> : <Copy size={14} aria-hidden />}
                    <span>{isCopied ? t("복사됨", "Copied") : t("복사", "Copy")}</span>
                  </button>
                </div>
                <div
                  data-testid={`whisk-slot-prompt-${slot.kind}`}
                  data-open={promptOpen ? "true" : "false"}
                  className="rounded border border-line/80 bg-card/80"
                >
                  <button
                    type="button"
                    aria-expanded={promptOpen}
                    aria-controls={promptBodyId}
                    onClick={() => setOpenPromptSlots((prev) => ({ ...prev, [slot.kind]: !prev[slot.kind] }))}
                    className="flex min-h-11 w-full cursor-pointer items-center justify-between gap-2 rounded px-2.5 text-left text-xs font-semibold text-fg-2 transition-colors duration-150 hover:bg-raised/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none"
                  >
                    <span>{t("영문 프롬프트 보기", "View English Prompt")}</span>
                    <ChevronDown
                      size={13}
                      className={`shrink-0 text-fg-3 transition-transform duration-150 motion-reduce:transition-none ${promptOpen ? "rotate-180" : ""}`}
                      aria-hidden
                    />
                  </button>
                  <pre
                    id={promptBodyId}
                    className={`overflow-x-auto overscroll-contain whitespace-pre-wrap border-t border-line/70 p-2 font-mono text-xs leading-relaxed text-fg ${promptOpen ? "" : "hidden"}`}
                  >
                    {slot.promptEn}
                  </pre>
                </div>
              </section>
            );
          })}
        </div>

        <button
          type="button"
          data-testid="whisk-copy-combined-btn"
          onClick={() => void handleCopyPrompt("combined", pack.combinedContinuityPromptEn, t("Flow /image 통합", "Flow /image Combined"))}
          className="inline-flex min-h-11 w-full items-center justify-center gap-1.5 rounded-lg bg-accent px-3 py-2 text-xs font-semibold text-on-accent transition-[background-color,transform] duration-150 hover:bg-accent/90 enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        >
          {copiedTarget === "combined" ? <Check size={14} aria-hidden /> : <Copy size={14} aria-hidden />}
          <span>{t("Flow /image 통합 프롬프트 복사", "Copy Flow /image Combined Prompt")}</span>
        </button>

        <div className="grid grid-cols-2 gap-1.5">
          <button type="button" data-testid="whisk-download-md-btn" onClick={() => handleDownloadPack("md")} className={ACTION_BTN_BASE}>
            <Download size={14} aria-hidden />
            <span>{t(".md 저장", "Save .md")}</span>
          </button>
          <button type="button" data-testid="whisk-download-json-btn" onClick={() => handleDownloadPack("json")} className={ACTION_BTN_BASE}>
            <Download size={14} aria-hidden />
            <span>{t(".json 저장", "Save .json")}</span>
          </button>
        </div>

        <div className="grid grid-cols-2 gap-1.5">
          <a href={GOOGLE_WHISK_URL} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer" data-testid="whisk-external-link" className={ACTION_BTN_BASE}>
            <ExternalLink size={14} aria-hidden />
            <span>{t("Whisk 열기", "Open Whisk")}</span>
          </a>
          <a href={GOOGLE_FLOW_URL} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer" data-testid="flow-external-link" className={ACTION_BTN_BASE}>
            <ExternalLink size={14} aria-hidden />
            <span>{t("Flow 열기", "Open Flow")}</span>
          </a>
        </div>

        <div
          data-testid="whisk-policy-details"
          data-open={policyOpen ? "true" : "false"}
          className="rounded-md border border-line bg-panel/80"
        >
          <button
            type="button"
            aria-expanded={policyOpen}
            aria-controls={`${drawerIdPrefix}-policy-body`}
            onClick={() => setPolicyOpen((prev) => !prev)}
            className="flex min-h-11 w-full cursor-pointer items-center justify-between gap-2 rounded-md px-2.5 text-left text-xs font-semibold text-fg-2 transition-colors duration-150 hover:bg-raised/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none"
          >
            <span>{t("로컬 계획 전용 · 크레딧 안내", "Plan-Only · Credits Note")}</span>
            <ChevronDown
              size={13}
              className={`shrink-0 text-fg-3 transition-transform duration-150 motion-reduce:transition-none ${policyOpen ? "rotate-180" : ""}`}
              aria-hidden
            />
          </button>
          <p
            id={`${drawerIdPrefix}-policy-body`}
            data-testid="whisk-policy-notice"
            className={`border-t border-line p-2 text-xs leading-relaxed text-fg-3 ${policyOpen ? "" : "hidden"}`}
          >
            {ko ? WHISK_INGREDIENTS_POLICY.noticeKo : POLICY_NOTICE_EN}
          </p>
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
