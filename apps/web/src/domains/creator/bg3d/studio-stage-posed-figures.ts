import { getAuthUserId } from "@/domains/auth/public/session/auth-session-state";
import { isPendingMannequinStage, releaseMannequinStage, type MannequinStageHandoff } from "../scene-3d/studio-mannequin-stage-handoff";
import { combineStudioBg3dAbortSignals } from "./studio-bg3d-modal-operation-coordinator";
import { offsetIncomingStageFigures, type StudioStageSpawnerHostLike } from "./studio-stage-actor-spawner";
import type { StudioBg3dImportPlacement } from "./studio-bg3d-import-placement";

type Translate = (ko: string, en: string) => string;

/** 두 인형을 한 번에 넣어 되돌리면 둘 다 사라진다. 카메라는 빈 장면의 첫 배치에서만 이어 받는다. */
export async function placePosedStageFigures(
  host: StudioStageSpawnerHostLike, handoff: MannequinStageHandoff, isEmpty: boolean,
  isActive: () => boolean, translate: Translate, arrivalSignal?: AbortSignal,
  onPlacementCommitted?: () => void,
): Promise<boolean> {
  const valid = () => !arrivalSignal?.aborted && isPendingMannequinStage(handoff)
    && getAuthUserId() === handoff.owner && isActive();
  if (!valid() || !host.importMarketplaceModelFiles) return false;
  const session = host.beginStageImport?.();
  if (!session || !session.isCurrent()) return false;
  const scene = host.physicsRuntimeSourceRef?.current;
  const { figures, view } = handoff;
  const shift = () => offsetIncomingStageFigures(host, figures.map(f => f.center));
  const offset = shift();
  const current = () => valid() && session.isCurrent()
    && host.physicsRuntimeSourceRef?.current === scene && shift() === offset;
  const placements = figures.map(({ center: [x, y, z], height }, i): StudioBg3dImportPlacement => ({
    classification: "character", heightMeters: height, position: [x + offset, y, z],
    label: i === 0 ? translate("포즈 인형", "Posed figure") : translate("상대 인형", "Posed partner"),
  }));
  const camera = isEmpty && offset === 0 && session.allowInitialCamera ? view : undefined;
  const combined = combineStudioBg3dAbortSignals(arrivalSignal ? [session.signal, arrivalSignal] : [session.signal]);
  let committed = false;
  const markPlaced = () => {
    if (committed) return;
    // 장면 이력에 들어간 뒤의 소재 저장과 화면 전환은 인형을 다시 배치할 사유가 아니다.
    committed = true;
    combined.dispose();
    releaseMannequinStage(handoff);
    onPlacementCommitted?.();
  };
  try {
    const added = await host.importMarketplaceModelFiles(
      figures.map(f => f.file), { status: "owned", aiGenerated: "no" }, combined.signal,
      undefined, placements, camera, undefined, current, markPlaced,
    );
    if (added) markPlaced();
    return committed;
  } catch (error) {
    if (!committed) throw error;
    return true;
  } finally {
    combined.dispose();
  }
}
