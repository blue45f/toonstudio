/**
 * PSD 「3D 펜선」 캡처(G03). 펜선 레이어 하나가 PSD 레이어 하나다: 레이어마다 그 레이어 그룹만 보이게 하고(다른 레이어
 * 그룹은 숨긴다 — 홀드아웃이면 겹친 획을 지운다), 리본 재질은 획 불투명도로 잠시 바꿔 그린 뒤 덮인 픽셀로 자른다
 * (`cropCharacterPsdLayer`). 몸과 외곽선은 지금처럼 홀드아웃이라 화면에서 가려진 획은 PSD 에서도 가려진다. 레이어
 * 이름 · 불투명도 · 표시는 레이어 그룹의 userData 에서 읽으므로 문서를 따로 건네받지 않는다.
 *
 * 레이어 불투명도는 픽셀에 굽지 않고 PSD 레이어 불투명도로, 숨긴 레이어는 숨긴 PSD 레이어로 간다. 레이어로 나눌 수
 * 없으면(레이어 그룹이 없거나 그 밖에 걸린 리본이 있을 때) 오늘처럼 화면 그대로 합친 `line-ink` 패스 한 장을 그린다.
 * 같은 펜선이 레이어와 합친 패스로 두 번 들어가는 일은 없다.
 */
import { characterSurfaceInkLayerGroupInfo } from "../surface-ink/character-surface-ink-three-mesh";

import { cropCharacterPsdLayer } from "./character-psd-eye-highlight";
import { compensateCharacterPenRgb } from "./character-psd-overlay-color";
import { CHARACTER_PSD_MAX_INK_LAYERS, characterPsdInkLayerName, type CharacterPsdInkLayer } from "./character-psd-ink-layers";
import { isEmptyPass } from "./character-sculpt-image-math";
import { characterMaterialsOf, isolateCharacterLines, type CharacterLineSources } from "./character-sculpt-line-scope";
import { CHARACTER_PSD_MAX_INPUT_BYTES, CHARACTER_PSD_MAX_PASSES } from "./character-sculpt-psd-worker-protocol";

import type { CharacterSemanticPass } from "./character-sculpt-contract";
import type { CharacterSemanticSkip } from "./character-sculpt-psd-assembly";
import type * as THREE from "three";

/** 한 번의 렌더: 받은 범위를 렌더 앞에 걸고(타일마다 다시 걸 수 있다) 렌더 뒤에 되돌린다. */
type CharacterInkLayerRender = (scope: () => () => void) => Promise<Uint8ClampedArray>;

/** Actual prefix renders keep each visible pen layer calibrated against its own backdrop. */
export interface CharacterInkCalibration {
  readonly before: Uint8ClampedArray;
  readonly after: Uint8ClampedArray;
  readonly renderPrefix: CharacterInkLayerRender;
}

export interface CharacterInkLayerCapture {
  /** 레이어로 나누지 못했을 때만 화면 그대로 합친 `line-ink` 패스 한 장. */
  readonly passes: readonly CharacterSemanticPass[];
  /** `line-ink` 에 대한 안내 하나까지(건너뛴 이유, 또는 넣지 않은 레이어 · 합친 이유). */
  readonly skipped: readonly CharacterSemanticSkip[];
  /** 펜선 레이어마다 잘린 레이어 하나, 펜선 패널처럼 위가 먼저. */
  readonly layers: readonly CharacterPsdInkLayer[];
}

const NO_INK = "모델 위에 그린 3D 펜선이 없어 펜선 레이어를 만들지 않았어요.";
const NOT_VISIBLE = "그린 3D 펜선이 지금 시점에서는 보이지 않아요.";
const OVER_BUDGET = "펜선 레이어를 하나씩 나눠 담으면 PSD 메모리 한도를 넘어";
const TOO_MANY = `펜선 레이어가 ${CHARACTER_PSD_MAX_INK_LAYERS}개를 넘어`;
/** Guard against a cyclic or pathologically deep graph while walking up from a ribbon to its layer group. */
const LAYER_ANCESTRY_DEPTH = 32;

interface InkLayerTarget {
  readonly group: THREE.Object3D;
  readonly name: string;
  readonly opacity: number;
  readonly hidden: boolean;
  readonly ribbons: THREE.Mesh[];
}

