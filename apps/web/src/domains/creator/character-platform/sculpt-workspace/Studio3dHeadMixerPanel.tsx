import { memo, useMemo, useState } from "react";
import { RotateCcw } from "lucide-react";

import { StudioThreeDToggleControl } from "../../scene-3d/StudioThreeDToggle";

import {
  HEAD_PART_REGION_LABELS_KO,
  HEAD_PART_REGIONS,
  HEAD_PART_SLIDER_SPECS,
  WEBTOON_HEAD_STYLE_IDS,
  WEBTOON_HEAD_STYLE_PRESETS,
  buildLoomisHeadGuide3D,
  createDefaultHeadMixerState,
  normalizeHeadStyleWeights,
  projectLoomisGuideTo2D,
  resolveHeadMixerMorphTargets,
  setSingleHeadStylePreset,
  toggleHeadSymmetryMode,
  updateHeadPartSlider,
  updateHeadStyleWeight,
  type HeadPartRegionId,
  type LoomisHeadShape,
  type Vec2Tuple,
  type WebtoonHeadStyleId,
  type Studio3dHeadMixerState,
} from "./studio-3d-head-mixer";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

export interface Studio3dHeadMixerPanelProps {
  readonly state: Studio3dHeadMixerState;
  readonly disabled?: boolean;
  readonly className?: string;
  readonly onChange: (next: Studio3dHeadMixerState) => void;
}

/**
 * CSP 2.0+ 3D 두상 모델 믹서 패널.
 * 9종 웹툰 기본 두상 가중치 블렌딩, 34부위 독립 슬라이더, 좌우 비대칭 편집,
 * 루미스·중심선 3D 가이드 토글을 차분한 스튜디오 토큰으로 제공한다.
 */
