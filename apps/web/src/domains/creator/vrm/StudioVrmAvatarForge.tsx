import { createPortal, getRootState } from "@react-three/fiber";
import { Fragment, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { applyStudioRuntimeTextureSampling } from "../bg3d/studio-bg3d-runtime-asset-quality";

import {
  createStudioVrmAuthoredHairGeometry,
  repaintStudioVrmHair,
  studioVrmHairShapeKey,
  type StudioVrmHairColorLayer,
} from "./studio-vrm-authored-hair-geometry";
import {
  buildAvatarForgeHairParts,
  sanitizeAvatarForgeState,
  type AvatarForgeFaceAccent,
  type AvatarForgeHairPart,
  type AvatarForgeHairParams,
  type AvatarForgeState,
} from "./studio-vrm-avatar-forge";
import {
  AVATAR_FORGE_OWNED_TEXTURES,
  addAvatarForgeHairParts,
  disposeAvatarForgeObject,
  expandAvatarForgeHairPartsForRender,
} from "./studio-vrm-avatar-forge-hair-object";
import { isStudioVrmCustomPart } from "./studio-vrm-authored-attachment";
import { classifyMeshName } from "./studio-vrm-costume";
import { studioVrmCostumeBaseVisibility } from "./studio-vrm-costume-runtime";
import {
  createStudioVrmFeatheredDiscAlphaTexture,
  createStudioVrmHairPreviewMaterials,
  sampleStudioVrmBodyMtoonProfile,
  type StudioVrmHairMaterialBundle,
} from "./studio-vrm-custom-part-material";
import { createStudioVrmFacePreview } from "./studio-vrm-face-preview";
import { studioVrmHairMaterialInputs } from "./studio-vrm-hair-material-input";
import { buildStudioVrmHairGeometryIdentity, planStudioVrmHairTransition } from "./studio-vrm-hair-transition";
import { measureStudioVrmHeadFit } from "./studio-vrm-head-measure";
import { publishStudioVrmHairPreviewHair, publishStudioVrmHairPreviewHead } from "./studio-vrm-hair-preview-source";
import { isStudioVrmLinkedForgeApplied } from "./studio-vrm-linked-appearance-check";
import { markStudioVrmShadowMapDirty } from "./studio-vrm-shadow-dirty";
import { applyStudioVrmSemanticFaceMorphs } from "./studio-vrm-semantic-face-morph";
import { fitStudioVrmTiara } from "./studio-vrm-tiara-contact";

import type { StudioVrmAvatarForgeFaceController } from "./studio-vrm-avatar-forge-face-controller";
import type { StudioVrmHeadFit } from "./studio-vrm-head-fit";
import type { VRM } from "@pixiv/three-vrm";

const AVATAR_FORGE_MARKER = "toonSpectrumAvatarForge";
const AVATAR_FORGE_HAIR_IDENTITY = "toonSpectrumAvatarForgeHairIdentity";
/** 마지막 두상 맞춤(진단·브라우저 게이트용). 포지 그룹 userData 에 둔다. */
const AVATAR_FORGE_HEAD_FIT = "toonSpectrumAvatarForgeHeadFit";
const HAIR_VISIBILITY_LEASES = new WeakMap<THREE.Object3D, { count: number; visible: boolean }>();

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function normalizeMaterialName(name: string): string {
  return name.replace(/\s*\((?:outline|instance)\)\s*/giu, " ").trim();
}

function materialNames(mesh: THREE.Mesh): string[] {
  const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
  return materials
    .map((material) => (material?.name ? normalizeMaterialName(material.name) : ""))
    .filter((name): name is string => Boolean(name));
}

/** GLTFLoader가 다중 프리미티브 Head/Body 노드를 재질별로 분리해 붙이는 자동 이름(`Head_4`, `Body_5`). */
const SPLIT_PRIMITIVE_NODE_RE = /^(?:head|body)_\d+$/iu;

/**
 * 보수적으로 "독립 교체 가능한" 헤어 메시만 찾는다.
 * 사용자가 더한 머리 가이드와 윤곽선은 이름에 Hair가 있어도 원본에 포함하지 않는다.
 * Body/Face 하나에 skin+hair material이 함께 구워진 VRoid 메시 등은 절대 숨기지 않는다.
 * 단 GLTFLoader가 단일 헤어 재질 프리미티브를 `Head_4`/`Body_5`로 분리한 경우, 모든 재질이
 * 명시적 헤어이고 반대 재질이 0건이면 독립 헤어 프리미티브로 판정해 이중 머리를 방지한다.
 */
function detectReplaceableHairMeshes(vrm: VRM | null): THREE.Mesh[] {
  if (!vrm) return [];
  const detected: THREE.Mesh[] = [];

  vrm.scene.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh || isStudioVrmCustomPart(mesh)) return;

    const names = materialNames(mesh);
    const meshClass = classifyMeshName(mesh.name);
    const materialClasses = names.map((name) => classifyMeshName(name));
    const hasContraryMaterial = materialClasses.some(
      (classification) =>
        (classification.protected !== null && classification.protected !== "hair") || classification.slot !== null
    );
    const allMaterialsHair = names.length > 0
      && materialClasses.every((classification) => classification.protected === "hair");

    if (meshClass.slot !== null || hasContraryMaterial) return;

    // GLTFLoader가 재질별로 분리한 `Head_4`·`Body_5` 단일 헤어 프리미티브는 안전하게 교체 대상에 포함한다.
    if (SPLIT_PRIMITIVE_NODE_RE.test(mesh.name.trim()) && allMaterialsHair) {
      detected.push(mesh);
      return;
    }

    // 이름 자체가 얼굴/피부/눈/몸통이면 결합 메시로 간주한다. Hair 재질이 섞여 있어도 안전 우선.
    if (meshClass.protected !== null && meshClass.protected !== "hair") return;

    if (meshClass.protected === "hair") {
      detected.push(mesh);
      return;
    }

    // 일반 노드명(Node_001 등)은 모든 명시적 재질이 헤어일 때만 허용한다.
    if (allMaterialsHair) {
      detected.push(mesh);
    }
  });

  return detected;
}