function unitOpacity(value: number): number {
  return Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 1;
}

function layerOf(ribbon: THREE.Mesh, byGroup: ReadonlyMap<THREE.Object3D, InkLayerTarget>): InkLayerTarget | undefined {
  let node = ribbon.parent;
  for (let depth = 0; node && depth < LAYER_ANCESTRY_DEPTH; depth += 1, node = node.parent) {
    const target = byGroup.get(node);
    if (target) return target;
  }
  return undefined;
}

/**
 * The layer groups under the pen roots, in document order (bottom first), each with the ribbons it draws. Null when there
 * is no layer group or when a ribbon hangs outside every layer group: then the strokes cannot be split by layer.
 */
function inkLayerTargets(meshes: readonly THREE.Mesh[], lines: CharacterLineSources): InkLayerTarget[] | null {
  const targets: InkLayerTarget[] = [];
  const consider = (object: THREE.Object3D) => {
    const info = characterSurfaceInkLayerGroupInfo(object);
    if (!info) return;
    // What the pen panel and the viewport show: a layer is hidden when its document flag or its live group says so.
    targets.push({ group: object, name: characterPsdInkLayerName(info.name), opacity: unitOpacity(info.opacity),
      hidden: !info.visible || !object.visible, ribbons: [] });
  };
  for (const root of lines.inkRoots) {
    if (characterSurfaceInkLayerGroupInfo(root)) consider(root);
    else root.children.forEach(consider);
  }
  if (targets.length === 0) return null;
  const byGroup = new Map<THREE.Object3D, InkLayerTarget>(targets.map((target) => [target.group, target]));
  for (const mesh of new Set(meshes)) {
    if (mesh.userData.toonstudioSurfaceInk !== true) continue;
    const owner = layerOf(mesh, byGroup);
    if (!owner) return null;
    owner.ribbons.push(mesh);
  }
  return targets;
}

/**
 * Draw one layer alone. Among the layer groups only its group is visible (the others are hidden, not held out, so a stroke
 * above it never erases its pixels), its ribbons draw at their stroke opacity (the layer's opacity goes on the PSD layer),
 * and the body and the outlines hold out as in the ink pass. A synchronous scope: it restores the exact flags and
 * opacities it found, and restoring twice is harmless.
 */
function soloInkLayer(
  meshes: readonly THREE.Mesh[],
  lines: CharacterLineSources,
  targets: readonly InkLayerTarget[],
  target: InkLayerTarget,
): () => void {
  const undo: (() => void)[] = [];
  const restore = () => {
    for (const step of undo.splice(0).reverse()) step();
  };
  try {
    for (const { group } of targets) {
      const visible = group.visible;
      undo.push(() => { group.visible = visible; });
      group.visible = group === target.group;
    }
    const seen = new Set<THREE.Material>();
    for (const ribbon of target.ribbons) {
      for (const material of characterMaterialsOf(ribbon)) {
        const stroke: unknown = material.userData.toonstudioSurfaceInkStrokeOpacity;
        if (seen.has(material) || typeof stroke !== "number" || !Number.isFinite(stroke)) continue;
        seen.add(material);
        const opacity = material.opacity;
        undo.push(() => { material.opacity = opacity; });
        // Only the uniform changes: ribbons always draw in the transparent pass, so `transparent` stays as it is.
        material.opacity = unitOpacity(stroke);
      }
    }
    undo.push(isolateCharacterLines(meshes, lines, "ink"));
    return restore;
  } catch (error) {
    restore();
    throw error;
  }
}

/** Render a document prefix with original layer/stroke opacity, not the isolated-layer scope. */
function hideLaterInkLayers(targets: readonly InkLayerTarget[], target: InkLayerTarget): () => void {
  const later = targets.slice(targets.indexOf(target) + 1).map(({ group }) => ({ group, visible: group.visible }));
  for (const { group } of later) group.visible = false;
  return () => { for (const entry of later) entry.group.visible = entry.visible; };
}

function inkSkip(reason: string): CharacterInkLayerCapture {
  return { passes: [], skipped: [{ pass: "line-ink", reason }], layers: [] };
}

