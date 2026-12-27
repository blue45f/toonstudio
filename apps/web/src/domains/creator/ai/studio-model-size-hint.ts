export interface StudioModelSizeHint {
  readonly widthMeters: number;
  readonly heightMeters: number;
  readonly depthMeters: number;
  /** 기울어진 메시의 경계 상자가 실제 정점보다 높을 수 있어 자동 배율에 쓰지 않는다. */
  readonly heightApproximate?: true;
  /** 기본 장면의 월드 경계에서 적어도 한 축의 길이가 0이다. */
  readonly flat?: true;
}

// 파일 선택 중에는 JSON만 읽는다. 실제 모델 검증과 디코딩은 사용자가 미리보기나 배치를 요청하면 수행한다.
const MAX_JSON_BYTES = 4 * 1024 * 1024;
const MAX_NODES = 1024;
const MAX_PRIMITIVES = 1024;
const MAX_DEPTH = 64;
const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
const SUPPORTED_EXTENSIONS = new Set([
  "EXT_meshopt_compression", "KHR_mesh_quantization", "EXT_texture_webp", "KHR_texture_basisu",
]);

function check(condition: unknown): asserts condition {
  if (!condition) throw new Error("model-size-unavailable");
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function list(value: unknown, limit = 8192): readonly unknown[] {
  check(Array.isArray(value) && value.length <= limit);
  return value;
}

function item(table: readonly unknown[], index: unknown) {
  check(typeof index === "number" && Number.isInteger(index) && index >= 0 && index < table.length);
  const entry = table[index];
  check(record(entry));
  return entry;
}

function vector(value: unknown, length: number): readonly number[] {
  check(Array.isArray(value) && value.length === length && value.every(Number.isFinite));
  return value;
}

/** glTF는 열 우선 행렬을 사용한다. 부모 변환을 합친 뒤 각 메시의 경계를 장면 좌표로 옮긴다. */
function nodeMatrix(node: Record<string, unknown>): readonly number[] {
  if (node.matrix !== undefined) {
    check(node.translation === undefined && node.rotation === undefined && node.scale === undefined);
    const matrix = vector(node.matrix, 16);
    check(matrix[3] === 0 && matrix[7] === 0 && matrix[11] === 0 && matrix[15] === 1);
    // 축이 무너지거나 서로 기울어진 행렬은 glTF의 이동·회전·배율로 분리할 수 없다.
    const axes = [0, 4, 8].map(start => {
      const axis = matrix.slice(start, start + 3);
      const length = Math.hypot(...axis);
      check(length > 0 && Number.isFinite(length));
      return axis.map(value => value / length);
    });
    for (const [index, axis] of axes.entries()) {
      const other = axes[(index + 1) % 3];
      check(Math.abs(axis.reduce((sum, value, i) => sum + value * other[i], 0)) < 1e-5);
    }
    return matrix;
  }
  const [tx, ty, tz] = node.translation === undefined ? [0, 0, 0] : vector(node.translation, 3);
  const [sx, sy, sz] = node.scale === undefined ? [1, 1, 1] : vector(node.scale, 3);
  const [x, y, z, w] = node.rotation === undefined ? [0, 0, 0, 1] : vector(node.rotation, 4);
  check(sx !== 0 && sy !== 0 && sz !== 0 && Math.abs(Math.hypot(x, y, z, w) - 1) < 1e-5);
  return [
    (1 - 2 * (y * y + z * z)) * sx, 2 * (x * y + z * w) * sx, 2 * (x * z - y * w) * sx, 0,
    2 * (x * y - z * w) * sy, (1 - 2 * (x * x + z * z)) * sy, 2 * (y * z + x * w) * sy, 0,
    2 * (x * z + y * w) * sz, 2 * (y * z - x * w) * sz, (1 - 2 * (x * x + y * y)) * sz, 0,
    tx, ty, tz, 1,
  ];
}

function compose(parent: readonly number[], local: readonly number[]) {
  return local.map((_, index) => {
    const row = index % 4, column = index - row;
    const value = parent[row] * local[column] + parent[4 + row] * local[column + 1]
      + parent[8 + row] * local[column + 2] + parent[12 + row] * local[column + 3];
    check(Number.isFinite(value));
    return value;
  });
}

// 정규화 정수도 min/max는 원본 정수다. 노드에 기록된 미터 배율보다 먼저 정규화한다.
function positionBounds(accessor: Record<string, unknown>) {
  const { componentType, normalized = false, count } = accessor;
  check(accessor.type === "VEC3" && typeof count === "number" && Number.isSafeInteger(count) && count > 0);
  check(typeof normalized === "boolean");
  const min = vector(accessor.min, 3), max = vector(accessor.max, 3);
  check(min.every((value, axis) => value <= max[axis]));
  if (componentType === 5126 && !normalized) return { min, max };
  const limit = componentType === 5120 ? 127 : componentType === 5121 ? 255
    : componentType === 5122 ? 32767 : componentType === 5123 ? 65535 : 0;
  check(limit > 0);
  const lower = componentType === 5120 || componentType === 5122 ? -limit - 1 : 0;
  const decode = (value: number) => {
    check(Number.isInteger(value) && value >= lower && value <= limit);
    return normalized ? Math.max(-1, value / limit) : value;
  };
  return { min: min.map(decode), max: max.map(decode) };
}

function measureScene(root: unknown): StudioModelSizeHint | undefined {
  check(record(root) && record(root.asset) && root.asset.version === "2.0");
  if (root.extensionsRequired !== undefined) {
    check(list(root.extensionsRequired, 64).every(id => typeof id === "string" && SUPPORTED_EXTENSIONS.has(id)));
  }
  if (root.animations !== undefined) check(list(root.animations).length === 0);
  const nodes = list(root.nodes, MAX_NODES), meshes = list(root.meshes, MAX_NODES);
  const accessors = list(root.accessors);
  const scene = item(list(root.scenes, MAX_NODES), root.scene === undefined ? 0 : root.scene);
  for (const table of [root.buffers, root.images]) {
    if (table !== undefined) check(list(table).every(entry => record(entry) && entry.uri === undefined));
  }
  const seen = new Set<unknown>();
  const lower = [Infinity, Infinity, Infinity], upper = [-Infinity, -Infinity, -Infinity];
  let exactBottom = Infinity, exactTop = -Infinity;
  let remaining = MAX_PRIMITIVES;

  function visit(index: unknown, parent: readonly number[], depth: number) {
    check(depth <= MAX_DEPTH && !seen.has(index));
    seen.add(index);
    const node = item(nodes, index);
    check(node.skin === undefined && node.weights === undefined);
    check(node.extensions === undefined || (record(node.extensions) && !("EXT_mesh_gpu_instancing" in node.extensions)));
    const world = compose(parent, nodeMatrix(node));
    if (node.mesh !== undefined) {
      const mesh = item(meshes, node.mesh);
      const primitives = list(mesh.primitives, remaining);
      check(primitives.length && mesh.weights === undefined);
      remaining -= primitives.length;
      for (const primitive of primitives) {
        check(record(primitive) && primitive.targets === undefined && record(primitive.attributes));
        const bounds = positionBounds(item(accessors, primitive.attributes.POSITION));
        // 각 축의 최소·최대 기여분을 더하면 음수 배율에서도 여덟 모서리를 변환한 것과 같다.
        for (let axis = 0; axis < 3; axis++) {
          let min = world[12 + axis], max = min;
          for (let column = 0; column < 3; column++) {
            const factor = world[column * 4 + axis];
            const a = factor * bounds.min[column], b = factor * bounds.max[column];
            min += Math.min(a, b);
            max += Math.max(a, b);
          }
          lower[axis] = Math.min(lower[axis], min);
          upper[axis] = Math.max(upper[axis], max);
          if (axis === 1) {
            // 한 축만 높이에 기여하면 실제 정점도 양 끝에 있다. 직각 회전의 부동소수점 오차는 제외한다.
            const spans = bounds.max.map((end, i) => Math.abs((end - bounds.min[i]) * world[i * 4 + 1]));
            const tolerance = Math.max(...spans) * 1e-7;
            if (spans.filter(span => span > tolerance).length <= 1) {
              exactBottom = Math.min(exactBottom, min);
              exactTop = Math.max(exactTop, max);
            }
          }
        }
      }
    }
    if (node.children !== undefined) {
      for (const child of list(node.children, MAX_NODES)) visit(child, world, depth + 1);
    }
  }

  for (const index of list(scene.nodes, MAX_NODES)) visit(index, IDENTITY, 1);
  const size = upper.map((value, axis) => value - lower[axis]);
  check(size.every(value => Number.isFinite(value) && value >= 0 && value <= 10_000) && size.some(value => value > 0));
  // 자체 이미지 판은 실제 quad를 확인한 뒤에만 무대에서 Z 두께를 부여한다.
  if (size[2] === 0 && record(scene.extras) && "toonstudioImageCharacter" in scene.extras) return undefined;
  return {
    widthMeters: size[0], heightMeters: size[1], depthMeters: size[2],
    ...(lower[1] < exactBottom || upper[1] > exactTop ? { heightApproximate: true as const } : {}),
    ...(size.includes(0) ? { flat: true as const } : {}),
  };
}

/** 압축 여부와 무관하게 기본 장면의 POSITION 경계로 크기를 추정한다. 추정할 수 없으면 수동 입력을 유지한다. */
export async function readStudioModelSizeHint(file: File, checkedHeader?: DataView): Promise<StudioModelSizeHint | undefined> {
  try {
    if (file.size < 20) return undefined;
    const header = checkedHeader ?? new DataView(await file.slice(0, 20).arrayBuffer());
    if (header.byteLength !== 20 || header.getUint32(0, true) !== 0x46546c67 || header.getUint32(4, true) !== 2
      || header.getUint32(8, true) !== file.size || header.getUint32(16, true) !== 0x4e4f534a) return undefined;
    const length = header.getUint32(12, true);
    if (!length || length % 4 !== 0 || length > MAX_JSON_BYTES || length > file.size - 20) return undefined;
    const bytes = await file.slice(20, 20 + length).arrayBuffer();
    if (bytes.byteLength !== length) return undefined;
    return measureScene(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)));
  } catch {
    return undefined;
  }
}