/** UI에서 "교체 가능한 원본 헤어 N개"를 안내할 때 쓰는 비파괴 탐지 헬퍼. */
// 이 파일에서 component와 함께 export해 인티그레이션 측의 추가 순회 import를 피한다.
// eslint-disable-next-line react-refresh/only-export-components
export function countDetectedVrmHairMeshes(vrm: VRM | null): number {
  return detectReplaceableHairMeshes(vrm).length;
}

/**
 * `replaceOriginal` 은 "모델이 가진 헤어를 감춘다"는 작가의 명시적 의사다. 스타일과 무관하게
 * 그대로 지킨다 — `style: "none"` 과의 조합이 바로 민머리를 만드는 방법이고(모자 착용, 표면에
 * 직접 그릴 헤어), 원본을 되돌리는 조작은 스타일 선택이 아니라 이 토글을 끄는 것이다. 예전에는
 * "none" 을 예외로 두어 헤어를 감추지 않았는데, 그러면 "원본 헤어를 숨깁니다" 라고 적힌 카드가
 * 적용된 것처럼 보이면서 화면은 그대로인 상태가 된다.
 */
// eslint-disable-next-line react-refresh/only-export-components
export function shouldHideAuthoredVrmHair(hair: Pick<AvatarForgeHairParams, "replaceOriginal">): boolean {
  return hair.replaceOriginal === true;
}

/**
 * 헤어 메시 가시성 "리스"를 획득한다(참조 카운팅 + 원복).
 *
 * 계약:
 *  1) 첫 획득 시에만 원래 visible 값을 기억한다.
 *  2) 중첩 획득은 카운트만 올린다(같은 메시를 여러 이펙트가 숨겨도 안전).
 *  3) 마지막 반납에서만 원래 값으로 되돌린다 → 다른 시스템이 `mesh.visible = true`로
 *     덮어쓰는 사고를 막는다.
 *
 * 워드로브(studio-vrm-wardrobe-catalogue.ts)도 같은 규약을 쓰되 **대상 집합이 서로소**다.
 * 여기서는 `classifyMeshName().protected === "hair"`인 메시만, 워드로브는 `slot !== null`인
 * 메시만 잡는다. 그래서 두 시스템이 같은 메시의 visible을 두고 다투는 상황 자체가 없다.
 */
