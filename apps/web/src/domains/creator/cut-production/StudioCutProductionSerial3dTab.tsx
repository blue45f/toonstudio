import { useMemo } from "react";

import {
  CUT_RELIGHT_LIGHT_DIRECTIONS,
  CUT_RELIGHT_LIGHT_LABELS,
} from "./cut-3d-relight-bridge";
import { StudioCutProductionAssetDrawerSection } from "./StudioCutProductionAssetDrawerSection";
import { StudioCutSerialBoardAgentDrawer } from "./StudioCutSerialBoardAgentDrawer";
import { encodeRgbaToPngDataUrl } from "./cut-production-psd-and-canvas-plan";
import type { useStudioCutDirectorActions } from "./useStudioCutDirectorActions";
import type { useStudioCutProductionPipeline } from "./useStudioCutProductionPipeline";
import type { useStudioCutSerialBoardAndAgentActions } from "./useStudioCutSerialBoardAndAgentActions";

import type { StudioLift3dLibraryRights } from "../lift3d/studio-lift3d-library-handoff";

const BTN_BASE = "min-h-11 rounded-lg border px-3 py-2 text-sm font-semibold [word-break:keep-all] transition-[background-color,border-color,transform] duration-150 enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none focus-visible:outline-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-50";
const BTN = `${BTN_BASE} border-line bg-card text-fg hover:bg-raised`;
const BTN_PRIMARY = `${BTN_BASE} border-accent bg-accent text-on-accent hover:bg-accent/90`;
const RIGHTS_LABELS: Readonly<Record<StudioLift3dLibraryRights, string>> = {
  owned: "직접 제작(자체 권리)",
  "public-domain": "퍼블릭 도메인",
  unknown: "미확인(상업 내보내기 제한)",
};

