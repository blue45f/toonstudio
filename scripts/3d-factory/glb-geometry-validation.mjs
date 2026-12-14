/** 정적 GLB의 실제 정점·인덱스와 기본 scene의 월드 변환을 검사한다. */
const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
const MAX_ELEMENTS = 2_000_000;
const MAX_DECODED_BYTES = 64 * 1024 * 1024;
const MAX_ATTRIBUTES = 64;
const COMPONENTS = new Map([
  [5120, { bytes: 1, read: "readInt8", divisor: 127, signed: true }],
  [5121, { bytes: 1, read: "readUInt8", divisor: 255 }],
  [5122, { bytes: 2, read: "readInt16LE", divisor: 32767, signed: true }],
  [5123, { bytes: 2, read: "readUInt16LE", divisor: 65535 }],
  [5125, { bytes: 4, read: "readUInt32LE" }],
  [5126, { bytes: 4, read: "readFloatLE" }],
]);

function requireValue(condition, message) {
  if (!condition) throw new Error(message);
}

function finiteVector(value, length, label) {
  requireValue(Array.isArray(value) && value.length === length && value.every(Number.isFinite), `${label}: 유한한 ${length}개 성분이 필요합니다.`);
  return value;
}

function multiply(a, b) {
  const result = Array(16).fill(0);
  for (let column = 0; column < 4; column += 1) {
    for (let row = 0; row < 4; row += 1) {
      for (let k = 0; k < 4; k += 1) result[column * 4 + row] += a[k * 4 + row] * b[column * 4 + k];
    }
  }
  requireValue(result.every(Number.isFinite), "월드 변환 계산 결과가 유한하지 않습니다.");
  return result;
}

function localMatrix(node) {
  if (node.matrix !== undefined) {
    requireValue(node.translation === undefined && node.rotation === undefined && node.scale === undefined, "node.matrix와 TRS를 동시에 사용할 수 없습니다.");
    const matrix = finiteVector(node.matrix, 16, "node.matrix");
    requireValue(matrix[3] === 0 && matrix[7] === 0 && matrix[11] === 0 && matrix[15] === 1, "node.matrix는 affine 변환이어야 합니다.");
    return matrix;
  }
  const [tx, ty, tz] = finiteVector(node.translation ?? [0, 0, 0], 3, "node.translation");
  const [sx, sy, sz] = finiteVector(node.scale ?? [1, 1, 1], 3, "node.scale");
  const [x, y, z, w] = finiteVector(node.rotation ?? [0, 0, 0, 1], 4, "node.rotation");
  requireValue(Math.abs(x * x + y * y + z * z + w * w - 1) <= 1e-4, "node.rotation quaternion이 정규화되지 않았습니다.");
  return [
    (1 - 2 * (y * y + z * z)) * sx, 2 * (x * y + z * w) * sx, 2 * (x * z - y * w) * sx, 0,
    2 * (x * y - z * w) * sy, (1 - 2 * (x * x + z * z)) * sy, 2 * (y * z + x * w) * sy, 0,
    2 * (x * z + y * w) * sz, 2 * (y * z - x * w) * sz, (1 - 2 * (x * x + y * y)) * sz, 0,
    tx, ty, tz, 1,
  ];
}

function accessorWidth(accessor, kind, document) {
  const width = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }[accessor.type];
  const quantized = Array.isArray(document.extensionsRequired) && document.extensionsRequired.includes("KHR_mesh_quantization");
  const normalized = accessor.normalized === true;
  const float = accessor.componentType === 5126 && !normalized;
  const unsignedNormalized = [5121, 5123].includes(accessor.componentType) && normalized;
  const quantizedInteger = quantized && [5120, 5121, 5122, 5123].includes(accessor.componentType);
  requireValue(accessor.normalized === undefined || typeof accessor.normalized === "boolean", `${kind}: normalized는 boolean이어야 합니다.`);
  let valid = false;
  if (kind === "indices") valid = width === 1 && [5121, 5123, 5125].includes(accessor.componentType) && !normalized;
  else if (kind === "POSITION") valid = width === 3 && (float || quantizedInteger);
  else if (kind === "NORMAL" || kind === "TANGENT") valid = width === (kind === "NORMAL" ? 3 : 4) && (float || (quantized && [5120, 5122].includes(accessor.componentType) && normalized));
  else if (/^TEXCOORD_\d+$/u.test(kind)) valid = width === 2 && (float || unsignedNormalized || quantizedInteger);
  else if (/^COLOR_\d+$/u.test(kind)) valid = [3, 4].includes(width) && (float || unsignedNormalized);
  else if (/^JOINTS_\d+$/u.test(kind)) valid = width === 4 && [5121, 5123].includes(accessor.componentType) && !normalized;
  else if (/^WEIGHTS_\d+$/u.test(kind)) valid = width === 4 && (float || unsignedNormalized);
  else if (kind.startsWith("_")) valid = width !== undefined && COMPONENTS.has(accessor.componentType);
  requireValue(valid, `${kind}: accessor type/componentType/normalized 조합이 올바르지 않습니다.`);
  return width;
}

