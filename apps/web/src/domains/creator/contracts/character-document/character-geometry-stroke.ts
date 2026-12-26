import {
  type CharacterGeometryStrokeVector3, type CharacterGeometryStroke,
  type CharacterGeometryStrokeDocument, type CharacterGeometryStrokeMesh,
  CharacterGeometryStrokeError, validateCharacterGeometryStrokeDocument,
} from "./character-geometry-stroke-schema";

export {
  CHARACTER_GEOMETRY_STROKE_DOCUMENT_VERSION,
  CharacterGeometryStrokeError,
  createEmptyCharacterGeometryStrokeDocument,
  validateCharacterGeometryStrokeDocument,
} from "./character-geometry-stroke-schema";
export type {
  CharacterGeometryStroke,
  CharacterGeometryStrokeAnchor,
  CharacterGeometryStrokeDocument,
  CharacterGeometryStrokeMesh,
  CharacterGeometryStrokePoint,
  CharacterGeometryStrokeStyle,
  CharacterGeometryStrokeVector3,
} from "./character-geometry-stroke-schema";

const EPSILON = 1e-7;
function add(a: CharacterGeometryStrokeVector3, b: CharacterGeometryStrokeVector3): CharacterGeometryStrokeVector3 {
  return [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
}

function subtract(a: CharacterGeometryStrokeVector3, b: CharacterGeometryStrokeVector3): CharacterGeometryStrokeVector3 {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

function multiply(a: CharacterGeometryStrokeVector3, scalar: number): CharacterGeometryStrokeVector3 {
  return [a[0] * scalar, a[1] * scalar, a[2] * scalar];
}

function magnitude(a: CharacterGeometryStrokeVector3): number {
  return Math.hypot(a[0], a[1], a[2]);
}

function normalize(
  a: CharacterGeometryStrokeVector3,
  fallback: CharacterGeometryStrokeVector3 = [0, 1, 0],
): CharacterGeometryStrokeVector3 {
  const length = magnitude(a);
  return length > EPSILON ? [a[0] / length, a[1] / length, a[2] / length] : fallback;
}

function cross(a: CharacterGeometryStrokeVector3, b: CharacterGeometryStrokeVector3): CharacterGeometryStrokeVector3 {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

function distance(a: CharacterGeometryStrokeVector3, b: CharacterGeometryStrokeVector3): number {
  return magnitude(subtract(a, b));
}

function rotate(
  value: CharacterGeometryStrokeVector3,
  axisValue: CharacterGeometryStrokeVector3,
  angle: number,
): CharacterGeometryStrokeVector3 {
  const axis = normalize(axisValue);
  const cosine = Math.cos(angle);
  const sine = Math.sin(angle);
  const dot = value[0] * axis[0] + value[1] * axis[1] + value[2] * axis[2];
  return add(
    add(multiply(value, cosine), multiply(cross(axis, value), sine)),
    multiply(axis, dot * (1 - cosine)),
  );
}

function taper(progress: number, start: number, end: number): number {
  const startValue = start <= 0 ? 1 : Math.min(1, progress / start);
  const endValue = end <= 0 ? 1 : Math.min(1, (1 - progress) / end);
  return startValue * endValue;
}

export function buildCharacterGeometryStrokeMesh(
  stroke: CharacterGeometryStroke,
): CharacterGeometryStrokeMesh {
  const validated = validateCharacterGeometryStrokeDocument({ version: 1, strokes: [stroke] }).strokes[0]!;
  if (validated.status !== "valid") {
    throw new CharacterGeometryStrokeError("GEOMETRY_STROKE_REPROJECTION_REQUIRED", "표면 구조가 바뀐 입체선은 원본을 보존하고 메시 생성을 중지해요.");
  }
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const lengths: number[] = [];
  let travelled = 0;
  validated.points.forEach((point, index) => {
    if (index > 0) travelled += distance(validated.points[index - 1]!.anchor.position, point.anchor.position);
    lengths.push(travelled);
  });
  const total = Math.max(EPSILON, travelled);
  const roundSegments = 12;
  validated.points.forEach((point, index) => {
    const before = validated.points[Math.max(0, index - 1)]!.anchor.position;
    const after = validated.points[Math.min(validated.points.length - 1, index + 1)]!.anchor.position;
    const tangent = normalize(subtract(after, before));
    const normalHint = point.anchor.normal ?? [0, 0, 1];
    let side = normalize(cross(tangent, normalize(normalHint)), [1, 0, 0]);
    side = normalize(rotate(side, tangent, point.twist), side);
    const progress = index / Math.max(1, validated.points.length - 1);
    const pressure = 1 + (point.pressure - 0.5) * 2 * validated.style.pressureWidth;
    const halfWidth = validated.style.baseWidth * point.width
      * taper(progress, validated.style.taperStart, validated.style.taperEnd)
      * Math.max(0.05, pressure) / 2;
    const centre = point.anchor.position;
    const left = subtract(centre, multiply(side, halfWidth));
    const right = add(centre, multiply(side, halfWidth));
    const normal = normalize(cross(side, tangent), normalize(normalHint));
    const u = lengths[index]! / total;
    if (validated.style.profile === "round") {
      for (let radial = 0; radial <= roundSegments; radial += 1) {
        const angle = radial / roundSegments * Math.PI * 2;
        const outward = add(multiply(side, Math.cos(angle)), multiply(normal, Math.sin(angle)));
        positions.push(...add(centre, multiply(outward, halfWidth)));
        normals.push(...outward);
        uvs.push(u, radial / roundSegments);
        if (index < validated.points.length - 1 && radial < roundSegments) {
          const offset = index * (roundSegments + 1) + radial;
          const next = offset + roundSegments + 1;
          indices.push(offset, next, offset + 1, next, next + 1, offset + 1);
        }
      }
      return;
    }
    positions.push(...left, ...right);
    normals.push(...normal, ...normal);
    uvs.push(u, 0, u, 1);
    if (index < validated.points.length - 1) {
      const offset = index * 2;
      indices.push(offset, offset + 2, offset + 1, offset + 2, offset + 3, offset + 1);
    }
  });
  return Object.freeze({
    positions: new Float32Array(positions),
    normals: new Float32Array(normals),
    uvs: new Float32Array(uvs),
    indices: new Uint32Array(indices),
  });
}

export function markCharacterGeometryStrokeTopology(
  document: CharacterGeometryStrokeDocument,
  topologyRevision: string,
): CharacterGeometryStrokeDocument {
  return validateCharacterGeometryStrokeDocument({
    version: 1,
    strokes: document.strokes.map((stroke) => ({
      ...stroke,
      status: stroke.points.some((point) =>
        point.anchor.kind === "surface" && point.anchor.topologyRevision !== topologyRevision
      ) ? "needs-reprojection" : stroke.status === "orphaned" ? "orphaned" : "valid",
    })),
  });
}
