/**
 * 눈 하이라이트(G10) 런타임 — 눈 표면 위에 그리는 자체 오버레이.
 *
 * 오버레이는 눈 흰자 · 홍채 그리기마다 하나씩 붙는 메시다. 원본 메시의 자식(같은 변환)이고, 원본의 지오메트리 ·
 * 스켈레톤 · 모프 영향도를 그대로 따른다(지오메트리는 접근자로 원본을 읽어 적응형 얼굴 조형이 바꿔 끼워도 같이
 * 바뀐다). 그래서 오버레이는 눈 흰자 · 홍채가 실제로 그려지는 픽셀에만 생긴다 — 눈 메시 자신이 스텐실 노릇을 하는
 * 기하 스텐실이다. 뷰포트 · 캡처 렌더 타깃 어디에도 스텐실 버퍼가 없어도(three r187 기본 `stencil: false`, 캡처
 * `stencilBuffer: false`) 똑같이 잘린다. 깊이는 원본과 같은 면에 폴리곤 오프셋만큼 앞이라, 눈꺼풀 · 앞머리처럼 앞에
 * 있는 것이 깊이로 가린다. 알파 컷 홍채(VRoid MASK)는 원본 알파 맵에서 같은 기준으로 잘라 투명한 덮개 부분에는
 * 그리지 않는다.
 *
 * 하이라이트 자리는 그리기 직전(`onBeforeRender`)에 그 렌더의 카메라 · 주광으로 다시 계산한다. 그래서 뷰포트 ·
 * PNG · PSD · 컷 갱신 · 썸네일처럼 카메라가 다른 렌더마다 맞는 자리에 그린다. 위치 계산은
 * `character-eye-highlight-placement.ts`, 눈 측정은 `character-eye-highlight-surfaces.ts` 에 있다.
 *
 * 그리기 순서: 불투명 · 알파 컷 눈 표면의 오버레이는 투명 목록에서 모델의 다른 투명 그리기보다 먼저(홍채 → 흰자 순)
 * 그려 앞에 있는 속눈썹 · 아이라인 같은 반투명 재질이 그 위에 섞이도록 한다. BLEND 반투명 눈 표면의 오버레이는
 * 원본 그리기와 같은 `renderOrder` 에 두고 깊이를 쓰지 않아(`depthWrite: false`), 원본 반투명 눈 표면이 깊이로
 * 가려지지 않는다. 오버레이 재질은 모델 재질과 같이 톤 매핑을 받아(뷰포트 · 캡처가 같은 값을 낸다) 흰색 1.0 이
 * 모델의 가장 밝은 흰색과 같다.
 */
import * as THREE from "three";

import {
  type CharacterEyeHighlightLookV3,
  type CharacterEyeHighlightShape,
  type CharacterEyeSide,
} from "../../contracts/character-document/character-eye-highlight";
import {
  characterEyeHighlightShapeSpec,
  CHARACTER_EYE_HIGHLIGHT_MASK_SIZE,
  rasterizeCharacterEyeHighlightShape,
} from "../sculpt-workspace/character-eye-highlight-shapes";

import { placeCharacterEyeHighlight, type CharacterEyeHighlightView } from "./character-eye-highlight-placement";
import {
  analyzeCharacterEyeHighlightRig,
  CHARACTER_EYE_HIGHLIGHT_MARKER,
  isCharacterEyeHighlightOverlay,
  measureCharacterEyeFrame,
  type CharacterEyeHighlightRig,
  type CharacterEyeHighlightRigSource,
  type CharacterEyeSurfaceDraw,
} from "./character-eye-highlight-surfaces";

const OVERLAY_NAME = "catchlight-overlay";
/** 오버레이가 덮는 눈 표면(홍채 · 흰자). 이름에 넣으면 홍채 틴트 같은 이름 규칙이 오버레이를 눈 재질로 읽으므로 userData 에 둔다. */
export const CHARACTER_EYE_HIGHLIGHT_ROLE_KEY = "toonstudioEyeHighlightRole";
/** 주광을 다시 찾는 간격(렌더 수). */
const LIGHT_RESCAN_RENDERS = 60;
const SIDES: readonly CharacterEyeSide[] = ["left", "right"];