function recordAt(collection, index, label) {
  requireValue(Array.isArray(collection) && Number.isSafeInteger(index) && index >= 0 && index < collection.length, `${label}: 참조 범위가 올바르지 않습니다.`);
  const entry = collection[index];
  requireValue(entry && typeof entry === "object" && !Array.isArray(entry), `${label}: 참조 대상 객체가 없습니다.`);
  return entry;
}

function validateImageReference(document, index, binary) {
  const image = recordAt(document.images, index, "image");
  requireValue(image.uri === undefined, "image: 외부 URI 리소스는 허용되지 않습니다.");
  requireValue(["image/png", "image/jpeg", "image/webp", "image/ktx2", "image/avif"].includes(image.mimeType), "image: 지원하는 mimeType이 필요합니다.");
  const view = recordAt(document.bufferViews, image.bufferView, "image.bufferView");
  const buffer = recordAt(document.buffers, view.buffer, "image.buffer");
  const start = view.byteOffset ?? 0;
  requireValue(view.buffer === 0 && buffer.uri === undefined && Number.isSafeInteger(buffer.byteLength)
    && buffer.byteLength > 0 && buffer.byteLength <= binary.length, "image: 실제 내장 BIN buffer가 필요합니다.");
  requireValue(Number.isSafeInteger(start) && start >= 0 && Number.isSafeInteger(view.byteLength)
    && view.byteLength > 0 && start + view.byteLength <= buffer.byteLength, "image: bufferView가 실제 BIN 범위를 벗어납니다.");
}

function validateTextureReference(document, index, binary) {
  const texture = recordAt(document.textures, index, "texture");
  if (texture.sampler !== undefined) recordAt(document.samplers, texture.sampler, "texture.sampler");
  const sources = [texture.source, texture.extensions?.KHR_texture_basisu?.source, texture.extensions?.EXT_texture_webp?.source, texture.extensions?.EXT_texture_avif?.source].filter((source) => source !== undefined);
  requireValue(sources.length > 0, "texture: image source 참조가 없습니다.");
  for (const source of sources) validateImageReference(document, source, binary);
}

function validateMaterialReference(document, primitive, binary) {
  if (primitive.material === undefined) return;
  const material = recordAt(document.materials, primitive.material, "primitive.material");
  const pending = [material];
  let inspected = 0;
  while (pending.length > 0) {
    requireValue(inspected++ < 1024, "material: 리소스 참조 검사 한도를 초과합니다.");
    for (const [key, value] of Object.entries(pending.pop())) {
      // extras의 사용자 메타데이터를 glTF textureInfo로 해석하지 않는다.
      if (key === "extras") continue;
      if (key.endsWith("Texture")) {
        requireValue(value && typeof value === "object" && !Array.isArray(value), `material.${key}: textureInfo 객체가 필요합니다.`);
        validateTextureReference(document, value.index, binary);
        const uv = value.extensions?.KHR_texture_transform?.texCoord ?? value.texCoord ?? 0;
        requireValue(Number.isSafeInteger(uv) && uv >= 0 && Object.hasOwn(primitive.attributes, `TEXCOORD_${uv}`), `material.${key}: 대응하는 TEXCOORD 정점이 필요합니다.`);
      } else if (value && typeof value === "object" && !Array.isArray(value)) pending.push(value);
    }
  }
}

