/**
 * 웹툰 30종 빈출 포즈 카탈로그 · 멀티컷 선화/셀톤/Depth(EXR)/Normal(EXR)/ID-Mask 일괄 추출 탭 섹션 UI.
 *
 * - Calm Atelier 시맨틱 토큰 전용(원시 색상 · 전역 전환 · Web Storage 미사용).
 * - forced-colors 체크/시스템색상 상태 표시 · role="status" 라이브 리전 · min-h-11 준수.
 */

import { Camera, Check, Layers, UserCheck } from "lucide-react";
import { useId, useMemo, useState, type ReactElement } from "react";

import type { AspectRatioPresetId } from "./isotropic-npr-ink-contract";
import {
  WEBTOON_ESSENTIAL_30_POSES,
  planAndEvaluate3dAssetPipeline,
  type BatchRenderPassId,
  type WebtoonPoseCategoryId,
} from "./multi-provider-3d-asset-pipeline";

const FOCUS_RING =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-1 focus-visible:ring-offset-canvas";
const BTN_BASE = `inline-flex min-h-11 cursor-pointer items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold [word-break:keep-all] transition-[background-color,border-color,color,transform] duration-150 enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none ${FOCUS_RING}`;
const BTN_IDLE = `${BTN_BASE} border-line bg-card text-fg hover:border-line-strong hover:bg-raised`;
const BTN_ACTIVE = `${BTN_BASE} border-accent bg-accent-soft text-accent forced-colors:border-[Highlight] forced-colors:bg-[Highlight] forced-colors:text-[HighlightText] forced-colors:underline`;

const POSE_CATEGORIES: readonly { readonly id: WebtoonPoseCategoryId; readonly labelKo: string }[] =
  Object.freeze([
    { id: "action", labelKo: "전투 · 액션" },
    { id: "romance", labelKo: "로맨스 · 감정" },
    { id: "daily", labelKo: "일상 · 대화" },
    { id: "school", labelKo: "학교 · 학원" },
    { id: "rofan", labelKo: "로판 · 판타지" },
  ]);

const BATCH_PASS_OPTIONS: readonly { readonly id: BatchRenderPassId; readonly labelKo: string; readonly formatHint: string }[] =
  Object.freeze([
    { id: "line-art", labelKo: "깔끔한 선화", formatHint: "PNG 선화 레이어" },
    { id: "cel-tone", labelKo: "셀 명암 톤", formatHint: "PNG 셀 명암 레이어" },
    { id: "depth-linear", labelKo: "원근 깊이 맵", formatHint: "EXR 선형 깊이(Depth)" },
    { id: "normal-view", labelKo: "빛 방향 맵", formatHint: "EXR 뷰 법선(Normal)" },
    { id: "object-id-mask", labelKo: "물체별 선택 마스크", formatHint: "PNG 객체 영역 마스크" },
  ]);

export interface PoseAndMultiCutTabSectionProps {
  readonly aspectPresetId: AspectRatioPresetId;
  readonly targetInkPx: number;
}