const VERTEX_SHADER = /* glsl */ `
#include <common>
#include <morphtarget_pars_vertex>
#include <skinning_pars_vertex>
#include <logdepthbuf_pars_vertex>
varying vec3 vEyeWorld;
#ifdef USE_EYE_ALPHA_MAP
uniform mat3 uEyeAlphaUvTransform;
varying vec2 vEyeUv;
#endif
void main() {
#ifdef USE_EYE_ALPHA_MAP
  vEyeUv = (uEyeAlphaUvTransform * vec3(uv, 1.0)).xy;
#endif
#include <skinbase_vertex>
#include <begin_vertex>
#include <morphtarget_vertex>
#include <skinning_vertex>
#include <project_vertex>
#include <logdepthbuf_vertex>
  vEyeWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;
}
`;

const FRAGMENT_SHADER = /* glsl */ `
uniform vec3 uEyeAnchor[2];
uniform vec3 uEyeAxisX[2];
uniform vec3 uEyeAxisY[2];
uniform float uEyeAlpha[2];
uniform sampler2D uEyeShapeLeft;
uniform sampler2D uEyeShapeRight;
uniform vec3 uEyeColor;
varying vec3 vEyeWorld;
#ifdef USE_EYE_ALPHA_MAP
uniform sampler2D uEyeAlphaMap;
uniform float uEyeAlphaTest;
varying vec2 vEyeUv;
#endif
#include <logdepthbuf_pars_fragment>
float eyeSpot(vec3 anchor, vec3 axisX, vec3 axisY, float alpha, sampler2D shape) {
  vec3 offset = vEyeWorld - anchor;
  vec2 box = vec2(dot(offset, axisX), dot(offset, axisY));
  if (alpha <= 0.0 || abs(box.x) > 1.0 || abs(box.y) > 1.0) return 0.0;
  return texture2D(shape, box * 0.5 + 0.5).r * alpha;
}
void main() {
#include <logdepthbuf_fragment>
#ifdef USE_EYE_ALPHA_MAP
  if (texture2D(uEyeAlphaMap, vEyeUv).a < uEyeAlphaTest) discard;
#endif
  float alpha = max(
    eyeSpot(uEyeAnchor[0], uEyeAxisX[0], uEyeAxisY[0], uEyeAlpha[0], uEyeShapeLeft),
    eyeSpot(uEyeAnchor[1], uEyeAxisX[1], uEyeAxisY[1], uEyeAlpha[1], uEyeShapeRight));
  if (alpha < 0.004) discard;
  gl_FragColor = vec4(uEyeColor, alpha);
#include <tonemapping_fragment>
#include <colorspace_fragment>
}
`;

type SharedUniforms = {
  readonly uEyeAnchor: { value: THREE.Vector3[] };
  readonly uEyeAxisX: { value: THREE.Vector3[] };
  readonly uEyeAxisY: { value: THREE.Vector3[] };
  readonly uEyeAlpha: { value: number[] };
  readonly uEyeShapeLeft: { value: THREE.Texture | null };
  readonly uEyeShapeRight: { value: THREE.Texture | null };
  readonly uEyeColor: { value: THREE.Color };
};

type MapMaterial = THREE.Material & { readonly map?: THREE.Texture | null };

function createSharedUniforms(): SharedUniforms {
  return {
    uEyeAnchor: { value: [new THREE.Vector3(), new THREE.Vector3()] },
    uEyeAxisX: { value: [new THREE.Vector3(), new THREE.Vector3()] },
    uEyeAxisY: { value: [new THREE.Vector3(), new THREE.Vector3()] },
    uEyeAlpha: { value: [0, 0] },
    uEyeShapeLeft: { value: null },
    uEyeShapeRight: { value: null },
    uEyeColor: { value: new THREE.Color(1, 1, 1) },
  };
}

function sourceAlphaMap(draw: CharacterEyeSurfaceDraw): { map: THREE.Texture; test: number } | null {
  const materials = Array.isArray(draw.mesh.material) ? draw.mesh.material : [draw.mesh.material];
  const material = (draw.slots ? materials[draw.slots[0] ?? 0] : materials[0]) as MapMaterial | undefined;
  const map = material?.map ?? null;
  if (!material || !map) return null;
  if (material.alphaTest > 0) return { map, test: material.alphaTest };
  return material.transparent ? { map, test: 0.5 } : null;
}

