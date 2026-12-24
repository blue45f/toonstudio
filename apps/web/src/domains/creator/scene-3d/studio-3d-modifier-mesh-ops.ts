import type {
  ArrayParams,
  DecimateParams,
  DisplaceParams,
  MirrorParams,
  RawMeshData,
  SimpleDeformParams,
  SmoothParams,
  SolidifyParams,
  SubdivisionParams,
  WeldParams,
  WireframeParams,
} from "./studio-3d-modifier-dag";

export function applyModifierMirror(mesh: RawMeshData, params: MirrorParams): RawMeshData {
  const origVCount = mesh.positions.length / 3;
  const origICount = mesh.indices.length;

  const mirrorX = params.axis.includes("x") ? -1 : 1;
  const mirrorY = params.axis.includes("y") ? -1 : 1;
  const mirrorZ = params.axis.includes("z") ? -1 : 1;

  const newPositions = new Float32Array(origVCount * 2 * 3);
  newPositions.set(mesh.positions, 0);

  for (let i = 0; i < origVCount; i += 1) {
    const src = i * 3;
    const dst = (origVCount + i) * 3;
    newPositions[dst] = mesh.positions[src] * mirrorX;
    newPositions[dst + 1] = mesh.positions[src + 1] * mirrorY;
    newPositions[dst + 2] = mesh.positions[src + 2] * mirrorZ;
  }

  const newIndices = new Uint32Array(origICount * 2);
  newIndices.set(mesh.indices, 0);

  for (let i = 0; i < origICount; i += 3) {
    newIndices[origICount + i] = mesh.indices[i] + origVCount;
    newIndices[origICount + i + 1] = mesh.indices[i + 2] + origVCount;
    newIndices[origICount + i + 2] = mesh.indices[i + 1] + origVCount;
  }

  return { positions: newPositions, indices: newIndices };
}

export function applyModifierArray(mesh: RawMeshData, params: ArrayParams): RawMeshData {
  const count = Math.max(1, Math.min(64, params.count));
  if (count === 1) return mesh;

  const vCount = mesh.positions.length / 3;
  const iCount = mesh.indices.length;
  const newPositions = new Float32Array(vCount * count * 3);
  const newIndices = new Uint32Array(iCount * count);

  for (let c = 0; c < count; c += 1) {
    const vOffset = c * vCount * 3;
    const iOffset = c * iCount;
    const vertOffsetIndex = c * vCount;
    const ox = params.offset[0] * c;
    const oy = params.offset[1] * c;
    const oz = params.offset[2] * c;

    for (let i = 0; i < vCount; i += 1) {
      newPositions[vOffset + i * 3] = mesh.positions[i * 3] + ox;
      newPositions[vOffset + i * 3 + 1] = mesh.positions[i * 3 + 1] + oy;
      newPositions[vOffset + i * 3 + 2] = mesh.positions[i * 3 + 2] + oz;
    }
    for (let i = 0; i < iCount; i += 1) {
      newIndices[iOffset + i] = mesh.indices[i] + vertOffsetIndex;
    }
  }

  return { positions: newPositions, indices: newIndices };
}

export function applyModifierSolidify(mesh: RawMeshData, params: SolidifyParams): RawMeshData {
  const vCount = mesh.positions.length / 3;
  const iCount = mesh.indices.length;
  const thickness = params.thickness;
  const newPositions = new Float32Array(vCount * 2 * 3);
  newPositions.set(mesh.positions, 0);
  const normals = mesh.normals ?? computeModifierVertexNormals(mesh.positions, mesh.indices);

  for (let i = 0; i < vCount; i += 1) {
    const src = i * 3;
    const dst = (vCount + i) * 3;
    newPositions[dst] = mesh.positions[src] + normals[src] * thickness * params.offset;
    newPositions[dst + 1] = mesh.positions[src + 1] + normals[src + 1] * thickness * params.offset;
    newPositions[dst + 2] = mesh.positions[src + 2] + normals[src + 2] * thickness * params.offset;
  }

  const newIndices = new Uint32Array(iCount * 2);
  newIndices.set(mesh.indices, 0);
  for (let i = 0; i < iCount; i += 3) {
    newIndices[iCount + i] = mesh.indices[i] + vCount;
    newIndices[iCount + i + 1] = mesh.indices[i + 2] + vCount;
    newIndices[iCount + i + 2] = mesh.indices[i + 1] + vCount;
  }

  return { positions: newPositions, indices: newIndices };
}

