/**
 * 50~500명 규모 3D 군중 인스턴싱 및 Blender 5.3 Geometry Nodes `.py` 내보내기 섹션.
 * - 기본 접힘(`<details>`) 상태로 드로어 초기 밀도를 낮춘다.
 * - 모든 조작 버튼·입력은 최소 44px 터치 영역(`min-h-11`), `tabular-nums`, 어절 유지(`[word-break:keep-all]`)를 따른다.
 */

import { ChevronDown, Copy, Download, Users } from "lucide-react";
import { useId, useMemo, useState, type ReactElement } from "react";

import { buildBlender53GeoNodesCrowdScript } from "../bg3d/studio-bg3d-blender-geonodes-crowd";
import { generateCrowd3dInstancingPlan } from "./auto-bg-crowd-3d-instancer";
import type { CutRect } from "./auto-bg-crowd-crowd-layer";
import type { AutoBgThemeId, TimeOfDay } from "./auto-bg-crowd-palettes";

import { cn } from "@/shared/lib/utils";

export interface AutoBgCrowd3dExportSectionProps {
  readonly theme: AutoBgThemeId;
  readonly timeOfDay: TimeOfDay;
  readonly seed: number;
  readonly cutWidth: number;
  readonly vanishingPointX: number;
  readonly protagonistBox: CutRect;
  readonly onStatusMessage: (message: string) => void;
}

const AGENT_COUNT_PRESETS: readonly number[] = [50, 150, 300, 500];