function createOverlayMaterial(shared: SharedUniforms, draw: CharacterEyeSurfaceDraw): THREE.ShaderMaterial {
  const alpha = sourceAlphaMap(draw);
  if (alpha?.map.matrixAutoUpdate) alpha.map.updateMatrix();
  const material = new THREE.ShaderMaterial({
    name: OVERLAY_NAME,
    vertexShader: VERTEX_SHADER,
    fragmentShader: FRAGMENT_SHADER,
    uniforms: {
      ...shared,
      ...(alpha ? {
        uEyeAlphaMap: { value: alpha.map },
        uEyeAlphaTest: { value: alpha.test },
        uEyeAlphaUvTransform: { value: alpha.map.matrix.clone() },
      } : {}),
    },
    defines: alpha ? { USE_EYE_ALPHA_MAP: "" } : {},
    transparent: true,
    depthTest: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -4,
    toneMapped: true,
  });
  material.userData[CHARACTER_EYE_HIGHLIGHT_MARKER] = true;
  return material;
}

/** 원본의 지오메트리 · 모프 배열을 접근자로 따른다(적응형 조형이 지오메트리를 바꿔 끼워도 같은 면을 그린다). */
function followSource(overlay: THREE.Mesh, source: THREE.Mesh): void {
  const follow = (key: "geometry" | "morphTargetInfluences" | "morphTargetDictionary") =>
    Object.defineProperty(overlay, key, { configurable: true, enumerable: true, get: () => source[key], set: () => {} });
  follow("geometry");
  follow("morphTargetInfluences");
  follow("morphTargetDictionary");
}

function createOverlay(draw: CharacterEyeSurfaceDraw, material: THREE.ShaderMaterial, hidden: THREE.Material, renderOrder: number, index: number): THREE.Mesh {
  const source = draw.mesh;
  const skinned = source as THREE.SkinnedMesh;
  const drawn: THREE.Material | THREE.Material[] = Array.isArray(source.material)
    ? source.material.map((_, slot) => draw.slots?.includes(slot) ? material : hidden)
    : material;
  const overlay = skinned.isSkinnedMesh ? new THREE.SkinnedMesh(source.geometry, drawn) : new THREE.Mesh(source.geometry, drawn);
  if (skinned.isSkinnedMesh && overlay instanceof THREE.SkinnedMesh) {
    overlay.bindMode = skinned.bindMode;
    overlay.bind(skinned.skeleton, skinned.bindMatrix);
  }
  followSource(overlay, source);
  overlay.name = `${OVERLAY_NAME}:${index}`;
  overlay.userData[CHARACTER_EYE_HIGHLIGHT_MARKER] = true;
  overlay.userData[CHARACTER_EYE_HIGHLIGHT_ROLE_KEY] = draw.role;
  overlay.frustumCulled = false;
  overlay.castShadow = false;
  overlay.receiveShadow = false;
  overlay.renderOrder = renderOrder;
  // 레이캐스트(3D 펜선 · 표면 페인트 · 의상 부위 고르기)는 원본 면을 맞혀야 한다.
  overlay.raycast = () => undefined;
  source.add(overlay);
  return overlay;
}

function drawIsTransparent(draw: CharacterEyeSurfaceDraw): boolean {
  const materials = Array.isArray(draw.mesh.material) ? draw.mesh.material : [draw.mesh.material];
  if (draw.slots !== null) {
    return draw.slots.some((slot) => Boolean(materials[slot]?.transparent));
  }
  return Boolean(materials[0]?.transparent);
}

function minimumRenderOrder(root: THREE.Object3D): number {
  let minimum = Number.POSITIVE_INFINITY;
  root.traverse((object) => {
    if ((object as THREE.Mesh).isMesh && !isCharacterEyeHighlightOverlay(object)) minimum = Math.min(minimum, object.renderOrder);
  });
  return Number.isFinite(minimum) ? minimum : 0;
}

function createShapeTexture(shape: CharacterEyeHighlightShape): THREE.DataTexture {
  const size = CHARACTER_EYE_HIGHLIGHT_MASK_SIZE;
  const texture = new THREE.DataTexture(rasterizeCharacterEyeHighlightShape(characterEyeHighlightShapeSpec(shape), size), size, size,
    THREE.RedFormat, THREE.UnsignedByteType);
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.generateMipmaps = true;
  texture.colorSpace = THREE.NoColorSpace;
  texture.needsUpdate = true;
  return texture;
}

/** 장면의 주광: 그림자를 드리우는 방향광, 없으면 가장 밝은 방향광. 반환값은 빛으로 가는 방향(단위). */
function keyLightDirection(light: THREE.DirectionalLight, target: THREE.Vector3): THREE.Vector3 | null {
  const from = light.getWorldPosition(new THREE.Vector3());
  const to = light.target.getWorldPosition(new THREE.Vector3());
  target.copy(from).sub(to);
  return target.lengthSq() < 1e-12 ? null : target.normalize();
}

