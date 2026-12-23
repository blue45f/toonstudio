/**
 * StudioAiStoryboardDirectorSection.tsx
 *
 * AI 슈퍼 스위트 탭 4(콘티 자동 디렉터) — 대본, 화풍 프롬프트(fal 학습 LoRA·프리셋을 7:3으로 섞기), 장르와 핵심 갈등,
 * 컷 구도, 세로 스크롤 미리보기, 컷마다의 대사 추천과 번역을 묶는 섹션. 콘티는 모델을 부르지 않는 로컬 규칙으로 만들고
 * (REA 12에서 근거 없는 일관성 점수·스트로크 신뢰도 표시와 권장 LoRA/CFG 수치를 걷어 냈다), 대사 번역만 단추를 누를 때 서버 AI를 부른다.
 */
import { BookOpen, ChevronRight, Clapperboard, Compass, Download, MessageSquareQuote, Palette } from "lucide-react";
import { Fragment, useMemo, useRef, useState, type ReactElement } from "react";

import { BubbleLengthHint } from "../lettering/BubbleLengthHint";
import { formatDialogueSuggestionLine, recommendLocalDialogueCandidates } from "../lettering/studio-dialogue-suggest-local";
import type { DialogueSuggestionCandidate } from "../lettering/studio-dialogue-suggest";
import { CUT_CAMERA_ANGLE_LABELS, CUT_EMOTION_LABELS, CUT_SHOT_SCALE_LABELS } from "../assistant/webtoon-cut-vocabulary";
import { STUDIO_EASE, STUDIO_FOCUS_RING, STUDIO_TOUCH_TARGET } from "../studio-panel-ui";
import type { StudioCopyFeedbackStatus } from "../workspace/use-studio-copy-feedback";

import {
  bindLoraJobAsArtistStyle,
  readCutLines,
  STORYBOARD_ROUGH_SKETCH_PRESETS,
  StudioAiStoryboardDirector,
  type StoryboardArtistStyleBinding,
  type StoryboardRoughSketchPresetId,
} from "./studio-ai-storyboard-director";
import { writeCutDirection } from "./assist/script-cut-directions";
import { readScriptCuts, replaceCutDialogue, stripNoteMark } from "./assist/script-cut-lines";
import { SCRIPT_NOTATION_EXAMPLES } from "./assist/script-cut-notation";
import { PANEL_CARD_CLASS, TEXT_FIELD_CLASS } from "./studio-ai-super-suite-options";
import { blendArtistStyleModels, buildArtistStyleDnaProfile, BUILTIN_ARTIST_STYLE_PRESET_LABELS, BUILTIN_ARTIST_STYLE_PRESETS } from "./studio-artist-style-dna";
import { listCompletedStudioStyleModels } from "./studio-lora-training";
import { useStudioLoraModelLibrary } from "./use-studio-lora-model-library";
import { StudioAiSuiteInputNeeded, StudioCopyTextButton } from "./StudioAiSuperSuiteControls";
import { ContiLineTranslation, StudioContiDialogueTranslator } from "./StudioContiDialogueTranslator";
import { StudioContiScrollSimulatorStrip } from "./StudioContiScrollSimulatorStrip";
import { StudioContiSheetExportBar } from "./StudioContiSheetExportBar";
import { StudioGameDialogueExport } from "./StudioGameDialogueExport";
import { StudioWebtoonMasterPipelineCard } from "./StudioWebtoonMasterPipelineCard";
import { useAppendScriptLine } from "./use-append-script-line";
import { useContiTranslation } from "./use-conti-translation";

import type { StudioStoryWorkspaceProps } from "./StudioStoryWorkspace";

import { downloadTextFile } from "@/shared/components/contract-review/contract-review-export";
import { useI18n, useT } from "@/shared/lib/i18n";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

import "./studio-lora-style-i18n";

const GENRES: readonly (readonly [ko: string, en: string])[] = [
  ["판타지", "Fantasy"],
  ["로맨스", "Romance"],
  ["로판", "Romance fantasy"],
  ["액션", "Action"],
  ["스릴러", "Thriller"],
  ["일상", "Slice of life"],
];
const COMPOSITION_COPY_EN: Readonly<Record<StoryboardRoughSketchPresetId, readonly [label: string, summary: string]>> = {
  "center-focus": ["Centered focus", "Put the face and eyes near the top center to draw readers into the emotion"],
  "diagonal-action": ["Diagonal action", "Run the motion from lower left to upper right for impact and speed"],
  "low-horizon-hero": ["Low-angle hero", "Lower the horizon and look up at the character to show power and resolve"],
  "high-angle-isolation": ["High-angle isolation", "Look down from above to show the space and how alone the character is"],
  "two-shot-dialogue": ["Two people face to face", "Cross their gazes and leave room for bubbles in the middle"],
  "split-reaction": ["Extreme reaction", "Crop tightly to the eyes, fingertips, or lips to build suspense"],
};
/** 주 화풍 목록의 묶음 — fal에서 학습을 마친 LoRA(결과 파일 주소가 있다)와 화풍 프롬프트 프리셋을 나눠 보인다. */
const STYLE_GROUPS: ReadonlyArray<{ readonly id: string; readonly trained: boolean; readonly label: readonly [key: string, ko: string] }> = [
  { id: "trained", trained: true, label: ["studio.loraStyle.director.trainedGroup", "fal 학습 LoRA"] },
  { id: "preset", trained: false, label: ["studio.loraStyle.director.presetGroup", "화풍 프롬프트 프리셋"] },
];

