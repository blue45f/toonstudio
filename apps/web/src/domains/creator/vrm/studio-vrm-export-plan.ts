/**
 * `planStudioVrmExport(snapshot)` — pure, headless VRM 1.0 authoring.
 *
 * Takes a plain-data scene snapshot (node tree, meshes, materials, humanoid map, spring config) and
 * produces the glTF JSON root plus a packed BIN payload. No Three.js, no canvas, no GPU: the whole
 * pipeline is unit-testable in the `node` Vitest environment this repo already uses.
 *
 * Everything emitted here is shaped to survive the app's own import gates unchanged:
 * - `studio-bg3d-glb-validation.ts` (`validateStudioBg3dGlb`) — buffer/accessor/mesh/skin topology,
 *   `extensionsUsed ⊇ extensionsRequired`, no `uri` anywhere, one BIN chunk with ≤3 padding bytes.
 * - `vrm-library.ts` (`validateVrmGlbBytes`) — GLB envelope plus exactly one of `VRM`/`VRMC_vrm`.
 */

import { studioVrmExportError } from "./studio-vrm-export-error";
import {
  canonicalStudioVrmExportJsonText,
  planStudioVrmExportGlbLayout,
  writeStudioVrmExportGlb,
} from "./studio-vrm-export-glb-container";
import {
  buildStudioVrmcMToonExtension,
  buildStudioVrmcSpringBoneExtension,
  buildStudioVrmcVrmExtension,
  STUDIO_VRM_EXPORT_MTOON_EXTENSION,
  STUDIO_VRM_EXPORT_SPRING_BONE_EXTENSION,
  STUDIO_VRM_EXPORT_VRM_EXTENSION,
  type StudioVrmExtensionContext,
} from "./studio-vrm-export-vrm-extension";
import {
  STUDIO_VRM_EXPORT_GENERATOR,
  STUDIO_VRM_EXPORT_MAX_NODES,
  STUDIO_VRM_EXPORT_MAX_MESH_PRIMITIVES,
  type StudioVrmExportMesh,
  type StudioVrmExportSkin,
  type StudioVrmExportImage,
  type StudioVrmExportMaterial,
  type StudioVrmExportSceneSnapshot,
  type StudioVrmExportPlan,
  isRecord,
  assertRecord,
  isFiniteNumber,
  isIndex,
  optionalName,
  readNumbers,
  GltfBufferPacker,
  pushFloatAccessor,
  type PlannedMesh,
  planPrimitive,
} from "./studio-vrm-export-buffer-packer";

export {
  STUDIO_VRM_EXPORT_GENERATOR,
  STUDIO_VRM_EXPORT_MAX_NODES,
  STUDIO_VRM_EXPORT_MAX_MESH_PRIMITIVES,
  STUDIO_VRM_EXPORT_MAX_VERTICES_PER_PRIMITIVE,
  STUDIO_VRM_EXPORT_MAX_MORPH_TARGETS_PER_MESH,
} from "./studio-vrm-export-buffer-packer";
export type {
  StudioVrmExportImageMimeType,
  StudioVrmExportAlphaMode,
  StudioVrmExportNode,
  StudioVrmExportMorphTarget,
  StudioVrmExportPrimitive,
  StudioVrmExportMesh,
  StudioVrmExportSkin,
  StudioVrmExportImage,
  StudioVrmExportSampler,
  StudioVrmExportTexture,
  StudioVrmExportMaterial,
  StudioVrmExportSceneSnapshot,
  StudioVrmExportStats,
  StudioVrmExportPlan,
} from "./studio-vrm-export-buffer-packer";

function planMesh(
  packer: GltfBufferPacker,
  mesh: StudioVrmExportMesh,
  materialCount: number,
  skinJointCount: number,
): PlannedMesh {
  assertRecord(mesh, "mesh-invalid");
  if (!Array.isArray(mesh.primitives) || mesh.primitives.length === 0) {
    throw studioVrmExportError("mesh-invalid");
  }
  if (mesh.primitives.length > STUDIO_VRM_EXPORT_MAX_MESH_PRIMITIVES) {
    throw studioVrmExportError("mesh-invalid");
  }
  const primitives: Record<string, unknown>[] = [];
  let morphTargetCount: number | null = null;
  for (const primitive of mesh.primitives) {
    const planned = planPrimitive(packer, primitive, materialCount, skinJointCount);
    // glTF requires every primitive of one mesh to expose the same morph-target count; the studio's
    // own GLB validator enforces it too, so reject here rather than shipping an unloadable file.
    if (morphTargetCount === null) morphTargetCount = planned.targetCount;
    else if (morphTargetCount !== planned.targetCount) throw studioVrmExportError("mesh-invalid");
    primitives.push(planned.def);
  }
  const targetCount = morphTargetCount ?? 0;
  const def: Record<string, unknown> = { primitives };
  const name = optionalName(mesh.name, "invalid-snapshot");
  if (name !== undefined) def.name = name;
  if (targetCount > 0) def.weights = new Array<number>(targetCount).fill(0);
  const targetNames = collectTargetNames(mesh, targetCount);
  if (targetNames) def.extras = { targetNames };
  return { def, morphTargetCount: targetCount, primitiveCount: primitives.length };
}

