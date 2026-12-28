/** 편집기와 같은 메시의 입꼬리와 눈썹을 움직여 배역별 표정 선택지를 만든다. */
import * as THREE from "three";

import { resolveStageFaceSupport } from "../../src/domains/creator/bg3d/studio-stage-character-controls";
import { STAGE_FACE_CHANNELS } from "../../src/domains/creator/bg3d/studio-stage-face-binding";
import { stageFaceMeasurements } from "../../src/domains/creator/bg3d/studio-stage-face-measurements";
import { findStageWebtoonSkin } from "../../src/domains/creator/bg3d/studio-stage-seat-support";
import { readWebtoonEyes } from "../../src/domains/creator/bg3d/studio-stage-webtoon-eyes";

import { selectIllustratedCast } from "./studio-pose-illustrations";

export const PORTRAIT_EDGE = 160;
export const PORTRAIT_SHEET_BYTES = 36 * 1024;

export function selectStudioPortraitGallery(id: string) {
  const cast = selectIllustratedCast(id);
  if (!cast.length) throw new Error("표정 촬영을 지원하는 배역을 선택하세요.");
  const actors = cast.map(({ model, entry }) => {
    const hash = "sha256:" + entry.sha256;
    const measurements = stageFaceMeasurements(hash);
    if (!measurements) throw new Error("배역의 입술과 눈썹 위치를 확인하세요. " + model);
    const { brow } = measurements.fit;
    const targets = STAGE_FACE_CHANNELS.slice(0, brow[7] || brow[8] ? 4 : 2)
      .map((name, index) => ({ name, key: "mesh-0:target-" + index }));
    const { presets } = resolveStageFaceSupport(targets, hash);
    const expressions = presets.map(({ preset, weights }) => ({ id: preset.id, weights }));
    if (expressions[0]?.id !== "neutral" || expressions.length < 3 || expressions.length > 4) {
      throw new Error("배역의 기본 표정과 지원하는 표정을 확인하세요. " + model);
    }
    return { model, entry, expressions };
  });
  return { id, labelKo: "배역별 얼굴 표정", actors, portraits: true } as const;
}

type Actor = ReturnType<typeof selectStudioPortraitGallery>["actors"][number];

/** 머리 위의 장식이나 모자에 영향을 받지 않도록 눈과 입술의 간격을 기준으로 확대한다. */
export function drawStudioPortraits(
  renderer: THREE.WebGLRenderer, scene: THREE.Scene, group: THREE.Group,
  sheet: CanvasRenderingContext2D, actor: Actor,
) {
  const hash = "sha256:" + actor.entry.sha256;
  const eyes = readWebtoonEyes(group, hash);
  const fit = stageFaceMeasurements(hash)?.fit;
  const mesh = findStageWebtoonSkin(group)?.body;
  const influences = mesh?.morphTargetInfluences;
  if (!eyes || !fit || !influences?.length || !mesh?.morphTargetDictionary) {
    throw new Error("배역의 시선이나 얼굴 변위를 읽을 수 없어요. " + actor.model);
  }
  const span = (eyes.offset.y - fit.lip[1] * 0.001) * group.scale.y;
  if (!(span > 0)) throw new Error("눈에서 입술까지 거리를 확인하세요. " + actor.model);
  const center = new THREE.Vector3().fromArray(eyes.point);
  center.y -= span * 0.39;
  const radius = span * 1.57;
  const camera = new THREE.OrthographicCamera(-radius, radius, radius, -radius, 0.02, 6);
  camera.position.copy(center).add(new THREE.Vector3(0, 0, 1.5));
  camera.lookAt(center);

  // 촬영 사이에는 카메라·포즈·조명을 고정하고 지원하는 표정만 바꾼다.
  const backdrop = sheet.createLinearGradient(0, 0, 0, PORTRAIT_EDGE);
  backdrop.addColorStop(0, "#ffdfc6");
  backdrop.addColorStop(1, "#fff5e6");
  sheet.fillStyle = backdrop;
  sheet.fillRect(0, 0, sheet.canvas.width, sheet.canvas.height);
  for (const [slot, { weights }] of actor.expressions.entries()) {
    influences.fill(0);
    for (const { key, weight } of weights) {
      const index = STAGE_FACE_CHANNELS.findIndex((_, i) => "mesh-0:target-" + i === key);
      if (index < 0 || index >= influences.length || mesh.morphTargetDictionary[STAGE_FACE_CHANNELS[index]] !== index) {
        throw new Error("편집기와 촬영용 표정의 키가 달라요. " + actor.model);
      }
      influences[index] = weight;
    }
    renderer.render(scene, camera);
    const gl = renderer.getContext();
    if (gl.isContextLost() || gl.getError() !== gl.NO_ERROR || !renderer.info.render.triangles) {
      throw new Error("얼굴 렌더링에 실패했어요. " + actor.model);
    }
    sheet.drawImage(renderer.domElement, slot * PORTRAIT_EDGE, 0, PORTRAIT_EDGE, PORTRAIT_EDGE);
  }
}

/** 인코딩 후 비교한다. 눈·입이 같은 컷이나 다른 배역을 잘못 섞은 그림을 발행하지 않는다. */
export function compareStudioPortraits(a: Uint8ClampedArray, b: Uint8ClampedArray) {
  if (a.length !== b.length || a.length !== 4 * PORTRAIT_EDGE ** 2) throw new Error("표정 그림의 크기를 확인하세요.");
  let changed = 0;
  for (let offset = 0; offset < a.length; offset += 4) {
    const difference = Math.abs(a[offset] - b[offset]) + Math.abs(a[offset + 1] - b[offset + 1])
      + Math.abs(a[offset + 2] - b[offset + 2]);
    if (difference > 48) changed++;
  }
  return changed;
}

export async function inspectStudioPortraits(sheet: CanvasRenderingContext2D, actor: Actor, webp: string) {
  const image = new Image();
  image.src = webp;
  await image.decode();
  if (image.naturalWidth !== sheet.canvas.width || image.naturalHeight !== PORTRAIT_EDGE) {
    throw new Error("배역별 표정 그림의 크기가 다릅니다. " + actor.model);
  }
  sheet.drawImage(image, 0, 0);
  const portraits = actor.expressions.map((_, i) =>
    sheet.getImageData(i * PORTRAIT_EDGE, 0, PORTRAIT_EDGE, PORTRAIT_EDGE).data);
  return actor.expressions.map(({ id }, i) => {
    const changes = portraits.flatMap((pixels, j) => i === j ? [] : [compareStudioPortraits(portraits[i], pixels)]);
    const nearest = Math.min(...changes);
    if (nearest < 6 || Math.max(...changes) > PORTRAIT_EDGE ** 2 * 0.18) {
      throw new Error(`배역별 표정 차이를 확인하세요. ${actor.model} ${id} (${changes.join(", ")})`);
    }
    return { model: actor.model, expression: id, nearest };
  });
}
