import { Box3, BufferAttribute, MathUtils, Mesh, Vector3 } from "three";

import { studioVrmAuthoringPositionRows } from "./studio-vrm-authoring-positions";
import { shadeStudioVrmPortrait } from "./studio-vrm-portrait-shading";

import type { VRM, VRMLookAtApplier, VRMLookAtBoneApplier } from "@pixiv/three-vrm";

// 제작 당시 눈꺼풀이 안구를 가로질러 안쪽 면이 보이고, 여러 모음에 턱 회전이 중복된 원본만 대상으로 한다.
type ContourModel = Pick<VRM, "meta" | "scene" | "expressionManager"> & {
  readonly lookAt?: {
    readonly yaw: number;
    readonly pitch: number;
    readonly applier: { applyYawPitch(yaw: number, pitch: number): void };
  } | null;
};
const prepared = new WeakSet<ContourModel>();
const lidNames = ["eyeBlinkLeft", "eyeBlinkRight", "eyeSquint"] as const;
const fittedLidNames = [...lidNames, "eyeWide", "browInnerUp", "browOuterUp", "browDown"] as const;
const jawNames = ["jawOpen", "mouthFunnel", "mouthPucker"] as const;

function part(vrm: ContourModel, name: string, targets: readonly string[] = []) {
  const object = vrm.scene.getObjectByName(name);
  if (!(object instanceof Mesh)) return null;
  const mesh: Mesh = object;
  const positions = mesh.geometry.attributes.position;
  if (!(positions instanceof BufferAttribute) || !positions.count || positions.itemSize !== 3) return null;
  const indices = targets.map(target => mesh.morphTargetDictionary?.["facs:" + target] ?? -1);
  const influences = mesh.morphTargetInfluences;
  if (targets.length && (!influences || !mesh.geometry.morphTargetsRelative || indices.some(index => {
    const delta = mesh.geometry.morphAttributes.position?.[index];
    return index < 0 || index >= influences.length || !(delta instanceof BufferAttribute)
      || delta.count !== positions.count || delta.itemSize !== 3;
  }))) return null;
  return { mesh, positions, indices, influences: influences ?? [] };
}
type Part = NonNullable<ReturnType<typeof part>>;

function eyeSurface(eye: Part, lashes: Box3) {
  const bounds = new Box3().setFromBufferAttribute(eye.positions);
  const center = bounds.getCenter(new Vector3());
  const radius = (bounds.max.y - bounds.min.y) / 2;
  if (!Number.isFinite(radius) || radius < 0.001 || !center.toArray().every(Number.isFinite)) return null;
  return { center, radius, front: (bounds.max.z - center.z) / radius, upper: lashes.max.y - center.y, lower: lashes.min.y - center.y };
}
type Eye = NonNullable<ReturnType<typeof eyeSurface>>;