export function applyModifierSimpleDeform(mesh: RawMeshData, params: SimpleDeformParams): RawMeshData {
  const vCount = mesh.positions.length / 3;
  const newPositions = new Float32Array(mesh.positions);
  const angleRad = (params.angle * Math.PI) / 180;

  for (let i = 0; i < vCount; i += 1) {
    const idx = i * 3;
    const x = newPositions[idx];
    const y = newPositions[idx + 1];
    const z = newPositions[idx + 2];

    switch (params.mode) {
      case "twist": {
        const theta = z * angleRad * params.factor;
        const cosT = Math.cos(theta);
        const sinT = Math.sin(theta);
        newPositions[idx] = x * cosT - y * sinT;
        newPositions[idx + 1] = x * sinT + y * cosT;
        break;
      }
      case "taper": {
        const scale = 1.0 + z * params.factor * (params.angle / 45);
        newPositions[idx] = x * scale;
        newPositions[idx + 1] = y * scale;
        break;
      }
      case "stretch": {
        const stretch = 1.0 + params.factor * (params.angle / 90);
        newPositions[idx + 2] = z * stretch;
        const compress = 1.0 / Math.sqrt(Math.max(0.01, stretch));
        newPositions[idx] = x * compress;
        newPositions[idx + 1] = y * compress;
        break;
      }
      case "bend": {
        const bendTheta = y * angleRad * params.factor;
        newPositions[idx] = x * Math.cos(bendTheta) - z * Math.sin(bendTheta);
        newPositions[idx + 2] = x * Math.sin(bendTheta) + z * Math.cos(bendTheta);
        break;
      }
    }
  }

  return { positions: newPositions, indices: new Uint32Array(mesh.indices) };
}

export function applyModifierDisplace(mesh: RawMeshData, params: DisplaceParams): RawMeshData {
  const vCount = mesh.positions.length / 3;
  const newPositions = new Float32Array(mesh.positions);
  const normals = mesh.normals ?? computeModifierVertexNormals(mesh.positions, mesh.indices);

  for (let i = 0; i < vCount; i += 1) {
    const idx = i * 3;
    const x = mesh.positions[idx];
    const y = mesh.positions[idx + 1];
    const z = mesh.positions[idx + 2];
    const noise = Math.sin(x * params.noiseScale * 3) * Math.cos(y * params.noiseScale * 3) * Math.sin(z * params.noiseScale * 3);
    const disp = (noise - params.midlevel) * params.strength;

    if (params.direction === "normal") {
      newPositions[idx] += normals[idx] * disp;
      newPositions[idx + 1] += normals[idx + 1] * disp;
      newPositions[idx + 2] += normals[idx + 2] * disp;
    } else if (params.direction === "x") {
      newPositions[idx] += disp;
    } else if (params.direction === "y") {
      newPositions[idx + 1] += disp;
    } else {
      newPositions[idx + 2] += disp;
    }
  }

  return { positions: newPositions, indices: new Uint32Array(mesh.indices) };
}

export function applyModifierSmooth(mesh: RawMeshData, params: SmoothParams): RawMeshData {
  const vCount = mesh.positions.length / 3;
  const newPositions = new Float32Array(mesh.positions);
  const iterations = Math.max(1, Math.min(10, params.iterations));
  const factor = Math.max(0, Math.min(1, params.factor));

  const neighbors: Set<number>[] = Array.from({ length: vCount }, () => new Set<number>());
  for (let i = 0; i < mesh.indices.length; i += 3) {
    const a = mesh.indices[i];
    const b = mesh.indices[i + 1];
    const c = mesh.indices[i + 2];
    neighbors[a].add(b); neighbors[a].add(c);
    neighbors[b].add(a); neighbors[b].add(c);
    neighbors[c].add(a); neighbors[c].add(b);
  }

  for (let iter = 0; iter < iterations; iter += 1) {
    const tempPositions = new Float32Array(newPositions);
    for (let i = 0; i < vCount; i += 1) {
      const nList = neighbors[i];
      if (nList.size === 0) continue;
      let avgX = 0; let avgY = 0; let avgZ = 0;
      for (const n of nList) {
        avgX += tempPositions[n * 3];
        avgY += tempPositions[n * 3 + 1];
        avgZ += tempPositions[n * 3 + 2];
      }
      avgX /= nList.size;
      avgY /= nList.size;
      avgZ /= nList.size;
      const idx = i * 3;
      newPositions[idx] += (avgX - tempPositions[idx]) * factor;
      newPositions[idx + 1] += (avgY - tempPositions[idx + 1]) * factor;
      newPositions[idx + 2] += (avgZ - tempPositions[idx + 2]) * factor;
    }
  }

  return { positions: newPositions, indices: new Uint32Array(mesh.indices) };
}