function acquireHiddenHair(meshes: readonly THREE.Mesh[]) {
  for (const mesh of meshes) {
    const lease = HAIR_VISIBILITY_LEASES.get(mesh);
    if (lease) {
      lease.count += 1;
    } else {
      HAIR_VISIBILITY_LEASES.set(mesh, { count: 1, visible: mesh.visible });
    }
    mesh.visible = false;
  }

  return () => {
    for (const mesh of meshes) {
      const lease = HAIR_VISIBILITY_LEASES.get(mesh);
      if (!lease) continue;
      lease.count -= 1;
      if (lease.count > 0) {
        mesh.visible = false;
        continue;
      }
      mesh.visible = lease.visible;
      HAIR_VISIBILITY_LEASES.delete(mesh);
    }
  };
}

/** The shipped runtime and tests share the same authored clump generator. */
// eslint-disable-next-line react-refresh/only-export-components
export function createAvatarForgeHairGeometry(part: AvatarForgeHairPart) {
  return createStudioVrmAuthoredHairGeometry(part);
}

/**
 * 볼 터치·주근깨는 실측 두개골 타원체 표면에 얹는다. 예전에는 눈 간격으로 추정한 작은 타원체
 * 위라 얼굴 안쪽에 묻혀 보이지 않았다.
 */
function faceSurfaceZ(fit: StudioVrmHeadFit, x: number, y: number, outset: number) {
  const normalizedX = (x - fit.center[0]) / Math.max(1e-5, fit.radiusX);
  const normalizedY = (y - fit.center[1]) / Math.max(1e-5, fit.radiusY);
  const surface = Math.sqrt(Math.max(0.06, 1 - normalizedX * normalizedX - normalizedY * normalizedY));
  return fit.center[2] + fit.frontSign * (fit.radiusZ * surface + outset);
}

function createAccentMaterial(
  accent: AvatarForgeFaceAccent,
  alphaMap: THREE.Texture,
  opacityMultiplier = 1,
) {
  return new THREE.MeshBasicMaterial({
    color: accent.color,
    alphaMap,
    transparent: true,
    opacity: clamp(accent.intensity * opacityMultiplier, 0.04, 0.82),
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    side: THREE.DoubleSide,
    toneMapped: false,
  });
}

function addFaceDisc(
  group: THREE.Group,
  fit: StudioVrmHeadFit,
  accent: AvatarForgeFaceAccent,
  alphaMap: THREE.Texture,
  id: string,
  x: number,
  y: number,
  radius: number,
  scaleX = 1,
  opacityMultiplier = 1
) {
  const geometry = new THREE.CircleGeometry(radius, 24);
  const material = createAccentMaterial(accent, alphaMap, opacityMultiplier);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = `ToonStudioAvatarForgeFaceAccent_${id}`;
  mesh.position.set(x, y, faceSurfaceZ(fit, x, y, radius * 0.06));
  mesh.scale.x = scaleX;
  if (fit.frontSign < 0) mesh.rotation.y = Math.PI;
  // 불투명 피부·헤어 위, VRM 눈썹·눈 하이라이트(18/19) 아래에 배치해 경계 겹침을 방지한다.
  mesh.renderOrder = 17;
  group.add(mesh);
}

type FaceDecoration = Pick<AvatarForgeState, "face" | "faceAccents">;