function findKeyLight(scene: THREE.Object3D): THREE.DirectionalLight | null {
  let best: THREE.DirectionalLight | null = null;
  scene.traverseVisible((object) => {
    const light = object as THREE.DirectionalLight;
    if (!light.isDirectionalLight) return;
    if (!best || (light.castShadow && !best.castShadow) || (light.castShadow === best.castShadow && light.intensity > best.intensity)) best = light;
  });
  return best;
}

function isInScene(object: THREE.Object3D, scene: THREE.Object3D): boolean {
  for (let node: THREE.Object3D | null = object; node; node = node.parent) if (node === scene) return true;
  return false;
}

export interface CharacterEyeHighlightRuntimeStatus {
  readonly supported: boolean;
  readonly reason: string | null;
  /** 모델에 따로 있는 하이라이트 재질 수(숨기기 대상). */
  readonly modelHighlightCount: number;
  /** 지금 그리는 오버레이 수. */
  readonly overlayCount: number;
}

/** 오버레이를 만들고 설정을 따라 갱신한다. 장면 변경은 모두 `dispose` 로 되돌린다. */
export class CharacterEyeHighlightRuntime {
  private rig: CharacterEyeHighlightRig;
  private readonly shared = createSharedUniforms();
  private readonly hidden = new THREE.MeshBasicMaterial({ name: `${OVERLAY_NAME}-unused-slot`, visible: false });
  private overlays: { readonly mesh: THREE.Mesh; readonly material: THREE.ShaderMaterial }[] = [];
  private readonly textures = new Map<CharacterEyeHighlightShape, THREE.DataTexture>();
  private readonly hiddenModelHighlights = new Map<THREE.Material, boolean>();
  private look: CharacterEyeHighlightLookV3 | undefined;
  private stamp: { frame: number; camera: THREE.Camera | null } = { frame: -1, camera: null };
  private light: { scene: THREE.Object3D | null; light: THREE.DirectionalLight | null; age: number } = { scene: null, light: null, age: 0 };
  private disposed = false;

  constructor(
    private readonly source: CharacterEyeHighlightRigSource,
    private readonly onRebuild?: () => void,
    private readonly registerOverlay?: (mesh: THREE.Mesh, material: THREE.ShaderMaterial) => void,
  ) {
    source.scene.updateWorldMatrix(true, true);
    this.rig = analyzeCharacterEyeHighlightRig(source);
  }

  get status(): CharacterEyeHighlightRuntimeStatus {
    return { supported: this.rig.sides !== null, reason: this.rig.reason, modelHighlightCount: this.rig.modelHighlights.length,
      overlayCount: this.overlays.length };
  }

  /** 설정을 적용한다. 값이 없거나 꺼져 있으면 오버레이를 떼고 모델 하이라이트를 되돌린다. */
  update(look: CharacterEyeHighlightLookV3 | undefined): void {
    if (this.disposed) return;
    this.look = look;
    const active = Boolean(look?.enabled) && this.rig.sides !== null;
    if (!active) this.removeOverlays();
    else if (this.overlays.length === 0) this.buildOverlays();
    this.setModelHighlightsHidden(Boolean(look?.enabled && look.hideModelHighlight));
    if (active && look) {
      this.shared.uEyeShapeLeft.value = this.texture(look.left.shape);
      this.shared.uEyeShapeRight.value = this.texture(look.right.shape);
    }
    this.stamp = { frame: -1, camera: null };
  }

  dispose(): void {
    if (this.disposed) return;
    this.removeOverlays();
    this.setModelHighlightsHidden(false);
    for (const texture of this.textures.values()) texture.dispose();
    this.textures.clear();
    this.hidden.dispose();
    this.disposed = true;
  }

  /** 이 렌더의 카메라 · 주광으로 두 눈의 하이라이트 자리를 계산한다(같은 렌더 안에서는 한 번). */
  prepare(renderer: Pick<THREE.WebGLRenderer, "info">, scene: THREE.Object3D, camera: THREE.Camera): void {
    const look = this.look;
    const sides = this.rig.sides;
    if (!look || !sides) return;
    const frame = renderer.info.render.frame;
    if (this.stamp.frame === frame && this.stamp.camera === camera) return;
    this.stamp = { frame, camera };
    if (SIDES.some((side) => sides[side].mesh.geometry !== sides[side].geometry)) {
      this.scheduleRebuild();
      return;
    }
    const view = this.viewFor(scene, camera);
    SIDES.forEach((side, index) => {
      const spot = look[side];
      const extent = characterEyeHighlightShapeSpec(spot.shape).extent;
      const placement = placeCharacterEyeHighlight(look.mode, spot, extent, measureCharacterEyeFrame(sides[side]), view);
      this.shared.uEyeAnchor.value[index]!.copy(placement.anchor);
      this.shared.uEyeAxisX.value[index]!.copy(placement.axisX).divideScalar(placement.halfSize);
      this.shared.uEyeAxisY.value[index]!.copy(placement.axisY).divideScalar(placement.halfSize);
      this.shared.uEyeAlpha.value[index] = spot.opacity * placement.fade;
    });
  }

