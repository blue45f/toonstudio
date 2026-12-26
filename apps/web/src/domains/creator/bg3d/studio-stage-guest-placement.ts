import { combineStudioBg3dAbortSignals } from "./studio-bg3d-modal-operation-coordinator";
import { stageSubjectObject, type StageCameraHost } from "./studio-bg3d-camera-composition";
import { readStageEyeAnchor } from "./studio-bg3d-portrait-framing";
import type { StudioStageInitialCamera } from "./studio-bg3d-stage-import";
import { findStudioStageActorCatalogEntry } from "./studio-stage-actor-catalog";
import { readStageActorEyeline } from "./studio-stage-actor-eyeline";
import { importStageActors, type StageSpawnSpec, type StudioStageSpawnerHostLike } from "./studio-stage-actor-spawner";
import { resolveStageCameraSubjects } from "./studio-stage-dialogue-pair";
import { readStageSeatPlan } from "./studio-stage-seat-support";

import type { StudioCharacterStageCast } from "../contracts/studio-character-stage-cast";

/** 가운데 인물이 손을 들고 양 끝 인물이 바깥을 향하더라도 전신이 보이는 거리에서 시작한다.
 * 뷰포트가 좁으면 가져오기에서 실제 출력 영역에 맞춰 한 번 더 거리를 조정한다. */
function initialCastView(cast: StudioCharacterStageCast): StudioStageInitialCamera {
  const people = [cast.lead, ...cast.guests];
  const xs = people.map(actor => actor.position[0]);
  const zs = people.map(actor => actor.position[2]);
  const x = (Math.min(...xs) + Math.max(...xs)) / 2;
  const z = (Math.min(...zs) + Math.max(...zs)) / 2;
  const fovDegrees = 32;
  const extent = Math.max(1.3, ((Math.max(...xs) - Math.min(...xs)) / 2 + 0.8) / (960 / 612));
  const distance = extent / Math.tan(fovDegrees * Math.PI / 360);
  return { target: [x, 1.1, z], position: [x, 1.36, Math.max(...zs) + distance], fovDegrees };
}

/** 새로 들어온 주연을 제외한 상대역만 가져온다. 파일과 자세가 모두 맞을 때만 장면에 한 번 추가한다. */
export async function placeStageGuests(
  host: StudioStageSpawnerHostLike & Pick<StageCameraHost, "captureRef">,
  cast: StudioCharacterStageCast,
  leadId: string,
  signal: AbortSignal,
  fetchImpl?: typeof fetch,
) {
  const importer = host.importMarketplaceModelFiles;
  const lead = host.sharedCharacters?.[0];
  const current = host.physicsRuntimeSourceRef?.current;
  if (signal.aborted || !importer || !host.beginStageImport || host.sharedCharacters?.length !== 1 || !lead
    || lead.elementId !== leadId || lead.stageTransform.rotationY !== cast.lead.rotationY
    || !lead.stageTransform.position.every((coordinate, axis) => coordinate === cast.lead.position[axis])
    || (current?.customModels ?? host.customModels)?.length || current?.primitives?.length
    || cast.guests.length < 1 || cast.guests.length > 2) return false;
  let guestGazeTarget: readonly [number, number, number] | undefined;
  if (cast.guestFocus === "lead") {
    if (cast.guests.length !== 2 || cast.guests.some(guest => guest.poseId !== "relaxed-stand")) return false;
    const actor = resolveStageCameraSubjects(host, []).actors.find(subject => subject.linked === lead);
    // 렌더러가 이전 주연을 가리키면 그 위치를 굳히지 않고 배치 창에서 다시 시도할 수 있게 한다.
    const eyes = actor && readStageActorEyeline({ captureRef: host.captureRef }, actor);
    if (!eyes) return false;
    guestGazeTarget = eyes.point;
  }
  // 내려받은 뒤에도 같은 주연이 실제로 앉아 있을 때만 상대역의 시선을 맞춘다.
  function seatedEyes() {
    if (cast.guests.length !== 1 || cast.guests[0]?.poseId !== "chair-seated" || !lead?.sourceHash || !lead.placementHash
      || !host.sharedCharacterCaptureElementIds?.includes(leadId)) return;
    const actor = resolveStageCameraSubjects(host, []).actors.find(subject => subject.linked === lead);
    const body = actor && !actor.locked && !actor.previewOnly && stageSubjectObject({ captureRef: host.captureRef }, actor);
    if (body && readStageSeatPlan(body)) return readStageEyeAnchor(body);
  }
  const guests: StageSpawnSpec[] = [];
  for (const guest of cast.guests) {
    const entry = findStudioStageActorCatalogEntry(guest.modelId);
    if (!entry || entry.kind !== "vrm-character" || entry.rightsLicenseTier !== "CC0-1.0"
      || guest.position.length !== 3 || !guest.position.every(Number.isFinite) || !Number.isFinite(guest.rotationY)) return false;
    guests.push({
      entry, positionOffset: guest.position, rotationYRadians: guest.rotationY, poseId: guest.poseId,
    });
  }
  const session = host.beginStageImport();
  if (!session || session.signal.aborted || signal.aborted) return false;
  const combined = combineStudioBg3dAbortSignals([session.signal, signal]);
  const isCurrent = () => !combined.signal.aborted && session.isCurrent();
  try {
    return await importStageActors({
      sharedCharacters: host.sharedCharacters,
      customModels: host.customModels,
      physicsRuntimeSourceRef: host.physicsRuntimeSourceRef,
      getCustomModels: host.getCustomModels,
      // 상대역 위치는 이미 주연과 함께 정했다. 장소 추천의 자동 오프셋은 적용하지 않는다.
      importMarketplaceModelFiles(files, rights, abort, mount, placements) {
        if (!isCurrent()) return Promise.resolve(false);
        const camera = session.allowInitialCamera ? initialCastView(cast) : undefined;
        // 새로 부른 상대역만 손가락을 살짝 굽힌다. 주연은 원고의 손 모양을 유지한다.
        const target = guestGazeTarget ?? seatedEyes();
        const withHands = placements?.map(item => ({
          ...item, relaxedHands: true, ...(target && { guestGazeTarget: target }),
        }));
        return importer(files, rights, abort, mount, withHands, camera);
      },
      beginStageImport: () => ({ signal: combined.signal, isCurrent, allowInitialCamera: false }),
    }, guests, fetchImpl);
  } finally {
    combined.dispose();
  }
}