// 검증한 안와에서는 눈꺼풀 피부가 속눈썹을 따라 움직여야 중간 표정에서도 홍채가 선 밖으로 나오지 않는다.
function fitLidContour(
  channel: typeof fittedLidNames[number], eye: Eye, lashes: boolean,
  delta: BufferAttribute, i: number, u: number, v: number, w: number,
) {
  const r = eye.radius;
  const x = Math.abs(u), y = Math.abs(v);
  if (channel === "browInnerUp" || channel === "browOuterUp" || channel === "browDown") {
    // 눈썹의 변형이 속눈썹까지 복제되면 화난 표정에서 선이 코 쪽으로 길게 늘어진다.
    const weight = lashes ? 0 : MathUtils.smoothstep(v, 0.85, 1.65);
    delta.setXYZ(i, delta.getX(i) * weight, delta.getY(i) * weight, delta.getZ(i) * weight);
    return;
  }
  if (x >= 1.9 || y >= 1.75 || w <= -0.72) {
    delta.setXYZ(i, 0, 0, 0);
    return;
  }
  const upper = v > 0;
  const arch = upper ? 0.9 * eye.upper * (1 - 0.23 * x * x) : 0.95 * eye.lower * (1 - 0.25 * x * x);
  const closing = (1 - MathUtils.smoothstep(x, 0.7, 1.9)) * (1 - MathUtils.smoothstep(y, 0.9, 1.55));
  if (channel === "eyeWide" || channel === "eyeSquint") {
    const amount = channel === "eyeWide" ? (upper ? 0.22 : 0.1) : (upper ? -0.24 : -0.38);
    delta.setXYZ(i, 0, amount * (lashes ? arch : r * v * closing), 0);
    return;
  }
  if (lashes) {
    // 눈꼬리까지 각 속눈썹 단면의 중심을 한 곡선으로 모은다. 위아래 선의 원래 굵기는 유지한다.
    const seam = upper ? 0.03 - 0.07 * x * x : -0.11;
    const depth = eye.front + (upper ? 0.45 - 0.335 * x * x : 0.25 - 0.31 * x * x);
    delta.setXYZ(i, 0, r * seam - arch, r * (upper ? Math.max(0, depth - w) : depth - w));
    return;
  }
  // 눈썹·콧등에 가까울수록 감기는 폭을 줄인다. 깊이 차를 일부 남겨 안쪽 피부가 한 면으로 접히지 않도록 한다.
  const dy = -(v > 0 ? 0.86 : 0.91) * v * closing;
  const h = v + dy;
  const reach = (1 - MathUtils.smoothstep(x, 1.5, 1.9)) * (1 - MathUtils.smoothstep(y, 1.05, 1.75));
  const depth = eye.front + 0.2 * (1 + w) - 0.32 * u * u - 0.35 * h * h;
  delta.setXYZ(i, 0, r * dy, r * reach * Math.max(0, depth - w));
}

function adjustLids(target: Part, eyes: readonly [Eye, Eye], lashes: boolean, fitted: boolean) {
  const { mesh, indices, positions } = target;
  const deltas = mesh.geometry.morphAttributes.position?.slice();
  if (!deltas) return;
  for (const [slot, index] of indices.entries()) {
    const delta = deltas[index].clone();
    deltas[index] = delta;
    const squint = slot === 2;
    for (let i = 0; i < positions.count; i++) {
      const x = positions.getX(i);
      const y = positions.getY(i);
      const z = positions.getZ(i);
      const eye = slot < 2 ? eyes[slot] : eyes[x >= 0 ? 0 : 1];
      const { radius: r, center } = eye;
      const u = (x - center.x) / r;
      const v = (y - center.y) / r;
      const w = (z - center.z) / r;
      if (fitted) {
        fitLidContour(fittedLidNames[slot], eye, lashes, delta, i, u, v, w);
        continue;
      }
      // 눈동자를 덮을 때 위아래 정점을 교차시키지 않고 각 눈의 반지름에 맞춘 곡면으로 앞으로 보낸다.
      if (!squint && Math.abs(u) < 1.1 && Math.abs(v) < 1.4 && w > -0.72) {
        const dy = lashes ? -(y > center.y ? 0.9 * eye.upper : 0.94 * eye.lower) : 0;
        const h = v + dy / r;
        const depth = (lashes ? 1.17 : 1.08) - 0.32 * u * u - 0.35 * h * h;
        delta.setY(i, dy);
        delta.setZ(i, r * Math.max(0, depth - w));
      } else {
        // 눈 위쪽 피부까지 당기면 눈썹 아래에서 면이 다시 접혀 외곽선이 검은 쐐기로 솟는다.
        if (!squint && !lashes) {
          delta.setXYZ(i, 0, 0, 0);
          continue;
        }
        const limit = (center.y - y) * (squint ? 0.82 * 0.6 : 0.82);
        delta.setY(i, Math.max(Math.min(0, limit), Math.min(Math.max(0, limit), delta.getY(i))));
      }
    }
  }
  mesh.geometry.morphAttributes.position = deltas;
}