  private viewFor(scene: THREE.Object3D, camera: THREE.Camera): CharacterEyeHighlightView {
    const world = camera.matrixWorld;
    const cameraPosition = new THREE.Vector3().setFromMatrixPosition(world);
    const cameraRight = new THREE.Vector3().setFromMatrixColumn(world, 0).normalize();
    const cameraUp = new THREE.Vector3().setFromMatrixColumn(world, 1).normalize();
    const cameraBack = new THREE.Vector3().setFromMatrixColumn(world, 2).normalize();
    if (this.light.scene !== scene || !this.light.light || this.light.age++ > LIGHT_RESCAN_RENDERS || !isInScene(this.light.light, scene)) {
      this.light = { scene, light: findKeyLight(scene), age: 0 };
    }
    const lightDirection = this.light.light ? keyLightDirection(this.light.light, new THREE.Vector3()) : null;
    return { cameraPosition, cameraRight, cameraUp, cameraBack, lightDirection };
  }

  private texture(shape: CharacterEyeHighlightShape): THREE.DataTexture {
    const existing = this.textures.get(shape);
    if (existing) return existing;
    const created = createShapeTexture(shape);
    this.textures.set(shape, created);
    return created;
  }

  private buildOverlays(): void {
    const base = minimumRenderOrder(this.source.scene);
    const ordered = [...this.rig.draws].sort((a, b) => (a.role === b.role ? 0 : a.role === "iris" ? -1 : 1));
    ordered.forEach((draw, index) => {
      const material = createOverlayMaterial(this.shared, draw);
      const renderOrder = drawIsTransparent(draw)
        ? draw.mesh.renderOrder
        : base - ordered.length - 1 + index;
      const mesh = createOverlay(draw, material, this.hidden, renderOrder, index);
      mesh.onBeforeRender = (renderer, scene, camera) => this.prepare(renderer, scene, camera);
      this.overlays.push({ mesh, material });
      this.registerOverlay?.(mesh, material);
    });
  }

  private removeOverlays(): void {
    for (const { mesh, material } of this.overlays) {
      mesh.removeFromParent();
      material.dispose();
    }
    this.overlays = [];
  }

  private scheduleRebuild(): void {
    queueMicrotask(() => {
      if (this.disposed) return;
      const look = this.look;
      this.removeOverlays();
      this.setModelHighlightsHidden(false);
      this.source.scene.updateWorldMatrix(true, true);
      this.rig = analyzeCharacterEyeHighlightRig(this.source);
      this.update(look);
      this.onRebuild?.();
    });
  }

  private setModelHighlightsHidden(hidden: boolean): void {
    if (hidden) {
      for (const material of this.rig.modelHighlights) {
        if (this.hiddenModelHighlights.has(material)) continue;
        this.hiddenModelHighlights.set(material, material.visible);
        material.visible = false;
      }
      return;
    }
    for (const [material, visible] of this.hiddenModelHighlights) material.visible = visible;
    this.hiddenModelHighlights.clear();
  }
}

/** 장면 아래의 하이라이트 오버레이(PSD 캡처가 패스마다 숨기거나 따로 그린다). */
export function collectCharacterEyeHighlightOverlays(root: THREE.Object3D): THREE.Object3D[] {
  const found: THREE.Object3D[] = [];
  root.traverse((object) => { if (isCharacterEyeHighlightOverlay(object)) found.push(object); });
  return found;
}

/** 오버레이를 숨기는 되돌릴 수 있는 범위. 찾은 그대로의 표시 상태로 되돌린다. */
export function hideCharacterEyeHighlightOverlays(overlays: readonly THREE.Object3D[]): () => void {
  const saved = overlays.map((overlay) => ({ overlay, visible: overlay.visible }));
  for (const entry of saved) entry.overlay.visible = false;
  return () => { for (const entry of saved) entry.overlay.visible = entry.visible; };
}