export interface StudioAiStoryboardDirectorSectionProps extends Pick<StudioStoryWorkspaceProps, "workspaceId" | "onOpenScenes" | "onGenerateStory"> {
  readonly idPrefix: string;
  readonly scriptInput: string;
  /** 작가가 입력칸에서 직접 고칠 때 부른다. */
  readonly onScriptInputChange: (next: string) => void;
  /** 단추가 대본을 바꿀 때 부른다. 부모가 바꾸기 전 대본을 남긴다. */
  readonly onApplyScript: (next: string) => void;
  readonly statusForCopy: (id: string) => StudioCopyFeedbackStatus | null;
  readonly onCopy: (id: string, text: string) => void;
  readonly onApplyPrompt?: (prompt: string) => void;
  readonly onSendCutToStyleFilter?: (sceneSummary: string) => void;
  readonly onSendDialogueToEmotionLab?: (dialogueText: string) => void;
}

export function StudioAiStoryboardDirectorSection({
  idPrefix, scriptInput, onScriptInputChange, onApplyScript, statusForCopy, onCopy, onApplyPrompt,
  onSendCutToStyleFilter, onSendDialogueToEmotionLab, workspaceId, onOpenScenes, onGenerateStory,
}: StudioAiStoryboardDirectorSectionProps): ReactElement {
  const t = useT();
  const bt = useBilingual("StudioAiStoryboardDirectorSection");
  const lang = useI18n((state) => state.lang);
  const storyboardDirector = useMemo(() => new StudioAiStoryboardDirector(), []);

  const loraJobs = useStudioLoraModelLibrary();
  const availableArtistStyles = useMemo<readonly StoryboardArtistStyleBinding[]>(() => {
    const trained = listCompletedStudioStyleModels(loraJobs).map((job) => bindLoraJobAsArtistStyle(job));
    return [...trained, ...BUILTIN_ARTIST_STYLE_PRESETS];
  }, [loraJobs]);

  // 작가가 직접 학습한 화풍만 처음부터 고른다. 고르지 않은 프리셋을 그림 프롬프트에 넣지 않는다.
  const [selectedStyleModelId, setSelectedStyleModelId] = useState(availableArtistStyles.find((style) => style.loraFileUrl)?.modelId ?? "");
  const [secondaryStyleModelId, setSecondaryStyleModelId] = useState("");
  const [selectedSketchPresetId, setSelectedSketchPresetId] = useState<StoryboardRoughSketchPresetId | "">("");
  const [sceneNote, setSceneNote] = useState("");
  const sceneNoteRef = useRef<HTMLInputElement>(null);
  const [creatorLevel, setCreatorLevel] = useState<"aspiring" | "pro">("aspiring");
  const [targetLocale, setTargetLocale] = useState<"ko" | "en" | "ja" | "es">("ko");
  const [chosenGenre, setChosenGenre] = useState("");
  const [coreConflict, setCoreConflict] = useState("");
  const [expandedCutDialogueNum, setExpandedCutDialogueNum] = useState<number | null>(null);
  const [gameFileOpen, setGameFileOpen] = useState(false);
  const [scriptDownloadFailed, setScriptDownloadFailed] = useState(false);

  const primaryArtistStyle = useMemo(
    () => availableArtistStyles.find((item) => item.modelId === selectedStyleModelId) ?? null,
    [availableArtistStyles, selectedStyleModelId],
  );
  const secondaryArtistStyle = useMemo(
    () => availableArtistStyles.find((item) => item.modelId === secondaryStyleModelId) ?? null,
    [availableArtistStyles, secondaryStyleModelId],
  );

  const blendedStyleBinding = useMemo(() => {
    if (!primaryArtistStyle || !secondaryArtistStyle || primaryArtistStyle.modelId === secondaryArtistStyle.modelId) {
      return null;
    }
    return blendArtistStyleModels(primaryArtistStyle, secondaryArtistStyle, { primaryWeight: 0.7, secondaryWeight: 0.3 });
  }, [primaryArtistStyle, secondaryArtistStyle]);

  const activeArtistStyle = blendedStyleBinding ?? primaryArtistStyle ?? secondaryArtistStyle;
  /** 내장 프리셋은 현재 화면 언어의 이름으로, 학습한 LoRA는 작가가 붙인 이름 그대로 보인다. */
  const styleLabel = (style: StoryboardArtistStyleBinding) => {
    const preset = BUILTIN_ARTIST_STYLE_PRESET_LABELS[style.modelId ?? ""];
    return preset ? t(...preset) : style.artistLabel;
  };
  const blendLabel = blendedStyleBinding && primaryArtistStyle && secondaryArtistStyle ? `${styleLabel(primaryArtistStyle)} × ${styleLabel(secondaryArtistStyle)}` : null;
  const styleDnaProfile = useMemo(
    () => (activeArtistStyle ? buildArtistStyleDnaProfile(activeArtistStyle) : null),
    [activeArtistStyle],
  );

  const composition = STORYBOARD_ROUGH_SKETCH_PRESETS.find(({ id }) => id === selectedSketchPresetId);
  // 대본이 비면 구도를 설명하는 글이 컷이 된다. 작가가 쓰지 않은 컷을 만들지 않도록 구도를 넘기지 않는다.
  const defaultSketch = useMemo(
    () => (selectedSketchPresetId && readScriptCuts(scriptInput).length > 0 ? { presetId: selectedSketchPresetId } : null),
    [selectedSketchPresetId, scriptInput],
  );

  const storyboardResult = useMemo(
    () =>
      storyboardDirector.direct(scriptInput, {
        artistStyle: activeArtistStyle,
        defaultSketch,
        creatorLevel,
        targetLocale,
      }),
    [storyboardDirector, scriptInput, activeArtistStyle, defaultSketch, creatorLevel, targetLocale],
  );

  const translation = useContiTranslation(storyboardResult.cuts, targetLocale);

  const plannedStoryboard = useMemo(() => {
    if (storyboardResult.totalCuts === 0) return null;
    try {
      return storyboardDirector.toStudioStoryboardPlan(storyboardResult);
    } catch {
      return null;
    }
  }, [storyboardDirector, storyboardResult]);

  const scriptReady = storyboardResult.totalCuts > 0;

  const appendScriptLine = useAppendScriptLine(scriptInput, onApplyScript);
  const sceneToAdd = stripNoteMark(sceneNote);
  const addSceneCut = () => {
    appendScriptLine(composition
      ? writeCutDirection(sceneToAdd, 1, { kind: "shot", shotScale: composition.shotScale, cameraAngle: composition.cameraAngle }, lang === "ko" ? "ko" : "en")
      : sceneToAdd);
    setSceneNote("");
    // 단추가 꺼지면 초점을 잃으므로, 이어서 다음 장면을 적을 수 있게 입력칸으로 옮긴다.
    sceneNoteRef.current?.focus();
  };

  const applyDialogueCandidateToCut = (cutNumber: number, candidate: DialogueSuggestionCandidate) => {
    onApplyScript(replaceCutDialogue(scriptInput, cutNumber, candidate.text, candidate.kind === "narration" ? "narration" : "dialogue"));
  };

  return (
    <div className="flex flex-col gap-4">
      {/* 1. 대본 / 지문 입력 */}
      <div className={PANEL_CARD_CLASS}>
        <label htmlFor={`${idPrefix}-script`} className="text-xs font-bold text-fg">
          대본 / 시나리오 줄글 입력
        </label>
        <textarea
          id={`${idPrefix}-script`}
          rows={4}
          value={scriptInput}
          onChange={(e) => onScriptInputChange(e.target.value)}
          placeholder="한 줄이 한 컷이 돼요. 장면을 줄바꿈으로 나눠 적어 주세요."
          aria-invalid={!scriptReady}
          aria-describedby={scriptReady ? `${idPrefix}-script-notes` : `${idPrefix}-script-notes ${idPrefix}-script-error`}
          className={cn(TEXT_FIELD_CLASS, "resize-none font-mono")}
        />
        <div id={`${idPrefix}-script-notes`} className="flex flex-col gap-0.5 text-xs text-fg-3 [word-break:keep-all]">
          <p>
            {bt(
              "{examples}처럼 적으면 대사와 속마음, 나레이션, 효과음을 나눠 읽어요. 나머지 글은 그릴 장면으로 봐요.",
              "Write lines like {examples} to keep dialogue, inner voice, narration and sound effects apart. Everything else is read as the scene to draw.",
            ).replace("{examples}", () => Object.values(SCRIPT_NOTATION_EXAMPLES[lang === "ko" ? "ko" : "en"]).map((line) => `‘${line}’`).join(", "))}
          </p>
          <p>{bt("※로 시작하는 줄은 작업 메모예요. 컷으로 세지 않아요.", "Lines that start with ※ are working notes. They are not counted as cuts.")}</p>
          <p>{bt("이 대본은 현재 열린 원고에서만 이어져요. 새로고침하거나 원고를 닫기 전에 원본을 저장해 주세요.", "This script stays in the open document only. Save the original before refreshing or closing the document.")}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={scriptInput.length === 0}
            onClick={() => setScriptDownloadFailed(!downloadTextFile("storyboard-script.txt", scriptInput, "text/plain;charset=utf-8"))}
            className={cn("inline-flex min-h-11 items-center gap-1 rounded-lg border border-line bg-card px-3 text-xs font-semibold text-fg hover:bg-raised disabled:opacity-50", STUDIO_FOCUS_RING)}
          >
            <Download size={14} aria-hidden="true" />{bt("원본 대본 저장 (.txt)", "Save original script (.txt)")}
          </button>
          {scriptDownloadFailed && <p role="alert" className="text-xs text-bad">{bt("파일을 저장하지 못했어요. 입력칸의 대본을 직접 복사해 주세요.", "Could not save the file. Copy your script directly from the text box.")}</p>}
        </div>
        {!scriptReady && (
          <p
            id={`${idPrefix}-script-error`}
            className="rounded-md border border-bad/35 bg-bad/10 px-2 py-1 text-xs font-semibold text-bad"
          >
            대본이 비어 있어요. 컷으로 나눌 문장을 한 줄 이상 적어 주세요.
          </p>
        )}
      </div>

      {/* 2. 화풍 바인딩(fal 학습 LoRA·화풍 프롬프트 프리셋) & 화풍 프롬프트 요약 & 창작자 모드 */}
      <div className={PANEL_CARD_CLASS}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="flex items-center gap-1.5 text-xs font-bold text-fg">
              <Palette size={14} className="text-accent" aria-hidden />
              {t("studio.loraStyle.director.title", "작가 화풍 프롬프트 & 창작 지원 모드")}
            </span>
            <span
              data-testid="storyboard-ai-engine-mode-badge"
              className="rounded-full border border-accent/40 bg-accent-soft px-2 py-0.5 text-xs font-bold text-accent"
            >
              {t("studio.loraStyle.director.engineBadge", "로컬 규칙 콘티 (모델 호출 없음)")}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-1" role="group" aria-label="창작자 모드">
            {([{ id: "aspiring", label: "미래 웹툰작가 코칭" }, { id: "pro", label: "전문 작가 프로덕션" }] as const).map((mode) => (
              <button key={mode.id} type="button" aria-pressed={creatorLevel === mode.id} onClick={() => setCreatorLevel(mode.id)}
                className={cn("rounded-lg border px-2.5 py-1 text-xs font-bold", STUDIO_EASE, STUDIO_FOCUS_RING, creatorLevel === mode.id ? "border-accent bg-accent-soft text-accent" : "border-line bg-card text-fg-2 hover:bg-raised")}>{mode.label}</button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          <label className="flex flex-col gap-1 text-xs font-semibold text-fg-2">
            {t("studio.loraStyle.director.primaryLabel", "주 화풍 (fal 학습 LoRA · 화풍 프롬프트 프리셋)")}
            <select
              aria-label={t("studio.loraStyle.director.primarySelect", "주 화풍 선택")}
              value={selectedStyleModelId}
              onChange={(e) => setSelectedStyleModelId(e.target.value)}
              className={cn(TEXT_FIELD_CLASS, STUDIO_TOUCH_TARGET)}
            >
              <option value="">{bt("화풍을 정하지 않음", "No style chosen")}</option>
              {STYLE_GROUPS.map((group) => {
                const styles = availableArtistStyles.filter((style) => Boolean(style.loraFileUrl) === group.trained);
                return styles.length > 0 ? (
                  <optgroup key={group.id} label={t(...group.label)}>
                    {styles.map((style) => (
                      <option key={style.modelId ?? style.triggerWord} value={style.modelId ?? ""}>
                        {styleLabel(style)} ({style.triggerWord})
                      </option>
                    ))}
                  </optgroup>
                ) : null;
              })}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-xs font-semibold text-fg-2">
            {t("studio.loraStyle.director.secondaryLabel", "보조 화풍 (선택 · 프롬프트 가중치 7:3)")}
            <select
              aria-label={t("studio.loraStyle.director.secondarySelect", "보조 화풍 선택")}
              value={secondaryStyleModelId}
              onChange={(e) => setSecondaryStyleModelId(e.target.value)}
              className={cn(TEXT_FIELD_CLASS, STUDIO_TOUCH_TARGET)}
            >
              <option value="">{t("studio.loraStyle.director.noSecondary", "섞지 않음 (주 화풍만)")}</option>
              {availableArtistStyles.map((style) => (
                <option key={`sec-${style.modelId ?? style.triggerWord}`} value={style.modelId ?? ""}>
                  {styleLabel(style)}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-xs font-semibold text-fg-2">
            글로벌 K-콘텐츠 연재 타깃 언어 (말풍선 여백 자동 보정)
            <select
              aria-label="글로벌 K-콘텐츠 연재 타깃 언어"
              value={targetLocale}
              onChange={(e) => setTargetLocale(e.target.value as "ko" | "en" | "ja" | "es")}
              className={cn(TEXT_FIELD_CLASS, STUDIO_TOUCH_TARGET)}
            >
              <option value="ko">한국어 원고 기준 (KO)</option>
              <option value="en">글로벌 영어 연재 (EN · 말풍선 여유 +4%)</option>
              <option value="ja">일본어 연재 (JA · 세로/가로 식자 여유)</option>
              <option value="es">스페인어·글로벌 연재 (ES · 말풍선 여유 +4%)</option>
            </select>
          </label>
        </div>

        {/* 콘티는 화풍을 프롬프트로만 반영한다: fal 학습 LoRA를 골라도 가중치 파일은 불러오지 않고 트리거 워드만 넣는다. */}
        {primaryArtistStyle?.loraFileUrl || secondaryArtistStyle?.loraFileUrl ? (
          <p data-testid="storyboard-trained-lora-hint" className="rounded-lg border border-line bg-card px-2.5 py-1.5 text-xs leading-relaxed text-fg-2 [word-break:keep-all]">
            {t("studio.loraStyle.director.trainedHint", "fal 학습 LoRA를 골라도 이 콘티는 컷 프롬프트에 그 트리거 워드만 넣어요. 프롬프트를 배경·캐릭터 생성기로 보내도 LoRA 파일은 불러오지 않으니, 학습한 LoRA로 그리려면 AI 도구 '캐릭터'의 '캐릭터·화풍 학습 (LoRA)'에서 '학습 모델로 생성'을 쓰세요.")}
          </p>
        ) : null}

        {styleDnaProfile ? (
          <div
            data-testid="artist-style-dna-summary"
            className="rounded-lg border border-line bg-card px-2.5 py-1.5 text-xs tabular-nums text-fg-2"
          >
            <span className="font-bold text-accent">{t("studio.loraStyle.director.summaryTitle", "화풍 프롬프트 요약:")}</span>{" "}
            {styleDnaProfile.summaryKo}
            {blendLabel ? ` · ${t("studio.loraStyle.director.summaryWeights", { label: blendLabel }, "프롬프트 가중치 7:3 ({label})")}` : ""}
          </div>
        ) : null}
      </div>

      {/* 3. 장르와 핵심 갈등 */}
      <div className={PANEL_CARD_CLASS}>
        <span className="flex items-center gap-1.5 text-xs font-bold text-fg">
          <BookOpen size={14} className="shrink-0 text-accent" aria-hidden />
          {bt("이 화의 장르와 핵심 갈등", "Genre and core conflict of this episode")}
        </span>
        <p className="text-xs text-fg-2 [word-break:keep-all]">
          {bt("아래 예시와 AI 도구가 함께 읽어요. 비워 둬도 돼요.", "The samples and AI tools below read these. You can leave them empty.")}
        </p>
        <div role="group" aria-label={bt("이 화의 장르", "Genre")} className="flex flex-wrap gap-1.5">
          {GENRES.map(([ko, en]) => (
            <button key={ko} type="button" aria-pressed={chosenGenre === ko} onClick={() => setChosenGenre((current) => (current === ko ? "" : ko))}
              className={cn("inline-flex min-h-11 items-center rounded-lg border px-3 text-xs font-bold", STUDIO_EASE, STUDIO_FOCUS_RING, chosenGenre === ko ? "border-accent bg-accent-soft text-accent" : "border-line bg-card text-fg-2 hover:bg-raised")}>{bt(ko, en)}</button>
          ))}
        </div>
        <label className="flex flex-col gap-1 text-xs font-semibold text-fg-2">
          {bt("핵심 갈등", "Core conflict")}
          <input
            type="text"
            value={coreConflict}
            onChange={(e) => setCoreConflict(e.target.value)}
            placeholder={bt("예: 정체를 숨긴 전학생과 마주친 방과 후 교실", "Example: running into a transfer student with a secret identity after class")}
            className={cn(TEXT_FIELD_CLASS, STUDIO_TOUCH_TARGET)}
          />
        </label>
      </div>

      {/* 4. 컷 구도와 장면 메모 */}
      <div className={PANEL_CARD_CLASS}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="flex items-center gap-1.5 text-xs font-bold text-fg">
            <Compass size={14} className="shrink-0 text-accent" aria-hidden />
            {bt("컷 구도", "Cut composition")}
          </span>
          {composition ? (
            <button
              type="button"
              onClick={() => setSelectedSketchPresetId("")}
              className={cn("inline-flex min-h-11 items-center rounded-lg border border-line bg-card px-3 text-xs font-bold text-fg-2 hover:bg-raised", STUDIO_EASE, STUDIO_FOCUS_RING)}
            >
              {bt("고른 구도 빼기", "Clear the composition")}
            </button>
          ) : null}
        </div>
        <p className="text-xs leading-relaxed text-fg-2 [word-break:keep-all]">
          {bt(
            "구도를 고르면 대본에 [클로즈업]처럼 샷이나 앵글을 적지 않은 모든 컷에 써요. 아래에 장면을 적어 추가하면 그 컷에 구도를 함께 적어 둬요.",
            "The composition you pick is used for every cut that has no shot or angle of its own in the script, such as [CU]. When you add a scene below, the composition is written on that cut.",
          )}
        </p>

        <div
          role="group"
          aria-label={bt("컷 구도", "Cut composition")}
          className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,max(9rem,30%)),1fr))] gap-1.5"
        >
          {STORYBOARD_ROUGH_SKETCH_PRESETS.map((preset) => {
            const isSelected = selectedSketchPresetId === preset.id;
            const [shot, angle] = [CUT_SHOT_SCALE_LABELS[preset.shotScale], CUT_CAMERA_ANGLE_LABELS[preset.cameraAngle]];
            const [labelEn, summaryEn] = COMPOSITION_COPY_EN[preset.id];
            return (
              <button
                key={preset.id}
                type="button"
                aria-pressed={isSelected}
                onClick={() => setSelectedSketchPresetId(isSelected ? "" : preset.id)}
                className={cn(
                  "flex min-h-11 flex-col gap-0.5 rounded-lg border p-2 text-left text-xs [overflow-wrap:anywhere] [word-break:keep-all]",
                  STUDIO_EASE,
                  STUDIO_FOCUS_RING,
                  isSelected ? "border-accent bg-accent-soft text-fg" : "border-line bg-card text-fg-2 hover:bg-raised",
                )}
              >
                <span className={cn("font-bold", isSelected && "text-accent")}>{bt(preset.label, labelEn)}</span>
                <span>{`${bt(shot.ko, shot.en)} · ${bt(angle.ko, angle.en)}`}</span>
                <span className="text-fg-3">{bt(preset.summary, summaryEn)}</span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-end gap-2">
          <label className="flex min-w-[min(100%,15rem)] flex-1 flex-col gap-1 text-xs font-semibold text-fg-2">
            {bt("그릴 장면 메모", "Scene to draw")}
            <input
              ref={sceneNoteRef}
              type="text"
              value={sceneNote}
              onChange={(e) => setSceneNote(e.target.value)}
              placeholder={bt("예: 왼쪽 아래에 주인공 실루엣, 오른쪽 위에 성벽", "Example: the hero in silhouette at lower left, a castle wall at upper right")}
              className={cn(TEXT_FIELD_CLASS, STUDIO_TOUCH_TARGET)}
            />
          </label>
          <button
            type="button"
            disabled={!sceneToAdd}
            onClick={addSceneCut}
            className={cn("min-h-11 rounded-lg border border-accent bg-accent-soft px-3 text-xs font-bold text-accent hover:bg-raised disabled:cursor-not-allowed disabled:opacity-50", STUDIO_EASE, STUDIO_FOCUS_RING)}
          >
            {bt("메모를 대본 끝에 컷으로 추가", "Add as a cut to the end of the script")}
          </button>
        </div>
      </div>

      <StudioWebtoonMasterPipelineCard
        workspaceId={workspaceId} onOpenScenes={onOpenScenes} onGenerateStory={onGenerateStory}
        scriptInput={scriptInput}
        storyGenre={chosenGenre}
        coreConflict={coreConflict}
        creatorLevel={creatorLevel}
        targetLocale={targetLocale}
        activeArtistStyle={activeArtistStyle}
        onApplyScript={onApplyScript}
      />

      {scriptReady ? (
        <>
          {plannedStoryboard ? <StudioContiScrollSimulatorStrip storyboardResult={storyboardResult} plan={plannedStoryboard} /> : null}
          <StudioContiSheetExportBar storyboardResult={storyboardResult} storyGenre={chosenGenre} translation={translation} statusForCopy={statusForCopy} onCopy={onCopy} />
          <details className="group rounded-xl border border-line bg-raised/60 px-3 text-xs" open={gameFileOpen} onToggle={(event) => setGameFileOpen(event.currentTarget.open)}>
            <summary className={cn("flex min-h-11 cursor-pointer list-none items-center gap-1.5 font-bold text-fg [word-break:keep-all] [&::-webkit-details-marker]:hidden", STUDIO_FOCUS_RING)}>
              <ChevronRight size={14} className="shrink-0 transition-transform group-open:rotate-90 motion-reduce:transition-none" aria-hidden="true" />
              {bt("게임·비주얼노벨 대사 파일로 저장", "Save as a game or visual novel dialogue file")}
            </summary>
            {gameFileOpen ? <div className="pb-3"><StudioGameDialogueExport script={scriptInput} /></div> : null}
          </details>
        </>
      ) : null}

      {/* 5. 자동 생성된 컷별 콘티 */}
      {scriptReady ? (
        <div className={PANEL_CARD_CLASS}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-bold">
              자동 생성된 컷별 콘티 ({storyboardResult.totalCuts}개 컷)
            </span>
            <div className="flex flex-wrap items-center gap-2 font-mono text-xs tabular-nums text-fg-3">
              <span>{bt("대사와 나레이션 {count}자", "{count} characters of dialogue and narration").replace("{count}", String(storyboardResult.dialogueCharCount))}</span>
              {plannedStoryboard ? (
                <span>· 예상 캔버스 높이: {plannedStoryboard.estimatedCanvasHeightPx}px</span>
              ) : null}
            </div>
          </div>

          <StudioContiDialogueTranslator translation={translation} />

          <ol className="flex list-none flex-col gap-2 p-0">
            {storyboardResult.cuts.map((cut) => {
              const [shot, angle, emotion] = [CUT_SHOT_SCALE_LABELS[cut.shotScale], CUT_CAMERA_ANGLE_LABELS[cut.cameraAngle], CUT_EMOTION_LABELS[cut.emotion]];
              const isDialogueOpen = expandedCutDialogueNum === cut.cutNumber;
              const localDialogues = isDialogueOpen
                ? recommendLocalDialogueCandidates(cut.stageDirection ?? cut.summary, {
                    speaker: cut.speaker,
                    emotion: cut.emotion,
                  })
                : [];

              return (
                <li
                  key={cut.cutNumber}
                  className="flex flex-col gap-1.5 rounded-lg border border-line bg-card p-2.5 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <div className="flex flex-wrap items-center gap-1.5 font-bold">
                      <span className="rounded bg-accent-soft px-1.5 py-0.5 text-accent">컷 #{cut.cutNumber}</span>
                      <span className="rounded bg-raised px-1.5 py-0.5 text-fg-2">
                        {bt(shot.ko, shot.en)} · {bt(angle.ko, angle.en)}
                      </span>
                      <span className="rounded bg-good/10 px-1.5 py-0.5 text-good">{bt("감정", "Emotion")}: {bt(emotion.ko, emotion.en)}</span>
                      {cut.sketchIntentApplied ? (
                        <span className="rounded border border-accent/40 bg-accent-soft px-1.5 py-0.5 text-xs text-accent">
                          {bt("고른 구도 사용", "Chosen composition")}
                        </span>
                      ) : null}
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {cut.suggestedSfx && (
                        <span className="rounded bg-accent-soft px-2 py-0.5 font-extrabold text-accent">
                          효과음: {cut.suggestedSfx}
                        </span>
                      )}
                      <StudioCopyTextButton copyKey={`cut-prompt-${cut.cutNumber}`} label={`컷 ${cut.cutNumber} 작화 프롬프트`} text={cut.imagePrompt} statusFor={statusForCopy} onCopy={onCopy} variant="quiet" />
                      {onSendCutToStyleFilter ? (
                        <button type="button" data-testid={`cut-to-style-${cut.cutNumber}`} onClick={() => onSendCutToStyleFilter(cut.summary)}
                          className={cn("rounded-lg border border-line bg-card px-2 py-1 text-xs font-semibold text-fg-2 hover:border-accent/50 hover:text-fg", STUDIO_EASE, STUDIO_FOCUS_RING)}>화풍 필터로</button>
                      ) : null}
                      {cut.dialogue && onSendDialogueToEmotionLab ? (
                        <button type="button" data-testid={`cut-to-emotion-${cut.cutNumber}`} onClick={() => onSendDialogueToEmotionLab(cut.dialogue!)}
                          className={cn("rounded-lg border border-line bg-card px-2 py-1 text-xs font-semibold text-fg-2 hover:border-accent/50 hover:text-fg", STUDIO_EASE, STUDIO_FOCUS_RING)}>말풍선 매처로</button>
                      ) : null}
                      {onApplyPrompt ? (
                        <button type="button" onClick={() => onApplyPrompt(cut.imagePrompt)}
                          className={cn("rounded-lg border border-accent bg-accent-soft px-2 py-1 text-xs font-bold text-accent hover:bg-raised", STUDIO_EASE, STUDIO_FOCUS_RING)}>이 컷 생성기로 전송</button>
                      ) : null}
                    </div>
                  </div>

                  <p className="text-fg [word-break:keep-all]">{cut.summary}</p>
                  {readCutLines(cut).map(({ kind, text, speaker }, index) => {
                    const owner = speaker ? `(${speaker})` : "";
                    if (kind === "narration") {
                      return (
                        <Fragment key={index}>
                          <p className="border-l-2 border-line pl-2 text-xs text-fg-2">{`${bt("나레이션", "Narration")}${owner}: (${text})`}</p>
                          <ContiLineTranslation source={text} translation={translation} />
                        </Fragment>
                      );
                    }
                    return (
                      <Fragment key={index}>
                        <div className="flex flex-wrap items-center justify-between gap-1 border-l-2 border-accent pl-2">
                          <p className="font-semibold text-accent">{`${bt("대사", "Dialogue")}${owner}: “${text}”`}</p>
                          <BubbleLengthHint text={text} />
                        </div>
                        <ContiLineTranslation source={text} translation={translation} />
                      </Fragment>
                    );
                  })}
                  <details className="group">
                    <summary className={cn("flex min-h-11 cursor-pointer list-none items-center gap-1 text-xs font-semibold text-fg-2 hover:text-fg [&::-webkit-details-marker]:hidden", STUDIO_FOCUS_RING)}>
                      <ChevronRight className="size-3.5 shrink-0 group-open:rotate-90" aria-hidden />
                      {bt("그림 프롬프트 보기", "Show the picture prompt")}
                    </summary>
                    <p data-testid={`cut-prompt-${cut.cutNumber}`} className="font-mono text-xs text-fg-2 [overflow-wrap:anywhere]">{cut.imagePrompt}</p>
                  </details>
                  {cut.creatorCoachingTip ? (
                    <p className="rounded bg-raised px-2 py-1 text-xs tabular-nums text-fg-2">
                      {cut.creatorCoachingTip} (말풍선 여백{" "}
                      {Math.round((cut.reserveDialogueAreaRatio ?? 0.15) * 100)}% · 스크롤 간격{" "}
                      {cut.scrollGapAfterPx}px)
                    </p>
                  ) : null}

                  <div className="flex flex-wrap items-center justify-between gap-1 pt-0.5">
                    <button
                      type="button"
                      aria-expanded={isDialogueOpen}
                      onClick={() =>
                        setExpandedCutDialogueNum((prev) => (prev === cut.cutNumber ? null : cut.cutNumber))
                      }
                      className={cn(
                        "inline-flex items-center gap-1 rounded border border-line bg-card px-2 py-1 text-xs font-semibold text-fg-2 hover:bg-raised",
                        STUDIO_EASE,
                        STUDIO_FOCUS_RING,
                      )}
                    >
                      <MessageSquareQuote size={12} aria-hidden />
                      {isDialogueOpen ? "추천 대사 접기" : "이 컷 추천 대사·나레이션 보기"}
                    </button>
                  </div>

                  {isDialogueOpen && localDialogues.length > 0 ? (
                    <div className="mt-1 flex flex-col gap-1.5 rounded-lg border border-line bg-raised p-2 text-xs">
                      <ul className="flex list-none flex-col gap-1 p-0">
                        {localDialogues.map((cand, idx) => (
                          <li key={idx} className="flex flex-wrap items-center justify-between gap-1.5">
                            <span className="text-fg-2">{formatDialogueSuggestionLine(cand)}</span>
                            <button
                              type="button"
                              onClick={() => applyDialogueCandidateToCut(cut.cutNumber, cand)}
                              className={cn(
                                "rounded border border-accent bg-accent-soft px-2 py-0.5 text-xs font-bold text-accent hover:bg-card",
                                STUDIO_EASE,
                                STUDIO_FOCUS_RING,
                              )}
                            >
                              이 대사로 반영
                            </button>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ol>
        </div>
      ) : (
        <StudioAiSuiteInputNeeded
          icon={<Clapperboard size={20} aria-hidden />}
          description={bt(
            "대본 한 줄이 한 컷이 돼요. 장면이나 대사를 한 줄 이상 적으면 샷 크기와 앵글, 효과음을 골라 드려요.",
            "Each script line becomes one cut. Write at least one line to get a shot size, a camera angle, and a sound effect for it.",
          )}
        />
      )}
    </div>
  );
}