function validatePositionBounds(accessor, kind, rawMin, rawMax) {
  if (kind !== "POSITION") return;
  for (const [field, actual] of [["min", rawMin], ["max", rawMax]]) {
    const bounds = finiteVector(accessor[field], 3, `POSITION.${field}`);
    requireValue(bounds.every((value, axis) => Math.abs(value - actual[axis]) <= 1e-6 * Math.max(1, Math.abs(actual[axis]))), `POSITION.${field} 선언이 실제 정점과 불일치합니다.`);
  }
}

function makeAccessorReader(document, binary, state) {
  const cache = new Map();
  return (index, kind) => {
    requireValue(Number.isSafeInteger(index) && index >= 0, `${kind} accessor 참조가 올바르지 않습니다.`);
    const accessor = recordAt(document.accessors, index, `${kind} accessor`);
    const width = accessorWidth(accessor, kind, document);
    requireValue(Number.isSafeInteger(accessor.count) && accessor.count > 0 && accessor.count <= MAX_ELEMENTS, `${kind} accessor.count가 비어 있거나 검사 한도를 초과합니다.`);
    requireValue(!accessor.sparse, "sparse accessor는 별도 디코딩 검증이 필요합니다.");
    const component = COMPONENTS.get(accessor.componentType);
    requireValue(component, `${kind} componentType을 지원하지 않습니다.`);
    requireValue(!accessor.normalized || component.divisor, `${kind}: normalized componentType이 올바르지 않습니다.`);
    requireValue(Number.isSafeInteger(accessor.bufferView) && accessor.bufferView >= 0, `${kind}: 실제 bufferView가 필요합니다.`);
    const view = document.bufferViews?.[accessor.bufferView];
    requireValue(view && typeof view === "object", `${kind}: bufferView가 없습니다.`);
    requireValue(!view.extensions?.EXT_meshopt_compression && !view.extensions?.KHR_meshopt_compression, "압축 bufferView는 실제 디코더 검증이 필요합니다. 디코딩한 GLB를 검사하세요.");
    const buffer = document.buffers?.[view.buffer];
    requireValue(view.buffer === 0 && buffer && buffer.uri === undefined, `${kind}: GLB 내부 BIN buffer만 검사할 수 있습니다.`);
    requireValue(Number.isSafeInteger(buffer.byteLength) && buffer.byteLength > 0 && buffer.byteLength <= binary.length, `${kind}: buffer 길이가 실제 BIN 범위를 벗어납니다.`);
    const start = view.byteOffset ?? 0;
    const offset = accessor.byteOffset ?? 0;
    const elementBytes = component.bytes * width;
    const stride = view.byteStride ?? elementBytes;
    requireValue([start, offset, view.byteLength, stride].every((n) => Number.isSafeInteger(n) && n >= 0), `${kind}: bufferView offset/길이가 올바르지 않습니다.`);
    requireValue(start % component.bytes === 0 && offset % component.bytes === 0 && stride >= elementBytes && stride % component.bytes === 0, `${kind}: accessor 정렬 또는 stride가 올바르지 않습니다.`);
    if (view.byteStride !== undefined) requireValue(kind !== "indices" && stride >= 4 && stride <= 252 && stride % 4 === 0, `${kind}: byteStride가 올바르지 않습니다.`);
    const length = (accessor.count - 1) * stride + elementBytes;
    requireValue(Number.isSafeInteger(length) && offset + length <= view.byteLength && start + view.byteLength <= buffer.byteLength, `${kind}: accessor가 실제 bufferView 범위를 벗어납니다.`);
    const cached = cache.get(index);
    if (cached) {
      validatePositionBounds(accessor, kind, cached.rawMin, cached.rawMax);
      return cached;
    }
    const decodedBytes = accessor.count * width * Float64Array.BYTES_PER_ELEMENT;
    requireValue(state.decodedAccessorBytes + decodedBytes <= MAX_DECODED_BYTES, "정점 디코딩 메모리 한도(64MiB)를 초과합니다.");
    const values = new Float64Array(accessor.count * width);
    state.decodedAccessorBytes += decodedBytes;
    const rawMin = Array(width).fill(Infinity), rawMax = Array(width).fill(-Infinity);
    for (let i = 0; i < accessor.count; i += 1) {
      for (let axis = 0; axis < width; axis += 1) {
        const raw = binary[component.read](start + offset + i * stride + axis * component.bytes);
        requireValue(Number.isFinite(raw), `${kind}: NaN/Infinity 정점 데이터가 있습니다.`);
        rawMin[axis] = Math.min(rawMin[axis], raw); rawMax[axis] = Math.max(rawMax[axis], raw);
        values[i * width + axis] = accessor.normalized ? Math.max(component.signed ? -1 : 0, raw / component.divisor) : raw;
      }
    }
    validatePositionBounds(accessor, kind, rawMin, rawMax);
    const result = { values, count: accessor.count, rawMin, rawMax };
    cache.set(index, result);
    return result;
  };
}