function balanceLids({ influences, indices: [left, right, squint, wide] }: Part) {
  influences[left] = Math.min(1, influences[left]);
  influences[right] = Math.min(1, influences[right]);
  const closed = Math.max(influences[left], influences[right]);
  if (wide !== undefined) {
    // 미소와 놀람은 원고의 강도를 보존하고, 실제로 떠 있는 눈에만 남은 폭만큼 반영한다.
    influences[wide] = Math.min(1, influences[wide]) * (1 - closed);
    influences[squint] = Math.min(1, influences[squint]) * (1 - closed);
    return;
  }
  influences[squint] = Math.min(influences[squint], (1 - closed) / 0.6);
}

function balanceJaw({ influences, indices: [jaw, funnel, pucker] }: Part) {
  // 원본에서 입을 둥글게 만드는 변형에도 턱 회전이 28% 들어 있다. 작은 발음은 그대로 둔다.
  const open = influences[jaw] + 0.28 * influences[funnel];
  if (open <= 0.42) return;
  const scale = 1 - (1 - 0.42 / open) ** 2;
  influences[jaw] *= scale;
  influences[funnel] *= scale;
  influences[pucker] *= scale;
}

type EyeLimits = Readonly<{ horizontal: number; upward: number; downward: number }>;

/** 네 채널이 모두 비어 있는 경우에만 연결한다. 카메라와 사용자가 설정한 시선에는 표정의 차이만 더한다. */
function bindGaze(vrm: ContourModel, limits: EyeLimits) {
  const { lookAt, expressionManager } = vrm;
  if (!lookAt || !expressionManager || !("humanoid" in lookAt.applier)) return false;
  const weights = { lookLeft: 0, lookRight: 0, lookUp: 0, lookDown: 0 };
  const names = ["lookLeft", "lookRight", "lookUp", "lookDown"] as const;
  const channels = names.map(name => expressionManager.getExpression(name));
  if (channels.some(channel => !channel || channel.binds.length)) return false;
  const last = expressionManager.expressions.findLast(channel => channels.includes(channel));
  if (!last) return false;
  let offsetActive = false;
  for (const [index, name] of names.entries()) {
    const channel = channels[index];
    channel?.addBind({
      clearAppliedWeight() { weights[name] = 0; },
      applyWeight(weight) {
        weights[name] = weight;
        // three-vrm은 매번 모든 바인딩을 지운 뒤 등록 순서대로 합산한다. 마지막 방향까지 받은 후 한 번만 회전한다.
        if (channel !== last) return;
        const yaw = weights.lookLeft - weights.lookRight;
        const pitch = weights.lookDown - weights.lookUp;
        const active = yaw !== 0 || pitch !== 0;
        if (active || offsetActive) {
          lookAt.applier.applyYawPitch(
            lookAt.yaw + yaw * limits.horizontal,
            lookAt.pitch + pitch * (pitch < 0 ? limits.upward : limits.downward),
          );
        }
        offsetActive = active;
      },
    });
  }
  return true;
}

function isEyeRig(applier: VRMLookAtApplier): applier is VRMLookAtBoneApplier {
  return "humanoid" in applier && "rangeMapHorizontalInner" in applier && "rangeMapHorizontalOuter" in applier
    && "rangeMapVerticalUp" in applier && "rangeMapVerticalDown" in applier;
}

