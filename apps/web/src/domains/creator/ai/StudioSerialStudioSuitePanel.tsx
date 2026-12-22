/**
 * 연재 스튜디오 스위트 패널.
 *
 * 그림·인물 인식 칸(스타일·캐릭터 시트·장면·부분 수정)은 예시 계획만 보여 준다: 후보 "자리"와 규칙을 계산할 뿐 이미지를
 * 만들거나 결제하지 않는다. 대본 초안 칸(StudioSerialScriptDraftSection)만 실제 AI(무료 우선 서버 텍스트 경로)를 부르고,
 * 사용자가 붙이기를 누를 때만 대본 끝에 붙인다. 연재 플랫폼 칸(지갑·정산 등)은 StudioSerialPlatformSubPanel의 예시 계산이다.
 */
import { FileCheck2, ImagePlus, Palette, Compass, UserPlus, Wand2 } from "lucide-react";
import { useMemo, useState, type ReactElement } from "react";

import {
  clampSerialStudioSpacerPanelHeight,
  computeSerialStudioSpacerGradientCoordinates,
  generateSerialStudioCharacterSheetCandidates,
  generateSerialStudioSceneImages,
  generateSerialStudioStyleCandidates,
  SERIAL_STUDIO_OPENAI_SIZES,
  SERIAL_STUDIO_STYLE_QUICK_PRESETS,
  runSerialStudioSceneInpaint,
  validateSerialStudioNovelUploadFile,
  validateSerialStudioUploadedWebtoonImage,
  type SerialStudioDetectedCharacterCandidate,
  type SerialStudioOpenAiSizeId,
  type SerialStudioSceneQualityMode,
  type SerialStudioSceneTextMode,
  type SerialStudioSceneItem,
} from "./serial-studio-suite";
import { stripScriptNotes } from "./assist/script-cut-lines";
import { StudioSerialPlatformSubPanel } from "./StudioSerialPlatformSubPanel";
import { StudioSerialScriptDraftSection } from "./StudioSerialScriptDraftSection";

import { useT } from "@/shared/lib/i18n";
import { cn } from "@/shared/lib/utils";

import "./studio-serial-suite-i18n";

export interface StudioSerialStudioSuitePanelProps {
  readonly scriptInput?: string;
  readonly onApplyScript?: (nextScript: string) => void;
}

type SerialStudioWorkspaceTab = "STYLE_CHAR" | "SCENE_INPAINT" | "NOVEL_UPLOAD" | "PLATFORM_ECONOMY";

function SamplePlanBadge({ label }: { readonly label: string }): ReactElement {
  return <span className="shrink-0 rounded bg-warn/15 px-1.5 py-0.5 text-xs font-bold text-warn">{label}</span>;
}