function triangleIndices(sequence, mode, face) {
  const a = mode === 4 ? face * 3 : mode === 5 ? face : 0;
  const b = mode === 4 ? a + 1 : face + 1;
  const c = mode === 4 ? a + 2 : face + 2;
  return [sequence(a), sequence(b), sequence(c)];
}

function inspectPrimitive(primitive, world, readAccessor, state, document, binary) {
  requireValue(!primitive.extensions?.KHR_draco_mesh_compression, "Draco 메시의 실제 디코딩 검증이 필요합니다.");
  requireValue(!primitive.targets?.length, "morph target은 변형 후 형상 검증이 필요합니다.");
  const mode = primitive.mode ?? 4;
  requireValue([4, 5, 6].includes(mode), "삼각형이 아닌 primitive는 공개 후보에 포함할 수 없습니다.");
  requireValue(primitive.attributes && typeof primitive.attributes === "object" && !Array.isArray(primitive.attributes), "primitive.attributes 객체가 필요합니다.");
  requireValue(Object.keys(primitive.attributes).length <= MAX_ATTRIBUTES, "primitive attribute 개수 한도(64개)를 초과합니다.");
  const positions = readAccessor(primitive.attributes?.POSITION, "POSITION");
  for (const [semantic, accessorIndex] of Object.entries(primitive.attributes)) {
    const attribute = readAccessor(accessorIndex, semantic);
    requireValue(attribute.count === positions.count, `${semantic}: POSITION과 정점 count가 불일치합니다.`);
  }
  validateMaterialReference(document, primitive, binary);
  const indices = primitive.indices === undefined ? null : readAccessor(primitive.indices, "indices");
  const count = indices?.count ?? positions.count;
  requireValue(count >= 3 && (mode !== 4 || count % 3 === 0), "삼각형 인덱스 개수가 올바르지 않습니다.");
  const triangles = mode === 4 ? count / 3 : count - 2;
  requireValue(state.triangles + triangles <= MAX_ELEMENTS, "scene 삼각형 검사 한도를 초과합니다.");
  const used = new Set();
  const points = new Map();
  const point = (vertex) => {
    requireValue(Number.isSafeInteger(vertex) && vertex >= 0 && vertex < positions.count, "indices가 실제 POSITION 범위를 벗어납니다.");
    if (points.has(vertex)) return points.get(vertex);
    const [x, y, z] = positions.values.subarray(vertex * 3, vertex * 3 + 3);
    const result = [world[0] * x + world[4] * y + world[8] * z + world[12], world[1] * x + world[5] * y + world[9] * z + world[13], world[2] * x + world[6] * y + world[10] * z + world[14]];
    requireValue(result.every(Number.isFinite), "월드 정점 좌표가 유한하지 않습니다.");
    for (let axis = 0; axis < 3; axis += 1) {
      state.min[axis] = Math.min(state.min[axis], result[axis]); state.max[axis] = Math.max(state.max[axis], result[axis]);
    }
    used.add(vertex); points.set(vertex, result);
    return result;
  };
  for (let face = 0; face < triangles; face += 1) {
    const [a, b, c] = triangleIndices((index) => indices ? indices.values[index] : index, mode, face).map(point);
    const u = b.map((value, axis) => value - a[axis]), v = c.map((value, axis) => value - a[axis]);
    const cross = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const areaSquared = cross.reduce((sum, value) => sum + value * value, 0);
    requireValue(Number.isFinite(areaSquared), "삼각형 면적 계산이 유한하지 않습니다.");
    if (areaSquared <= 1e-20) state.zeroAreaFaces += 1;
  }
  state.triangles += triangles;
  state.drawCalls += 1;
  state.referencedVertices += used.size;
}