/**
 * Capture the 3D pen strokes for the PSD: one cropped layer per pen layer that draws strokes, or one `line-ink` pass as
 * the viewport shows them when they cannot be split by layer. `render` draws one frame with the given scope (the caller
 * yields, checks for staleness and reports progress around it). The layers must fit the share of the PSD input budget the
 * single `line-ink` pass would have used, less `reservedBytes` that other cropped layers of the same PSD already hold (the
 * eye highlight); past it, the capture falls back to that pass and says so.
 */
export async function captureCharacterInkLayers(
  meshes: readonly THREE.Mesh[],
  lines: CharacterLineSources,
  dimensions: { readonly width: number; readonly height: number },
  render: CharacterInkLayerRender,
  reservedBytes = 0, calibration?: CharacterInkCalibration,
): Promise<CharacterInkLayerCapture> {
  if (lines.inkRoots.length === 0) return inkSkip(NO_INK);
  const { width, height } = dimensions;
  const targets = inkLayerTargets(meshes, lines);
  const drawn = targets?.filter((target) => target.ribbons.length > 0) ?? [];
  const hiddenNote = drawn.some((target) => target.hidden) ? " 숨긴 펜선 레이어는 들어가지 않았어요." : "";
  const merged = async (lead?: string): Promise<CharacterInkLayerCapture> => {
    const captured = await render(() => isolateCharacterLines(meshes, lines, "ink"));
    const rgba = calibration ? compensateCharacterPenRgb({ left: 0, top: 0, width, height, rgba: captured },
      calibration.before, calibration.after, width, height, 1).rgba : captured;
    if (isEmptyPass(rgba)) return inkSkip(lead ? `${lead}, 화면에 보이는 대로 합치려 했지만 지금 시점에서 보이는 펜선이 없어요.` : NOT_VISIBLE);
    return { passes: [{ id: "line-ink", width, height, rgba }],
      skipped: lead ? [{ pass: "line-ink", reason: `${lead}, 화면에 보이는 대로 한 장으로 합쳤어요.${hiddenNote}` }] : [], layers: [] };
  };
  if (!targets) return merged();
  if (drawn.length > CHARACTER_PSD_MAX_INK_LAYERS) return merged(TOO_MANY);
  // The layers take the place of the single `line-ink` pass, so they get its share of the input budget, less what the other
  // cropped layers already hold: with every other pass at full frame the input still fits, and it is never more than the
  // worst case of the single pass.
  const reserve = Number.isFinite(reservedBytes) && reservedBytes > 0 ? reservedBytes : 0;
  const allowance = CHARACTER_PSD_MAX_INPUT_BYTES - (CHARACTER_PSD_MAX_PASSES - 1) * width * height * 4 - reserve;
  const captured: CharacterPsdInkLayer[] = [];
  let bytes = 0;
  let blank = 0;
  let preceding = calibration?.before;
  const visible = drawn.filter(target => !target.hidden && target.opacity > 0);
  for (const target of drawn) {
    const crop = cropCharacterPsdLayer(await render(() => soloInkLayer(meshes, lines, targets, target)), width, height);
    // Every stroke of the layer is covered or off screen from this view.
    if (!crop) { blank += 1; continue; }
    bytes += crop.rgba.byteLength;
    if (bytes > allowance) return merged(OVER_BUDGET);
    let layer = { ...crop, name: target.name, opacity: target.opacity, hidden: target.hidden };
    if (calibration && preceding && !target.hidden && target.opacity > 0) {
      const after = visible.at(-1) === target ? calibration.after
        : await calibration.renderPrefix(() => hideLaterInkLayers(targets, target));
      layer = compensateCharacterPenRgb(layer, preceding, after, width, height, target.opacity);
      preceding = after;
    }
    captured.push(layer);
  }
  if (captured.length === 0) return inkSkip(NOT_VISIBLE);
  return {
    passes: [],
    skipped: blank > 0 ? [{ pass: "line-ink", reason: `지금 시점에서 보이는 획이 없는 펜선 레이어 ${blank}개는 PSD에 넣지 않았어요.` }] : [],
    layers: captured.reverse(),
  };
}