export function PoseAndMultiCutTabSection(props: PoseAndMultiCutTabSectionProps): ReactElement {
  const { aspectPresetId, targetInkPx } = props;
  const cutCountId = useId();

  const [poseCategory, setPoseCategory] = useState<WebtoonPoseCategoryId>("action");
  const [selectedPoseId, setSelectedPoseId] = useState<string>(
    WEBTOON_ESSENTIAL_30_POSES[0]?.id ?? "pose-act-01",
  );
  const [cutCount, setCutCount] = useState<number>(18);
  const [enabledPasses, setEnabledPasses] = useState<readonly BatchRenderPassId[]>([
    "line-art",
    "cel-tone",
    "depth-linear",
    "normal-view",
    "object-id-mask",
  ]);

  const categoryPoses = useMemo(
    () => WEBTOON_ESSENTIAL_30_POSES.filter((p) => p.category === poseCategory),
    [poseCategory],
  );
  const activePose =
    WEBTOON_ESSENTIAL_30_POSES.find((p) => p.id === selectedPoseId) ?? categoryPoses[0];

  const batchManifest = useMemo(
    () =>
      planAndEvaluate3dAssetPipeline({
        sceneId: "ep12-palace-master",
        assetKind: "background-prop",
        selectionMode: "auto",
        maxCreditBudget: 0,
        allowLocalParametricFallback: true,
        requireAutoRig: false,
        requirePartSegmentation: true,
        targetQuadCount: 6000,
        glbForgeProfileId: "desktop-hero",
        assetMetrics: {
          triangleCount: 92_000,
          drawCalls: 5,
          fileSizeMb: 7.4,
          maxTextureResPx: 2048,
          materialSlots: 5,
          nonManifoldEdges: 0,
        },
        cutCount,
        aspectPresetId,
        targetInkPx,
        enabledPasses,
      }).stage4,
    [cutCount, aspectPresetId, targetInkPx, enabledPasses],
  );

  const togglePass = (passId: BatchRenderPassId): void => {
    setEnabledPasses((prev) => {
      if (prev.includes(passId)) {
        return prev.length > 1 ? prev.filter((id) => id !== passId) : prev;
      }
      return [...prev, passId];
    });
  };

  return (
    <div className="grid gap-4 lg:grid-cols-2" data-testid="poses-multicut-section">
      <section className="flex flex-col gap-3 rounded-2xl border border-line bg-panel p-4">
        <header className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <UserCheck className="h-4 w-4 text-accent" aria-hidden="true" />
            <h3 className="text-sm font-bold text-fg [word-break:keep-all]">
              3D 캐릭터 스튜디오 · 웹툰 빈출 30종 포즈
            </h3>
          </div>
          <span className="rounded-full border border-line bg-card px-2.5 py-0.5 text-xs font-semibold tabular-nums text-fg-2">
            총 {WEBTOON_ESSENTIAL_30_POSES.length}종
          </span>
        </header>

        <div className="flex flex-wrap gap-1.5" role="group" aria-label="웹툰 포즈 장르 분류">
          {POSE_CATEGORIES.map((cat) => {
            const active = poseCategory === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                aria-pressed={active}
                onClick={() => {
                  setPoseCategory(cat.id);
                  const first = WEBTOON_ESSENTIAL_30_POSES.find((p) => p.category === cat.id);
                  if (first) setSelectedPoseId(first.id);
                }}
                className={active ? BTN_ACTIVE : BTN_IDLE}
              >
                {active && <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
                {cat.labelKo}
              </button>
            );
          })}
        </div>

        <div className="grid grid-cols-2 gap-2">
          {categoryPoses.map((pose) => {
            const selected = activePose?.id === pose.id;
            return (
              <button
                key={pose.id}
                type="button"
                aria-pressed={selected}
                onClick={() => setSelectedPoseId(pose.id)}
                className={selected ? BTN_ACTIVE : BTN_IDLE}
              >
                {selected && <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
                {pose.nameKo}
              </button>
            );
          })}
        </div>

        {activePose && (
          <div className="rounded-xl border border-line bg-card p-3 text-xs">
            <p className="font-bold text-fg [word-break:keep-all]">
              {activePose.categoryLabelKo} · {activePose.nameKo}
            </p>
            <p className="mt-1 text-fg-2 [word-break:keep-all]">관절 기준: {activePose.boneSummaryKo}</p>
            <p className="mt-0.5 text-fg-3 [word-break:keep-all]">
              추천 렌즈·구도: {activePose.cameraFramingHintKo}
            </p>
          </div>
        )}
      </section>

      <section className="flex flex-col gap-3 rounded-2xl border border-line bg-panel p-4">
        <header className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Camera className="h-4 w-4 text-accent" aria-hidden="true" />
            <h3 className="text-sm font-bold text-fg [word-break:keep-all]">
              4단계: 여러 컷 한 번에 뽑기 (선화·깊이·영역 분리)
            </h3>
          </div>
          <span className="rounded-full border border-good bg-good-soft px-2.5 py-0.5 text-xs font-semibold tabular-nums text-good">
            {batchManifest.totalOutputFiles}장 산출
          </span>
        </header>

        <div className="flex flex-col gap-1.5 rounded-xl border border-line bg-card p-3">
          <div className="flex items-center justify-between text-xs">
            <label htmlFor={cutCountId} className="font-semibold text-fg">
              일괄 추출 카메라 컷 수(1~60컷)
            </label>
            <span className="font-semibold tabular-nums text-accent">{batchManifest.cutCount}컷</span>
          </div>
          <input
            id={cutCountId}
            type="range"
            min={1}
            max={60}
            step={1}
            value={cutCount}
            onChange={(e) => setCutCount(Number(e.target.value))}
            className={`h-6 w-full accent-accent ${FOCUS_RING}`}
          />
        </div>

        <div className="flex flex-wrap gap-1.5" role="group" aria-label="출력 렌더 패스 선택">
          {BATCH_PASS_OPTIONS.map((passOpt) => {
            const active = enabledPasses.includes(passOpt.id);
            return (
              <button
                key={passOpt.id}
                type="button"
                aria-pressed={active}
                title={passOpt.formatHint}
                onClick={() => togglePass(passOpt.id)}
                className={active ? BTN_ACTIVE : BTN_IDLE}
              >
                {active ? (
                  <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                ) : (
                  <Layers className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                )}
                {passOpt.labelKo}
              </button>
            );
          })}
        </div>

        <div className="rounded-xl border border-line bg-card p-3 text-xs">
          <p
            role="status"
            aria-live="polite"
            aria-atomic="true"
            className="font-semibold text-fg [word-break:keep-all]"
            data-testid="multicut-summary"
          >
            {batchManifest.summaryKo}
          </p>
          <p className="mt-1 text-fg-2 tabular-nums">
            예상 그래픽 메모리 {batchManifest.estimatedVramMb}MB (계단 현상 방지) · 화면비 {aspectPresetId} · 선 굵기{" "}
            {targetInkPx.toFixed(1)}px
          </p>
          <ul className="mt-2 flex flex-col gap-1 text-[11px] text-fg-3 tabular-nums">
            {batchManifest.cuts.slice(0, 3).map((cut) => (
              <li key={cut.cameraId}>
                컷 #{String(cut.cutIndex).padStart(2, "0")} ({cut.focalLengthMm}mm · FOV {cut.verticalFovDeg}°) →{" "}
                {cut.outputFiles.slice(0, 3).join(", ")}
                {cut.outputFiles.length > 3 ? ` 외 ${cut.outputFiles.length - 3}건` : ""}
              </li>
            ))}
          </ul>
        </div>
      </section>
    </div>
  );
}
