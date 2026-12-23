/**
 * StudioSmartBubbleCharacterPanel.tsx
 *
 * Tooning Editor (ED) 절차적 말풍선 생성기(6종 형태 · 7종 감정 · 실시간 SVG 경로 · 2~5개 말풍선 불리언 병합) +
 * 16파츠 모듈형 2D 스마트 캐릭터(정면/측면/후면 · 머리/몸통 각도) + 다각형 가변 컷(editableCut 코너 라운드) &
 * 9종 웹툰 대지 프리셋 통합 패널.
 */
import { Combine, Download, Frame, MessageSquarePlus, UserCheck } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ReactElement } from "react";
import { isStudioCanvasHeight, isStudioCanvasWidth, type StudioEditableFrameSource } from "@toonstudio/contracts/studio-authoring-geometry";

import type { BubbleVariant } from "../studio-assets";
import { downloadBlob } from "../export/studio-export";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { StudioSmartCharacterComposer } from "./StudioSmartCharacterComposer";
import { createSmartEditorCharacterState } from "./studio-smart-character-svg";
import { buildStudioEditableFrame, createStudioEditableFrameSource } from "./studio-editable-frame-builder";
import {
  buildSmartEditorBubbleAsset, buildSmartEditorCutAsset, buildSmartEditorMergedBubbleAsset,
  type StudioSmartEditorAsset, type StudioSmartEditorInsert,
} from "./studio-smart-editor-insertion";

import {
  buildEdEditableCutSvgPath,
  buildEdSpeechBubbleExportSvg,
  createDefaultEdProceduralBubbleParams,
  ED_ARTBOARD_PRESETS,
  ED_CUSTOM_ARTBOARD_LIMITS,
  exportEdSpeechBubbleAsset,
  type EdArtboardPresetId,
  type EdProceduralBubbleParams,
  type EdSmartCharacterPartSlot,
  type EdSpeechBubbleEmotionType,
  type EdSpeechBubbleShapeType,
} from "./studio-smart-editor-magic-suite";

export interface StudioSmartBubbleCharacterPanelProps {
  readonly onInsertBubble?: (variant: BubbleVariant) => void;
  readonly onInsertAsset?: StudioSmartEditorInsert;
  readonly onInsertFrame?: (source: StudioEditableFrameSource, buildFrame: typeof buildStudioEditableFrame) => boolean;
  readonly onApplyArtboard?: (size: { width: number; height: number }) => boolean;
  readonly insertionDisabled?: boolean;
  readonly insertionTargetKey?: string;
}

const BUBBLE_SHAPES: readonly { readonly id: EdSpeechBubbleShapeType; readonly labelKo: string }[] = [
  { id: "Ellipse", labelKo: "타원형 (Ellipse)" },
  { id: "Rectangle", labelKo: "사각형 (Rectangle)" },
  { id: "Shout", labelKo: "외침 가시형 (Shout)" },
  { id: "Thought", labelKo: "생각 구름형 (Thought)" },
  { id: "SelfTalk", labelKo: "독백 성게형 (SelfTalk)" },
  { id: "Squircle", labelKo: "스쿼클 (Squircle)" },
];

const BUBBLE_EMOTIONS: readonly { readonly id: EdSpeechBubbleEmotionType; readonly labelKo: string }[] = [
  { id: "General", labelKo: "일반" },
  { id: "Daily", labelKo: "일상" },
  { id: "Serious", labelKo: "진지" },
  { id: "Action", labelKo: "액션" },
  { id: "Comedy", labelKo: "코미디" },
  { id: "Fury", labelKo: "격노" },
  { id: "Custom", labelKo: "커스텀" },
];

function mapEdShapeToStudioVariant(shape: EdSpeechBubbleShapeType): BubbleVariant {
  switch (shape) {
    case "Shout":
      return "shout";
    case "Thought":
      return "thought";
    case "Rectangle":
      return "box";
    case "SelfTalk":
      return "whisper";
    case "Squircle":
    case "Ellipse":
    default:
      return "speech";
  }
}