function collectTargetNames(mesh: StudioVrmExportMesh, targetCount: number): string[] | null {
  if (targetCount === 0) return null;
  const first = mesh.primitives[0];
  const targets = first?.targets;
  if (!targets || targets.length !== targetCount) return null;
  const names = targets.map((target, index) => optionalName(target.name, "invalid-snapshot") ?? `target_${index}`);
  return names.some((name, index) => name !== `target_${index}`) ? names : null;
}

interface ValidatedNodes {
  readonly defs: Record<string, unknown>[];
  readonly roots: number[];
}

function validateNodeTree(
  snapshot: StudioVrmExportSceneSnapshot,
  meshCount: number,
  skinCount: number,
  skinHasMesh: (nodeIndex: number) => boolean,
): ValidatedNodes {
  const nodes = snapshot.nodes;
  if (!Array.isArray(nodes) || nodes.length === 0) throw studioVrmExportError("node-tree-invalid");
  if (nodes.length > STUDIO_VRM_EXPORT_MAX_NODES) {
    throw studioVrmExportError("node-tree-invalid", { nodeCount: nodes.length });
  }

  const parentOf = new Array<number>(nodes.length).fill(-1);
  const defs: Record<string, unknown>[] = [];
  for (let index = 0; index < nodes.length; index += 1) {
    const node = nodes[index];
    assertRecord(node, "node-tree-invalid");
    const def: Record<string, unknown> = {};
    const name = optionalName(node.name, "invalid-snapshot");
    if (name !== undefined) def.name = name;
    if (node.translation !== undefined) def.translation = readVector(node.translation, 3);
    if (node.rotation !== undefined) def.rotation = readVector(node.rotation, 4);
    if (node.scale !== undefined) def.scale = readVector(node.scale, 3);
    if (node.mesh !== undefined) {
      if (!isIndex(node.mesh, meshCount)) throw studioVrmExportError("node-tree-invalid", { node: index });
      def.mesh = node.mesh;
    }
    if (node.skin !== undefined) {
      // The studio's GLB validator rejects `node.skin` without `node.mesh`; so does glTF 2.0.
      if (!isIndex(node.skin, skinCount) || !skinHasMesh(index)) {
        throw studioVrmExportError("skin-invalid", { node: index });
      }
      def.skin = node.skin;
    }
    if (node.children !== undefined) {
      if (!Array.isArray(node.children)) throw studioVrmExportError("node-tree-invalid", { node: index });
      const seen = new Set<number>();
      for (const child of node.children) {
        if (!isIndex(child, nodes.length) || child === index || seen.has(child)) {
          throw studioVrmExportError("node-tree-invalid", { node: index });
        }
        // A glTF node graph is a forest: a node may appear as a child exactly once.
        if (parentOf[child] !== -1) throw studioVrmExportError("node-tree-invalid", { node: child });
        parentOf[child] = index;
        seen.add(child);
      }
      if (node.children.length > 0) def.children = [...node.children];
    }
    defs.push(def);
  }

  assertNoNodeCycle(parentOf);

  const roots =
    snapshot.roots === undefined
      ? parentOf.reduce<number[]>((accumulator, parent, index) => {
          if (parent === -1) accumulator.push(index);
          return accumulator;
        }, [])
      : readRoots(snapshot.roots, nodes.length, parentOf);
  if (roots.length === 0) throw studioVrmExportError("scene-root-invalid");
  return { defs, roots };
}

function readRoots(
  roots: readonly number[],
  nodeCount: number,
  parentOf: readonly number[],
): number[] {
  if (!Array.isArray(roots) || roots.length === 0) throw studioVrmExportError("scene-root-invalid");
  const seen = new Set<number>();
  for (const root of roots) {
    if (!isIndex(root, nodeCount) || seen.has(root) || parentOf[root] !== -1) {
      throw studioVrmExportError("scene-root-invalid", { root });
    }
    seen.add(root);
  }
  return [...roots];
}

