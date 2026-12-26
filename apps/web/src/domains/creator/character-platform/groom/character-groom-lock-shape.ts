import type { StudioVrmHeadFit } from "../../vrm/studio-vrm-head-fit";
import type { CharacterGroomDocument, CharacterGroomGuideCurve, CharacterGroomGuidePoint } from "./character-groom-document";
import { createCharacterHeadLocalGroomGuide, editCharacterGroomGroup } from "./character-groom-edit";

export type GroomLockShape = "fringe" | "left" | "right" | "crown" | "back";

/** 두상 반경으로 정규화한 가닥의 중심선. 좌우는 정면에서 본 방향이며 머리 본의 전방 축과 독립적이다. */
function shapedGuide(guideId: string, shape: GroomLockShape, fit: StudioVrmHeadFit): CharacterGroomGuideCurve {
  if (shape === "fringe") return createCharacterHeadLocalGroomGuide(guideId, 0, fit);
  const [cx, cy, cz] = fit.center;
  const { frontSign, radiusX, radiusY, radiusZ } = fit;
  const at = (x: number, y: number, z: number, width: number, twist = 0): CharacterGroomGuidePoint => ({
    position: [frontSign * cx + x * radiusX, cy + y * radiusY, frontSign * cz + z * radiusZ],
    width, twist,
  });
  const make = (...points: CharacterGroomGuidePoint[]): CharacterGroomGuideCurve => ({
    guideId, status: "valid", coordinateSpace: "anatomical-head", points,
  });

  if (shape === "crown") {
    // 정수리부터 부드럽게 솟아 반대편으로 휘는 짧은 잔머리.
    return make(
      at(-0.09, 0.91, 0.02, 0.14), at(-0.06, 1.14, 0.08, 0.32),
      at(0.13, 1.29, 0.12, 0.34), at(0.34, 1.28, 0.15, 0.29), at(0.46, 1.15, 0.18, 0.09),
    );
  }
  if (shape === "back") {
    // 뒤통수에서 목덜미로 내려가다 살짝 들리는 끝. 등판이 두꺼운 의상은 뒤로 여유를 둔다.
    const clearance = Math.max(0, Math.min(0.5, fit.backClearance ?? 0));
    return make(
      at(0.04, 0.85, -0.41, 0.28), at(0.13, 0.52, -0.96, 0.86),
      at(0.12, -0.02, -1.13, 0.92), at(-0.02, -0.73, -1.1 - clearance * 0.4, 0.83),
      at(-0.1, -1.23, -1.15 - clearance, 0.71), at(-0.26, -1.54, -1.37 - clearance, 0.16),
    );
  }
  const side = shape === "left" ? -1 : 1;
  // 눈 바깥을 지나 귀 앞에서 한 번 꺾는다. 두상 크기가 달라도 뿌리부터 끝까지 양쪽 곡선이 서로 대칭이다.
  const ear = Math.max(0, Math.min(0.24, fit.earClearance ?? 0));
  return make(
    at(side * 0.4, 0.82, 0.28, 0.16), at(side * 0.71, 0.64, 0.54, 0.63, side * 0.18),
    at(side * (0.92 + ear * 0.4), 0.22, 0.58, 0.86, side * 0.47),
    at(side * (0.95 + ear * 0.5), -0.22, 0.59, 0.89, side * 0.41),
    at(side * 0.88, -0.68, 0.65, 0.7, side * 0.18),
    at(side * 0.72, -1.02, 0.72, 0.17, -side * 0.12),
  );
}

/** 머리카락 하나만 교체해 기존 원고의 가이드 ID와 그룹의 색·속성, 다른 가닥을 유지한다. */
export function shapeGroomLock(
  groom: CharacterGroomDocument, groupId: string, guideId: string,
  shape: GroomLockShape, fit: StudioVrmHeadFit,
): CharacterGroomDocument {
  return editCharacterGroomGroup(groom, groupId, (group) => {
    const selected = group.guides.find((guide) => guide.guideId === guideId);
    if (group.scalpRegionId !== "scalp:head-local" || selected?.status !== "valid" ||
      selected.points.some((point) => point.surfaceAnchor)) {
      throw new Error("머리에 직접 붙인 가닥은 시작 위치를 바꿀 수 없어요.");
    }
    return { ...group, guides: group.guides.map((guide) =>
      guide === selected ? shapedGuide(guideId, shape, fit) : guide) };
  });
}