export function StudioSmartBubbleCharacterPanel({
  onInsertBubble,
  onInsertAsset,
  onInsertFrame,
  onApplyArtboard,
  insertionDisabled = false,
  insertionTargetKey = "standalone",
}: StudioSmartBubbleCharacterPanelProps): ReactElement {
  const pick = useBilingual("studio.smartEditorInsertion");
  const [activeSubTab, setActiveSubTab] = useState<"proceduralBubble" | "smartCharacter" | "editableCut">(
    "proceduralBubble",
  );

  // Procedural Bubble State
  const [bubbleParams, setBubbleParams] = useState<EdProceduralBubbleParams>(() =>
    createDefaultEdProceduralBubbleParams("Shout", "Action"),
  );
  const [mergeCount, setMergeCount] = useState<number>(2);
  const [mergedAsset, setMergedAsset] = useState<{ readonly key: string; readonly asset: StudioSmartEditorAsset } | null>(null);
  const [mergeBusy, setMergeBusy] = useState(false);
  const [insertionStatus, setInsertionStatus] = useState("");
  const generation = useRef(0);
  useEffect(() => {
    generation.current += 1;
    return () => { generation.current += 1; };
  }, [insertionTargetKey, insertionDisabled]);

  // Smart Character (16 SVG Slots) State
  const [smartChar, setSmartChar] = useState(createSmartEditorCharacterState);
  const [selectedPartSlot, setSelectedPartSlot] = useState<EdSmartCharacterPartSlot>("front_hair");

  // Editable Polygon Cut & Artboard Preset State
  const [artboardPreset, setArtboardPreset] = useState<EdArtboardPresetId>("Naver");
  const [customWidthPx, setCustomWidthPx] = useState<number>(800);
  const [customHeightPx, setCustomHeightPx] = useState<number>(2400);
  const [transparentExport, setTransparentExport] = useState<boolean>(true);
  const [exportStatus, setExportStatus] = useState<string>("");
  const [cutCornerRadius, setCutCornerRadius] = useState<number>(12);

  const customArtboardValid = isStudioCanvasWidth(customWidthPx) && isStudioCanvasHeight(customHeightPx);
  const mergeKey = JSON.stringify({ params: bubbleParams, count: mergeCount });
  const currentMergedAsset = mergedAsset?.key === mergeKey ? mergedAsset.asset : null;

  const insertAsset: StudioSmartEditorInsert = (asset) => {
    if (insertionDisabled || !onInsertAsset) {
      setInsertionStatus(pick("현재 원고에 요소를 넣을 수 없어요. 잠금 상태를 확인해 주세요.", "This manuscript is locked or unavailable for insertion."));
      return false;
    }
    try {
      if (!onInsertAsset(asset)) {
        setInsertionStatus(pick("요소를 추가하지 못했어요. 원고 상태를 확인한 뒤 다시 시도해 주세요.", "The element was not inserted. Check the manuscript and try again."));
        return false;
      }
      setInsertionStatus(pick("원고에 SVG 요소를 추가했어요.", "The SVG element was added to the manuscript."));
      return true;
    } catch {
      setInsertionStatus(pick("요소를 추가하지 못했어요. 원고 상태를 확인한 뒤 다시 시도해 주세요.", "The element was not inserted. Check the manuscript and try again."));
      return false;
    }
  };

  const bubbleAsset = useMemo(() => buildSmartEditorBubbleAsset(bubbleParams), [bubbleParams]);
  const isSelfTalk = bubbleParams.shapeType === "SelfTalk";

  const handleExportBubble = async (format: "png" | "webp" | "svg") => {
    try {
      const result = await exportEdSpeechBubbleAsset(bubbleParams, format, {
        transparentBackground: transparentExport,
      });
      downloadBlob(result.blob, `speech-bubble-${bubbleParams.shapeType.toLowerCase()}.${format}`);
      setExportStatus(
        `${format.toUpperCase()} (${transparentExport ? "투명 배경" : "배경 포함"}) 내보내기 완료`,
      );
    } catch {
      setExportStatus("이미지를 내보내는 중 문제가 발생했어요.");
    }
  };

  const editableCutPath = useMemo(
    () =>
      buildEdEditableCutSvgPath([
        { x: 20, y: 15, cornerRadius: cutCornerRadius },
        { x: 670, y: 40, cornerRadius: cutCornerRadius },
        { x: 660, y: 420, cornerRadius: cutCornerRadius },
        { x: 15, y: 390, cornerRadius: cutCornerRadius },
      ]),
    [cutCornerRadius],
  );

  const handleShapeSelect = (shapeType: EdSpeechBubbleShapeType) => {
    setBubbleParams((prev) => ({
      ...createDefaultEdProceduralBubbleParams(shapeType, prev.emotionType),
      tailThickness: prev.tailThickness,
    }));
  };

  const handleMergeBubbles = async () => {
    if (mergeBusy) return;
    const requestGeneration = generation.current;
    setMergeBusy(true);
    setInsertionStatus("");
    try {
      const asset = await buildSmartEditorMergedBubbleAsset(bubbleParams, mergeCount);
      if (generation.current !== requestGeneration) return;
      setMergedAsset({ key: mergeKey, asset });
    } catch {
      if (generation.current === requestGeneration) {
        setInsertionStatus(pick("말풍선을 연결하지 못했어요. 다시 시도해 주세요.", "The bubbles could not be joined. Try again."));
      }
    } finally {
      setMergeBusy(false);
    }
  };

  const applyArtboard = () => {
    if (insertionDisabled || !onApplyArtboard) return;
    const preset = ED_ARTBOARD_PRESETS.find((value) => value.id === artboardPreset);
    const width = artboardPreset === "Custom" ? customWidthPx : preset?.widthPx;
    const height = artboardPreset === "Custom" ? customHeightPx : preset?.heightPx;
    if (!isStudioCanvasWidth(width) || !isStudioCanvasHeight(height)) return;
    try {
      setInsertionStatus(onApplyArtboard({ width, height })
        ? pick(`현재 페이지 대지를 ${width}×${height}px로 적용했어요.`, `The current page artboard is now ${width}×${height}px.`)
        : pick("대지를 적용하지 못했어요. 원고 상태를 확인해 주세요.", "The artboard was not applied. Check the manuscript."));
    } catch {
      setInsertionStatus(pick("대지를 적용하지 못했어요. 원고 상태를 확인해 주세요.", "The artboard was not applied. Check the manuscript."));
    }
  };

  const insertFrame = () => {
    if (insertionDisabled || !onInsertFrame) return;
    try {
      setInsertionStatus(onInsertFrame(createStudioEditableFrameSource(cutCornerRadius), buildStudioEditableFrame)
        ? pick("원고에 편집 가능한 컷 프레임을 추가했어요.", "An editable panel frame was added to the manuscript.")
        : pick("컷 프레임을 추가하지 못했어요. 원고 상태를 확인해 주세요.", "The panel frame was not added. Check the manuscript."));
    } catch {
      setInsertionStatus(pick("컷 프레임을 추가하지 못했어요. 원고 상태를 확인해 주세요.", "The panel frame was not added. Check the manuscript."));
    }
  };

  return (
    <section
      aria-label={pick("말풍선·벡터 캐릭터·다각형 컷 도구", "Bubble, vector character and polygon tools")}
      data-testid="tooning-editor-bubble-character-panel"
      className="mx-2.5 mt-2.5 flex min-w-0 flex-col gap-2 rounded-xl border border-line bg-card/85 p-2.5 text-xs text-fg [word-break:keep-all]"
    >
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <span className="font-bold text-fg">
          {pick("말풍선 · 벡터 캐릭터 · 컷 테두리", "Bubbles · Vector characters · Panel borders")}
        </span>
        <div className="flex flex-wrap gap-1" role="tablist" aria-label={pick("에디터 도구 모드", "Editor tool mode")}>
          {(
            [
              { id: "proceduralBubble", label: "절차적 말풍선·병합", icon: MessageSquarePlus },
              { id: "smartCharacter", label: "16파츠 캐릭터", icon: UserCheck },
              { id: "editableCut", label: "가변 컷·9종 대지", icon: Frame },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const active = activeSubTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActiveSubTab(tab.id)}
                className={`inline-flex min-h-11 items-center gap-1 rounded border px-2 py-0.5 text-xs font-bold ${
                  active
                    ? "border-accent bg-accent-soft text-accent"
                    : "border-line bg-raised text-fg-3"
                }`}
              >
                <Icon className="h-3 w-3" aria-hidden />
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      {activeSubTab === "proceduralBubble" && (
        <div className="flex flex-col gap-2" data-testid="ed-procedural-bubble-tab">
          <div className="grid grid-cols-3 gap-1">
            {BUBBLE_SHAPES.map((shape) => (
              <button
                key={shape.id}
                type="button"
                aria-pressed={bubbleParams.shapeType === shape.id}
                onClick={() => handleShapeSelect(shape.id)}
                className={`min-h-11 rounded border px-1.5 py-1 text-xs font-semibold ${
                  bubbleParams.shapeType === shape.id
                    ? "border-accent bg-accent-soft text-accent"
                    : "border-line bg-card text-fg-2"
                }`}
              >
                {shape.labelKo}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap gap-1">
            {BUBBLE_EMOTIONS.map((em) => (
              <button
                key={em.id}
                type="button"
                aria-pressed={bubbleParams.emotionType === em.id}
                onClick={() => setBubbleParams((prev) => ({ ...prev,
                  ...createDefaultEdProceduralBubbleParams(prev.shapeType, em.id),
                  hasTail: prev.hasTail, tailThickness: prev.tailThickness, tailTipOffset: prev.tailTipOffset,
                }))}
                className={`min-h-11 min-w-11 rounded border px-1.5 py-0.5 text-xs font-bold ${
                  bubbleParams.emotionType === em.id
                    ? "border-accent bg-accent text-on-accent"
                    : "border-line bg-raised text-fg-3"
                }`}
              >
                {em.labelKo}
              </button>
            ))}
          </div>

          {/* Procedural Geometry Sliders */}
          <div className="grid grid-cols-2 gap-1.5 rounded border border-line bg-canvas/40 p-2 text-xs">
            <label className="flex flex-col gap-0.5">
              <span className="tabular-nums [word-break:keep-all]">{pick("꼭짓점/구름 수", "Points / cloud lobes")} ({bubbleParams.shapeType === "Thought" ? bubbleParams.numCurves : bubbleParams.numPoints})</span>
              <input
                type="range"
                className="min-h-11 min-w-0 w-full"
                min={isSelfTalk ? 12 : 8}
                max={bubbleParams.shapeType === "Thought" ? 30 : isSelfTalk ? 48 : 56}
                value={bubbleParams.shapeType === "Thought" ? bubbleParams.numCurves : bubbleParams.numPoints}
                onChange={(e) =>
                  setBubbleParams((prev) => ({ ...prev, [prev.shapeType === "Thought" ? "numCurves" : "numPoints"]: Number(e.target.value) }))
                }
              />
            </label>
            <label className="flex flex-col gap-0.5">
              <span className="tabular-nums [word-break:keep-all]">꼬리 두께 ({bubbleParams.tailThickness})</span>
              <input
                type="range"
                className="min-h-11 min-w-0 w-full"
                min={10}
                max={100}
                step={10}
                value={bubbleParams.tailThickness}
                onChange={(e) =>
                  setBubbleParams((prev) => ({ ...prev, tailThickness: Number(e.target.value) }))
                }
              />
            </label>
            <label className="flex flex-col gap-0.5">
              <span className="tabular-nums [word-break:keep-all]">{isSelfTalk ? pick("가시 길이", "Spine length") : pick("가시 뾰족함", "Spine sharpness")} ({isSelfTalk ? bubbleParams.normalLength : bubbleParams.sharpness.toFixed(1)})</span>
              <input
                type="range"
                className="min-h-11 min-w-0 w-full"
                min={isSelfTalk ? 0 : 1.2}
                max={isSelfTalk ? 120 : 4.5}
                step={isSelfTalk ? 1 : 0.1}
                value={isSelfTalk ? bubbleParams.normalLength : bubbleParams.sharpness}
                onChange={(e) =>
                  setBubbleParams((prev) => ({ ...prev, [prev.shapeType === "SelfTalk" ? "normalLength" : "sharpness"]: Number(e.target.value) }))
                }
              />
            </label>
            <label className="flex flex-col gap-0.5">
              <span className="tabular-nums [word-break:keep-all]">{isSelfTalk ? pick("길이 편차", "Length variation") : pick("반지름 편차", "Radius variation")} ({Math.round((isSelfTalk ? bubbleParams.lengthVariance : bubbleParams.radiusVariance) * 100)}%)</span>
              <input
                type="range"
                className="min-h-11 min-w-0 w-full"
                min={0}
                max={1}
                step={0.05}
                value={isSelfTalk ? bubbleParams.lengthVariance : bubbleParams.radiusVariance}
                onChange={(e) =>
                  setBubbleParams((prev) => ({ ...prev, [prev.shapeType === "SelfTalk" ? "lengthVariance" : "radiusVariance"]: Number(e.target.value) }))
                }
              />
            </label>
            <label className="flex flex-col gap-0.5">
              <span className="tabular-nums [word-break:keep-all]">{isSelfTalk ? pick("안쪽 비율", "Inner ratio") : pick("각도 편차", "Angle variation")} ({Math.round((isSelfTalk ? bubbleParams.innerRatio : bubbleParams.angleVariance) * 100)}%)</span>
              <input
                type="range"
                className="min-h-11 min-w-0 w-full"
                min={isSelfTalk ? 0.45 : 0}
                max={isSelfTalk ? 0.95 : 1}
                step={0.05}
                value={isSelfTalk ? bubbleParams.innerRatio : bubbleParams.angleVariance}
                onChange={(e) =>
                  setBubbleParams((prev) => ({ ...prev, [prev.shapeType === "SelfTalk" ? "innerRatio" : "angleVariance"]: Number(e.target.value) }))
                }
              />
            </label>
            {isSelfTalk ? <>
              <label className="flex flex-col gap-0.5">
                <span>{pick("가시 밑변 폭", "Spine root width")} ({bubbleParams.taperWidth})</span>
                <input type="range" className="min-h-11 min-w-0 w-full" min={0.5} max={12} step={0.5} value={bubbleParams.taperWidth}
                  onChange={(event) => setBubbleParams((previous) => ({ ...previous, taperWidth: Number(event.target.value) }))} />
              </label>
              <label className="flex flex-col gap-0.5">
                <span>{pick("외곽 점선 길이", "Outline dash length")} ({bubbleParams.normalSpacing})</span>
                <input type="range" className="min-h-11 min-w-0 w-full" min={1} max={24} step={1} value={bubbleParams.normalSpacing}
                  onChange={(event) => setBubbleParams((previous) => ({ ...previous, normalSpacing: Number(event.target.value) }))} />
              </label>
            </> : null}
            <div className="flex flex-wrap items-center gap-1">
              {(
                [
                  { label: "좌하", offset: [-52, 92] as const },
                  { label: "하단", offset: [0, 96] as const },
                  { label: "우하", offset: [52, 92] as const },
                ] as const
              ).map((dir) => (
                <button
                  key={dir.label}
                  type="button"
                  onClick={() =>
                    setBubbleParams((prev) => ({
                      ...prev,
                      hasTail: true,
                      tailTipOffset: dir.offset,
                    }))
                  }
                  className="min-h-11 flex-1 rounded border border-line bg-panel px-1.5 text-xs font-semibold text-fg-2 hover:text-fg"
                >
                  {dir.label}
                </button>
              ))}
            </div>
          </div>

          {/* Live SVG Procedural Path & Boolean Merge (2..5 bubbles) */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded border border-line bg-card p-2">
            <img
              src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(bubbleAsset.svg)}`}
              width={bubbleAsset.width} height={bubbleAsset.height}
              className="h-14 w-24 shrink-0 rounded border border-line bg-raised p-1"
              alt={pick("절차적 말풍선 SVG 프리뷰", "Procedural bubble SVG preview")} />
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              <div className="flex flex-wrap items-center gap-1">
                <label className="text-xs font-semibold">
                  병합 개수(2~5):
                  <select
                    aria-label="병합할 말풍선 개수"
                    value={mergeCount}
                    onChange={(e) => setMergeCount(Number(e.target.value))}
                    className="ml-1 min-h-11 rounded border border-line bg-field px-1 py-0.5"
                  >
                    {[2, 3, 4, 5].map((n) => (
                      <option key={n} value={n}>
                        {n}개
                      </option>
                    ))}
                  </select>
                </label>
                <button
                  type="button"
                  onClick={() => void handleMergeBubbles()}
                  disabled={mergeBusy}
                  className="inline-flex min-h-11 items-center gap-1 rounded border border-accent bg-accent-soft px-2 py-0.5 text-xs font-bold text-accent disabled:opacity-50"
                >
                  <Combine className="h-3 w-3" aria-hidden />
                  {mergeBusy ? pick("말풍선 연결 중…", "Joining bubbles…") : pick("연결 말풍선 만들기", "Join bubbles")}
                </button>
                {onInsertAsset ? <button type="button" disabled={insertionDisabled}
                  onClick={() => insertAsset(bubbleAsset)}
                  className="min-h-11 rounded bg-accent px-3 text-xs font-bold text-on-accent disabled:opacity-50">
                  {pick("현재 모양을 SVG 요소로 넣기", "Insert current shape as SVG")}
                </button> : null}
                {onInsertBubble ? (
                  <button
                    type="button"
                    disabled={insertionDisabled}
                    onClick={() => onInsertBubble(mapEdShapeToStudioVariant(bubbleParams.shapeType))}
                    className="min-h-11 rounded border border-line bg-panel px-3 text-xs font-bold text-fg disabled:opacity-50"
                  >
                    {pick("기본 텍스트 말풍선 넣기", "Insert basic text bubble")}
                  </button>
                ) : null}
              </div>
              {currentMergedAsset ? <div className="flex flex-col gap-2">
                <img alt={pick("연결 말풍선 미리보기", "Joined bubble preview")}
                  src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(currentMergedAsset.svg)}`}
                  width={currentMergedAsset.width} height={currentMergedAsset.height} className="h-20 max-w-full object-contain" />
                {onInsertAsset ? <button type="button" disabled={insertionDisabled}
                  onClick={() => insertAsset(currentMergedAsset)} className="min-h-11 rounded border border-accent bg-accent-soft px-3 text-xs font-semibold text-accent disabled:opacity-50">
                  {pick("연결 말풍선을 SVG 요소로 넣기", "Insert joined bubbles as SVG")}
                </button> : null}
              </div> : null}
              <div className="mt-1 flex flex-wrap items-center gap-1.5">
                <label className="inline-flex min-h-11 items-center gap-1.5 rounded border border-line bg-panel px-2 text-xs text-fg-2">
                  <input
                    type="checkbox"
                    checked={transparentExport}
                    onChange={(e) => setTransparentExport(e.target.checked)}
                  />
                  <span className="[word-break:keep-all]">투명 배경</span>
                </label>
                {(["png", "webp", "svg"] as const).map((fmt) => (
                  <button
                    key={fmt}
                    type="button"
                    onClick={() => void handleExportBubble(fmt)}
                    aria-label={pick(`말풍선 그림 파일 받기 (${fmt.toUpperCase()})`, `Download bubble image (${fmt.toUpperCase()})`)}
                    className="inline-flex min-h-11 items-center gap-1 rounded border border-line bg-panel px-2 text-xs font-semibold text-fg hover:bg-raised"
                  >
                    <Download className="h-3.5 w-3.5" aria-hidden />
                    {fmt.toUpperCase()}
                  </button>
                ))}
              </div>
              {exportStatus ? (
                <span className="text-xs font-medium text-fg-2 [word-break:keep-all]">
                  {exportStatus} · SVG {buildEdSpeechBubbleExportSvg(bubbleParams, { transparentBackground: transparentExport }).length}B
                </span>
              ) : null}
            </div>
          </div>
        </div>
      )}

      {activeSubTab === "smartCharacter" && (
        <StudioSmartCharacterComposer state={smartChar} onChange={setSmartChar}
          selectedPart={selectedPartSlot} onSelectPart={setSelectedPartSlot}
          onInsertAsset={onInsertAsset ? insertAsset : undefined} disabled={insertionDisabled} />
      )}

      {activeSubTab === "editableCut" && (
        <div className="flex flex-col gap-2" data-testid="ed-editable-cut-tab">
          <label className="flex flex-col gap-0.5 text-xs font-semibold">
            <span className="[word-break:keep-all]">웹툰 아트보드 규격 프리셋 (9종)</span>
            <select
              aria-label={pick("대지 규격 참고", "Artboard size reference")}
              value={artboardPreset}
              onChange={(e) => {
                const preset = ED_ARTBOARD_PRESETS.find((value) => value.id === e.target.value);
                if (preset) { setArtboardPreset(preset.id); setInsertionStatus(""); }
              }}
              className="min-h-11 rounded border border-line bg-field px-1.5 py-1 text-xs"
            >
              {ED_ARTBOARD_PRESETS.map((preset) => (
                <option key={preset.id} value={preset.id}>
                  {preset.labelKo}
                </option>
              ))}
            </select>
          </label>
          {artboardPreset === "Custom" ? (
            <div className="grid grid-cols-2 gap-1.5 rounded border border-line bg-canvas/40 p-2 text-xs">
              <label className="flex flex-col gap-0.5">
                <span className="[word-break:keep-all]">폭 ({ED_CUSTOM_ARTBOARD_LIMITS.minWidthPx}..{ED_CUSTOM_ARTBOARD_LIMITS.maxWidthPx}px)</span>
                <input
                  type="number"
                  aria-label={pick("대지 폭", "Artboard width")}
                  aria-invalid={!isStudioCanvasWidth(customWidthPx)}
                  min={ED_CUSTOM_ARTBOARD_LIMITS.minWidthPx}
                  max={ED_CUSTOM_ARTBOARD_LIMITS.maxWidthPx}
                  value={customWidthPx}
                  onChange={(e) => { setCustomWidthPx(Number(e.target.value)); setInsertionStatus(""); }}
                  className="min-h-11 rounded border border-line bg-field px-2 tabular-nums"
                />
              </label>
              <label className="flex flex-col gap-0.5">
                <span className="[word-break:keep-all]">높이 ({ED_CUSTOM_ARTBOARD_LIMITS.minHeightPx}..{ED_CUSTOM_ARTBOARD_LIMITS.maxHeightPx}px)</span>
                <input
                  type="number"
                  aria-label={pick("대지 높이", "Artboard height")}
                  aria-invalid={!isStudioCanvasHeight(customHeightPx)}
                  min={ED_CUSTOM_ARTBOARD_LIMITS.minHeightPx}
                  max={ED_CUSTOM_ARTBOARD_LIMITS.maxHeightPx}
                  value={customHeightPx}
                  onChange={(e) => { setCustomHeightPx(Number(e.target.value)); setInsertionStatus(""); }}
                  className="min-h-11 rounded border border-line bg-field px-2 tabular-nums"
                />
              </label>
              <span className="col-span-2 text-xs text-fg-2 tabular-nums [word-break:keep-all]">
                {customArtboardValid ? `${customWidthPx}×${customHeightPx}px`
                  : pick("폭 100~4000px, 높이 100~30000px의 정수를 입력해 주세요.", "Enter whole pixels: width 100–4000 and height 100–30000.")}
              </span>
            </div>
          ) : null}
          <button type="button" disabled={insertionDisabled || !onApplyArtboard || (artboardPreset === "Custom" && !customArtboardValid)} onClick={applyArtboard}
            className="min-h-11 rounded-lg border border-accent bg-accent-soft px-3 font-semibold text-accent disabled:opacity-50">
            {pick("현재 페이지 대지에 적용", "Apply to current page artboard")}
          </button>
          <label className="flex flex-col gap-0.5 text-xs">
            <span>가변 다각형 컷(editableCut) 꼭짓점 코너 라운드 반경: {cutCornerRadius}px</span>
            <input
              type="range"
                className="min-h-11 min-w-0 w-full"
              min={0}
              max={48}
              value={cutCornerRadius}
              onChange={(e) => setCutCornerRadius(Number(e.target.value))}
            />
          </label>
          <svg viewBox="0 0 700 450" className="h-32 max-w-full rounded border border-line bg-panel"
            role="img" aria-label={pick("둥근 다각형 컷 테두리 미리보기", "Rounded panel border preview")}>
            <path d={editableCutPath} fill="none" stroke="currentColor" strokeWidth="4" />
          </svg>
          {onInsertFrame ? <button type="button" disabled={insertionDisabled} onClick={insertFrame}
            className="min-h-11 rounded-lg bg-accent px-3 font-semibold text-on-accent disabled:opacity-50">
            {pick("편집 가능한 컷 프레임 넣기", "Insert editable panel frame")}
          </button> : null}
          {onInsertAsset ? <button type="button" disabled={insertionDisabled}
            onClick={() => insertAsset(buildSmartEditorCutAsset(cutCornerRadius))}
            className="min-h-11 rounded-lg bg-accent px-3 font-semibold text-on-accent disabled:opacity-50">
            {pick("컷 테두리를 SVG 요소로 넣기", "Insert panel border as SVG")}
          </button> : null}
        </div>
      )}
      <p className="text-xs leading-relaxed text-fg-2 [word-break:keep-all]">
        {pick("말풍선과 캐릭터 SVG는 생성 설정도 보관해요. 대사는 기본 텍스트 말풍선에서 편집할 수 있어요.",
          "Bubble and character SVGs also retain their generator settings. Edit dialogue in a basic text bubble.")}
      </p>
      {insertionStatus ? <p role="status" aria-live="polite" className="text-xs leading-relaxed text-fg-2 [word-break:keep-all]">{insertionStatus}</p> : null}
    </section>
  );
}
