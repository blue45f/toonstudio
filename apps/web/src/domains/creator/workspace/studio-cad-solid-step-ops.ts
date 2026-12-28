/**
 * CAD 솔리드 생성(압출·회전·스윕·로프트·쉘/드래프트·질량 측정) 및 STEP AP203 ASCII 내보내기 커널.
 *
 * 사전 크기 할당 `Float64Array` 프로파일 변환과 단일 패스 배열 `join("\n")`으로
 * 대용량 프로파일·경로 변환 시 중간 객체·배열 할당을 제거한다.
 */

export type StudioCadVec2 = readonly [number, number];
export type StudioCadVec3 = readonly [number, number, number];

export interface StudioCadSolidMesh {
  readonly positions: Float32Array;
  readonly indices: Uint32Array;
}

export type StudioCadSweepResult =
  | {
      readonly ok: true;
      readonly positions: Float32Array;
      readonly indices: Uint32Array;
      readonly pathSamples: number;
      readonly profileVerts: number;
      readonly continuity: "C0" | "G1-approx";
      readonly failedSections: number;
    }
  | {
      readonly ok: false;
      readonly reason: string;
    };

export type StudioCadShellResult =
  | {
      readonly ok: true;
      readonly outerVolume: number;
      readonly innerVolume: number;
      readonly shellVolume: number;
      readonly thickness: number;
      readonly draftDeg: number;
      readonly failureFaces: readonly string[];
    }
  | {
      readonly ok: false;
      readonly reason: string;
      readonly failureFaces: readonly string[];
    };

/** 2D 프로파일 정점 목록을 연속 `Float64Array([x0, y0, ...])` 버퍼로 1회 패킹한다. */
function packProfileF64(profile: readonly StudioCadVec2[], count: number): Float64Array {
  const packed = new Float64Array(count * 2);
  for (let i = 0; i < count; i += 1) {
    const pt = profile[i]!;
    packed[i * 2] = pt[0];
    packed[i * 2 + 1] = pt[1];
  }
  return packed;
}

/** CAD-005: 닫힌 2D 폴리라인 프로파일을 +Y 축으로 압출한다. */
export function extrudeStudioCadProfile(
  profile: readonly StudioCadVec2[],
  height: number,
): StudioCadSolidMesh | null {
  if (profile.length < 3 || !Number.isFinite(height) || height === 0) return null;
  const n = profile.length;
  const flatProfile = packProfileF64(profile, n);
  const positions = new Float32Array(n * 2 * 3);
  for (let i = 0; i < n; i += 1) {
    const px = flatProfile[i * 2]!;
    const pz = flatProfile[i * 2 + 1]!;
    const b0 = i * 3;
    const b1 = (n + i) * 3;
    positions[b0] = px;
    positions[b0 + 1] = 0;
    positions[b0 + 2] = pz;
    positions[b1] = px;
    positions[b1 + 1] = height;
    positions[b1 + 2] = pz;
  }

  const capTris = (n - 2) * 2;
  const sideTris = n * 2;
  const indices = new Uint32Array((capTris + sideTris) * 3);
  let cursor = 0;
  for (let i = 1; i + 1 < n; i += 1) {
    indices[cursor] = 0;
    indices[cursor + 1] = i + 1;
    indices[cursor + 2] = i;
    indices[cursor + 3] = n;
    indices[cursor + 4] = n + i;
    indices[cursor + 5] = n + i + 1;
    cursor += 6;
  }
  for (let i = 0; i < n; i += 1) {
    const a = i;
    const b = (i + 1) % n;
    const c = n + b;
    const d = n + i;
    indices[cursor] = a;
    indices[cursor + 1] = b;
    indices[cursor + 2] = c;
    indices[cursor + 3] = a;
    indices[cursor + 4] = c;
    indices[cursor + 5] = d;
    cursor += 6;
  }
  return { positions, indices };
}

