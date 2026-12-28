import { isStudioVrmCharacterDrawing, STUDIO_VRM_DRAWING_LIMITS, STUDIO_VRM_DRAWING_MAX_BYTES } from "@toonstudio/contracts/studio-vrm-scene-fields";

import type { StudioVrmCharacterDrawing, StudioVrmInkPoint } from "../../contracts/studio-vrm-character-drawing";
import { validateCharacterSurfaceInkDocument, type CharacterSurfaceInkAnchor } from "../../contracts/character-document/character-surface-ink-schema";
import { validateCharacterGroomDocument, type CharacterGroomDocument } from "../../contracts/character-document/character-groom-schema";
import { linkStudioVrmCapturedScene } from "../../vrm/studio-vrm-captured-scene";
import { STUDIO_VRM_SCENE_DOCUMENT_MAX_BYTES, type StudioVrmSceneDocument } from "../../vrm/studio-vrm-scene-document";

import type { CharacterDocumentV3 } from "./character-document-document";

type Bilingual = (ko: string, en: string) => string;
type DrawingOptions = Pick<StudioVrmCharacterDrawing, "originalHair" | "outline" | "tone">;

function packPoint(anchor: CharacterSurfaceInkAnchor): StudioVrmInkPoint {
  const base = [anchor.primitiveIndex, anchor.triangleIndex, ...anchor.barycentric,
    ...anchor.localNormal, anchor.pressure, anchor.width] as const;
  if (anchor.localTangent.every((n, i) => n === (i === 0 ? 1 : 0))
    && anchor.skinIndices.every(n => !n) && anchor.skinWeights.every((n, i) => n === (i === 0 ? 1 : 0))) return base;
  return [...base, ...anchor.localTangent, ...anchor.skinIndices, ...anchor.skinWeights];
}

function unpackPoint(point: StudioVrmInkPoint, meshAssetId: string, topologyRevision: string): CharacterSurfaceInkAnchor {
  return {
    meshAssetId, topologyRevision, primitiveIndex: point[0], triangleIndex: point[1],
    barycentric: [point[2], point[3], point[4]], localNormal: [point[5], point[6], point[7]],
    pressure: point[8], width: point[9],
    localTangent: point.length === 10 ? [1, 0, 0] : [point[10], point[11], point[12]],
    skinIndices: point.length === 10 ? [0, 0, 0, 0] : [point[13], point[14], point[15], point[16]],
    skinWeights: point.length === 10 ? [1, 0, 0, 0] : [point[17], point[18], point[19], point[20]],
  };
}

// 첨부형 VRM을 다른 기기에서 열어도 동일한 모델 해시와 메시 지문이 있어야만 표면을 재사용한다.
function revision(value: string, from: string, to: string): string {
  return value.startsWith(from + ":") ? to + value.slice(from.length) : value;
}

function bindGroom(groom: CharacterGroomDocument, from: string, to: string): CharacterGroomDocument {
  if (from === to) return groom;
  return {
    ...groom, topologyRevision: revision(groom.topologyRevision, "topology:" + from, "topology:" + to),
    groups: groom.groups.map(group => ({
      ...group, guides: group.guides.map(guide => ({
        ...guide, points: guide.points.map(point => point.surfaceAnchor ? {
          ...point, surfaceAnchor: {
            ...point.surfaceAnchor, topologyRevision: revision(point.surfaceAnchor.topologyRevision, from, to),
          },
        } : point),
      })),
    })),
  };
}

function tooLarge(bt: Bilingual) {
  return new Error(bt(
    "3D 펜선과 헤어 가이드가 이 컷에 담을 수 있는 양을 넘었어요. 긴 획을 나누거나 불필요한 획과 가이드를 줄인 뒤 다시 시도해 주세요.",
    "This cut has too much 3D ink or guide hair. Split long strokes or remove unused strokes and guides, then try again.",
  ));
}

/** 큰 작업실 문서는 한도에 맞지 않는 점 배열을 통째로 복제하기 전에 멈춘다. */
function checkDrawingCounts(document: CharacterDocumentV3, bt: Bilingual) {
  const limits = STUDIO_VRM_DRAWING_LIMITS;
  let guides = 0, segments = 0, strokes = 0, points = 0;
  for (const group of document.groom.groups) {
    guides += group.guides.length;
    if (guides > limits.guides) throw tooLarge(bt);
    for (const guide of group.guides) {
      segments += (guide.points.length - 1) * group.profile.segmentsPerSpan;
      if (guide.points.length > limits.pointsPerCurve || segments > limits.segments) throw tooLarge(bt);
    }
  }
  for (const layer of document.surfaceInk.layers) {
    strokes += layer.strokes.length;
    if (strokes > limits.strokes) throw tooLarge(bt);
    for (const stroke of layer.strokes) {
      points += stroke.anchors.length;
      if (stroke.anchors.length > limits.pointsPerCurve || points > limits.anchors) throw tooLarge(bt);
    }
  }
}