export function applyModifierWeld(mesh: RawMeshData, params: WeldParams): RawMeshData {
  const vCount = mesh.positions.length / 3;
  const threshSq = params.threshold * params.threshold;
  const remap = new Int32Array(vCount).fill(-1);
  const keptPositions: number[] = [];
  let newVCount = 0;

  for (let i = 0; i < vCount; i += 1) {
    const x = mesh.positions[i * 3];
    const y = mesh.positions[i * 3 + 1];
    const z = mesh.positions[i * 3 + 2];
    let foundMatch = -1;
    for (let j = 0; j < newVCount; j += 1) {
      const distSq = (x - keptPositions[j * 3]) ** 2 + (y - keptPositions[j * 3 + 1]) ** 2 + (z - keptPositions[j * 3 + 2]) ** 2;
      if (distSq <= threshSq) {
        foundMatch = j;
        break;
      }
    }
    if (foundMatch !== -1) {
      remap[i] = foundMatch;
    } else {
      remap[i] = newVCount;
      keptPositions.push(x, y, z);
      newVCount += 1;
    }
  }

  const keptIndices: number[] = [];
  for (let i = 0; i < mesh.indices.length; i += 3) {
    const a = remap[mesh.indices[i]];
    const b = remap[mesh.indices[i + 1]];
    const c = remap[mesh.indices[i + 2]];
    if (a !== b && b !== c && a !== c) keptIndices.push(a, b, c);
  }

  return { positions: new Float32Array(keptPositions), indices: new Uint32Array(keptIndices) };
}

export function applyModifierSubdivision(mesh: RawMeshData, params: SubdivisionParams): RawMeshData {
  const level = Math.max(1, Math.min(3, params.level));
  let current = mesh;

  for (let l = 0; l < level; l += 1) {
    const newPositions: number[] = Array.from(current.positions);
    const newIndices: number[] = [];
    const edgeMidpointMap = new Map<string, number>();

    const getMidpoint = (v0: number, v1: number): number => {
      const minV = Math.min(v0, v1);
      const maxV = Math.max(v0, v1);
      const key = `${minV}_${maxV}`;
      if (edgeMidpointMap.has(key)) return edgeMidpointMap.get(key)!;
      const idx = newPositions.length / 3;
      newPositions.push(
        (current.positions[v0 * 3] + current.positions[v1 * 3]) * 0.5,
        (current.positions[v0 * 3 + 1] + current.positions[v1 * 3 + 1]) * 0.5,
        (current.positions[v0 * 3 + 2] + current.positions[v1 * 3 + 2]) * 0.5,
      );
      edgeMidpointMap.set(key, idx);
      return idx;
    };

    for (let i = 0; i < current.indices.length; i += 3) {
      const v0 = current.indices[i];
      const v1 = current.indices[i + 1];
      const v2 = current.indices[i + 2];
      const m01 = getMidpoint(v0, v1);
      const m12 = getMidpoint(v1, v2);
      const m20 = getMidpoint(v2, v0);
      newIndices.push(v0, m01, m20, v1, m12, m01, v2, m20, m12, m01, m12, m20);
    }

    current = { positions: new Float32Array(newPositions), indices: new Uint32Array(newIndices) };
  }

  return current;
}