export function AutoBgCrowd3dExportSection({
  theme,
  timeOfDay,
  seed,
  cutWidth,
  vanishingPointX,
  protagonistBox,
  onStatusMessage,
}: AutoBgCrowd3dExportSectionProps): ReactElement {
  const countSliderId = useId();
  const [agentCount, setAgentCount] = useState<number>(150);
  const [realizeInstances, setRealizeInstances] = useState<boolean>(false);
  const [nprShading, setNprShading] = useState<boolean>(true);
  const [copiedRecently, setCopiedRecently] = useState<boolean>(false);

  const plan = useMemo(
    () =>
      generateCrowd3dInstancingPlan({
        theme,
        timeOfDay,
        targetCount: agentCount,
        seed,
        cutWidth,
        vanishingPointX,
        protagonistBox,
      }),
    [agentCount, cutWidth, protagonistBox, seed, theme, timeOfDay, vanishingPointX],
  );

  const blenderExport = useMemo(
    () =>
      buildBlender53GeoNodesCrowdScript(plan, {
        realizeInstances,
        nprShading,
      }),
    [nprShading, plan, realizeInstances],
  );

  const previewSnippet = useMemo(
    () => blenderExport.script.split("\n").slice(0, 14).join("\n"),
    [blenderExport.script],
  );

  const handleDownloadBlenderScript = (): void => {
    try {
      if (typeof URL !== "undefined" && typeof URL.createObjectURL === "function") {
        const blob = new Blob([blenderExport.script], { type: "text/x-python;charset=utf-8" });
        const url = URL.createObjectURL(blob);
        const anchor = document.createElement("a");
        anchor.href = url;
        anchor.download = blenderExport.fileName;
        anchor.rel = "noopener";
        anchor.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      }
      onStatusMessage(
        `Blender 5.3 Geometry Nodes 스크립트를 내려받았어요 (${blenderExport.agentCount}명 · 삼각형 ${blenderExport.triangleReductionPercent}% 절감).`,
      );
    } catch {
      onStatusMessage("브라우저 다운로드 환경이 제한되어 복사 버튼으로 스크립트를 옮겨 주세요.");
    }
  };

  const handleCopyBlenderScript = async (): Promise<void> => {
    try {
      if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(blenderExport.script);
      }
      setCopiedRecently(true);
      onStatusMessage(
        `Blender 5.3 Geometry Nodes .py 스크립트를 복사했어요 (${blenderExport.agentCount}명 · 배치 ${blenderExport.drawCallBatches}묶음).`,
      );
    } catch {
      onStatusMessage("클립보드 접근이 차단되어 아래 미리보기 스크립트를 직접 복사해 주세요.");
    }
  };

  return (
    <details
      data-testid="auto-bg-crowd-3d-blender-details"
      className="group rounded-xl border border-line bg-panel p-2.5 [word-break:keep-all]"
    >
      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 text-xs font-semibold text-fg select-none">
        <span className="flex items-center gap-1.5">
          <Users className="size-3.5 text-accent" aria-hidden="true" />
          3D 대규모 군중 · Blender .py
        </span>
        <span className="flex items-center gap-1.5 text-[11px] font-medium text-fg-2 tabular-nums">
          <span>
            {plan.metrics.totalAgents}명 · -{plan.metrics.triangleReductionPercent}%
          </span>
          <ChevronDown
            className="size-3.5 transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none"
            aria-hidden="true"
          />
        </span>
      </summary>

      <div className="mt-2.5 flex flex-col gap-2.5 border-t border-line pt-2.5">
        {/* 인원 수 프리셋 (50~500명) */}
        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between text-[11px] font-medium text-fg-2 tabular-nums">
            <label htmlFor={countSliderId}>인스턴스 군중 인원</label>
            <span className="font-semibold text-fg">{plan.metrics.totalAgents}명 (LOD)</span>
          </div>
          <div className="grid grid-cols-4 gap-1.5" role="group" aria-label="3D 군중 인원 프리셋">
            {AGENT_COUNT_PRESETS.map((preset) => {
              const selected = agentCount === preset;
              return (
                <button
                  key={preset}
                  type="button"
                  onClick={() => {
                    setAgentCount(preset);
                    setCopiedRecently(false);
                  }}
                  aria-pressed={selected}
                  className={cn(
                    "min-h-11 rounded-lg border px-2 text-xs font-semibold tabular-nums transition-colors duration-150 motion-reduce:transition-none",
                    selected
                      ? "border-accent bg-accent-soft text-fg"
                      : "border-line bg-card text-fg-2 hover:text-fg",
                  )}
                >
                  {preset}명
                </button>
              );
            })}
          </div>
          <input
            id={countSliderId}
            type="range"
            min={50}
            max={500}
            step={10}
            value={agentCount}
            aria-label="3D 군중 인원 수"
            onChange={(event) => {
              setAgentCount(Number(event.target.value));
              setCopiedRecently(false);
            }}
            className="h-6 w-full cursor-pointer accent-accent"
          />
        </div>

        {/* LOD·행동 실루엣 요약 */}
        <dl
          data-testid="auto-bg-crowd-3d-summary"
          className="grid grid-cols-2 gap-1.5 rounded-lg border border-line bg-card p-2 text-[11px] tabular-nums"
        >
          <div>
            <dt className="text-fg-2">LOD 분포</dt>
            <dd className="font-semibold text-fg">
              L0 {plan.metrics.byLodTier.LOD0_HIGH} / L1 {plan.metrics.byLodTier.LOD1_MEDIUM} / L2{" "}
              {plan.metrics.byLodTier.LOD2_IMPOSTOR}
            </dd>
          </div>
          <div>
            <dt className="text-fg-2">행동 4종</dt>
            <dd className="font-semibold text-fg">
              보행 {plan.metrics.byBehavior.walking} · 대화 {plan.metrics.byBehavior.conversing} · 대기{" "}
              {plan.metrics.byBehavior.idle} · 관중 {plan.metrics.byBehavior.spectating}
            </dd>
          </div>
          <div>
            <dt className="text-fg-2">삼각형 예산</dt>
            <dd className="font-semibold text-good">
              {plan.metrics.instancedTriangles.toLocaleString("ko-KR")} (-{plan.metrics.triangleReductionPercent}%)
            </dd>
          </div>
          <div>
            <dt className="text-fg-2">시야 회랑 침범</dt>
            <dd className="font-semibold text-fg">
              {plan.metrics.corridorCollisions}건 · 배치 {plan.metrics.drawCallBatches}묶음
            </dd>
          </div>
        </dl>

        {/* Geometry Nodes 내보내기 옵션 */}
        <div className="flex flex-wrap gap-2 text-xs text-fg">
          <label className="flex min-h-11 flex-1 cursor-pointer items-center gap-2 rounded-lg border border-line bg-card px-2.5">
            <input
              type="checkbox"
              checked={nprShading}
              onChange={(event) => setNprShading(event.target.checked)}
              className="size-4 accent-accent"
            />
            <span>NPR 툰 셰이딩</span>
          </label>
          <label className="flex min-h-11 flex-1 cursor-pointer items-center gap-2 rounded-lg border border-line bg-card px-2.5">
            <input
              type="checkbox"
              checked={realizeInstances}
              onChange={(event) => setRealizeInstances(event.target.checked)}
              className="size-4 accent-accent"
            />
            <span>인스턴스 실체화</span>
          </label>
        </div>

        {/* 실행 버튼 */}
        <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
          <button
            type="button"
            onClick={handleDownloadBlenderScript}
            className="flex min-h-11 items-center justify-center gap-1.5 rounded-lg border border-accent bg-accent-soft px-3 text-xs font-semibold text-fg transition-colors duration-150 hover:bg-accent-soft/80 motion-reduce:transition-none"
          >
            <Download className="size-3.5" aria-hidden="true" />
            Blender 5.3 .py 저장
          </button>
          <button
            type="button"
            onClick={() => void handleCopyBlenderScript()}
            className="flex min-h-11 items-center justify-center gap-1.5 rounded-lg border border-line bg-card px-3 text-xs font-semibold text-fg transition-colors duration-150 hover:bg-raised motion-reduce:transition-none"
          >
            <Copy className="size-3.5" aria-hidden="true" />
            {copiedRecently ? "스크립트 복사됨" : "Blender .py 복사"}
          </button>
        </div>

        <pre
          data-testid="blender-geonodes-preview"
          className="max-h-36 overflow-auto rounded-lg border border-line bg-card px-2.5 py-2 font-mono text-[10px] leading-relaxed text-fg-2"
        >
          {previewSnippet}
        </pre>
      </div>
    </details>
  );
}

export default AutoBgCrowd3dExportSection;
