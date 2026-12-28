import type { StudioBg3dSceneAssistantHost } from "./studio-bg3d-assistant-host";
import { studioBg3dLightDirectionToAngles } from "./studio-bg3d-light-direction";
import type { StudioBg3dDirectionalLightSettings } from "./studio-bg3d-scene-document";
import type { StudioBg3dDirectionalShadowFit } from "./studio-bg3d-shadow-frustum";
import { resolveStageCast, type StageDialogueActor, type StageDialogueHost } from "./studio-stage-dialogue-pair";
import type { StudioBg3dCameraNavigation } from "./useStudioBg3dCameraNavigation";

type DirectionFit = Pick<StudioBg3dDirectionalShadowFit, "position" | "target">;
type Vec3 = readonly [number, number, number];

export interface StageLightHost extends StageDialogueHost, Pick<StudioBg3dSceneAssistantHost,
  "sceneBaseDocument" | "viewportApiRef" | "primitiveObjectsRef" | "immersiveSceneActive"
  | "updateLightingSettings" | "finishLtDocumentGesture" | "physicsInteractionLocked"> {
  readonly keyShadowFit?: DirectionFit;
  readonly fillShadowFit?: DirectionFit;
  readonly cameraNavigation?: Pick<StudioBg3dCameraNavigation, "readLiveView">;
}

export interface StageLightBearing {
  readonly azimuth: number | null;
  readonly elevation: number;
  readonly color: string;
  readonly sector: number | null;
}

const horizontal = (x: number, z: number) => Math.hypot(x, z) < 1e-6 ? null : Math.atan2(x, z) * 180 / Math.PI;
const sector = (degrees: number) => (Math.round(degrees / 45) + 8) % 8;

/** 방향광의 위치는 그림자 범위에 따라 달라진다. 대상에서 광원으로 향하는 벡터만 사용한다. */
function bearing(light: StudioBg3dDirectionalLightSettings, fit: DirectionFit | undefined, camera: number | null): StageLightBearing | null {
  if (!light || !Number.isFinite(light.intensity) || light.intensity <= 0 || light.color === "#000000") return null;
  const vector = fit ? fit.position.map((value, i) => value - fit.target[i]) : light.direction;
  const length = Math.hypot(...vector);
  if (!Number.isFinite(length) || length < 1e-6) return null;
  const unit = vector.map(v => v / length);
  const { azimuthDeg, elevationDeg } = studioBg3dLightDirectionToAngles(unit);
  const azimuth = Math.hypot(unit[0], unit[2]) < 1e-6 ? null : azimuthDeg;
  return {
    azimuth, color: light.color, elevation: Math.round(elevationDeg),
    sector: camera === null || azimuth === null ? null : sector(azimuth - camera),
  };
}

/** 자식 모델의 로컬 좌표를 월드 좌표로 오해하지 않는다. 메시나 스킨을 다시 측정하지 않는다. */
function actorPosition(h: StageLightHost, actor: StageDialogueActor): Vec3 | undefined {
  if (actor.status !== "ready") return;
  if (actor.linked) return actor.position;
  const model = actor.model;
  if (!model) return;
  const object = h.primitiveObjectsRef?.current.get(model.id);
  for (let node = object; node; node = node.parent ?? undefined) if (!node.visible) return;
  if (!model.parentId) return model.position;
  const elements = object?.matrixWorld.elements;
  return elements && [elements[12], elements[13], elements[14]];
}

/** 카메라가 바라보는 점을 중심으로 +X는 오른쪽, +Z는 아래쪽에 둔다. 거리 축척은 카메라와 인물이 공유한다. */
export function stageLightPlan(h: StageLightHost) {
  const scene = h.sceneBaseDocument;
  if (!scene?.lighting || h.immersiveSceneActive) return null;
  const camera = h.cameraNavigation?.readLiveView ? h.cameraNavigation.readLiveView()
    : h.viewportApiRef ? h.viewportApiRef.current?.readFramingState?.()?.view : scene.camera;
  if (!camera?.position?.every(Number.isFinite) || !camera.target?.every(Number.isFinite)) return null;
  const [tx, , tz] = camera.target;
  const x = camera.position[0] - tx, z = camera.position[2] - tz;
  const cameraAngle = horizontal(x, z);
  const actors = resolveStageCast(h).actors.flatMap(actor => {
    const pos = actorPosition(h, actor);
    if (!pos?.every(Number.isFinite)) return [];
    return [{ id: actor.id, label: actor.label, x: pos[0] - tx, z: pos[2] - tz }];
  });
  const radius = actors.reduce((r, actor) => Math.max(r, Math.hypot(actor.x, actor.z)), Math.max(0.2, Math.hypot(x, z)));
  const scale = 26 / radius;
  return {
    scale, camera: { x: x * scale, z: z * scale, azimuth: cameraAngle },
    actors: actors.map(actor => ({ ...actor, x: actor.x * scale, z: actor.z * scale })),
    key: bearing(scene.lighting.key, h.keyShadowFit, cameraAngle),
    fill: bearing(scene.lighting.fill, h.fillShadowFit, cameraAngle),
  };
}