export function inspectGlbGeometry(document, binary) {
  const state = { triangles: 0, drawCalls: 0, meshInstances: 0, referencedVertices: 0, zeroAreaFaces: 0, decodedAccessorBytes: 0, min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] };
  const errors = [];
  let sceneIndex = null;
  try {
    requireValue(document.asset?.version === "2.0", "glTF asset.version=2.0이 필요합니다.");
    requireValue(!document.animations?.length, "animation은 재생 중 변환과 형상의 별도 검증이 필요합니다.");
    requireValue(Array.isArray(document.scenes) && document.scenes.length > 0, "렌더링할 scene이 없습니다.");
    sceneIndex = document.scene ?? (document.scenes.length === 1 ? 0 : null);
    requireValue(Number.isSafeInteger(sceneIndex) && sceneIndex >= 0 && sceneIndex < document.scenes.length, "기본 scene 참조가 올바르지 않습니다.");
    const roots = document.scenes[sceneIndex]?.nodes;
    requireValue(Array.isArray(roots) && roots.length > 0, "기본 scene에 node가 없습니다.");
    const readAccessor = makeAccessorReader(document, binary, state), visited = new Set();
    const stack = roots.map((index) => ({ index, parent: IDENTITY }));
    while (stack.length > 0) {
      const { index, parent } = stack.pop();
      requireValue(Number.isSafeInteger(index) && index >= 0 && document.nodes?.[index], "scene node 참조가 올바르지 않습니다.");
      requireValue(!visited.has(index), "scene에 순환 또는 중복 부모 node가 있습니다.");
      visited.add(index);
      const node = document.nodes[index], world = multiply(parent, localMatrix(node));
      requireValue(node.skin === undefined, "skinned mesh는 실제 스킨 변형 후 형상 검증이 필요합니다.");
      requireValue(!node.extensions?.EXT_mesh_gpu_instancing, "GPU instancing은 각 인스턴스의 형상 검증이 필요합니다.");
      if (node.mesh !== undefined) {
        requireValue(Number.isSafeInteger(node.mesh) && node.mesh >= 0, "node.mesh 참조가 올바르지 않습니다.");
        const mesh = document.meshes?.[node.mesh];
        requireValue(Array.isArray(mesh?.primitives) && mesh.primitives.length > 0, "실제 primitive가 없는 빈 메시입니다.");
        state.meshInstances += 1;
        for (const primitive of mesh.primitives) inspectPrimitive(primitive, world, readAccessor, state, document, binary);
      }
      requireValue(node.children === undefined || Array.isArray(node.children), "node.children은 배열이어야 합니다.");
      for (const child of node.children ?? []) stack.push({ index: child, parent: world });
      requireValue(stack.length <= (document.nodes?.length ?? 0), "node 트리 검사 한도를 초과합니다.");
    }
    requireValue(state.meshInstances > 0 && state.triangles > 0 && state.referencedVertices > 0, "실제로 렌더링할 메시·삼각형이 없습니다.");
    requireValue(state.zeroAreaFaces === 0, `면적이 0인 삼각형 ${state.zeroAreaFaces}개를 보수해야 합니다.`);
  } catch (error) {
    errors.push(error.message);
  }
  const hasBounds = state.min.every(Number.isFinite) && state.max.every(Number.isFinite);
  return {
    triangles: state.triangles, drawCalls: state.drawCalls, meshInstances: state.meshInstances,
    referencedVertices: state.referencedVertices, zeroAreaFaces: state.zeroAreaFaces,
    worldBounds: hasBounds ? { min: state.min, max: state.max } : null,
    groundedY0: hasBounds ? Math.abs(state.min[1]) <= 0.05 : null,
    heightMeters: hasBounds ? Number((state.max[1] - state.min[1]).toFixed(4)) : null,
    geometryValidation: { status: errors.length === 0 ? "passed" : "quarantined", method: "decoded-embedded-accessors", scope: "static-default-scene", sceneIndex, decodedAccessorBytes: state.decodedAccessorBytes, errors },
  };
}