export function Studio3dHeadMixerPanel({
  state,
  disabled = false,
  className,
  onChange,
}: Studio3dHeadMixerPanelProps) {
  const [activeRegion, setActiveRegion] = useState<HeadPartRegionId>("eyes");
  const [activeSide, setActiveSide] = useState<"both" | "left" | "right">("both");

  const resolved = useMemo(() => resolveHeadMixerMorphTargets(state), [state]);
  const regionSliders = useMemo(
    () => HEAD_PART_SLIDER_SPECS.filter((spec) => spec.region === activeRegion),
    [activeRegion],
  );

  const isAsymmetric = state.symmetryMode === "asymmetric";
  const effectiveSide = isAsymmetric ? activeSide : "both";

  return (
    <section
      aria-label="3D 두상 모델 믹서"
      data-testid="studio-3d-head-mixer-panel"
      className={cn(
        "rounded-xl border border-line bg-card p-3 text-fg",
        className,
      )}
    >
      <header className="flex items-center justify-between gap-2 border-b border-line/70 pb-2">
        <div>
          <h3 className="text-xs font-semibold text-fg">3D 두상 모델 믹서</h3>
          <p className="text-xs text-fg-3">
            9종 기본 두상 비율 혼합과 {HEAD_PART_SLIDER_SPECS.length}부위 정밀 조형
          </p>
        </div>
        <button
          type="button"
          disabled={disabled}
          onClick={() => onChange(createDefaultHeadMixerState("modern-drama"))}
          className="inline-flex min-h-11 items-center gap-1 rounded-lg border border-line bg-panel px-2.5 text-xs font-medium text-fg-2 transition-colors hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-45"
        >
          <RotateCcw className="size-3.5" aria-hidden="true" />
          초기화
        </button>
      </header>

      <HeadStylePicker state={state} onChange={onChange} disabled={disabled} />

      <div className="mt-3 space-y-1 border-y border-line/70 py-1.5">
        <StudioThreeDToggleControl
          checked={isAsymmetric}
          disabled={disabled}
          label="좌우 비대칭 편집"
          description="눈, 광대, 턱, 귀, 입꼬리를 왼쪽과 오른쪽으로 분리해 조절해요."
          labelClassName="text-xs font-medium text-fg-2"
          descriptionClassName="text-xs text-fg-3"
          onChange={(checked) => {
            onChange(toggleHeadSymmetryMode(state, checked ? "asymmetric" : "symmetric"));
            if (!checked) setActiveSide("both");
          }}
        />
        <StudioThreeDToggleControl
          checked={state.showLoomisGuide}
          disabled={disabled}
          label="루미스·중심선 3D 가이드"
          description="이 패널에서만 두상 윤곽과 중심선을 확인해요."
          labelClassName="text-xs font-medium text-fg-2"
          descriptionClassName="text-xs text-fg-3"
          onChange={(showLoomisGuide) => onChange({ ...state, showLoomisGuide })}
        />
      </div>

      {state.showLoomisGuide ? <LoomisHeadDiagram centerParts={resolved.centerParts} /> : null}

      {isAsymmetric ? (
        <div role="group" aria-label="편집 대상 면 선택" className="mt-2.5 grid grid-cols-3 gap-1.5">
          {([
            ["both", "양쪽 동시"],
            ["left", "왼쪽만"],
            ["right", "오른쪽만"],
          ] as const).map(([sideKey, label]) => (
            <button
              key={sideKey}
              type="button"
              disabled={disabled}
              aria-pressed={activeSide === sideKey}
              onClick={() => setActiveSide(sideKey)}
              className={cn(
                "min-h-11 rounded-lg border px-2 text-xs font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent",
                activeSide === sideKey
                  ? "border-accent bg-accent text-on-accent"
                  : "border-line bg-panel text-fg-2 hover:bg-raised",
              )}
            >
              {label}
            </button>
          ))}
        </div>
      ) : null}

      <div
        role="tablist"
        aria-label="두상 부위 선택"
        className="mt-3 flex flex-wrap gap-1"
      >
        {HEAD_PART_REGIONS.map((region) => (
          <button
            key={region}
            type="button"
            role="tab"
            aria-selected={activeRegion === region}
            disabled={disabled}
            onClick={() => setActiveRegion(region)}
            className={cn(
              "min-h-11 rounded-lg border px-2.5 text-xs font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent",
              activeRegion === region
                ? "border-accent bg-accent/15 text-fg"
                : "border-line bg-panel text-fg-3 hover:text-fg",
            )}
          >
            {HEAD_PART_REGION_LABELS_KO[region]}
          </button>
        ))}
      </div>

      <div className="mt-2.5 space-y-2" role="tabpanel" aria-label={HEAD_PART_REGION_LABELS_KO[activeRegion]}>
        {regionSliders.map((spec) => {
          const currentValue = effectiveSide === "left" && spec.supportsAsymmetry
            ? (state.leftAsymmetryOffsets[spec.id] ?? 0)
            : effectiveSide === "right" && spec.supportsAsymmetry
              ? (state.rightAsymmetryOffsets[spec.id] ?? 0)
              : (state.partOffsets[spec.id] ?? 0);
          const resolvedValue = effectiveSide === "left"
            ? resolved.leftParts[spec.id]
            : effectiveSide === "right"
              ? resolved.rightParts[spec.id]
              : resolved.centerParts[spec.id];

          return (
            <label
              key={spec.id}
              className="block rounded-lg border border-line/80 bg-panel px-2.5 py-2"
            >
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-medium text-fg-2">
                  {spec.labelKo}
                  {isAsymmetric && spec.supportsAsymmetry && effectiveSide !== "both"
                    ? ` (${effectiveSide === "left" ? "좌" : "우"})`
                    : ""}
                </span>
                <span aria-hidden="true" className="tabular-nums text-xs text-fg-3">
                  {Math.round(resolvedValue * 100)}%
                </span>
              </div>
              <input
                type="range"
                aria-label={spec.labelKo}
                min={spec.min}
                max={spec.max}
                step={spec.step}
                value={currentValue}
                disabled={disabled}
                onChange={(event) => onChange(
                  updateHeadPartSlider(state, spec.id, event.currentTarget.valueAsNumber, effectiveSide),
                )}
                className="mt-1 h-11 w-full cursor-pointer accent-accent disabled:cursor-not-allowed"
              />
            </label>
          );
        })}
      </div>

      <p role="status" className="mt-2.5 text-xs text-fg-3">
        {isAsymmetric ? "비대칭 편집 활성" : "좌우 대칭 편집"} · 루미스 가이드{" "}
        {state.showLoomisGuide ? "표시 중" : "숨김"}
      </p>
    </section>
  );
}

const STYLE_NAMES: Record<WebtoonHeadStyleId, string> = {
  "anime-classic": "Classic anime", "rofan-noble": "Noble", "action-sharp": "Sharp",
  "modern-drama": "Drama", "chibi-sd": "Chibi", "semi-realistic": "Semi-realistic",
  "boyish-shonen": "Youth", "mature-villain": "Villain", "soft-slice": "Soft",
};