export function StudioSerialStudioSuitePanel({
  scriptInput = "",
  onApplyScript,
}: StudioSerialStudioSuitePanelProps): ReactElement {
  const t = useT();
  const samplePlanBadge = t("studio.serialSuite.samplePlan.badge", "예시 계획");
  const samplePlanRun = t("studio.serialSuite.samplePlan.run", "예시 계획 보기");
  const [activeTab, setActiveTab] = useState<SerialStudioWorkspaceTab>("STYLE_CHAR");

  // 1. 스타일 & 캐릭터 시트 상태
  const [stylePrompt, setStylePrompt] = useState<string>(SERIAL_STUDIO_STYLE_QUICK_PRESETS[0]!);
  const [styleCandidates, setStyleCandidates] = useState<readonly string[]>([]);
  const [selectedStyleIdx, setSelectedStyleIdx] = useState<number>(0);
  const [detectedCharacters, setDetectedCharacters] = useState<readonly SerialStudioDetectedCharacterCandidate[]>([]);

  const [charName, setCharName] = useState<string>("김지훈");
  const [charAppearance, setCharAppearance] = useState<string>("검은 단발머리, 붉은 눈동자, 날카로운 인상, 20대 초반 남성");
  const [charDescription, setCharDescription] = useState<string>("주인공, 냉철한 성격");
  const [charSheetSlots, setCharSheetSlots] = useState<readonly string[]>([]);

  // 2. 장면 생성 · 인페인팅 · 여백 패널 상태
  const [isCuttoonMode, setIsCuttoonMode] = useState<boolean>(false);
  const [sceneState, setSceneState] = useState<SerialStudioSceneItem>({
    id: "scene-1",
    prompt: stripScriptNotes(scriptInput).trim() || "달빛 아래 두 남녀가 마주보며 서 있는 영화적 클로즈업 장면",
    mode: "normal",
    size: "1024x1536",
    textMode: "no_text",
    selectedCharacterIds: ["char-1"],
    autoReferenceEnabled: true,
    customReferenceImageB64: null,
    candidateImages: null,
    selectedImageIndex: null,
    savedSceneId: null,
    confirmedImageUrl: null,
    savedBubbles: [],
    textPanel: {
      height: 240,
      backgroundColor: "#ffffff",
      backgroundGradient: { angle: 180, colorStart: "#1a1828", colorStop: "#7C5CFC" },
      bubbles: [],
    },
  });
  const [inpaintPrompt, setInpaintPrompt] = useState<string>("배경을 밤하늘로 변경, 캐릭터 표정을 슬프게");
  const [inpaintResults, setInpaintResults] = useState<readonly string[]>([]);
  const [spacerHeightInput, setSpacerHeightInput] = useState<number>(240);
  const [spacerAngleInput, setSpacerAngleInput] = useState<number>(180);

  // 3. 파일 규칙 · 원고 높이 검증 상태(대본 초안 칸은 StudioSerialScriptDraftSection이 따로 가진다)
  const [uploadFileName, setUploadFileName] = useState<string>("episode_01.docx");
  const [uploadSimCharCount, setUploadSimCharCount] = useState<number>(7500);
  const [manuscriptHeightPx, setManuscriptHeightPx] = useState<number>(1440);

  const spacerGradientInfo = useMemo(
    () =>
      computeSerialStudioSpacerGradientCoordinates(600, clampSerialStudioSpacerPanelHeight(spacerHeightInput), {
        angle: spacerAngleInput,
        colorStart: "#1a1828",
        colorStop: "#7C5CFC",
      }),
    [spacerHeightInput, spacerAngleInput],
  );

  const novelFileValidation = useMemo(
    () =>
      validateSerialStudioNovelUploadFile({
        fileName: uploadFileName,
        byteSize: 240_000,
        extractedText: "가".repeat(Math.max(0, uploadSimCharCount)),
      }),
    [uploadFileName, uploadSimCharCount],
  );

  const webtoonImageValidation = useMemo(
    () =>
      validateSerialStudioUploadedWebtoonImage({
        fileName: "cut_01.webp",
        naturalWidth: 800,
        naturalHeight: manuscriptHeightPx,
      }),
    [manuscriptHeightPx],
  );

  const handleGenerateStyle = () => {
    const res = generateSerialStudioStyleCandidates({ workId: "work-01", genre: "로맨스", prompt: stylePrompt });
    if (res.ok) {
      setStyleCandidates(res.slotIds);
      setSelectedStyleIdx(0);
      setDetectedCharacters(res.detectedCharacters);
    }
  };

  const handleGenerateCharacterSheet = () => {
    const res = generateSerialStudioCharacterSheetCandidates({
      workId: "work-01",
      name: charName,
      appearancePrompt: charAppearance,
      description: charDescription,
    });
    if (res.ok) setCharSheetSlots(res.slotIds);
  };

  const handleGenerateScene = () => {
    const res = generateSerialStudioSceneImages({
      scene: sceneState,
      workTitle: "레벨업 연애",
      workGenre: "로맨스",
      isCuttoon: isCuttoonMode,
      lastConfirmedImageUrl: sceneState.confirmedImageUrl,
    });
    if (res.ok) {
      setSceneState((prev) => ({
        ...prev,
        size: res.effectiveSize,
        candidateImages: res.slotIds,
        selectedImageIndex: 0,
      }));
    }
  };

  const handleRunInpaint = () => {
    // 장면 예시 계획을 아직 보지 않았으면 장면 자체를 기준 자리로 둔다(가짜 이미지 주소를 만들지 않는다).
    const res = runSerialStudioSceneInpaint({
      sceneId: sceneState.id,
      baseSlotId: sceneState.candidateImages?.[sceneState.selectedImageIndex ?? 0] ?? sceneState.id,
      editPrompt: inpaintPrompt,
      size: isCuttoonMode ? "1024x1024" : sceneState.size,
    });
    if (res.ok) setInpaintResults(res.slotIds);
  };

  return (
    <section
      aria-label="연재 스튜디오: AI 웹툰·웹소설 창작과 연재 플랫폼 통합 워크스페이스"
      data-testid="studio-ggumtoon-suite-panel"
      className="mt-3 space-y-3 rounded-xl border border-accent/40 bg-card/95 p-3 text-xs shadow-sm"
    >
      {/* 헤더 · 예시 계획 안내 */}
      <div className="flex items-start gap-2 border-b border-line pb-2.5">
        <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-accent-soft text-accent">
          <Compass size={13} aria-hidden="true" />
        </span>
        <div className="min-w-0 [word-break:keep-all]">
          <h3 className="text-xs font-bold text-fg">연재 스튜디오 · AI 창작 & 연재·정산 통합 스위트</h3>
          <p data-testid="serial-suite-sample-plan-notice" className="text-xs leading-relaxed text-fg-2">
            {t("studio.serialSuite.notice.samplePlans", "그림·인물 인식·지갑·정산 칸은 예시 계획이에요. 이미지를 만들거나 결제하지 않아요. 대본 초안만 실제 AI(무료 우선)로 만들어요.")}
          </p>
        </div>
      </div>

      {/* 4대 워크스페이스 탭 */}
      <div
        role="tablist"
        aria-label="연재 스튜디오 기능 탭"
        className="grid grid-cols-2 gap-1 sm:grid-cols-4"
      >
        {(
          [
            { id: "STYLE_CHAR", label: "1. 스타일 · 캐릭터 시트" },
            { id: "SCENE_INPAINT", label: "2. 장면 생성 · 인페인팅 · 여백" },
            { id: "NOVEL_UPLOAD", label: "3. 대본 초안 AI · 파일 규칙 · 원고검증" },
            { id: "PLATFORM_ECONOMY", label: "4. 연재 · 지갑 · 기다무 · 정산" },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={activeTab === tab.id}
            data-testid={`ggumtoon-tab-${tab.id}`}
            onClick={() => setActiveTab(tab.id)}
            className={cn(
              "rounded-lg border px-2.5 py-1.5 text-xs font-bold transition-colors",
              activeTab === tab.id
                ? "border-accent bg-accent text-fg"
                : "border-line bg-raised text-fg-2 hover:bg-card",
            )}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* 탭 1: 스타일 생성 + 등장인물 자동 인식 + 캐릭터 시트 */}
      {activeTab === "STYLE_CHAR" ? (
        <div
          data-testid="ggumtoon-panel-style-char"
          className="grid grid-cols-1 gap-2.5 lg:grid-cols-2"
        >
          <div className="space-y-2 rounded-lg border border-line bg-raised p-2.5">
            <div className="flex items-center justify-between gap-1">
              <span className="inline-flex items-center gap-1 font-bold text-fg">
                <Palette size={12} className="text-accent" aria-hidden="true" />
                웹툰 스타일 레퍼런스 3장
              </span>
              <SamplePlanBadge label={samplePlanBadge} />
            </div>

            <div className="flex flex-wrap gap-1">
              {SERIAL_STUDIO_STYLE_QUICK_PRESETS.map((preset, idx) => (
                <button
                  key={preset}
                  type="button"
                  data-testid={`ggumtoon-style-preset-${idx + 1}`}
                  onClick={() => setStylePrompt(preset)}
                  className="rounded-full border border-line bg-card px-2 py-0.5 text-xs text-fg-2 hover:border-accent"
                >
                  빠른 시작 #{idx + 1}
                </button>
              ))}
            </div>

            <textarea
              aria-label="그림체 설명 입력"
              data-testid="ggumtoon-style-prompt-input"
              rows={2}
              value={stylePrompt}
              onChange={(e) => setStylePrompt(e.target.value)}
              className="w-full resize-none rounded border border-line bg-card px-2.5 py-1.5 text-xs text-fg"
            />

            <button
              type="button"
              data-testid="ggumtoon-generate-style-btn"
              onClick={handleGenerateStyle}
              className="rounded bg-accent px-2.5 py-1 text-xs font-bold text-fg"
            >
              {samplePlanRun}
            </button>

            {styleCandidates.length > 0 ? (
              <div className="space-y-1.5 rounded border border-line/70 bg-card p-2">
                <p className="text-xs text-fg-3">
                  {t("studio.serialSuite.samplePlan.slots", { count: styleCandidates.length }, "예시 계획: 후보 {count}장 자리예요. 이미지는 만들지 않아요.")}
                </p>
                <div className="grid grid-cols-3 gap-1.5">
                  {styleCandidates.map((slotId, idx) => (
                    <button
                      key={slotId}
                      type="button"
                      data-testid={`ggumtoon-style-cand-${idx}`}
                      aria-pressed={selectedStyleIdx === idx}
                      onClick={() => setSelectedStyleIdx(idx)}
                      className={cn(
                        "rounded border p-1.5 text-left text-xs",
                        selectedStyleIdx === idx
                          ? "border-accent bg-accent-soft text-accent"
                          : "border-line bg-raised text-fg-3",
                      )}
                    >
                      스타일 후보 #{idx + 1}
                    </button>
                  ))}
                </div>
                <p data-testid="ggumtoon-detected-characters-summary" className="text-xs text-fg-2">
                  {t("studio.serialSuite.samplePlan.characters", { count: detectedCharacters.length }, "그림체 설명의 낱말로 고른 예시 인물 {count}명이에요.")}{" "}
                  {detectedCharacters[0]?.appearancePrompt}
                </p>
              </div>
            ) : null}
          </div>

          {/* 캐릭터 시트 3장 생성기 */}
          <div className="space-y-2 rounded-lg border border-line bg-raised p-2.5">
            <div className="flex items-center justify-between gap-1">
              <span className="inline-flex items-center gap-1 font-bold text-fg">
                <UserPlus size={12} className="text-accent" aria-hidden="true" />
                캐릭터 시트 3장
              </span>
              <SamplePlanBadge label={samplePlanBadge} />
            </div>

            <div className="grid grid-cols-2 gap-1.5">
              <label className="space-y-0.5">
                <span className="text-xs text-fg-3">캐릭터 이름</span>
                <input
                  type="text"
                  data-testid="ggumtoon-char-name-input"
                  value={charName}
                  onChange={(e) => setCharName(e.target.value)}
                  className="w-full rounded border border-line bg-card px-2 py-1 text-xs text-fg"
                />
              </label>
              <label className="space-y-0.5">
                <span className="text-xs text-fg-3">추가 설명 (성격·역할)</span>
                <input
                  type="text"
                  value={charDescription}
                  onChange={(e) => setCharDescription(e.target.value)}
                  className="w-full rounded border border-line bg-card px-2 py-1 text-xs text-fg"
                />
              </label>
            </div>

            <textarea
              aria-label="캐릭터 외모 설명 입력"
              data-testid="ggumtoon-char-appearance-input"
              rows={2}
              value={charAppearance}
              onChange={(e) => setCharAppearance(e.target.value)}
              className="w-full resize-none rounded border border-line bg-card px-2.5 py-1.5 text-xs text-fg"
            />

            <button
              type="button"
              data-testid="ggumtoon-create-charsheet-btn"
              onClick={handleGenerateCharacterSheet}
              className="w-full rounded bg-accent py-1.5 text-xs font-bold text-fg"
            >
              {samplePlanRun}
            </button>

            {charSheetSlots.length > 0 ? (
              <div data-testid="ggumtoon-charsheet-results" className="space-y-1 pt-1">
                <p className="text-xs text-fg-3">
                  {t("studio.serialSuite.samplePlan.slots", { count: charSheetSlots.length }, "예시 계획: 후보 {count}장 자리예요. 이미지는 만들지 않아요.")}
                </p>
                <div className="grid grid-cols-3 gap-1.5">
                  {charSheetSlots.map((slotId, idx) => (
                    <div key={slotId} className="rounded border border-accent/40 bg-card p-1.5 text-xs text-fg-2">
                      시트 후보 #{idx + 1}: {charName}
                    </div>
                  ))}
                </div>
              </div>
            ) : null}
          </div>
        </div>
      ) : null}

      {/* 탭 2: 장면 생성 · 부분 수정(인페인팅) · 여백 패널 */}
      {activeTab === "SCENE_INPAINT" ? (
        <div
          data-testid="ggumtoon-panel-scene-inpaint"
          className="grid grid-cols-1 gap-2.5 lg:grid-cols-2"
        >
          <div className="space-y-2 rounded-lg border border-line bg-raised p-2.5">
            <div className="flex flex-wrap items-center justify-between gap-1">
              <span className="inline-flex items-center gap-1 font-bold text-fg">
                <ImagePlus size={12} className="text-accent" aria-hidden="true" />
                장면 (일반 3장 / 하이라이트 1장)
                <SamplePlanBadge label={samplePlanBadge} />
              </span>
              <label className="inline-flex items-center gap-1 text-xs text-fg-2">
                <input
                  type="checkbox"
                  data-testid="ggumtoon-cuttoon-mode-toggle"
                  checked={isCuttoonMode}
                  onChange={(e) => setIsCuttoonMode(e.target.checked)}
                />
                컷툰 포맷 (1024×1024 고정)
              </label>
            </div>

            <div className="grid grid-cols-2 gap-1.5">
              <div className="rounded border border-line bg-card p-1.5 space-y-1">
                <span className="text-xs font-semibold text-fg-3">생성 퀄리티</span>
                <div className="flex gap-1">
                  {(["normal", "highlight"] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      data-testid={`ggumtoon-scene-mode-${m}`}
                      onClick={() =>
                        setSceneState((prev) => ({
                          ...prev,
                          mode: m as SerialStudioSceneQualityMode,
                        }))
                      }
                      className={cn(
                        "flex-1 rounded border py-1 text-xs font-semibold",
                        sceneState.mode === m
                          ? "border-accent bg-accent-soft text-accent"
                          : "border-line bg-raised text-fg-3",
                      )}
                    >
                      {m === "normal" ? "일반 (3장)" : "하이라이트 (1장)"}
                    </button>
                  ))}
                </div>
              </div>

              <div className="rounded border border-line bg-card p-1.5 space-y-1">
                <span className="text-xs font-semibold text-fg-3">텍스트 옵션</span>
                <div className="flex gap-1">
                  {(["no_text", "with_text"] as const).map((tm) => (
                    <button
                      key={tm}
                      type="button"
                      data-testid={`ggumtoon-text-mode-${tm}`}
                      onClick={() =>
                        setSceneState((prev) => ({
                          ...prev,
                          textMode: tm as SerialStudioSceneTextMode,
                        }))
                      }
                      className={cn(
                        "flex-1 rounded border py-1 text-xs font-semibold",
                        sceneState.textMode === tm
                          ? "border-accent bg-accent-soft text-accent"
                          : "border-line bg-raised text-fg-3",
                      )}
                    >
                      {tm === "no_text" ? "텍스트 없이" : "텍스트 포함"}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-1">
              {SERIAL_STUDIO_OPENAI_SIZES.map((sz) => (
                <button
                  key={sz.id}
                  type="button"
                  disabled={isCuttoonMode && sz.id !== "1024x1024"}
                  data-testid={`ggumtoon-size-${sz.id}`}
                  onClick={() =>
                    setSceneState((prev) => ({
                      ...prev,
                      size: sz.id as SerialStudioOpenAiSizeId,
                    }))
                  }
                  className={cn(
                    "rounded border p-1.5 text-left disabled:opacity-40",
                    (isCuttoonMode ? "1024x1024" : sceneState.size) === sz.id
                      ? "border-accent bg-accent-soft text-accent"
                      : "border-line bg-card text-fg-2",
                  )}
                >
                  <div className="text-xs font-bold">
                    {sz.label} ({sz.ratio})
                  </div>
                  <div className="text-xs opacity-80">{sz.id}</div>
                </button>
              ))}
            </div>

            <textarea
              aria-label="장면 묘사 프롬프트"
              data-testid="ggumtoon-scene-prompt-input"
              rows={2}
              value={sceneState.prompt}
              onChange={(e) => setSceneState((prev) => ({ ...prev, prompt: e.target.value }))}
              className="w-full resize-none rounded border border-line bg-card px-2.5 py-1.5 text-xs text-fg"
            />

            <button
              type="button"
              data-testid="ggumtoon-generate-scene-btn"
              onClick={handleGenerateScene}
              className="w-full rounded bg-accent py-1.5 text-xs font-bold text-fg"
            >
              {samplePlanRun}
            </button>

            {sceneState.candidateImages ? (
              <p data-testid="ggumtoon-scene-generated-summary" className="text-xs font-semibold text-fg-2">
                {t("studio.serialSuite.samplePlan.slots", { count: sceneState.candidateImages.length }, "예시 계획: 후보 {count}장 자리예요. 이미지는 만들지 않아요.")} ({sceneState.size})
              </p>
            ) : null}
          </div>

          {/* 부분 수정(인페인팅) & 여백 패널(textPanel) */}
          <div className="space-y-2 rounded-lg border border-line bg-raised p-2.5">
            <span className="inline-flex flex-wrap items-center gap-1 font-bold text-fg">
              <Wand2 size={12} className="text-accent" aria-hidden="true" />
              부분 수정 (인페인팅) & 여백 패널 (80~2,000px 높이)
              <SamplePlanBadge label={samplePlanBadge} />
            </span>

            <input
              type="text"
              aria-label="인페인팅 수정 내용"
              data-testid="ggumtoon-inpaint-prompt-input"
              value={inpaintPrompt}
              onChange={(e) => setInpaintPrompt(e.target.value)}
              placeholder="수정할 내용을 입력하세요 예: 배경을 밤하늘로 변경"
              className="w-full rounded border border-line bg-card px-2.5 py-1.5 text-xs text-fg"
            />
            <button
              type="button"
              data-testid="ggumtoon-run-inpaint-btn"
              onClick={handleRunInpaint}
              className="w-full rounded bg-warn py-1.5 text-xs font-bold text-fg"
            >
              {samplePlanRun}
            </button>
            {inpaintResults.length > 0 ? (
              <p data-testid="ggumtoon-inpaint-results-summary" className="text-xs font-semibold text-fg-2">
                {t("studio.serialSuite.samplePlan.slots", { count: inpaintResults.length }, "예시 계획: 후보 {count}장 자리예요. 이미지는 만들지 않아요.")}
              </p>
            ) : null}

            <div className="space-y-1.5 rounded border border-line bg-card p-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-fg">
                  + 여백 패널 (클램핑 높이:{" "}
                  <strong data-testid="ggumtoon-spacer-clamped-height">
                    {clampSerialStudioSpacerPanelHeight(spacerHeightInput)}px
                  </strong>
                  )
                </span>
                <span className="text-fg-3">
                  그라디언트 벡터: ({spacerGradientInfo.x0}, {spacerGradientInfo.y0}) → (
                  {spacerGradientInfo.x1}, {spacerGradientInfo.y1})
                </span>
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <label className="space-y-0.5">
                  <span className="text-xs text-fg-3">여백 높이 입력 (80~2000px)</span>
                  <input
                    type="number"
                    data-testid="ggumtoon-spacer-height-input"
                    value={spacerHeightInput}
                    onChange={(e) => setSpacerHeightInput(Number(e.target.value) || 0)}
                    className="w-full rounded border border-line bg-raised px-2 py-1 text-xs text-fg"
                  />
                </label>
                <label className="space-y-0.5">
                  <span className="text-xs text-fg-3">그라디언트 각도 (deg)</span>
                  <input
                    type="number"
                    value={spacerAngleInput}
                    onChange={(e) => setSpacerAngleInput(Number(e.target.value) || 0)}
                    className="w-full rounded border border-line bg-raised px-2 py-1 text-xs text-fg"
                  />
                </label>
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {/* 탭 3: 대본 초안(실제 AI) + TXT/DOCX 파일 규칙 + 웹툰 세로 1,120px 원고 검증 */}
      {activeTab === "NOVEL_UPLOAD" ? (
        <div
          data-testid="ggumtoon-panel-novel-upload"
          className="grid grid-cols-1 gap-2.5 lg:grid-cols-2"
        >
          <StudioSerialScriptDraftSection scriptInput={scriptInput} onApplyScript={onApplyScript} />

          <div className="space-y-2 rounded-lg border border-line bg-raised p-2.5">
            <span className="inline-flex items-center gap-1 font-bold text-fg">
              <FileCheck2 size={12} className="text-accent" aria-hidden="true" />
              TXT·DOCX 파일 업로드 가이드 (10MB · 권장 5,000~20,000자) & 웹툰 원고 세로 1,120px 검증
            </span>

            <div className="grid grid-cols-2 gap-1.5">
              <label className="space-y-0.5">
                <span className="text-xs text-fg-3">업로드 파일명 (.txt / .docx)</span>
                <input
                  type="text"
                  data-testid="ggumtoon-upload-filename-input"
                  value={uploadFileName}
                  onChange={(e) => setUploadFileName(e.target.value)}
                  className="w-full rounded border border-line bg-card px-2 py-1 text-xs text-fg"
                />
              </label>
              <label className="space-y-0.5">
                <span className="text-xs text-fg-3">글자 수</span>
                <input
                  type="number"
                  value={uploadSimCharCount}
                  onChange={(e) => setUploadSimCharCount(Number(e.target.value) || 0)}
                  className="w-full rounded border border-line bg-card px-2 py-1 text-xs text-fg"
                />
              </label>
            </div>

            <div
              data-testid="ggumtoon-novel-file-validation-msg"
              className="rounded bg-card px-2 py-1 text-xs text-fg-2"
            >
              {novelFileValidation.valid
                ? `✓ ${novelFileValidation.extension.toUpperCase()} 규칙 통과 (${novelFileValidation.charCount.toLocaleString()}자 · 권장 분량 충족: ${novelFileValidation.isWithinRecommendedLength ? "예" : "권장 범위 외"})`
                : `✕ ${novelFileValidation.errorMessage}`}
            </div>
            <p className="text-xs text-fg-3">
              {t("studio.serialSuite.samplePlan.fileRules", "파일 이름과 글자 수 규칙만 확인해요. 파일을 읽지는 않아요.")}
            </p>

            <div className="flex items-center justify-between gap-2 rounded bg-card px-2 py-1.5 text-xs">
              <label className="flex items-center gap-1.5">
                <span className="text-fg-3">직접 업로드 컷 세로(px):</span>
                <input
                  type="number"
                  data-testid="ggumtoon-manuscript-height-input"
                  value={manuscriptHeightPx}
                  onChange={(e) => setManuscriptHeightPx(Number(e.target.value) || 0)}
                  className="w-20 rounded border border-line bg-raised px-1.5 py-0.5 text-xs text-fg"
                />
              </label>
              <span
                data-testid="ggumtoon-manuscript-validation-msg"
                className={cn(
                  "font-semibold",
                  webtoonImageValidation.valid ? "text-good" : "text-bad",
                )}
              >
                {webtoonImageValidation.valid
                  ? "✓ 세로 1,120px 이상 통과"
                  : webtoonImageValidation.errorMessage}
              </span>
            </div>
          </div>
        </div>
      ) : null}

      {/* 탭 4: 플랫폼 경제 · 연재 · 지갑 · 기다무 · 공유 · 뷰어 · 정산 */}
      {activeTab === "PLATFORM_ECONOMY" ? <StudioSerialPlatformSubPanel /> : null}
    </section>
  );
}