function addFaceAccents(group: THREE.Group, state: FaceDecoration, fit: StudioVrmHeadFit) {
  // 얼굴이 −z 인 VRM0 은 캐릭터 기준 좌우가 x 부호와 반대다. 비대칭 장식(매력점)의 위치를 맞춘다.
  const side = fit.frontSign;
  const activeAccents = (state.faceAccents ?? []).filter((accent) => accent.enabled && accent.intensity > 0);
  if (activeAccents.length === 0) return;

  const ownedTextures: THREE.Texture[] = [];
  let blushAlpha: THREE.Texture | null = null;
  let spotAlpha: THREE.Texture | null = null;
  const ensureBlushAlpha = () => {
    if (!blushAlpha) {
      blushAlpha = createStudioVrmFeatheredDiscAlphaTexture(0.78);
      ownedTextures.push(blushAlpha);
    }
    return blushAlpha;
  };
  const ensureSpotAlpha = () => {
    if (!spotAlpha) {
      spotAlpha = createStudioVrmFeatheredDiscAlphaTexture(0.38);
      ownedTextures.push(spotAlpha);
    }
    return spotAlpha;
  };

  for (const accent of activeAccents) {
    if (accent.id === "blush") {
      const cheekY = fit.eyeCenter[1] - fit.radiusY * (0.22 + state.face.chinLength * 0.03);
      const cheekX = fit.radiusX * (0.52 + state.face.cheekVolume * 0.07);
      const radius = fit.radiusY * (0.105 + state.face.cheekVolume * 0.035);
      const alphaMap = ensureBlushAlpha();
      addFaceDisc(group, fit, accent, alphaMap, "blush-left", fit.center[0] - cheekX, cheekY, radius, 1.75, 0.56);
      addFaceDisc(group, fit, accent, alphaMap, "blush-right", fit.center[0] + cheekX, cheekY, radius, 1.75, 0.56);
      continue;
    }

    if (accent.id === "freckles") {
      const alphaMap = ensureSpotAlpha();
      const points = [
        [-0.38, -0.11], [-0.25, -0.16], [-0.11, -0.13],
        [0.12, -0.12], [0.26, -0.17], [0.39, -0.1],
      ] as const;
      points.forEach(([x, y], index) => {
        addFaceDisc(
          group,
          fit,
          accent,
          alphaMap,
          `freckle-${index}`,
          fit.center[0] + side * fit.radiusX * x,
          fit.eyeCenter[1] + fit.radiusY * y,
          fit.radiusX * (index % 2 === 0 ? 0.018 : 0.014),
          1,
          0.8
        );
      });
      continue;
    }

    if (accent.id === "beauty-mark") {
      addFaceDisc(
        group,
        fit,
        accent,
        ensureSpotAlpha(),
        "beauty-mark",
        fit.center[0] + side * fit.radiusX * 0.34,
        fit.eyeCenter[1] - fit.radiusY * 0.28,
        fit.radiusX * 0.026,
        1,
        0.9
      );
    }
  }

  if (ownedTextures.length > 0) {
    const existing = Array.isArray(group.userData[AVATAR_FORGE_OWNED_TEXTURES])
      ? (group.userData[AVATAR_FORGE_OWNED_TEXTURES] as THREE.Texture[])
      : [];
    group.userData[AVATAR_FORGE_OWNED_TEXTURES] = [...existing, ...ownedTextures];
  }
}

function useStudioVrmStableSnapshot<T>(value: T, identity: string): T {
  const snapshotRef = useRef({ identity, value });
  if (snapshotRef.current.identity !== identity) {
    snapshotRef.current = { identity, value };
  }
  return snapshotRef.current.value;
}

/** 미리보기 중에는 화면에 커밋된 색만 덮어쓴다. 재질 수명은 형상과 별도로 관리한다. */
function createHairSurface(fit: StudioVrmHeadFit) {
  const hairObject = new THREE.Group();
  const layers: StudioVrmHairColorLayer[] = [];
  let meshes: ReturnType<typeof addAvatarForgeHairParts>;
  let hairMaterials: StudioVrmHairMaterialBundle | undefined;
  let currentParts: readonly AvatarForgeHairPart[] | undefined;
  return {
    hairObject,
    get geometry() { return meshes?.mesh.geometry; },
    update(hair: AvatarForgeHairParams, parts: readonly AvatarForgeHairPart[], materials: StudioVrmHairMaterialBundle) {
      if (!meshes) {
        meshes = addAvatarForgeHairParts(hairObject, hair, fit, undefined, materials, { parts, layers });
      } else {
        if (parts !== currentParts) repaintStudioVrmHair(meshes.mesh.geometry, meshes.outline.geometry, parts, layers);
        if (hairMaterials !== materials) {
          meshes.mesh.material = materials.main;
          meshes.outline.material = materials.outline;
        }
      }
      currentParts = parts;
      hairMaterials = materials;
    },
    release() {
      disposeAvatarForgeObject(hairObject, hairMaterials);
      hairObject.clear();
      layers.length = 0;
      meshes = undefined;
      hairMaterials = undefined;
      currentParts = undefined;
    },
  };
}