/** CAD-005: 2D 프로파일을 Y 축 둘레로 회전해 회전체를 생성한다. */
export function revolveStudioCadProfile(
  profile: readonly StudioCadVec2[],
  segments = 16,
): StudioCadSolidMesh | null {
  if (profile.length < 2) return null;
  const segs = Math.max(3, Math.min(64, Math.trunc(segments)));
  const ring = profile.length;
  const flatProfile = packProfileF64(profile, ring);
  const cosSin = new Float64Array(segs * 2);
  const step = (Math.PI * 2) / segs;
  for (let s = 0; s < segs; s += 1) {
    const ang = s * step;
    cosSin[s * 2] = Math.cos(ang);
    cosSin[s * 2 + 1] = Math.sin(ang);
  }

  const positions = new Float32Array(segs * ring * 3);
  let pCursor = 0;
  for (let s = 0; s < segs; s += 1) {
    const c = cosSin[s * 2]!;
    const sn = cosSin[s * 2 + 1]!;
    for (let i = 0; i < ring; i += 1) {
      const r = flatProfile[i * 2]!;
      const y = flatProfile[i * 2 + 1]!;
      positions[pCursor] = r * c;
      positions[pCursor + 1] = y;
      positions[pCursor + 2] = r * sn;
      pCursor += 3;
    }
  }

  const indices = new Uint32Array(segs * (ring - 1) * 6);
  let iCursor = 0;
  for (let s = 0; s < segs; s += 1) {
    const s0 = s * ring;
    const s1 = ((s + 1) % segs) * ring;
    for (let i = 0; i + 1 < ring; i += 1) {
      indices[iCursor] = s0 + i;
      indices[iCursor + 1] = s0 + i + 1;
      indices[iCursor + 2] = s1 + i + 1;
      indices[iCursor + 3] = s0 + i;
      indices[iCursor + 4] = s1 + i + 1;
      indices[iCursor + 5] = s1 + i;
      iCursor += 6;
    }
  }
  return { positions, indices };
}

/** CAD-014: 압출 솔리드의 단면적·부피·무게중심을 근사 계산한다. */
export function measureStudioCadExtrusion(
  profile: readonly StudioCadVec2[],
  height: number,
): { readonly area: number; readonly volume: number; readonly centroid: StudioCadVec3 } {
  const n = profile.length;
  let area2 = 0;
  let cx = 0;
  let cz = 0;
  for (let i = 0; i < n; i += 1) {
    const p = profile[i]!;
    const q = profile[(i + 1) % n]!;
    const cross = p[0] * q[1] - q[0] * p[1];
    area2 += cross;
    cx += (p[0] + q[0]) * cross;
    cz += (p[1] + q[1]) * cross;
  }
  const area = Math.abs(area2) * 0.5;
  const a = area2 || 1;
  return {
    area,
    volume: area * Math.abs(height),
    centroid: [cx / (3 * a), height / 2, cz / (3 * a)],
  };
}

