import { studioBg3dDocumentRequiresSixPassReader } from "../contracts/studio-bg3d-six-pass-settings";
import type { StudioBg3dSceneDocument, StudioBg3dShot } from "./studio-bg3d-scene-document";
import type {
  createStudioBg3dShotBatchExportRunner,
  StudioBg3dShotBatchExportRunContext,
} from "./studio-bg3d-shot-batch-export-run";

export type StageFramingExportOutcome = "requested" | "stopped" | "stale";
export type StageFramingExportIssue = "six-pass" | "scope";
export interface StageFramingExportPort {
  readonly exportMarkedFramingAsZip?: (ids: readonly string[]) => Promise<StageFramingExportOutcome>;
  readonly framingExportIssue?: StageFramingExportIssue | null;
  readonly shotBatchBlockedReason?: string | null;
}

/** 기기와 화면 비율에 따른 실제 출력 크기는 기존 렌더러의 타일·픽셀 예산으로 정한다. */
export const STAGE_FRAMING_EXPORT_HEIGHT = 2_160;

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

/** 정밀 편집에서 저장한 컷도 도우미에서 여는 것처럼 카메라와 비율만 현재 장면에 적용한다.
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
  return async (selection: readonly string[]): Promise<StageFramingExportOutcome> => {
    const ids = [...selection];
    if (!matchesMarkedFraming(ctx.sceneBaseDocument.shots, ids)) return "stale";
    if (framingExportIssue(ctx) || ctx.captureInFlightRef.current) return "stopped";
    let stale = false;
    let requested = false;
    await createRunner({
      ...ctx,
      markedFramingExport: true,
      shotBatchSelectedIds: ids,
      selectedShotBatchPasses: ["beauty"],
      shotBatchExportHeight: STAGE_FRAMING_EXPORT_HEIGHT,
      shotBatchIncludeLayeredPsd: false,
      shotBatchIncludeContactSheet: false,
      readCurrentCanonicalSceneForShot: () => {
        const current = ctx.readCurrentCanonicalSceneForShot();
        if (!current) return null;
        const snapshot = projectMarkedFraming(current, ids);
        stale = !snapshot;
        return snapshot;
      },
      setShotBatchRecoverySummary: summary => {
        requested = summary?.downloadRequested === true && summary.completedShots === ids.length;
      },
    })();
    return stale ? "stale" : requested ? "requested" : "stopped";
  };
}