export type StudioVrmAvatarForgeProps = {
  vrm: VRM;
  state: AvatarForgeState;
  rigRevision: number;
  thumbnailHair?: AvatarForgeHairParams;
  faceController: StudioVrmAvatarForgeFaceController;
  facePreviewKey?: string;
  projectionCheckRef?: { current: (() => boolean) | null };
};

/**
 * 지금 리그의 정규화 머리 본. 비율 리그는 **같은** `vrm` 에서 정규화 본을 새로 만든다. 그래서 리그 리비전을 조회의
 * 입력으로 넘긴다: React Compiler 가 이 컴포넌트를 컴파일하게 되더라도 조회를 `vrm` 하나로만 메모해 떨어진 옛 머리 본을
 * 돌려주지 않게 하려는 것이다(지금은 렌더 중 ref 를 읽어 컴파일 대상이 아니다).
 */
function normalizedHeadForRig(vrm: VRM, rigRevision: number): THREE.Object3D | null {
  void rigRevision;
  return vrm.humanoid?.getNormalizedBoneNode("head") ?? null;
}

/**
 * rigged VRM을 유지한 채 normalized head에 절차형 헤어/페이스 디테일을 포털 부착한다.
 * 기본 얼굴형은 raw+normalized head scale로, 모델이 명시적으로 제공한 상세 shape key는
 * exact semantic binding으로 적용한다. 원본 geometry와 표정 expression 채널은 변경하지 않는다.
 */