export function StudioCutProductionSerial3dTab({
  pipe,
  director,
  serialAgent,
}: {
  readonly pipe: ReturnType<typeof useStudioCutProductionPipeline>;
  readonly director: ReturnType<typeof useStudioCutDirectorActions>;
  readonly serialAgent: ReturnType<typeof useStudioCutSerialBoardAndAgentActions>;
}) {
  const framePreviews = useMemo(() => {
    if (!pipe.bundle3d) return [];
    return pipe.bundle3d.frames.map((frame) => ({
      frame,
      previewUrl: encodeRgbaToPngDataUrl({ width: frame.width, height: frame.height, data: frame.shadedRgba }),
    }));
  }, [pipe.bundle3d]);

  const activeEntry = framePreviews.find((entry) => entry.frame.id === pipe.selectedAngleId) ?? framePreviews[0] ?? null;

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-line bg-card/60 p-3 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-fg [word-break:keep-all]">1. 기존 연재 컷 역분석 · Style DNA 추출</h3>
            <p className="text-xs text-fg-2 [word-break:keep-all]">외부 유료 3D 서비스 없이 자체 엔진으로 선 굵기·팔레트·투시·3D GLB를 만듭니다.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <label className={`${BTN} inline-flex cursor-pointer items-center focus-within:outline-2 focus-within:outline-accent`}>
              연재 컷 업로드
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="sr-only"
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  event.currentTarget.value = "";
                  if (file) void pipe.analyzeSerialCutFile(file);
                }}
              />
            </label>
            <button type="button" className={BTN} disabled={pipe.busy} onClick={() => void pipe.loadSampleSerialCut()}>
              샘플 컷 불러오기
            </button>
          </div>
        </div>

        {pipe.extractedDna ? (
          <div className="space-y-2 rounded-lg border border-line bg-panel p-3">
            <p className="text-xs font-semibold text-fg [word-break:keep-all]">{pipe.extractedDna.summaryKo}</p>
            <div className="grid grid-cols-1 gap-2 text-xs text-fg-2 tabular-nums sm:grid-cols-3">
              <span>선 굵기: <strong className="text-fg">{pipe.extractedDna.styleDna.estimatedLineWeightPx.toFixed(1)}px</strong></span>
              <span>명암 대비: <strong className="text-fg">{pipe.extractedDna.styleDna.contrastRatio.toFixed(1)}:1</strong></span>
              <span>셀 음영 점수: <strong className="text-fg">{Math.round(pipe.extractedDna.styleDna.celShadingScore)}</strong></span>
            </div>
            <div className="flex flex-wrap items-center gap-1.5" aria-label="추출된 대표 팔레트">
              {pipe.extractedDna.paletteHexes.slice(0, 6).map((hex, idx) => (
                <span key={`${hex}-${idx}`} className="inline-flex items-center gap-1 rounded-md border border-line bg-card px-2 py-1 text-xs tabular-nums">
                  <span className="size-3 rounded-sm border border-line" style={{ backgroundColor: hex }} />
                  {hex}
                </span>
              ))}
            </div>
            <button
              type="button"
              className={BTN_PRIMARY}
              onClick={() => pipe.setLockedDna(pipe.extractedDna)}
            >
              {pipe.lockedDna === pipe.extractedDna ? "작품 화풍 DNA 잠금됨" : "작품 화풍 DNA 잠금 적용"}
            </button>
          </div>
        ) : null}
      </div>

      <div className="rounded-xl border border-line bg-card/60 p-3 space-y-3">
        <h3 className="text-sm font-bold text-fg [word-break:keep-all]">2. 자유 카메라 · 광원 리라이팅 &amp; 3D GLB 6앵글 재촬영</h3>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <label className="space-y-1 text-xs font-semibold text-fg-2 tabular-nums">
            <span>좌우 회전(Yaw): {pipe.cameraConfig.yawDeg}°</span>
            <input type="range" min={-180} max={180} value={pipe.cameraConfig.yawDeg} className="min-h-11 w-full accent-accent"
              onChange={(e) => pipe.setCameraConfig((prev) => ({ ...prev, yawDeg: Number(e.target.value) }))} />
          </label>
          <label className="space-y-1 text-xs font-semibold text-fg-2 tabular-nums">
            <span>상하 각도(Pitch): {pipe.cameraConfig.pitchDeg}°</span>
            <input type="range" min={-45} max={60} value={pipe.cameraConfig.pitchDeg} className="min-h-11 w-full accent-accent"
              onChange={(e) => pipe.setCameraConfig((prev) => ({ ...prev, pitchDeg: Number(e.target.value) }))} />
          </label>
          <label className="space-y-1 text-xs font-semibold text-fg-2">
            <span>광원 방향</span>
            <select
              value={pipe.cameraConfig.lightDirection}
              className="min-h-11 w-full rounded-lg border border-line bg-card px-2 text-sm text-fg focus-visible:outline-2 focus-visible:outline-accent"
              onChange={(e) => {
                const next = CUT_RELIGHT_LIGHT_DIRECTIONS.find((d) => d === e.target.value);
                if (next) pipe.setCameraConfig((prev) => ({ ...prev, lightDirection: next }));
              }}
            >
              {CUT_RELIGHT_LIGHT_DIRECTIONS.map((dir) => (
                <option key={dir} value={dir}>{CUT_RELIGHT_LIGHT_LABELS[dir]}</option>
              ))}
            </select>
          </label>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={pipe.busy || !pipe.extractedDna}
            className={BTN_PRIMARY}
            onClick={() => void pipe.convertTo3dAndReshoot()}
          >
            3D GLB 변환 + 6앵글 재촬영
          </button>
          {pipe.bundle3d ? (
            <button type="button" className={BTN} onClick={pipe.downloadGlb}>
              GLB 내려받기 ({Math.round(pipe.bundle3d.metrics.byteLength / 1024)}KB)
            </button>
          ) : null}
        </div>

        {pipe.bundle3d && pipe.bundle3d.warnings.length > 0 ? (
          <div role="status" className="space-y-1 rounded-lg border border-bad/40 bg-bad/10 px-3 py-2 text-xs text-fg [word-break:keep-all]">
            <p className="font-semibold">3D 변환 경고 ({pipe.bundle3d.warnings.length}건)</p>
            <ul className="list-disc space-y-0.5 pl-4">
              {pipe.bundle3d.warnings.map((warning, idx) => (
                <li key={`${idx}-${warning}`}>{warning}</li>
              ))}
            </ul>
          </div>
        ) : null}

        {framePreviews.length > 0 ? (
          <div className="space-y-3">
            <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
              {framePreviews.map(({ frame, previewUrl }) => (
                <button
                  key={frame.id}
                  type="button"
                  aria-pressed={activeEntry?.frame.id === frame.id}
                  onClick={() => pipe.setSelectedAngleId(frame.id)}
                  className={`flex min-h-11 flex-col items-center rounded-lg border p-1.5 text-center transition-[border-color,background-color] duration-150 motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-accent ${activeEntry?.frame.id === frame.id ? "border-accent bg-accent/10" : "border-line bg-panel hover:bg-raised"}`}
                >
                  <img src={previewUrl} alt={frame.labelKo} className="size-16 rounded bg-[#FAF8F3] object-contain outline-1 -outline-offset-1 outline-black/10" />
                  <span className="mt-1 text-xs font-medium text-fg [word-break:keep-all]">{frame.labelKo}</span>
                </button>
              ))}
            </div>

            {activeEntry ? (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-panel p-3">
                <span className="text-xs text-fg-2 [word-break:keep-all]">선택 앵글: <strong className="text-fg">{activeEntry.frame.labelKo}</strong></span>
                <button
                  type="button"
                  className={BTN_PRIMARY}
                  onClick={() => pipe.sendReshootFrameToCutTab(activeEntry.frame)}
                >
                  밑그림 + 3D 광원 명암으로 5단계 탭 전송
                </button>
              </div>
            ) : null}

            <fieldset className="space-y-2 rounded-lg border border-line bg-panel p-3">
              <legend className="px-1 text-xs font-semibold text-fg">3D 배경 라이브러리 권리 선언</legend>
              <div className="flex flex-wrap gap-3">
                {(["owned", "public-domain", "unknown"] as const).map((status) => (
                  <label key={status} className="flex min-h-11 cursor-pointer items-center gap-2 text-xs text-fg">
                    <input
                      type="radio"
                      name="serial-3d-rights"
                      checked={pipe.rightsStatus === status}
                      onChange={() => pipe.setRightsStatus(status)}
                      className="size-4 accent-accent"
                    />
                    <span>{RIGHTS_LABELS[status]}</span>
                  </label>
                ))}
              </div>
              <button type="button" className={BTN} disabled={pipe.busy} onClick={() => void pipe.register3dInLibrary()}>
                3D 배경 라이브러리 등록
              </button>
            </fieldset>
          </div>
        ) : null}
      </div>

      <StudioCutProductionAssetDrawerSection pipe={pipe} director={director} />
      <StudioCutSerialBoardAgentDrawer serialAgent={serialAgent} />
    </div>
  );
}