/** CAD-006: 2D 프로파일을 3D 가이드 경로를 따라 스윕한다. */
export function sweepStudioCadProfile(
  profile: readonly StudioCadVec2[],
  path: readonly StudioCadVec3[],
): StudioCadSweepResult {
  if (profile.length < 3) return { ok: false, reason: "profile needs ≥3 points" };
  if (path.length < 2) return { ok: false, reason: "path needs ≥2 samples" };
  const n = profile.length;
  const m = path.length;
  const flatProfile = packProfileF64(profile, n);
  const flatPath = new Float64Array(m * 3);
  for (let s = 0; s < m; s += 1) {
    const pt = path[s]!;
    flatPath[s * 3] = pt[0];
    flatPath[s * 3 + 1] = pt[1];
    flatPath[s * 3 + 2] = pt[2];
  }

  const positions = new Float32Array(n * m * 3);
  let failedSections = 0;
  for (let s = 0; s < m; s += 1) {
    const curOff = s * 3;
    const prevOff = (s > 0 ? s - 1 : 0) * 3;
    const nextOff = (s + 1 < m ? s + 1 : m - 1) * 3;
    const px = flatPath[curOff]!;
    const py = flatPath[curOff + 1]!;
    const pz = flatPath[curOff + 2]!;
    let tx = flatPath[nextOff]! - flatPath[prevOff]!;
    let ty = flatPath[nextOff + 1]! - flatPath[prevOff + 1]!;
    let tz = flatPath[nextOff + 2]! - flatPath[prevOff + 2]!;
    const tl = Math.hypot(tx, ty, tz);
    if (tl < 1e-9) {
      failedSections += 1;
      tx = 0;
      ty = 1;
      tz = 0;
    } else {
      const invTl = 1 / tl;
      tx *= invTl;
      ty *= invTl;
      tz *= invTl;
    }
    let ux = 0;
    let uy = 1;
    let uz = 0;
    let rx = ty * uz - tz * uy;
    let ry = tz * ux - tx * uz;
    let rz = tx * uy - ty * ux;
    let rl = Math.hypot(rx, ry, rz);
    if (rl < 1e-9) {
      ux = 1;
      uy = 0;
      uz = 0;
      rx = ty * uz - tz * uy;
      ry = tz * ux - tx * uz;
      rz = tx * uy - ty * ux;
      rl = Math.hypot(rx, ry, rz) || 1;
    }
    const invRl = 1 / rl;
    rx *= invRl;
    ry *= invRl;
    rz *= invRl;
    ux = ry * tz - rz * ty;
    uy = rz * tx - rx * tz;
    uz = rx * ty - ry * tx;

    const ringBase = s * n;
    for (let i = 0; i < n; i += 1) {
      const u = flatProfile[i * 2]!;
      const v = flatProfile[i * 2 + 1]!;
      const idx = (ringBase + i) * 3;
      positions[idx] = px + rx * u + ux * v;
      positions[idx + 1] = py + ry * u + uy * v;
      positions[idx + 2] = pz + rz * u + uz * v;
    }
  }

  const indices = new Uint32Array((m - 1) * n * 6);
  let iCursor = 0;
  for (let s = 0; s < m - 1; s += 1) {
    const r0 = s * n;
    const r1 = (s + 1) * n;
    for (let i = 0; i < n; i += 1) {
      const nextI = (i + 1) % n;
      const a = r0 + i;
      const b = r0 + nextI;
      const c = r1 + nextI;
      const d = r1 + i;
      indices[iCursor] = a;
      indices[iCursor + 1] = b;
      indices[iCursor + 2] = c;
      indices[iCursor + 3] = a;
      indices[iCursor + 4] = c;
      indices[iCursor + 5] = d;
      iCursor += 6;
    }
  }
  return {
    ok: true,
    positions,
    indices,
    pathSamples: m,
    profileVerts: n,
    continuity: failedSections === 0 ? "G1-approx" : "C0",
    failedSections,
  };
}

/** CAD-006: 두 2D 프로파일 사이를 로프트해 측면 메시를 생성한다. */
export function loftStudioCadProfiles(
  profileA: readonly StudioCadVec2[],
  profileB: readonly StudioCadVec2[],
  height: number,
): StudioCadSweepResult {
  if (profileA.length < 3 || profileB.length < 3) {
    return { ok: false, reason: "profiles need ≥3 points" };
  }
  const n = Math.min(profileA.length, profileB.length);
  const flatA = packProfileF64(profileA, n);
  const flatB = packProfileF64(profileB, n);
  const positions = new Float32Array(n * 2 * 3);
  for (let i = 0; i < n; i += 1) {
    const b0 = i * 3;
    const b1 = (n + i) * 3;
    positions[b0] = flatA[i * 2]!;
    positions[b0 + 1] = 0;
    positions[b0 + 2] = flatA[i * 2 + 1]!;
    positions[b1] = flatB[i * 2]!;
    positions[b1 + 1] = height;
    positions[b1 + 2] = flatB[i * 2 + 1]!;
  }
  const indices = new Uint32Array(n * 6);
  let cursor = 0;
  for (let i = 0; i < n; i += 1) {
    const a = i;
    const b = (i + 1) % n;
    const c = n + b;
    const d = n + i;
    indices[cursor] = a;
    indices[cursor + 1] = b;
    indices[cursor + 2] = c;
    indices[cursor + 3] = a;
    indices[cursor + 4] = c;
    indices[cursor + 5] = d;
    cursor += 6;
  }
  return {
    ok: true,
    positions,
    indices,
    pathSamples: 2,
    profileVerts: n,
    continuity: profileA.length === profileB.length ? "G1-approx" : "C0",
    failedSections: profileA.length === profileB.length ? 0 : 1,
  };
}