function assertNoNodeCycle(parentOf: readonly number[]): void {
  // Every node has at most one parent, so a cycle is a closed parent chain. Walking upward with a
  // step budget detects it in O(n) total without recursion.
  const state = new Int8Array(parentOf.length);
  for (let index = 0; index < parentOf.length; index += 1) {
    if (state[index] !== 0) continue;
    const path: number[] = [];
    let cursor = index;
    while (cursor !== -1 && state[cursor] === 0) {
      state[cursor] = 1;
      path.push(cursor);
      cursor = parentOf[cursor] as number;
    }
    if (cursor !== -1 && state[cursor] === 1) throw studioVrmExportError("node-cycle", { node: cursor });
    for (const visited of path) state[visited] = 2;
  }
}

function readVector(value: unknown, length: 3 | 4): number[] {
  if (!Array.isArray(value) || value.length !== length || value.some((entry) => !isFiniteNumber(entry))) {
    throw studioVrmExportError("node-tree-invalid");
  }
  return value.map((entry) => entry as number);
}

function planMaterials(
  materials: readonly StudioVrmExportMaterial[],
  textureCount: number,
): { readonly defs: Record<string, unknown>[]; readonly usesMToon: boolean } {
  let usesMToon = false;
  const defs = materials.map((material) => {
    assertRecord(material, "material-invalid");
    const pbr: Record<string, unknown> = {};
    if (material.baseColorFactor !== undefined) {
      pbr.baseColorFactor = readFactor(material.baseColorFactor, 4);
    }
    if (material.baseColorTexture !== undefined) {
      if (!isIndex(material.baseColorTexture, textureCount)) {
        throw studioVrmExportError("texture-invalid");
      }
      pbr.baseColorTexture = { index: material.baseColorTexture };
    }
    if (material.metallicFactor !== undefined) {
      pbr.metallicFactor = readUnit(material.metallicFactor);
    }
    if (material.roughnessFactor !== undefined) {
      pbr.roughnessFactor = readUnit(material.roughnessFactor);
    }

    const def: Record<string, unknown> = {};
    const name = optionalName(material.name, "material-invalid");
    if (name !== undefined) def.name = name;
    if (Object.keys(pbr).length > 0) def.pbrMetallicRoughness = pbr;
    if (material.emissiveFactor !== undefined) {
      def.emissiveFactor = readFactor(material.emissiveFactor, 3);
    }
    if (material.alphaMode !== undefined) {
      if (
        material.alphaMode !== "OPAQUE" &&
        material.alphaMode !== "MASK" &&
        material.alphaMode !== "BLEND"
      ) {
        throw studioVrmExportError("material-invalid");
      }
      def.alphaMode = material.alphaMode;
    }
    if (material.alphaCutoff !== undefined) def.alphaCutoff = readUnit(material.alphaCutoff);
    if (material.doubleSided !== undefined) {
      if (typeof material.doubleSided !== "boolean") throw studioVrmExportError("material-invalid");
      def.doubleSided = material.doubleSided;
    }
    if (material.mtoon !== undefined) {
      def.extensions = {
        [STUDIO_VRM_EXPORT_MTOON_EXTENSION]: buildStudioVrmcMToonExtension(material.mtoon),
      };
      usesMToon = true;
    }
    return def;
  });
  return { defs, usesMToon };
}

function readFactor(value: unknown, length: 3 | 4): number[] {
  if (
    !Array.isArray(value) ||
    value.length !== length ||
    value.some((entry) => !isFiniteNumber(entry) || entry < 0 || entry > 1)
  ) {
    throw studioVrmExportError("material-invalid");
  }
  return value.map((entry) => entry as number);
}

function readUnit(value: unknown): number {
  if (!isFiniteNumber(value) || value < 0 || value > 1) throw studioVrmExportError("material-invalid");
  return value;
}

const IMAGE_MIME_TYPES = new Set<string>(["image/png", "image/jpeg", "image/webp"]);

function planImages(
  packer: GltfBufferPacker,
  images: readonly StudioVrmExportImage[],
): Record<string, unknown>[] {
  return images.map((image) => {
    assertRecord(image, "image-invalid");
    if (
      typeof image.mimeType !== "string" ||
      !IMAGE_MIME_TYPES.has(image.mimeType) ||
      !(image.bytes instanceof Uint8Array) ||
      image.bytes.byteLength === 0
    ) {
      throw studioVrmExportError("image-invalid");
    }
    const bufferView = packer.pushView(Uint8Array.from(image.bytes));
    const def: Record<string, unknown> = { bufferView, mimeType: image.mimeType };
    const name = optionalName(image.name, "invalid-snapshot");
    if (name !== undefined) def.name = name;
    return def;
  });
}

