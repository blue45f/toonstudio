/** 말풍선과 캐릭터, 컷 테두리를 미리 보고 현재 원고에 넣는다. */
import { Check, ChevronDown, Combine, Download, SlidersHorizontal } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState, type ReactElement } from "react";
import { isStudioCanvasHeight, isStudioCanvasWidth, type StudioEditableFrameSource } from "@toonstudio/contracts/studio-authoring-geometry";

import type { BubbleVariant } from "../studio-assets";
import { downloadBlob } from "../export/studio-export";
import { StudioVectorToggle } from "./StudioVectorToggle";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { StudioBubbleVectorTabBar, type BubbleVectorTab } from "./StudioBubbleVectorTabBar";
import { ARTBOARD_LABELS, BUBBLE_EMOTIONS, VECTOR_BUBBLES } from "./studio-bubble-vector-labels";
import { StudioSmartCharacterComposer } from "./StudioSmartCharacterComposer";
import { createSmartEditorCharacterState } from "./studio-smart-character-svg";
import { buildStudioEditableFrame, createStudioEditableFrameSource } from "./studio-editable-frame-builder";
import {
  buildSmartEditorBubbleAsset, buildSmartEditorCutAsset, buildSmartEditorMergedBubbleAsset,
  type StudioSmartEditorAsset, type StudioSmartEditorInsert,
} from "./studio-smart-editor-insertion";

import {
  buildEdEditableCutSvgPath,
  generateEdProceduralSpeechBubbleSvgPath,
  createDefaultEdProceduralBubbleParams,
  ED_ARTBOARD_PRESETS,
  ED_CUSTOM_ARTBOARD_LIMITS,
  exportEdSpeechBubbleAsset,
  type EdArtboardPresetId,
  type EdProceduralBubbleParams,
  type EdSmartCharacterPartSlot,
  type EdSpeechBubbleShapeType,
} from "./studio-smart-editor-magic-suite";

import "./studio-bubble-character-panel.css";

export interface StudioSmartBubbleCharacterPanelProps {
  readonly onInsertBubble?: (variant: BubbleVariant) => void;
  readonly onInsertAsset?: StudioSmartEditorInsert;
  readonly onInsertFrame?: (source: StudioEditableFrameSource, buildFrame: typeof buildStudioEditableFrame) => boolean;
  readonly onApplyArtboard?: (size: { width: number; height: number }) => boolean;
  readonly insertionDisabled?: boolean;
  readonly insertionTargetKey?: string;
}

// 단추와 원고가 같은 윤곽 계산을 쓴다. 수치를 바꿀 때는 큰 미리보기만 갱신한다.
const BUBBLE_SHAPES = VECTOR_BUBBLES.map(({ id, label: [ko, en], variant, ink }) => ({
  id, ko, en, variant, ink,
  ...generateEdProceduralSpeechBubbleSvgPath(createDefaultEdProceduralBubbleParams(id, "Action")),
}));

const TAILS = [
  { ko: "없음", en: "None", offset: null },
  { ko: "왼쪽", en: "Left", offset: [-52, 92] },
  { ko: "아래", en: "Down", offset: [0, 96] },
  { ko: "오른쪽", en: "Right", offset: [52, 92] },
] as const;

type Notice = readonly [ko: string, en: string];
type GeometryKey = "numCurves" | "convexity" | "numPoints" | "sharpness" | "radiusVariance" | "angleVariance"
  | "normalLength" | "lengthVariance" | "innerRatio" | "taperWidth" | "normalSpacing" | "tailThickness" | "exponent";
const INSERT_FAILED: Notice = [
  "요소를 추가하지 못했어요. 원고 상태를 확인한 뒤 다시 시도해 주세요.",
  "The element was not inserted. Check the manuscript and try again.",
];
const INSERT_LOCKED: Notice = [
  "현재 원고에 요소를 넣을 수 없어요. 잠금 상태를 확인해 주세요.",
  "This manuscript is locked or unavailable for insertion.",
];