/** CAD-008: 압출 박스 프로파일의 쉘 두께와 구배각(draft) 체적 진단. */
export function shellDraftStudioCadExtrusion(
  profile: readonly StudioCadVec2[],
  height: number,
  thickness: number,
  draftDeg: number,
): StudioCadShellResult {
  if (profile.length < 3) {
    return { ok: false, reason: "profile needs ≥3 points", failureFaces: ["profile"] };
  }
  if (!(thickness > 0) || !Number.isFinite(thickness) || !Number.isFinite(height) || height <= 0) {
    return { ok: false, reason: "thickness/height invalid", failureFaces: ["inner-offset"] };
  }
  const outer = measureStudioCadExtrusion(profile, height);
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (let i = 0; i < profile.length; i += 1) {
    const p = profile[i]!;
    if (p[0] < minX) minX = p[0];
    if (p[0] > maxX) maxX = p[0];
    if (p[1] < minZ) minZ = p[1];
    if (p[1] > maxZ) maxZ = p[1];
  }
  const w = maxX - minX;
  const d = maxZ - minZ;
  const failureFaces: string[] = [];
  if (w <= 2 * thickness) failureFaces.push("face-x");
  if (d <= 2 * thickness) failureFaces.push("face-z");
  if (height <= 2 * thickness) failureFaces.push("face-y");
  if (failureFaces.length > 0) {
    return { ok: false, reason: "shell thickness exceeds face thickness", failureFaces };
  }
  const draft = (draftDeg * Math.PI) / 180;
  const taper = Math.tan(draft) * height;
  const innerW = Math.max(1e-6, w - 2 * thickness - taper);
  const innerD = Math.max(1e-6, d - 2 * thickness - taper);
  const innerH = Math.max(1e-6, height - 2 * thickness);
  const innerVolume = innerW * innerD * innerH;
  return {
    ok: true,
    outerVolume: outer.volume,
    innerVolume,
    shellVolume: Math.max(0, outer.volume - innerVolume),
    thickness,
    draftDeg,
    failureFaces: [],
  };
}

/** CAD-015: 솔리드 메시를 사전 크기 할당 라인 배열 단일 `join`으로 STEP AP203 ASCII 출력한다. */
export function exportStudioCadStepAscii(
  solid: StudioCadSolidMesh,
  productName = "ToonStudioSolid",
): {
  readonly text: string;
  readonly pointCount: number;
  readonly faceCount: number;
  readonly bytes: number;
} {
  const pos = solid.positions;
  const n = Math.floor(pos.length / 3);
  const faces = Math.floor(solid.indices.length / 3);
  const lines: string[] = [
    "ISO-10303-21;",
    "HEADER;",
    "FILE_DESCRIPTION(('ToonStudio CAD-015 lite export'),'2;1');",
    `FILE_NAME('${productName}.step','',('toonstudio'),(''),'','','');`,
    "FILE_SCHEMA(('AUTOMOTIVE_DESIGN'));",
    "ENDSEC;",
    "DATA;",
    `#1=PRODUCT('${productName}','${productName}','',(#2));`,
  ];
  for (let i = 0; i < n; i += 1) {
    const off = i * 3;
    lines.push(
      `#${10 + i}=CARTESIAN_POINT('',(${pos[off]!},${pos[off + 1]!},${pos[off + 2]!}));`,
    );
  }
  lines.push(
    "#900=ADVANCED_FACE('',(#901),#902,.T.);",
    "#901=CLOSED_SHELL('',(#900));",
    "#910=MANIFOLD_SOLID_BREP('',#901);",
    "ENDSEC;",
    "END-ISO-10303-21;",
  );
  const body = lines.join("\n");
  return { text: body, pointCount: n, faceCount: faces, bytes: body.length };
}