function planSkins(
  packer: GltfBufferPacker,
  skins: readonly StudioVrmExportSkin[],
  nodeCount: number,
): Record<string, unknown>[] {
  return skins.map((skin) => {
    assertRecord(skin, "skin-invalid");
    if (!Array.isArray(skin.joints) || skin.joints.length === 0) {
      throw studioVrmExportError("skin-invalid");
    }
    const seen = new Set<number>();
    for (const joint of skin.joints) {
      if (!isIndex(joint, nodeCount) || seen.has(joint)) throw studioVrmExportError("skin-invalid");
      seen.add(joint);
    }
    const def: Record<string, unknown> = { joints: [...skin.joints] };
    if (skin.skeleton !== undefined) {
      if (!isIndex(skin.skeleton, nodeCount)) throw studioVrmExportError("skin-invalid");
      def.skeleton = skin.skeleton;
    }
    if (skin.inverseBindMatrices !== undefined) {
      const matrices = readNumbers(skin.inverseBindMatrices, "skin-invalid");
      if (matrices.length !== skin.joints.length * 16) throw studioVrmExportError("skin-invalid");
      def.inverseBindMatrices = pushFloatAccessor(
        packer,
        matrices,
        16,
        "MAT4",
        {},
        "skin-invalid",
      );
    }
    return def;
  });
}

/**
 * Produces the glTF JSON root and packed BIN payload for a snapshot. Deterministic: the same input
 * always yields the same JSON object graph and the same bytes.
 */