export function HeadStylePicker({ state, onChange, disabled, allowEmpty }: Studio3dHeadMixerPanelProps & { allowEmpty?: boolean }) {
  const bt = useBilingual("HeadStylePicker");
  const normalized = allowEmpty && !Object.values(state.styleWeights).some(value => value > 0)
    ? null : normalizeHeadStyleWeights(state.styleWeights);
  return (
    <div className="mt-2">
      <p className="mb-1.5 text-xs font-semibold text-fg-2">
        {bt("스타일을 누르거나 슬라이더로 비중을 조절하세요.", "Choose a style or adjust the relative weights.")}
      </p>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,4.75rem),1fr))] gap-1.5">
        {WEBTOON_HEAD_STYLE_IDS.map((styleId) => {
          const label = bt(WEBTOON_HEAD_STYLE_PRESETS[styleId].labelKo, STYLE_NAMES[styleId]);
          const ratio = Math.round((normalized?.[styleId] ?? 0) * 100);
          const isActive = ratio > 0;
          return (
            <div
              key={styleId}
              className={cn(
                "min-w-0 rounded-lg border px-1.5 pt-1 [word-break:keep-all] [overflow-wrap:anywhere] transition-colors",
                isActive
                  ? "border-accent bg-accent/10"
                  : "border-line bg-panel",
              )}
            >
              <button
                type="button"
                disabled={disabled}
                aria-pressed={isActive}
                onClick={() => onChange(setSingleHeadStylePreset(state, styleId))}
                className="flex min-h-11 w-full flex-col items-start justify-center rounded px-1 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-45"
              >
                <span className="text-xs font-semibold text-fg">
                  {label}
                </span>
                <span className="text-xs tabular-nums text-fg-2">
                  {ratio}%
                </span>
              </button>
              <input
                type="range"
                aria-label={bt("{name} 혼합 가중치", "{name} mix weight").replace("{name}", label)}
                min={0}
                max={1}
                step={0.05}
                value={state.styleWeights[styleId]}
                disabled={disabled}
                onChange={(event) => onChange(
                  updateHeadStyleWeight(state, styleId, event.currentTarget.valueAsNumber),
                )}
                className="block h-11 w-full min-w-0 cursor-pointer accent-accent disabled:cursor-not-allowed"
              />
            </div>
          );
        })}
      </div>
    </div>
  );
}

function diagramPoints(points: readonly Vec2Tuple[]) {
  return points.map(([x, y]) => `${x.toFixed(2)},${y.toFixed(2)}`).join(" ");
}

/** 시점은 이 도식에만 사용한다. 원고 카메라와 얼굴의 좌우 변형은 다루지 않는다. */
export const LoomisHeadDiagram = memo(function LoomisHeadDiagram(shape: LoomisHeadShape) {
  const bt = useBilingual("LoomisHeadDiagram");
  const [view, setView] = useState(0);
  const choices = [[-1, bt("왼쪽", "Left")], [0, bt("정면", "Front")], [1, bt("오른쪽", "Right")]] as const;
  const angle = view * Math.PI / 3;
  const cos = Math.cos(angle), sin = Math.sin(angle);
  const guide = buildLoomisHeadGuide3D(shape);
  const scale = 6.5;
  const projected = projectLoomisGuideTo2D(guide, [
    scale * cos, 0, 0, 0,
    0, scale, 0, 0,
    scale * sin, -0.65, 1, 0,
    0, -guide.center[1] * scale, 0, 1,
  ], { width: 160, height: 160 });
  const [rx, ry, rz] = guide.radiiM;
  return (
    <div className="rounded-lg border border-line bg-panel p-1.5">
      <svg viewBox="0 0 160 160" role="img" aria-label={bt("두상 비율 참고도", "Head proportions guide")}
        className="mx-auto block size-32 max-w-full text-fg-2" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
        <ellipse cx="80" cy="80" rx={Math.hypot(rx * cos, rz * sin) * scale * 80} ry={ry * scale * 80} />
        <g opacity={0.5} strokeDasharray="3 3">
          <polyline points={diagramPoints(projected.cranialSagittalRing)} />
          <polyline points={diagramPoints(projected.cranialEquatorialRing)} />
          <polyline points={diagramPoints(projected.leftTempleOval)} />
          <polyline points={diagramPoints(projected.rightTempleOval)} />
        </g>
        <polyline points={diagramPoints(projected.hairlineCurve)} />
        <polyline points={diagramPoints(projected.browLineCurve)} />
        <polyline points={diagramPoints(projected.eyeLineCurve)} />
        <polyline points={diagramPoints(projected.noseBaseCurve)} />
        <polyline points={diagramPoints(projected.mouthLineCurve)} />
        <polyline points={diagramPoints(projected.jawContour)} strokeWidth="2" />
        <polyline points={diagramPoints(projected.facialCenterline)} className="text-accent" strokeWidth="2.5" />
      </svg>
      <div role="group" aria-label={bt("참고도 시점", "Guide view")} className="grid grid-cols-3 gap-1">
        {choices.map(([side, label]) => (
          <button key={side} type="button" aria-pressed={view === side} onClick={() => setView(side)}
            className={cn("min-h-11 min-w-11 rounded-lg border text-xs font-medium focus-visible:outline-2 focus-visible:outline-accent",
              view === side ? "border-accent bg-accent/15 text-fg" : "border-line text-fg-2 hover:bg-raised")}>
            {label}
          </button>
        ))}
      </div>
    </div>
  );
});
