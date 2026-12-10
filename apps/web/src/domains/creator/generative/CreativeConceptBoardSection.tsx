import { Download, Layers, RotateCcw, ShieldCheck, Sliders } from "lucide-react";
import { useId, useMemo, useState } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

import type { CreativeImageReference, CreativeImageResult } from "./creative-image-engine";
import {
  buildContentProvenanceReceipt,
  compileConceptBoardDirection,
  CONCEPT_INGREDIENT_KIND_LABELS,
  CONCEPT_MOODBOARD_PRESETS,
  instantiateMoodboardPreset,
  type ConceptBoardIngredient,
  type ConceptIngredientKind,
} from "./concept-board-reference-steering";

const FIELD_CLS =
  "min-h-11 w-full min-w-0 rounded-xl border border-line bg-panel px-3 py-2 text-xs text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";
const BTN_CLS =
  "inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-xl border border-line bg-card px-3 py-2 text-xs font-semibold text-fg hover:bg-raised focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-45";

export interface CreativeConceptBoardSectionProps {
  readonly prompt: string;
  readonly references: readonly CreativeImageReference[];
  readonly selectedResult: CreativeImageResult | null;
  readonly locked: boolean;
  readonly onApplyPrompt: (nextPrompt: string) => void;
}

function downloadJson(json: string, filename: string): void {
  const blob = new Blob([json], { type: "application/json;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  globalThis.setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

/**
 * 무드보드 재료 조합 · 구도/화풍 참조 강도 스티어링 · C2PA 출처 영수증 제어 섹션.
 */
export function CreativeConceptBoardSection({
  prompt,
  references,
  selectedResult,
  locked,
  onApplyPrompt,
}: CreativeConceptBoardSectionProps) {
  const bt = useBilingual("CreativeConceptBoardSection");
  const uid = useId();
  const initialBoard = useMemo(
    () => instantiateMoodboardPreset(CONCEPT_MOODBOARD_PRESETS[0]!.id),
    [],
  );
  const [presetId, setPresetId] = useState<string>(initialBoard.preset.id);
  const [structureStrength, setStructureStrength] = useState<number>(
    initialBoard.preset.structureStrength,
  );
  const [styleStrength, setStyleStrength] = useState<number>(
    initialBoard.preset.styleStrength,
  );
  const [preserveSubjectLikeness, setPreserveSubjectLikeness] = useState(true);
  const [trainingOptOut, setTrainingOptOut] = useState(true);
  const [ingredients, setIngredients] = useState<readonly ConceptBoardIngredient[]>(
    initialBoard.ingredients,
  );
  const [customKind, setCustomKind] = useState<ConceptIngredientKind>("lighting");
  const [customLabel, setCustomLabel] = useState("");
  const [previousPrompt, setPreviousPrompt] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string>("");

  const steeringConfig = useMemo(
    () => ({
      structureStrength,
      styleStrength,
      preserveSubjectLikeness,
      trainingOptOut,
      ingredients,
    }),
    [ingredients, preserveSubjectLikeness, structureStrength, styleStrength, trainingOptOut],
  );

  const compiled = useMemo(
    () => compileConceptBoardDirection(prompt, steeringConfig),
    [prompt, steeringConfig],
  );

  const provenanceReceipt = useMemo(
    () =>
      selectedResult
        ? buildContentProvenanceReceipt({
            result: selectedResult,
            references,
            steering: steeringConfig,
          })
        : null,
    [references, selectedResult, steeringConfig],
  );

  const selectPreset = (nextId: string) => {
    const hydrated = instantiateMoodboardPreset(nextId);
    setPresetId(hydrated.preset.id);
    setStructureStrength(hydrated.preset.structureStrength);
    setStyleStrength(hydrated.preset.styleStrength);
    setIngredients(hydrated.ingredients);
    setStatusMessage(
      bt(
        `"${hydrated.preset.titleKo}" 재료 구성을 불러왔어요.`,
        `Loaded "${hydrated.preset.titleKo}" moodboard ingredients.`,
      ),
    );
  };

  const addCustomIngredient = () => {
    const trimmed = customLabel.trim();
    if (!trimmed || ingredients.length >= 6) return;
    setIngredients((prev) => [
      ...prev,
      {
        id: `custom-${crypto.randomUUID()}`,
        kind: customKind,
        labelKo: trimmed,
        directiveEn: `${CONCEPT_INGREDIENT_KIND_LABELS[customKind].en}: ${trimmed}`,
        weight: 0.8,
      },
    ]);
    setCustomLabel("");
    setStatusMessage(bt("무드보드 재료를 추가했어요.", "Added moodboard ingredient."));
  };

  const applyToPrompt = () => {
    setPreviousPrompt(prompt);
    onApplyPrompt(compiled.mergedPrompt);
    setStatusMessage(
      bt(
        "무드보드 재료와 구도·화풍 강도를 생성 지시문에 반영했어요.",
        "Applied moodboard ingredients and reference strengths to the prompt.",
      ),
    );
  };

  const undoApply = () => {
    if (previousPrompt === null) return;
    onApplyPrompt(previousPrompt);
    setPreviousPrompt(null);
    setStatusMessage(bt("이전 생성 지시문으로 되돌렸어요.", "Restored previous prompt."));
  };

  return (
    <details
      className="rounded-xl border border-line bg-panel/60 p-3 [word-break:keep-all]"
      data-testid="creative-concept-board-section"
    >
      <summary className="flex min-h-11 cursor-pointer items-center justify-between gap-2 text-sm font-semibold text-fg">
        <span className="inline-flex items-center gap-2">
          <Sliders size={16} aria-hidden="true" />
          {bt("무드보드 재료 · 구도·화풍 강도 · 출처 영수증", "Moodboard · structure/style strength · provenance")}
        </span>
        <span className="text-xs font-normal text-fg-2 tabular-nums">
          {Math.round(structureStrength * 100)}% / {Math.round(styleStrength * 100)}%
        </span>
      </summary>

      <div className="mt-3 space-y-3 border-t border-line pt-3">
        <div className="space-y-1.5">
          <label htmlFor={`${uid}-preset`} className="block text-xs font-semibold text-fg">
            {bt("컨셉 무드보드 프리셋", "Concept moodboard preset")}
          </label>
          <select
            id={`${uid}-preset`}
            className={FIELD_CLS}
            value={presetId}
            disabled={locked}
            onChange={(event) => selectPreset(event.target.value)}
          >
            {CONCEPT_MOODBOARD_PRESETS.map((item) => (
              <option key={item.id} value={item.id}>
                {item.titleKo}
              </option>
            ))}
          </select>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block space-y-1 text-xs text-fg">
            <span className="flex justify-between font-semibold">
              <span>{bt("구도·깊이 유지 강도", "Structure & depth strength")}</span>
              <span className="tabular-nums">{Math.round(structureStrength * 100)}%</span>
            </span>
            <input
              type="range"
              min={0.1}
              max={1}
              step={0.05}
              value={structureStrength}
              disabled={locked}
              aria-label={bt("구도·깊이 유지 강도", "Structure & depth strength")}
              className="min-h-11 w-full accent-accent"
              onChange={(event) => setStructureStrength(Number(event.target.value))}
            />
          </label>
          <label className="block space-y-1 text-xs text-fg">
            <span className="flex justify-between font-semibold">
              <span>{bt("화풍·필치 반영 강도", "Style & brushwork strength")}</span>
              <span className="tabular-nums">{Math.round(styleStrength * 100)}%</span>
            </span>
            <input
              type="range"
              min={0.1}
              max={1}
              step={0.05}
              value={styleStrength}
              disabled={locked}
              aria-label={bt("화풍·필치 반영 강도", "Style & brushwork strength")}
              className="min-h-11 w-full accent-accent"
              onChange={(event) => setStyleStrength(Number(event.target.value))}
            />
          </label>
        </div>

        <div className="grid gap-2 sm:grid-cols-2">
          <label className="flex min-h-11 items-center gap-2 rounded-xl border border-line bg-card px-3 text-xs text-fg">
            <input
              type="checkbox"
              checked={preserveSubjectLikeness}
              disabled={locked}
              onChange={(event) => setPreserveSubjectLikeness(event.target.checked)}
            />
            <span>{bt("인물 이목구비·의상 고정", "Lock character likeness & outfit")}</span>
          </label>
          <label className="flex min-h-11 items-center gap-2 rounded-xl border border-line bg-card px-3 text-xs text-fg">
            <input
              type="checkbox"
              checked={trainingOptOut}
              disabled={locked}
              onChange={(event) => setTrainingOptOut(event.target.checked)}
            />
            <span>{bt("AI 학습 제외 · C2PA 출처 기록", "No-training & C2PA receipt")}</span>
          </label>
        </div>

        <div className="space-y-2">
          <p className="flex items-center justify-between text-xs font-semibold text-fg">
            <span className="inline-flex items-center gap-1.5">
              <Layers size={14} aria-hidden="true" />
              {bt("조합 중인 보드 재료", "Active board ingredients")} ({ingredients.length}/6)
            </span>
          </p>
          <ul className="space-y-1.5" aria-label={bt("무드보드 재료 목록", "Moodboard ingredients")}>
            {ingredients.map((item) => (
              <li
                key={item.id}
                className="flex min-h-11 items-center justify-between gap-2 rounded-lg border border-line bg-card px-2.5 py-1.5 text-xs"
              >
                <span className="min-w-0 flex-1">
                  <strong className="mr-1.5 text-fg">
                    [{CONCEPT_INGREDIENT_KIND_LABELS[item.kind].ko}]
                  </strong>
                  <span className="text-fg-2">{item.labelKo}</span>
                </span>
                <button
                  type="button"
                  disabled={locked}
                  className={BTN_CLS}
                  aria-label={`${item.labelKo} 재료 제거`}
                  onClick={() =>
                    setIngredients((prev) => prev.filter((entry) => entry.id !== item.id))
                  }
                >
                  {bt("빼기", "Remove")}
                </button>
              </li>
            ))}
          </ul>

          <div className="grid gap-2 sm:grid-cols-[8.5rem_minmax(0,1fr)_auto]">
            <select
              aria-label={bt("새 재료 종류", "New ingredient kind")}
              className={FIELD_CLS}
              value={customKind}
              disabled={locked || ingredients.length >= 6}
              onChange={(event) => setCustomKind(event.target.value as ConceptIngredientKind)}
            >
              {(Object.keys(CONCEPT_INGREDIENT_KIND_LABELS) as ConceptIngredientKind[]).map(
                (key) => (
                  <option key={key} value={key}>
                    {CONCEPT_INGREDIENT_KIND_LABELS[key].ko}
                  </option>
                ),
              )}
            </select>
            <input
              type="text"
              aria-label={bt("새 무드보드 재료 설명", "New moodboard ingredient")}
              value={customLabel}
              maxLength={120}
              disabled={locked || ingredients.length >= 6}
              placeholder={bt("예: 비 젖은 유리창 보케 반사", "e.g. Rain-streaked window bokeh")}
              className={FIELD_CLS}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.nativeEvent.isComposing) {
                  event.preventDefault();
                  addCustomIngredient();
                }
              }}
              onChange={(event) => setCustomLabel(event.target.value)}
            />
            <button
              type="button"
              disabled={locked || !customLabel.trim() || ingredients.length >= 6}
              className={BTN_CLS}
              onClick={addCustomIngredient}
            >
              {bt("재료 추가", "Add")}
            </button>
          </div>
        </div>

        <p className="rounded-lg border border-line bg-card px-3 py-2 text-xs text-fg-2">
          {compiled.steeringSummaryKo}
        </p>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            data-testid="apply-concept-board-prompt-btn"
            disabled={locked}
            className={cn(BTN_CLS, "border-accent bg-accent-soft text-fg")}
            onClick={applyToPrompt}
          >
            {bt("지시문에 보드 설정 반영", "Apply board steering to prompt")}
          </button>
          {previousPrompt !== null ? (
            <button
              type="button"
              data-testid="undo-concept-board-prompt-btn"
              disabled={locked}
              className={BTN_CLS}
              onClick={undoApply}
            >
              <RotateCcw size={14} aria-hidden="true" />
              {bt("지시문 되돌리기", "Undo prompt")}
            </button>
          ) : null}
          {provenanceReceipt ? (
            <button
              type="button"
              data-testid="download-provenance-receipt-btn"
              className={BTN_CLS}
              onClick={() =>
                downloadJson(
                  JSON.stringify(provenanceReceipt, null, 2),
                  `toonstudio-provenance-${provenanceReceipt.resultId}.json`,
                )
              }
            >
              <ShieldCheck size={14} aria-hidden="true" />
              <Download size={14} aria-hidden="true" />
              {bt("선택 결과 C2PA 출처 영수증(.json)", "Download C2PA provenance JSON")}
            </button>
          ) : null}
        </div>

        {provenanceReceipt ? (
          <p className="text-xs text-fg-2" data-testid="concept-board-provenance-badge">
            {provenanceReceipt.disclosureLabelKo} · SHA-256{" "}
            <code className="tabular-nums">{provenanceReceipt.recipeSha256.slice(0, 12)}</code>
          </p>
        ) : null}
        {statusMessage ? (
          <p role="status" aria-live="polite" className="text-xs text-fg-2">
            {statusMessage}
          </p>
        ) : null}
      </div>
    </details>
  );
}