export function planStudioVrmExport(snapshot: StudioVrmExportSceneSnapshot): StudioVrmExportPlan {
  assertRecord(snapshot, "invalid-snapshot");

  const materials = snapshot.materials ?? [];
  const textures = snapshot.textures ?? [];
  const samplers = snapshot.samplers ?? [];
  const images = snapshot.images ?? [];
  const meshes = snapshot.meshes ?? [];
  const skins = snapshot.skins ?? [];
  if (
    !Array.isArray(materials) ||
    !Array.isArray(textures) ||
    !Array.isArray(samplers) ||
    !Array.isArray(images) ||
    !Array.isArray(meshes) ||
    !Array.isArray(skins)
  ) {
    throw studioVrmExportError("invalid-snapshot");
  }

  const packer = new GltfBufferPacker();
  // Images are packed first so texture-heavy documents keep a stable prefix even when geometry
  // changes; the ordering is arbitrary but must be fixed for byte determinism.
  const imageDefs = planImages(packer, images);

  const samplerDefs = samplers.map((sampler) => {
    assertRecord(sampler, "texture-invalid");
    const def: Record<string, unknown> = {};
    for (const key of ["magFilter", "minFilter", "wrapS", "wrapT"] as const) {
      const value = sampler[key];
      if (value === undefined) continue;
      if (!Number.isSafeInteger(value) || value < 0) {
        throw studioVrmExportError("texture-invalid");
      }
      def[key] = value;
    }
    return def;
  });

  const textureDefs = textures.map((texture) => {
    assertRecord(texture, "texture-invalid");
    if (!isIndex(texture.source, imageDefs.length)) {
      throw studioVrmExportError("texture-invalid");
    }
    const def: Record<string, unknown> = { source: texture.source };
    if (texture.sampler !== undefined) {
      if (!isIndex(texture.sampler, samplerDefs.length)) throw studioVrmExportError("texture-invalid");
      def.sampler = texture.sampler;
    }
    return def;
  });

  const { defs: materialDefs, usesMToon } = planMaterials(materials, textureDefs.length);

  const totalSkinJoints = skins.reduce(
    (total, skin) => Math.max(total, Array.isArray(skin?.joints) ? skin.joints.length : 0),
    0,
  );
  const plannedMeshes = meshes.map((mesh) => planMesh(packer, mesh, materialDefs.length, totalSkinJoints));
  const meshDefs = plannedMeshes.map((planned) => planned.def);

  const nodeSkinTargets = new Set<number>();
  if (Array.isArray(snapshot.nodes)) {
    snapshot.nodes.forEach((node, index) => {
      if (isRecord(node) && node.mesh !== undefined) nodeSkinTargets.add(index);
    });
  }
  const { defs: nodeDefs, roots } = validateNodeTree(
    snapshot,
    meshDefs.length,
    skins.length,
    (nodeIndex) => nodeSkinTargets.has(nodeIndex),
  );
  const skinDefs = planSkins(packer, skins, nodeDefs.length);

  const morphTargetCountByNode = nodeDefs.map((node) => {
    const meshIndex = node.mesh;
    return typeof meshIndex === "number" ? (plannedMeshes[meshIndex]?.morphTargetCount ?? 0) : null;
  });
  const context: StudioVrmExtensionContext = {
    nodeCount: nodeDefs.length,
    imageCount: imageDefs.length,
    morphTargetCountByNode,
  };

  const { meta, humanoidBones, expressions, firstPerson, lookAt } = snapshot;
  const vrmExtension = buildStudioVrmcVrmExtension({ meta, humanoidBones, expressions, firstPerson, lookAt, context });
  const springBoneExtension = buildStudioVrmcSpringBoneExtension(snapshot.springBone, context);

  const extensionsUsed = new Set<string>([STUDIO_VRM_EXPORT_VRM_EXTENSION]);
  if (springBoneExtension) extensionsUsed.add(STUDIO_VRM_EXPORT_SPRING_BONE_EXTENSION);
  if (usesMToon) extensionsUsed.add(STUDIO_VRM_EXPORT_MTOON_EXTENSION);

  const binary = packer.concat();
  const rootExtensions: Record<string, unknown> = {
    [STUDIO_VRM_EXPORT_VRM_EXTENSION]: vrmExtension,
  };
  if (springBoneExtension) {
    rootExtensions[STUDIO_VRM_EXPORT_SPRING_BONE_EXTENSION] = springBoneExtension;
  }

  const json: Record<string, unknown> = {
    asset: { version: "2.0", generator: STUDIO_VRM_EXPORT_GENERATOR },
    // Sorted, de-duplicated: `validateStudioBg3dGlb` fails a document whose `extensionsUsed`
    // repeats a name. `extensionsRequired` is deliberately never emitted — a VRM must stay
    // loadable by a plain glTF viewer, and a required extension outside the studio's allowlist
    // would be rejected by the app's own importer.
    extensionsUsed: [...extensionsUsed].sort(),
    extensions: rootExtensions,
    scene: 0,
    scenes: [{ nodes: roots }],
    nodes: nodeDefs,
  };
  if (meshDefs.length > 0) json.meshes = meshDefs;
  if (skinDefs.length > 0) json.skins = skinDefs;
  if (materialDefs.length > 0) json.materials = materialDefs;
  if (textureDefs.length > 0) json.textures = textureDefs;
  if (samplerDefs.length > 0) json.samplers = samplerDefs;
  if (imageDefs.length > 0) json.images = imageDefs;
  if (packer.accessors.length > 0) json.accessors = packer.accessors;
  if (packer.bufferViews.length > 0) json.bufferViews = packer.bufferViews;
  // `buffers: []` is mandatory when nothing is embedded: the studio validator rejects a document
  // with buffer views or a BIN chunk but no buffer, and equally rejects a declared buffer with no
  // BIN chunk behind it.
  if (binary.byteLength > 0) json.buffers = [{ byteLength: binary.byteLength }];

  const morphTargets = plannedMeshes.reduce(
    (total, planned) => total + planned.morphTargetCount * planned.primitiveCount,
    0,
  );
  const springs = Array.isArray(
    (springBoneExtension as { springs?: readonly unknown[] } | undefined)?.springs,
  )
    ? ((springBoneExtension as { springs: readonly unknown[] }).springs.length)
    : 0;

  return Object.freeze({
    json,
    binary,
    layout: planStudioVrmExportGlbLayout(
      measureJsonByteLength(json),
      binary.byteLength,
    ),
    stats: Object.freeze({
      nodes: nodeDefs.length,
      meshes: meshDefs.length,
      primitives: plannedMeshes.reduce((total, planned) => total + planned.primitiveCount, 0),
      accessors: packer.accessors.length,
      bufferViews: packer.bufferViews.length,
      materials: materialDefs.length,
      textures: textureDefs.length,
      images: imageDefs.length,
      skins: skinDefs.length,
      morphTargets,
      springs,
      binByteLength: binary.byteLength,
      extensionsUsed: Object.freeze([...extensionsUsed].sort()),
    }),
  });
}

function measureJsonByteLength(json: Record<string, unknown>): number {
  // Reuses the writer's canonical serializer so the planned layout matches the emitted file byte
  // for byte; a second, looser stringify here would silently drift.
  return new TextEncoder().encode(canonicalStudioVrmExportJsonText(json)).byteLength;
}

/** Serializes a snapshot straight to VRM (GLB) bytes. */
export function serializeStudioVrmExport(
  snapshot: StudioVrmExportSceneSnapshot,
): Uint8Array<ArrayBuffer> {
  const plan = planStudioVrmExport(snapshot);
  return writeStudioVrmExportGlb({ json: plan.json, binary: plan.binary });
}