export function StudioVrmAvatarForge({
  vrm,
  state,
  rigRevision,
  thumbnailHair,
  faceController,
  projectionCheckRef,
  facePreviewKey,
}: StudioVrmAvatarForgeProps) {
  const safeState = useMemo(() => sanitizeAvatarForgeState(state), [state]);
  const normalizedHead = normalizedHeadForRig(vrm, rigRevision);
  const rawHead = vrm.humanoid?.getRawBoneNode("head") ?? null;
  // 두상은 머리 본이 지배하는 스킨 정점으로 잰다(A-01). 리그가 바뀔 때만 다시 잰다 — 얼굴형 배율은
  // 머리 본 스케일로 들어가 헤어가 자식으로 함께 따라간다.
  const fit = useMemo(
    () => {
      void rigRevision;
      return normalizedHead
        ? measureStudioVrmHeadFit(vrm, normalizedHead, { skip: isStudioVrmCustomPart }).fit
        : null;
    },
    [normalizedHead, rigRevision, vrm]
  );
  useLayoutEffect(() => {
    if (!fit) return;
    return publishStudioVrmHairPreviewHead(fit);
  }, [fit]);

  // 원래 머리를 숨기거나 다시 표시할 때는 현재 생성 헤어의 기하와 재질을 유지한다.
  const committedHairRef = useRef<AvatarForgeHairParams | null>(null);
  const hairTransition = planStudioVrmHairTransition(
    committedHairRef.current,
    safeState.hair,
  );
  const hairGeometryIdentity = hairTransition.identity;
  useLayoutEffect(() => {
    committedHairRef.current = { ...safeState.hair };
  }, [safeState.hair]);
  const stableHair = useStudioVrmStableSnapshot(safeState.hair, hairGeometryIdentity);
  const thumbnailIdentity = useMemo(() => thumbnailHair && buildStudioVrmHairGeometryIdentity(thumbnailHair), [thumbnailHair]);
  // 메시는 그대로여도 원본 모발 가시성이 달라지면 예시 카드의 조건을 다시 평가한다.
  const previewHair = thumbnailHair ?? safeState.hair;
  const cardHair = useStudioVrmStableSnapshot(previewHair, (thumbnailIdentity ?? hairGeometryIdentity) + "/" + previewHair.replaceOriginal);
  const decoration = { face: safeState.face, faceAccents: safeState.faceAccents };
  const faceDecoration = useStudioVrmStableSnapshot(decoration, JSON.stringify(decoration));
  const stableFace = useStudioVrmStableSnapshot(
    safeState.face,
    JSON.stringify(safeState.face),
  );
  const stableSemanticFaceMorphs = useStudioVrmStableSnapshot(
    safeState.semanticFaceMorphs,
    JSON.stringify(safeState.semanticFaceMorphs ?? {}),
  );
  const profileKey = useMemo(() => stableHair.style === "none"
    ? null : JSON.stringify(studioVrmHairMaterialInputs(stableHair)), [stableHair]);
  // 교체한 원래 머리도 최초 장착 때와 같은 가시성으로 읽어 첫 염색 때 명암이 바뀌지 않게 한다.
  const profile = useMemo(() => fit && profileKey !== null
    ? sampleStudioVrmBodyMtoonProfile(vrm, mesh => HAIR_VISIBILITY_LEASES.get(mesh)?.visible ?? studioVrmCostumeBaseVisibility(mesh))
    : null, [fit, profileKey, vrm]);
  const stableProfile = useStudioVrmStableSnapshot(profile, JSON.stringify(profile));
  const hairMaterials = useMemo(() => stableProfile ? createStudioVrmHairPreviewMaterials(vrm, stableProfile) : null,
    [stableProfile, vrm]);
  const hairParts = useMemo(() => buildAvatarForgeHairParts(stableHair, expandAvatarForgeHairPartsForRender), [stableHair]);
  const shapeKey = useMemo(() => studioVrmHairShapeKey(hairParts), [hairParts]);
  const hairSurface = useMemo(() => {
    void shapeKey;
    return fit ? createHairSurface(fit) : null;
  }, [fit, shapeKey]);
  const portal = useRef<THREE.Group>(null);
  const hairObject = hairSurface?.hairObject ?? null;
  const faceObject = useMemo(() => {
    if (!fit || !faceDecoration.faceAccents?.some(accent => accent.enabled && accent.intensity > 0)) return null;
    const group = new THREE.Group();
    addFaceAccents(group, faceDecoration, fit);
    return group;
  }, [faceDecoration, fit]);
  useLayoutEffect(() => {
    publishStudioVrmHairPreviewHair(cardHair);
  }, [cardHair]);
  useLayoutEffect(() => () => hairSurface?.release(), [hairSurface]);
  useLayoutEffect(() => () => hairMaterials?.dispose(), [hairMaterials]);
  useLayoutEffect(() => {
    if (!hairMaterials || !hairSurface) return;
    const bundle = hairMaterials.update(stableHair);
    // 소품을 장착할 때만 전체 모델의 필터가 바뀌면 같은 머리를 재촬영해도 빛 반사가 달라진다.
    const view = portal.current && getRootState(portal.current);
    if (view) applyStudioRuntimeTextureSampling(bundle.ownedTextures, view.gl);
    hairSurface.update(stableHair, hairParts, bundle);
  }, [hairSurface, stableHair, hairParts, hairMaterials]);
  useLayoutEffect(() => fitStudioVrmTiara(vrm.scene, hairSurface?.geometry), [vrm, hairSurface]);
  useLayoutEffect(() => {
    if (faceObject) return () => disposeAvatarForgeObject(faceObject);
  }, [faceObject]);

  useLayoutEffect(() => {
    faceController.replace({
      normalizedHead,
      rawHead,
      rigRevision,
      face: stableFace,
    });
    return () => {
      faceController.release();
    };
  }, [faceController, normalizedHead, rawHead, rigRevision, stableFace]);

  const morphCheckRef = useRef<(() => boolean) | null>(null);
  const facePreview = useMemo(() => {
    void rigRevision;
    return facePreviewKey && !projectionCheckRef ? createStudioVrmFacePreview(vrm) : null;
  }, [vrm, facePreviewKey, rigRevision, projectionCheckRef]);
  useLayoutEffect(() => () => facePreview?.dispose(), [facePreview]);
  useLayoutEffect(() => {
    if (facePreview) return facePreview.update(stableSemanticFaceMorphs);
    return applyStudioVrmSemanticFaceMorphs(vrm, stableSemanticFaceMorphs, projectionCheckRef ? morphCheckRef : undefined);
  }, [stableSemanticFaceMorphs, vrm, projectionCheckRef, facePreview]);

  const hideAuthoredHair = shouldHideAuthoredVrmHair(safeState.hair);
  const hiddenHairRef = useRef<readonly THREE.Mesh[] | null>(null);
  useLayoutEffect(() => {
    if (!hideAuthoredHair) return;
    if (!projectionCheckRef) return acquireHiddenHair(detectReplaceableHairMeshes(vrm));
    const hidden = detectReplaceableHairMeshes(vrm);
    hiddenHairRef.current = hidden;
    const release = acquireHiddenHair(hidden);
    return () => {
      hiddenHairRef.current = null;
      release();
    };
  }, [hideAuthoredHair, rigRevision, vrm, projectionCheckRef]);

  useImperativeHandle(projectionCheckRef, () => () => isStudioVrmLinkedForgeApplied({
    scene: vrm.scene, head: normalizedHead, hair: hairObject, face: faceObject,
    hiddenHair: hiddenHairRef.current, state: safeState, faceController, rigRevision,
    verifyMorphs: morphCheckRef.current,
  }), [vrm, normalizedHead, hairObject, faceObject, safeState, faceController, rigRevision]);

  // 패널만 바뀌었을 때 같은 포털에 새 userData를 주면 R3F가 화면 전체를 다시 그린다.
  const portalData = useMemo(() => ({
    [AVATAR_FORGE_MARKER]: true,
    [AVATAR_FORGE_HEAD_FIT]: fit,
    [AVATAR_FORGE_HAIR_IDENTITY]: hairGeometryIdentity,
  }), [fit, hairGeometryIdentity]);
  // 염색·원본 모발·얼굴은 기존 객체에서 직접 바뀐다. 포털 자식을 유지해도 한 프레임이 필요하다.
  useLayoutEffect(() => {
    const view = portal.current ? getRootState(portal.current) : null;
    if (view) { markStudioVrmShadowMapDirty(view.gl); view.invalidate(); }
  }, [faceController, faceDecoration, facePreview, stableSemanticFaceMorphs, hideAuthoredHair, stableHair, hairMaterials]);
  // 앞에서 마운트한 배우가 effect에서 몸을 돌린 다음에 비교한다. 카메라·렌더러 교체도 새 화면이다.
  const displayed = useRef<{
    gl: THREE.WebGLRenderer; camera: THREE.Camera; rotation: THREE.Quaternion;
  } | null>(null);
  const sceneQuat = vrm.scene.quaternion;
  const sceneQuatX = sceneQuat.x;
  const sceneQuatY = sceneQuat.y;
  const sceneQuatZ = sceneQuat.z;
  const sceneQuatW = sceneQuat.w;
  useEffect(() => {
    const view = portal.current && getRootState(portal.current);
    if (!view) { displayed.current = null; return; }
    const previous = displayed.current;
    const rotation = vrm.scene.quaternion;
    const rotationOrRendererChanged = !previous || previous.gl !== view.gl || !previous.rotation.equals(rotation);
    if (previous && previous.gl === view.gl && previous.camera === view.camera) {
      if (previous.rotation.equals(rotation)) return;
      previous.rotation.copy(rotation);
    } else {
      displayed.current = { gl: view.gl, camera: view.camera, rotation: rotation.clone() };
    }
    if (rotationOrRendererChanged) markStudioVrmShadowMapDirty(view.gl);
    view.invalidate();
  }, [vrm, normalizedHead, hairObject, faceObject, portalData, sceneQuatX, sceneQuatY, sceneQuatZ, sceneQuatW]);

  return useMemo(() => {
    if (!normalizedHead || !hairObject) return null;
    // 정규화 리그를 다시 만들면 포털도 새 머리 본에 마운트한다.
    return (
      <Fragment key={normalizedHead.uuid}>
        {createPortal(
          <group ref={portal} name="ToonStudioAvatarForge" dispose={null} userData={portalData}>
            <primitive object={hairObject} />
            {faceObject && <primitive object={faceObject} />}
          </group>,
          normalizedHead,
        )}
      </Fragment>
    );
  }, [normalizedHead, hairObject, faceObject, portalData]);
}