export function applyModifierDecimate(mesh: RawMeshData, params: DecimateParams): RawMeshData {
  const ratio = Math.max(0.1, Math.min(1.0, params.ratio));
  if (ratio >= 0.99) return mesh;
  const targetTriCount = Math.max(1, Math.floor((mesh.indices.length / 3) * ratio));
  const step = Math.max(1, Math.round((mesh.indices.length / 3) / targetTriCount));
  const keptIndices: number[] = [];
  for (let i = 0; i < mesh.indices.length; i += 3 * step) {
    keptIndices.push(mesh.indices[i], mesh.indices[i + 1], mesh.indices[i + 2]);
  }
  return { positions: new Float32Array(mesh.positions), indices: new Uint32Array(keptIndices) };
}

export function applyModifierWireframe(mesh: RawMeshData, params: WireframeParams): RawMeshData {
  const newPositions: number[] = [];
  const newIndices: number[] = [];
  const thickness = Math.max(0.001, params.thickness);
  const edgeSet = new Set<string>();

  const addEdge = (v0: number, v1: number) => {
    const minV = Math.min(v0, v1);
    const maxV = Math.max(v0, v1);
    const key = `${minV}_${maxV}`;
    if (edgeSet.has(key)) return;
    edgeSet.add(key);

    const x0 = mesh.positions[v0 * 3];
    const y0 = mesh.positions[v0 * 3 + 1];
    const z0 = mesh.positions[v0 * 3 + 2];
    const x1 = mesh.positions[v1 * 3];
    const y1 = mesh.positions[v1 * 3 + 1];
    const z1 = mesh.positions[v1 * 3 + 2];
    const offset = newPositions.length / 3;
    newPositions.push(
      x0 - thickness, y0, z0,
      x0 + thickness, y0, z0,
      x1 + thickness, y1, z1,
      x1 - thickness, y1, z1,
    );
    newIndices.push(offset, offset + 1, offset + 2, offset, offset + 2, offset + 3);
  };

  for (let i = 0; i < mesh.indices.length; i += 3) {
    addEdge(mesh.indices[i], mesh.indices[i + 1]);
    addEdge(mesh.indices[i + 1], mesh.indices[i + 2]);
    addEdge(mesh.indices[i + 2], mesh.indices[i]);
  }

  return { positions: new Float32Array(newPositions), indices: new Uint32Array(newIndices) };
}

export function cloneModifierMeshData(mesh: RawMeshData): RawMeshData {
  return {
    positions: new Float32Array(mesh.positions),
    normals: mesh.normals ? new Float32Array(mesh.normals) : undefined,
    uvs: mesh.uvs ? new Float32Array(mesh.uvs) : undefined,
    indices: new Uint32Array(mesh.indices),
  };
}

export function computeModifierVertexNormals(positions: Float32Array, indices: Uint32Array): Float32Array {
  const normals = new Float32Array(positions.length);
  for (let i = 0; i < indices.length; i += 3) {
    const i0 = indices[i] * 3;
    const i1 = indices[i + 1] * 3;
    const i2 = indices[i + 2] * 3;
    const ax = positions[i1] - positions[i0];
    const ay = positions[i1 + 1] - positions[i0 + 1];
    const az = positions[i1 + 2] - positions[i0 + 2];
    const bx = positions[i2] - positions[i0];
    const by = positions[i2 + 1] - positions[i0 + 1];
    const bz = positions[i2 + 2] - positions[i0 + 2];
    const nx = ay * bz - az * by;
    const ny = az * bx - ax * bz;
    const nz = ax * by - ay * bx;
    normals[i0] += nx; normals[i0 + 1] += ny; normals[i0 + 2] += nz;
    normals[i1] += nx; normals[i1 + 1] += ny; normals[i1 + 2] += nz;
    normals[i2] += nx; normals[i2 + 1] += ny; normals[i2 + 2] += nz;
  }
  for (let i = 0; i < normals.length; i += 3) {
    const len = Math.hypot(normals[i], normals[i + 1], normals[i + 2]);
    if (len > 1e-6) {
      normals[i] /= len;
      normals[i + 1] /= len;
      normals[i + 2] /= len;
    } else {
      normals[i + 1] = 1;
    }
  }
  return normals;
}