/** 크기와 필드를 원본 저장 전에 검사해 펜선이 빠진 컷이나 불완전한 복제본을 남기지 않는다. */
export function attachCharacterDrawing(
  scene: StudioVrmSceneDocument, document: CharacterDocumentV3, documentId: string | undefined,
  options: DrawingOptions, bt: Bilingual,
): StudioVrmSceneDocument {
  const { characterDrawing: _previous, ...plain } = scene;
  const hasHair = document.groom.groups.some(group => group.guides.length);
  const hasInk = document.surfaceInk.layers.some(layer => layer.strokes.length);
  // 빈 레이어와 그룹도 이 컷에서 확정한 상태다. 나중에 정본에 생긴 그림과 구별해 저장한다.
  checkDrawingCounts(document, bt);
  const from = document.model.assetId;
  const modelKey = scene.model.source === "bundled" ? scene.model.id : scene.model.hash;
  if (scene.model.source === "bundled" && from !== modelKey) {
    throw new Error(bt("원본 캐릭터가 바뀌어 배치를 중지했어요.", "The source character changed. Placement was stopped."));
  }
  const materials = new Set(document.groom.groups.map(group => group.materialId));
  const eyes = document.look.eyeHighlight;
  const drawing: StudioVrmCharacterDrawing = {
    version: 1, modelKey,
    irisColor: document.look.colors.iris ?? null,
    ...(options.tone ? { tone: { ...options.tone } } : {}),
    // 두 눈 함께 편집에서는 양쪽이 같은 객체를 가리킬 수 있다. 원고에는 독립된 값만 넣는다.
    ...(eyes ? { eyeHighlight: { ...eyes, left: { ...eyes.left }, right: { ...eyes.right } } } : {}),
    groom: bindGroom(document.groom, from, modelKey),
    ink: document.surfaceInk.layers.map(layer => ({
      ...layer, strokes: layer.strokes.map(stroke => ({
        // 한 브러시로 그린 여러 획이 설정 객체를 공유해도 원고에는 독립된 값으로 쓴다.
        ...stroke, style: { ...stroke.style },
        ...(stroke.partScope ? { partScope: { ...stroke.partScope } } : {}),
        topologyRevision: revision(stroke.topologyRevision, from, modelKey),
        anchors: stroke.anchors.map(packPoint),
      })),
    })),
    hairBase: hasHair ? document.look.colors.hairBase ?? null : null,
    originalHair: hasHair ? options.originalHair : null,
    materials: hasHair ? document.look.materialOverrides.filter(item => materials.has(item.materialId)) : [],
    outline: hasInk ? options.outline : null,
  };
  if (!isStudioVrmCharacterDrawing(drawing, scene.model)) {
    const invalid = new Error(bt(
      "홍채색과 눈 하이라이트, 펜선이나 헤어의 표면 정보와 가이드 수를 확인해 주세요. 원고에 반영하지 않았어요.",
      "Check the iris color, eye highlights, 3D ink, hair surface data and guide count. Nothing was added to the page.",
    ));
    let serialized: string;
    try { serialized = JSON.stringify(drawing); }
    catch { throw invalid; }
    if (new TextEncoder().encode(serialized).length > STUDIO_VRM_DRAWING_MAX_BYTES) throw tooLarge(bt);
    throw invalid;
  }
  // 처음 보관함에 넣는 캐릭터는 저장 시 발급할 UUID 길이까지 미리 확보한다.
  const key = documentId ?? document.documentId;
  const captured = linkStudioVrmCapturedScene({ ...plain, characterDrawing: drawing }, key);
  const reserve = documentId ? 0 : Math.max(0, "character:".length + 36 - key.length);
  if (!captured || (scene.presetSelection && !captured.presetSelection)
    || (reserve && new TextEncoder().encode(JSON.stringify(captured)).length + reserve > STUDIO_VRM_SCENE_DOCUMENT_MAX_BYTES)) {
    throw tooLarge(bt);
  }
  return captured;
}

/** 장면에서 읽은 숫자만으로 별도 편집 가능한 리본을 복원한다. 외부 저장소는 사용하지 않는다. */
export function readCharacterDrawing(drawing: StudioVrmCharacterDrawing, modelKey = drawing.modelKey) {
  const groom = validateCharacterGroomDocument(bindGroom(drawing.groom, drawing.modelKey, modelKey));
  const surfaceInk = validateCharacterSurfaceInkDocument({
    version: 1, layers: drawing.ink.map(layer => ({
      ...layer, strokes: layer.strokes.map(stroke => {
        const topologyRevision = revision(stroke.topologyRevision, drawing.modelKey, modelKey);
        return {
          ...stroke, topologyRevision,
          anchors: stroke.anchors.map(point => unpackPoint(point, stroke.meshAssetId, topologyRevision)),
        };
      }),
    })),
  });
  return { groom, surfaceInk };
}
