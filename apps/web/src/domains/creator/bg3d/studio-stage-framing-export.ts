import { studioBg3dDocumentRequiresSixPassReader } from "../contracts/studio-bg3d-six-pass-settings";
import type { StudioBg3dSceneDocument, StudioBg3dShot } from "./studio-bg3d-scene-document";
import type { StudioBg3dShotContactSheetLayoutOptions } from "./studio-bg3d-shot-contact-sheet-contract";
import type { StudioBg3dShotBatchViewChange } from "./studio-bg3d-shot-batch-scene-owner";
import type {
  createStudioBg3dShotBatchExportRunner,
  StudioBg3dShotBatchExportRunContext,
} from "./studio-bg3d-shot-batch-export-run";

export type StageFramingExportOutcome = "requested" | "requested-with-overview" | "overview-omitted" | "overview-too-large"
  | "stopped" | "stale" | StudioBg3dShotBatchViewChange;
export type StageFramingExportIssue = "six-pass" | "scope";
type ExportOptions = { readonly includeContactSheet: boolean };
export interface StageFramingExportPort {
  readonly exportMarkedFramingAsZip?: (ids: readonly string[], options?: ExportOptions) => Promise<StageFramingExportOutcome>;
  readonly framingExportIssue?: StageFramingExportIssue | null;
  readonly shotBatchBlockedReason?: string | null;
}

/** 기기와 화면 비율에 따른 실제 출력 크기는 기존 렌더러의 타일·픽셀 예산으로 정한다. */
export const STAGE_FRAMING_EXPORT_HEIGHT = 2_160;

/** 대화 세 컷까지는 한 줄로 맞춘다. 세로와 가로가 섞이면 양쪽 여백을 고르게 줄인다. */
export function markedFramingOverviewLayout(
  images: readonly { readonly width: number; readonly height: number }[],
): StudioBg3dShotContactSheetLayoutOptions | undefined {
  if (images.length < 2) return;
  const columns = images.length <= 3 ? images.length : Math.min(4, Math.ceil(Math.sqrt(images.length)));
  const rows = Math.min(3, Math.ceil(images.length / columns));
  const longest = rows === 1 ? 768 : rows === 2 ? 560 : 416;
  const aspects = images.map(image => image.width / image.height);
  const aspect = Math.max(0.5, Math.min(2, Math.sqrt(Math.min(...aspects) * Math.max(...aspects))));
  return {
    columns, rows,
    cellWidth: Math.round(longest * Math.min(1, aspect)),
    cellHeight: Math.round(longest * Math.min(1, 1 / aspect)),
  };
}

export function hasSavedFraming(shot: StudioBg3dShot) {
  return Boolean(shot.camera && Object.keys(shot.camera).length);
}

export function framingExportIssue(ctx: StudioBg3dShotBatchExportRunContext): StageFramingExportIssue | null {
  if (studioBg3dDocumentRequiresSixPassReader(ctx.sceneBaseDocument)) return "six-pass";
  return ctx.recoveryScope ? null : "scope";
}

/** 목록에서 보인 번호와 ZIP 폴더 번호가 다르면 한 컷도 촬영하지 않는다. */
export function matchesMarkedFraming(shots: readonly StudioBg3dShot[] | undefined, ids: readonly string[]) {
  if (!shots || !ids.length) return false;
  const selected = new Set(ids);
  const ordered = shots.filter(shot => selected.has(shot.id));
  return selected.size === ids.length && ordered.length === ids.length
    && ordered.every((shot, index) => shot.id === ids[index] && hasSavedFraming(shot));
}

/** 도우미에서 여는 것처럼 카메라·비율과 직접 기억한 두 배역의 연기만 현재 장면에 적용한다.
 * 복제본에 전체 컷 ID를 유지해 촬영 중에 선택·구도·미리보기 캐시가 지워지지 않게 한다. */
export function projectMarkedFraming(source: StudioBg3dSceneDocument, ids: readonly string[]): StudioBg3dSceneDocument | null {
  if (!source.shots || !matchesMarkedFraming(source.shots, ids) || studioBg3dDocumentRequiresSixPassReader(source)) return null;
  const selected = new Set(ids);
  return {
    ...source,
    shots: source.shots.map(shot => {
      if (!selected.has(shot.id) || !shot.camera) return shot;
      const aspect = shot.output?.exportAspectRatio;
      return {
        id: shot.id, name: shot.name, camera: shot.camera,
        ...(shot.dialogue && { dialogue: shot.dialogue }),
        ...(shot.acting && { acting: shot.acting }),
        ...(aspect !== undefined && { output: { exportAspectRatio: aspect } }),
      };
    }),
  };
}

/** 원고·고급 출력 설정을 변경하지 않고 같은 배치 렌더의 취소·권한 검사·복구를 사용한다. */
export function createStageFramingExport(
  ctx: StudioBg3dShotBatchExportRunContext,
  createRunner: typeof createStudioBg3dShotBatchExportRunner,
) {
  return async (selection: readonly string[], options?: ExportOptions): Promise<StageFramingExportOutcome> => {
    const ids = [...selection];
    if (!matchesMarkedFraming(ctx.sceneBaseDocument.shots, ids)) return "stale";
    if (framingExportIssue(ctx) || ctx.captureInFlightRef.current) return "stopped";
    let stale = false;
    const overview = ids.length >= 2 && options?.includeContactSheet === true;
    let outcome: StageFramingExportOutcome = "stopped";
    await createRunner({
      ...ctx,
      markedFramingExport: true,
      shotBatchSelectedIds: ids,
      selectedShotBatchPasses: ["beauty"],
      shotBatchExportHeight: STAGE_FRAMING_EXPORT_HEIGHT,
      shotBatchIncludeLayeredPsd: false,
      shotBatchIncludeContactSheet: overview,
      onShotBatchViewChange: reason => {
        if (outcome === "stopped") outcome = reason;
      },
      readCurrentCanonicalSceneForShot: () => {
        const current = ctx.readCurrentCanonicalSceneForShot();
        if (!current) return null;
        const snapshot = projectMarkedFraming(current, ids);
        stale = !snapshot;
        return snapshot;
      },
      setShotBatchRecoverySummary: summary => {
        if (!summary?.downloadRequested || summary.completedShots !== ids.length || summary.totalShots !== ids.length) {
          outcome = "stopped";
        } else if (!overview) {
          outcome = "requested";
        } else {
          outcome = summary.contactSheet === "included" ? "requested-with-overview"
            : summary.contactSheet === "budget" ? "overview-too-large" : "overview-omitted";
        }
      },
    })();
    return stale ? "stale" : outcome;
  };
}
