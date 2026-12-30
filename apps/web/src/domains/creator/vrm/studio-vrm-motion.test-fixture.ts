export function glb(doc: unknown, binary = new Uint8Array(0)): Uint8Array<ArrayBuffer> {
  const json = new TextEncoder().encode(JSON.stringify(doc));
  const padded = Math.ceil(json.byteLength / 4) * 4;
  const binStart = 20 + padded;
  const bytes = new Uint8Array(binStart + (binary.byteLength ? 8 + binary.byteLength : 0));
  const data = new DataView(bytes.buffer);
  data.setUint32(0, 0x46546c67, true);
  data.setUint32(4, 2, true);
  data.setUint32(8, bytes.byteLength, true);
  data.setUint32(12, padded, true);
  data.setUint32(16, 0x4e4f534a, true);
  bytes.fill(0x20, 20, binStart);
  bytes.set(json, 20);
  if (binary.byteLength) {
    data.setUint32(binStart, binary.byteLength, true);
    data.setUint32(binStart + 4, 0x004e4942, true);
    bytes.set(binary, binStart + 8);
  }
  return bytes;
}

type Node = { children?: number[]; rotation?: number[]; translation?: number[] };
type View = { buffer: number; byteOffset: number; byteLength: number; byteStride?: number };
type Accessor = { type: string; count: number; bufferView: number; byteOffset?: number; componentType: number; normalized?: boolean };
type Sampler = { input: number; output: number; interpolation?: string };
type Channel = { sampler: number; target: { node: number; path: string } };

export function motion(names: string[] = ["hips"]) {
  const humanBones: Record<string, { node: number }> = {};
  const nodes: Node[] = names.map((name, node) => {
    if (name) humanBones[name] = { node };
    return {};
  });
  const values: number[] = [];
  const views: View[] = [];
  const accessors: Accessor[] = [];
  const samplers: Sampler[] = [];
  const channels: Channel[] = [];
  const doc = {
    asset: { version: "2.0" },
    extensions: { VRMC_vrm_animation: { specVersion: "1.0", humanoid: { humanBones } } },
    nodes, bufferViews: views, accessors, animations: [{ channels, samplers }],
  };
  function add(data: number[], type: string, count: number) {
    const bufferView = views.length;
    views.push({ buffer: 0, byteOffset: values.length * 4, byteLength: data.length * 4 });
    values.push(...data);
    return accessors.push({ bufferView, type, count, componentType: 5126 }) - 1;
  }
  function track(node: number, times: number[], rows: number[][], interpolation?: string, path = "rotation") {
    const input = add(times, "SCALAR", times.length);
    const output = add(rows.flat(), path === "rotation" ? "VEC4" : "VEC3", rows.length);
    const sampler = samplers.push({ input, output, interpolation }) - 1;
    channels.push({ sampler, target: { node, path } });
  }
  function file() {
    const data = new Uint8Array(new Float32Array(values).buffer);
    return new File([glb({ ...doc, buffers: [{ byteLength: data.length }] }, data)], "pose.vrma");
  }
  return { nodes, humanBones, channels, samplers, accessors, views, values, doc, track, file };
}