/** 눈꺼풀·얼굴 메시를 보정하지 않는 모델도 실제로 양쪽 눈이 움직일 때에만 시선 표정을 지원한다. */
export function prepareStudioVrmBoneGaze(vrm: VRM) {
  const rig = vrm.lookAt?.applier;
  if (!rig || !isEyeRig(rig) || rig.humanoid !== vrm.humanoid) return false;
  for (const eye of ["leftEye", "rightEye"] as const) {
    if (!rig.humanoid.getRawBoneNode(eye) || !rig.humanoid.getNormalizedBoneNode(eye)) return false;
  }
  const { rangeMapHorizontalInner: inner, rangeMapHorizontalOuter: outer,
    rangeMapVerticalDown: upward, rangeMapVerticalUp: downward } = rig;
  if ([inner, outer, upward, downward].some(range => !range || !Number.isFinite(range.inputMaxValue)
    || range.inputMaxValue <= 0 || !Number.isFinite(range.outputScale) || range.outputScale <= 0)) return false;
  // three-vrm의 눈뼈 구동기는 음의 pitch(위쪽)를 VerticalDown 범위로 변환한다.
  return bindGaze(vrm, {
    horizontal: Math.max(inner.inputMaxValue, outer.inputMaxValue),
    upward: upward.inputMaxValue,
    downward: downward.inputMaxValue,
  });
}

/** 파일과 원고의 표정 강도는 보존하고 로드한 제작 모델의 최종 그리기 값만 보정한다. */
export function prepareStudioVrmExpressionContours(vrm: ContourModel) {
  const meta = vrm.meta;
  if (prepared.has(vrm) || meta?.metaVersion !== "1" || meta.authors?.[0] !== "ToonStudio"
    || !meta.copyrightInformation?.startsWith("Original procedural webtoon hero avatar by ToonStudio")
    || (meta.version !== "3.0.0-hero-v3-ssot" && meta.version !== "3.1.0-blazer-paint")) return false;
  const manager = vrm.expressionManager;
  if (!manager?.expressions.some(expression => expression.binds.length)) return false;
  const face = vrm.scene.getObjectByName("TS_Head");
  const fitted = face instanceof Mesh && !!studioVrmAuthoringPositionRows(face.geometry);
  const channels = fitted ? fittedLidNames : lidNames;
  const head = part(vrm, "TS_Head", channels);
  const lashes = part(vrm, "TS_Lashes", channels);
  const leftBrow = part(vrm, "TS_Brow_L", lidNames);
  const rightBrow = part(vrm, "TS_Brow_R", lidNames);
  const leftEye = part(vrm, "TS_Eye_L");
  const rightEye = part(vrm, "TS_Eye_R");
  const jaw = part(vrm, "TS_Head", jawNames);
  const mouth = part(vrm, "TS_Mouth", jawNames);
  if (!head || !lashes || !leftBrow || !rightBrow || !leftEye || !rightEye || !jaw || !mouth) return false;
  const lashBox = new Box3().setFromBufferAttribute(lashes.positions);
  const left = eyeSurface(leftEye, lashBox);
  const right = eyeSurface(rightEye, lashBox);
  if (!left || !right || left.center.x <= 0 || right.center.x >= 0) return false;

  adjustLids(head, [left, right], false, fitted);
  adjustLids(lashes, [left, right], true, fitted);
  const body = part(vrm, "TS_Body");
  if (body) shadeStudioVrmPortrait(head.mesh, body.mesh);
  const brows = [leftBrow, rightBrow];
  bindGaze(vrm, { horizontal: 90, upward: 90, downward: 90 });
  const last = manager.expressions.findLast(expression => expression.binds.length > 0);
  if (!last) return false;
  // three-vrm은 매번 전체 바인딩을 지운 뒤 등록 순서대로 합산한다. 마지막 합계에만 한 번 적용한다.
  last.addBind({
    clearAppliedWeight() {
      // 이 바인딩은 따로 누적하는 값이 없고 원래 바인딩이 각 채널을 초기화한다.
    },
    applyWeight() {
      for (const brow of brows) {
        for (const index of brow.indices) brow.influences[index] = 0;
      }
      balanceLids(head);
      balanceLids(lashes);
      balanceJaw(jaw);
      balanceJaw(mouth);
    },
  });
  prepared.add(vrm);
  return true;
}