export function StudioSmartBubbleCharacterPanel({
  onInsertBubble,
  onInsertAsset,
  onInsertFrame,
  onApplyArtboard,
  insertionDisabled = false,
  insertionTargetKey = "standalone",
}: StudioSmartBubbleCharacterPanelProps): ReactElement {
  const pick = useBilingual("studio.smartEditorInsertion");
  const prefix = useId();
  const [activeSubTab, setActiveSubTab] = useState<BubbleVectorTab>("proceduralBubble");

  const [bubbleParams, setBubbleParams] = useState<EdProceduralBubbleParams>(() =>
    createDefaultEdProceduralBubbleParams("Shout", "Action"),
  );
  const [mergeCount, setMergeCount] = useState<number>(2);
  const [mergedAsset, setMergedAsset] = useState<{ readonly key: string; readonly asset: StudioSmartEditorAsset } | null>(null);
  const [mergeBusy, setMergeBusy] = useState(false);
  const [insertionStatus, setInsertionStatus] = useState<Notice | null>(null);
  const generation = useRef(0);
  useEffect(() => {
    generation.current += 1;
    return () => { generation.current += 1; };
  }, [insertionTargetKey, insertionDisabled]);

  const [smartChar, setSmartChar] = useState(createSmartEditorCharacterState);
  const [selectedPartSlot, setSelectedPartSlot] = useState<EdSmartCharacterPartSlot>("front_hair");

  const [artboardPreset, setArtboardPreset] = useState<EdArtboardPresetId>("Naver");
  const [customWidthPx, setCustomWidthPx] = useState<number>(800);
  const [customHeightPx, setCustomHeightPx] = useState<number>(2400);
  const [transparentExport, setTransparentExport] = useState<boolean>(true);
  const [exportStatus, setExportStatus] = useState<Notice | null>(null);
  const [cutCornerRadius, setCutCornerRadius] = useState<number>(12);

  const customArtboardValid = isStudioCanvasWidth(customWidthPx) && isStudioCanvasHeight(customHeightPx);
  const mergeKey = JSON.stringify({ params: bubbleParams, count: mergeCount, insertionTargetKey });
  const currentMergedAsset = mergedAsset?.key === mergeKey ? mergedAsset.asset : null;

  const insertAsset: StudioSmartEditorInsert = (asset) => {
    if (insertionDisabled || !onInsertAsset) {
      setInsertionStatus(INSERT_LOCKED);
      return false;
    }
    try {
      if (!onInsertAsset(asset)) {
        setInsertionStatus(INSERT_FAILED);
        return false;
      }
      setInsertionStatus(["원고에 SVG 요소를 추가했어요.", "The SVG element was added to the manuscript."]);
      return true;
    } catch {
      setInsertionStatus(INSERT_FAILED);
      return false;
    }
  };

  const bubbleAsset = useMemo(() => buildSmartEditorBubbleAsset(bubbleParams), [bubbleParams]);
  const isSelfTalk = bubbleParams.shapeType === "SelfTalk";

  const handleExportBubble = async (format: "png" | "webp" | "svg") => {
    setExportStatus(null);
    try {
      const result = await exportEdSpeechBubbleAsset(bubbleParams, format, {
        transparentBackground: transparentExport,
      });
      downloadBlob(result.blob, `speech-bubble-${bubbleParams.shapeType.toLowerCase()}.${format}`);
      const file = format.toUpperCase();
      setExportStatus(transparentExport
        ? [`투명 배경으로 ${file} 파일을 받았어요.`, `Downloaded ${file} with a transparent background.`]
        : [`배경을 포함해 ${file} 파일을 받았어요.`, `Downloaded ${file} with a background.`]);
    } catch {
      setExportStatus(["이미지를 내보내는 중 문제가 발생했어요.", "Could not export the bubble. Try again."]);
    }
  };

  const editableCutPath = useMemo(
    () => buildEdEditableCutSvgPath(createStudioEditableFrameSource(cutCornerRadius).vertices),
    [cutCornerRadius],
  );

  const handleShapeSelect = (shapeType: EdSpeechBubbleShapeType) => {
    if (shapeType === bubbleParams.shapeType) return;
    setBubbleParams((prev) => ({
      ...createDefaultEdProceduralBubbleParams(shapeType, prev.emotionType),
      tailThickness: prev.tailThickness,
    }));
  };

  const handleMergeBubbles = async () => {
    if (mergeBusy) return;
    const requestGeneration = generation.current;
    setMergeBusy(true);
    setInsertionStatus(null);
    try {
      const asset = await buildSmartEditorMergedBubbleAsset(bubbleParams, mergeCount);
      if (generation.current !== requestGeneration) return;
      setMergedAsset({ key: mergeKey, asset });
    } catch {
      if (generation.current === requestGeneration) {
        setInsertionStatus(["말풍선을 연결하지 못했어요. 다시 시도해 주세요.", "The bubbles could not be joined. Try again."]);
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
        ? [`현재 페이지 대지를 ${width}×${height}px로 적용했어요.`, `The current page artboard is now ${width}×${height}px.`]
        : ["대지를 적용하지 못했어요. 원고 상태를 확인해 주세요.", "The artboard was not applied. Check the manuscript."]);
    } catch {
      setInsertionStatus(["대지를 적용하지 못했어요. 원고 상태를 확인해 주세요.", "The artboard was not applied. Check the manuscript."]);
    }
  };

  const insertFrame = () => {
    if (insertionDisabled || !onInsertFrame) return;
    try {
      setInsertionStatus(onInsertFrame(createStudioEditableFrameSource(cutCornerRadius), buildStudioEditableFrame)
        ? ["원고에 편집 가능한 컷 프레임을 추가했어요.", "An editable panel frame was added to the manuscript."]
        : ["컷 프레임을 추가하지 못했어요. 원고 상태를 확인해 주세요.", "The panel frame was not added. Check the manuscript."]);
    } catch {
      setInsertionStatus(["컷 프레임을 추가하지 못했어요. 원고 상태를 확인해 주세요.", "The panel frame was not added. Check the manuscript."]);
    }
  };

  const selectedShape = BUBBLE_SHAPES.find(shape => shape.id === bubbleParams.shapeType);
  const panelProps = (tab: BubbleVectorTab) => ({
    role: "tabpanel",
    id: `${prefix}-panel-${tab}`,
    "aria-labelledby": `${prefix}-tab-${tab}`,
    hidden: activeSubTab !== tab,
  });

  const slider = (key: GeometryKey, name: string, min: number, max: number, step = 1, percentage = false) => {
    const value = bubbleParams[key];
    const display = percentage ? `${Math.round(value * 100)}%` : String(value);
    return (
      <label>
        <span>{name} <b>{display}</b></span>
        <input type="range" aria-label={name} aria-valuetext={display}
          min={min} max={max} step={step} value={value}
          onChange={event => {
            const next = event.currentTarget.valueAsNumber;
            setBubbleParams(previous => ({ ...previous, [key]: next }));
          }} />
      </label>
    );
  };

  return (
    <section
      aria-label={pick("말풍선·벡터 캐릭터·다각형 컷 도구", "Bubble, vector character and polygon tools")}
      data-testid="tooning-editor-bubble-character-panel"
      className="studio-bubble-vector text-xs text-fg"
    >
      <StudioBubbleVectorTabBar prefix={prefix} active={activeSubTab} onSelect={tab => {
        setActiveSubTab(tab);
        setInsertionStatus(null);
      }} />
      {insertionDisabled ? <p className="text-fg-2">{pick(...INSERT_LOCKED)}</p> : null}
      {insertionStatus && !insertionDisabled ? <p role="status" className="text-fg-2">{pick(...insertionStatus)}</p> : null}

      <div {...panelProps("proceduralBubble")}>
        {activeSubTab === "proceduralBubble" && (
          <div className="studio-bubble-vector-stack" data-testid="ed-procedural-bubble-tab">
            <div className="studio-vector-shapes" role="group" aria-label={pick("말풍선 모양", "Bubble shape")}>
              {BUBBLE_SHAPES.map(shape => {
                const active = bubbleParams.shapeType === shape.id;
                return (
                  <button key={shape.id} type="button" data-studio-vector-shape={shape.id}
                    aria-pressed={active} onClick={() => handleShapeSelect(shape.id)}>
                    <svg viewBox="-4 -6 248 176" width="54" height="38" fill={shape.ink}
                      stroke="currentColor" strokeWidth="5" strokeLinejoin="round" aria-hidden="true" focusable="false">
                      <path d={shape.bodyPathD} fillOpacity=".62" strokeDasharray={shape.strokeDasharray} />
                      {shape.tailPathD ? <path d={shape.tailPathD} fillOpacity=".62" /> : null}
                      <path d="M98 70h.1m22 0h.1m22 0h.1" strokeWidth="12" strokeLinecap="round" />
                    </svg>
                    <span>{pick(shape.ko, shape.en)}</span>
                    {active ? <Check className="studio-vector-check" size={15} aria-hidden /> : null}
                  </button>
                );
              })}
            </div>

            <div className="studio-vector-proof">
              <img
                src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(bubbleAsset.svg)}`}
                width={bubbleAsset.width} height={bubbleAsset.height}
                alt={pick("말풍선 미리보기", "Bubble preview")} />
              {onInsertAsset || onInsertBubble ? (
                <div className="studio-vector-insert">
                  {onInsertAsset ? (
                    <button type="button" className="studio-vector-primary" disabled={insertionDisabled}
                      aria-label={pick("현재 모양을 SVG 요소로 넣기", "Insert SVG bubble")}
                      onClick={() => insertAsset(bubbleAsset)}>
                      {pick("SVG 요소로 넣기", "Insert SVG")}
                    </button>
                  ) : null}
                  {onInsertBubble && selectedShape ? (
                    <button type="button" className={onInsertAsset ? undefined : "studio-vector-primary"}
                      aria-label={pick("기본 텍스트 말풍선 넣기", "Insert basic text bubble")}
                      disabled={insertionDisabled} onClick={() => onInsertBubble(selectedShape.variant)}>
                      {pick("텍스트 말풍선 넣기", "Insert basic text bubble")}
                    </button>
                  ) : null}
                </div>
              ) : null}
            </div>
            {onInsertBubble && onInsertAsset ? (
              <p className="text-fg-2">
                {pick("모양을 그대로 넣을 땐 SVG를, 대사를 쓸 땐 텍스트 말풍선을 고르세요.",
                  "Use SVG for this shape or a text bubble for editable dialogue.")}
              </p>
            ) : null}

            <details>
              <summary><SlidersHorizontal size={18} aria-hidden />{pick("모양과 꼬리 조절", "Shape and tail")}<ChevronDown size={16} aria-hidden /></summary>
              <div className="studio-bubble-vector-stack">
                <label className="studio-vector-setting">
                  {pick("분위기", "Mood")}
                  <select value={bubbleParams.emotionType} onChange={event => {
                    const emotion = BUBBLE_EMOTIONS.find(item => item.id === event.currentTarget.value);
                    if (emotion) setBubbleParams(previous => ({
                      ...createDefaultEdProceduralBubbleParams(previous.shapeType, emotion.id),
                      hasTail: previous.hasTail, tailThickness: previous.tailThickness, tailTipOffset: previous.tailTipOffset,
                    }));
                  }}>
                    {BUBBLE_EMOTIONS.map(({ id, label: [ko, en] }) => <option key={id} value={id}>{pick(ko, en)}</option>)}
                  </select>
                </label>
                <fieldset className="min-w-0">
                  <legend className="mb-1 font-medium">{pick("꼬리 방향", "Tail direction")}</legend>
                  <div className="studio-vector-tails">
                    {TAILS.map(({ ko, en, offset }) => (
                      <button key={en} type="button"
                        aria-pressed={offset ? bubbleParams.hasTail && Math.sign(bubbleParams.tailTipOffset[0]) === Math.sign(offset[0]) : !bubbleParams.hasTail}
                        onClick={() => setBubbleParams(previous => ({
                          ...previous, hasTail: offset !== null, tailTipOffset: offset ?? previous.tailTipOffset,
                        }))}>
                        {pick(ko, en)}
                      </button>
                    ))}
                  </div>
                </fieldset>
                <div className="studio-vector-settings">
                  {bubbleParams.hasTail && slider("tailThickness", pick("꼬리 두께", "Tail width"), 10, 100, 10)}
                  {bubbleParams.shapeType === "Shout" && <>
                    {slider("numPoints", pick("가시 수", "Spikes"), 8, 56)}
                    {slider("sharpness", pick("가시 뾰족함", "Sharpness"), 1.2, 4.5, 0.1)}
                    {slider("radiusVariance", pick("반지름 편차", "Radius variation"), 0, 1, 0.05, true)}
                    {slider("angleVariance", pick("각도 편차", "Angle variation"), 0, 1, 0.05, true)}
                  </>}
                  {isSelfTalk && <>
                    {slider("numPoints", pick("가시 수", "Spikes"), 12, 48)}
                    {slider("normalLength", pick("가시 길이", "Spike length"), 0, 120)}
                    {slider("lengthVariance", pick("길이 편차", "Length variation"), 0, 1, 0.05, true)}
                    {slider("innerRatio", pick("안쪽 비율", "Inner radius"), 0.45, 0.95, 0.05, true)}
                    {slider("taperWidth", pick("가시 밑변 폭", "Spike width"), 0.5, 12, 0.5)}
                    {slider("normalSpacing", pick("외곽 점선 길이", "Dash length"), 1, 24)}
                  </>}
                  {bubbleParams.shapeType === "Thought" && <>
                    {slider("numCurves", pick("구름 굴곡 수", "Cloud lobes"), 8, 30)}
                    {slider("convexity", pick("구름 볼륨", "Cloud fullness"), 0, 1, 0.05, true)}
                  </>}
                  {bubbleParams.shapeType === "Squircle" && slider("exponent", pick("모서리 각짐", "Corner sharpness"), 2, 10, 0.5)}
                </div>
              </div>
            </details>

            <details>
              <summary><Combine size={18} aria-hidden />{pick("말풍선 연결", "Join bubbles")}<ChevronDown size={16} aria-hidden /></summary>
              <div className="studio-bubble-vector-stack">
                <div className="studio-vector-join">
                  <select aria-label={pick("병합할 말풍선 개수", "Number of bubbles to join")} value={mergeCount}
                    onChange={event => setMergeCount(Number(event.currentTarget.value))}>
                    {[2, 3, 4, 5].map(count => (
                      <option key={count} value={count}>{pick(`${count}개`, `${count} bubbles`)}</option>
                    ))}
                  </select>
                  <button type="button" onClick={() => void handleMergeBubbles()} disabled={mergeBusy} aria-busy={mergeBusy}>
                    {mergeBusy ? pick("말풍선 연결 중…", "Joining bubbles…") : pick("연결 말풍선 만들기", "Join bubbles")}
                  </button>
                </div>
                {currentMergedAsset ? <>
                  <img alt={pick("연결 말풍선 미리보기", "Joined bubble preview")}
                    src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(currentMergedAsset.svg)}`}
                    width={currentMergedAsset.width} height={currentMergedAsset.height}
                    className="h-24 w-full object-contain" />
                  {onInsertAsset ? <button type="button" disabled={insertionDisabled} className="studio-vector-primary"
                    onClick={() => insertAsset(currentMergedAsset)}>
                    {pick("연결 말풍선을 SVG 요소로 넣기", "Insert joined bubbles as SVG")}
                  </button> : null}
                </> : null}
              </div>
            </details>
            <details open={!onInsertAsset && !onInsertBubble}>
              <summary><Download size={18} aria-hidden />{pick("그림 파일 받기", "Download image")}<ChevronDown size={16} aria-hidden /></summary>
              <StudioVectorToggle option="transparency" label={pick("투명 배경", "Transparent background")} pressed={transparentExport}
                onChange={next => { setTransparentExport(next); setExportStatus(null); }} />
              <div className="studio-vector-formats">
                {(["png", "webp", "svg"] as const).map(format => (
                  <button key={format} type="button" onClick={() => void handleExportBubble(format)}
                    aria-label={pick(`말풍선 그림 파일 받기 (${format.toUpperCase()})`, `Download bubble image (${format.toUpperCase()})`)}>
                    {format.toUpperCase()}
                  </button>
                ))}
              </div>
              {exportStatus ? <p role="status" className="text-fg-2">{pick(...exportStatus)}</p> : null}
            </details>
          </div>
        )}
      </div>

      <div {...panelProps("smartCharacter")}>
        {activeSubTab === "smartCharacter" && (
          <StudioSmartCharacterComposer state={smartChar} onChange={setSmartChar}
            selectedPart={selectedPartSlot} onSelectPart={setSelectedPartSlot}
            onInsertAsset={onInsertAsset ? insertAsset : undefined} disabled={insertionDisabled} />
        )}
      </div>

      <div {...panelProps("editableCut")}>
        {activeSubTab === "editableCut" && (
          <div className="studio-bubble-vector-stack" data-testid="ed-editable-cut-tab">
            <div className="studio-vector-proof">
              <svg viewBox="0 0 700 450" role="img"
                aria-label={pick("둥근 다각형 컷 테두리 미리보기", "Rounded panel border preview")}>
                <path d={editableCutPath} fill="none" stroke="currentColor" strokeWidth="4" />
              </svg>
              {onInsertFrame || onInsertAsset ? (
                <div className="studio-vector-insert">
                  {onInsertFrame ? <button type="button" disabled={insertionDisabled} onClick={insertFrame}
                    className="studio-vector-primary">
                    {pick("편집 가능한 컷 프레임 넣기", "Insert editable panel frame")}
                  </button> : null}
                  {onInsertAsset ? <button type="button" disabled={insertionDisabled}
                    className={onInsertFrame ? undefined : "studio-vector-primary"}
                    onClick={() => insertAsset(buildSmartEditorCutAsset(cutCornerRadius))}>
                    {pick("컷 테두리를 SVG 요소로 넣기", "Insert panel border as SVG")}
                  </button> : null}
                </div>
              ) : null}
            </div>
            <details>
              <summary>
                <SlidersHorizontal size={18} aria-hidden />
                {pick("컷 모서리 둥글기", "Panel corners")} · {cutCornerRadius}px
                <ChevronDown size={16} aria-hidden />
              </summary>
              <input type="range" className="w-full" aria-label={pick("컷 모서리 둥글기", "Panel corner radius")}
                min={0} max={48} value={cutCornerRadius} aria-valuetext={`${cutCornerRadius}px`}
                onChange={event => setCutCornerRadius(Number(event.currentTarget.value))} />
            </details>
            <label className="studio-vector-setting">
              {pick("대지 크기", "Artboard size")}
              <select aria-label={pick("대지 규격 참고", "Artboard size reference")}
                value={artboardPreset} onChange={event => {
                  const preset = ED_ARTBOARD_PRESETS.find(value => value.id === event.currentTarget.value);
                  if (preset) { setArtboardPreset(preset.id); setInsertionStatus(null); }
                }}>
                {ED_ARTBOARD_PRESETS.map(preset => (
                  <option key={preset.id} value={preset.id}>
                    {pick(...ARTBOARD_LABELS[preset.id])}
                    {preset.id !== "Custom" ? ` · ${preset.widthPx}×${preset.heightPx}` : ""}
                  </option>
                ))}
              </select>
            </label>
            {artboardPreset === "Custom" ? <>
              <div className="studio-vector-settings">
                <label>
                  <span>{pick("폭", "Width")} (px)</span>
                  <input type="number" aria-label={pick("대지 폭", "Artboard width")}
                    aria-invalid={!isStudioCanvasWidth(customWidthPx)}
                    min={ED_CUSTOM_ARTBOARD_LIMITS.minWidthPx} max={ED_CUSTOM_ARTBOARD_LIMITS.maxWidthPx}
                    value={customWidthPx}
                    onChange={event => { setCustomWidthPx(Number(event.currentTarget.value)); setInsertionStatus(null); }} />
                </label>
                <label>
                  <span>{pick("높이", "Height")} (px)</span>
                  <input type="number" aria-label={pick("대지 높이", "Artboard height")}
                    aria-invalid={!isStudioCanvasHeight(customHeightPx)}
                    min={ED_CUSTOM_ARTBOARD_LIMITS.minHeightPx} max={ED_CUSTOM_ARTBOARD_LIMITS.maxHeightPx}
                    value={customHeightPx}
                    onChange={event => { setCustomHeightPx(Number(event.currentTarget.value)); setInsertionStatus(null); }} />
                </label>
              </div>
              <p className="text-fg-2 tabular-nums" aria-live="polite">
                {customArtboardValid ? `${customWidthPx}×${customHeightPx}px`
                  : pick("폭 100~4000px, 높이 100~30000px의 정수를 입력해 주세요.",
                    "Use whole pixels, 100–4000 wide and 100–30000 high.")}
              </p>
            </> : null}
            <button type="button" disabled={insertionDisabled || !onApplyArtboard || (artboardPreset === "Custom" && !customArtboardValid)}
              onClick={applyArtboard}>
              {pick("현재 페이지 대지에 적용", "Apply to current page artboard")}
            </button>
          </div>
        )}
      </div>
    </section>
  );
}
