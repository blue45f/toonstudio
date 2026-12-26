export interface MockDraw {
  entryPoint: string;
  vertexCount: number;
  instanceCount: number;
  pass: number;
}

export interface MockIndirectDraw {
  entryPoint: string;
  kind: "indirect" | "indexed-indirect";
  indirectBuffer: string;
  indirectOffset: number;
  vertexOrIndexCount: number;
  instanceCount: number;
  pass: number;
}

export interface MockRenderBundle {
  label: string;
  draws: MockDraw[];
  indirectDraws: MockIndirectDraw[];
}

/** 모의 장치가 흉내 내는 WebGPU 검증 오류. 실 장치에서는 uncapturederror·command buffer 무효화로 나타난다. */
export class MockValidationError extends Error {
  constructor(message: string) {
    super(`mock WebGPU validation: ${message}`);
    this.name = "MockValidationError";
  }
}

export const USAGE_COPY_SRC = 0x0004;
export const USAGE_COPY_DST = 0x0008;
export const USAGE_UNIFORM = 0x0040;
export const USAGE_STORAGE = 0x0080;
export const USAGE_INDIRECT = 0x0100;
export const USAGE_QUERY_RESOLVE = 0x0200;

export interface MockBindGroupLayout {
  label: string;
  entries: {
    binding: number;
    kind: "uniform" | "storage" | "read-only-storage" | "texture" | "sampler" | "storage-texture";
    /** `hasDynamicOffset` — `setBindGroup`이 오프셋을 요구한다. */
    dynamic: boolean;
  }[];
}

export interface MockPipelineLayout {
  label: string;
  bgls: MockBindGroupLayout[];
}

export interface MockBindGroupEntry {
  label: string;
  layout: MockBindGroupLayout;
  buffers: Map<number, MockBuffer>;
  /** 바인딩 시작 오프셋·크기(동적 오프셋 범위 검증용). */
  ranges: Map<number, { offset: number; size: number }>;
  bindings: Set<number>;
}

export interface MockBuffer {
  label: string;
  size: number;
  usage: number;
  data: ArrayBuffer;
  mapped: boolean;
  destroyed: boolean;
  mapCount: number;
  handle: GPUBuffer;
}

export interface MockTexture {
  label: string;
  width: number;
  height: number;
  format: string;
  mipLevelCount: number;
  usage: number;
  destroyed: boolean;
  /** 테스트가 `copyTextureToBuffer` 결과로 쓰일 바이트(레벨 0, 행 길이 width·bpp)를 주입한다. */
  data: Uint8Array | null;
  handle: GPUTexture;
}

export interface MockDispatch {
  entryPoint: string;
  /** dispatch 시점에 설정된 bind group별 동적 오프셋(없으면 null). */
  groupOffsets: (readonly number[] | null)[];
  kind: "direct" | "indirect";
  x: number;
  y: number;
  z: number;
  indirectBuffer: string | null;
  indirectOffset: number;
  /** dispatch 시점 파이프라인의 명시 레이아웃 label(auto 레이아웃이면 null). */
  layoutLabel: string | null;
  /** 몇 번째 compute pass 안에서 기록됐는지. */
  pass: number;
}

export interface MockWrite {
  target: string;
  offset: number;
  size: number;
}

export interface PipelineHandle {
  label: string;
  entryPoint: string;
  kind: "compute" | "render";
  layout: MockPipelineLayout | null;
  layoutLabel: string | null;
  getBindGroupLayout(index: number): GPUBindGroupLayout;
}

export interface MockCommandEncoderContext {
  readonly record: (name: string) => void;
  readonly requireBuffer: (buffer: GPUBuffer) => MockBuffer;
  readonly computePasses: { timestampWrites: boolean }[];
  readonly bgOf: WeakMap<object, MockBindGroupEntry>;
  readonly pipelineOf: WeakMap<object, PipelineHandle>;
  readonly textureOf: WeakMap<object, MockTexture>;
  readonly querySetOf: WeakMap<object, { label: string; count: number; type: string }>;
  readonly bundleOf: WeakMap<object, MockRenderBundle>;
  readonly dispatches: MockDispatch[];
  readonly draws: MockDraw[];
  readonly indirectDraws: MockIndirectDraw[];
  readonly clears: MockWrite[];
  readonly copies: { from: string; to: string; size: number }[];
  readonly textureCopies: { from: string; to: string; bytesPerRow: number }[];
  readonly resolves: { querySet: string; first: number; count: number; to: string }[];
  readonly timestampsNs: readonly [bigint, bigint];
  readonly onBundleExecuted: () => void;
}

export function createMockCommandEncoder(context: MockCommandEncoderContext): GPUCommandEncoder {
  const {
    record,
    requireBuffer,
    computePasses,
    bgOf,
    pipelineOf,
    textureOf,
    querySetOf,
    bundleOf,
    dispatches,
    draws,
    indirectDraws,
    clears,
    copies,
    textureCopies,
    resolves,
    timestampsNs,
    onBundleExecuted,
  } = context;
  record("device.createCommandEncoder");
  let currentPipeline: PipelineHandle | null = null;
  const encoder = {
    label: "mock-encoder",
    beginComputePass(desc?: GPUComputePassDescriptor): GPUComputePassEncoder {
      record("encoder.beginComputePass");
      const passIndex = computePasses.length;
      computePasses.push({ timestampWrites: Boolean(desc?.timestampWrites) });
      const boundGroups: (MockBindGroupEntry | undefined)[] = [];
      const boundOffsets: (readonly number[] | null)[] = [];
      /** dispatch 1회의 usage scope 검증(Dawn 규칙): 파이프라인 레이아웃의 bind group만 포함한다. */
      const validateDispatch = (indirect: MockBuffer | null): void => {
        const pl = currentPipeline?.layout ?? null;
        if (!pl) return;
        const writable = new Map<MockBuffer, number>();
        const readable = new Set<MockBuffer>();
        pl.bgls.forEach((bgl, index) => {
          const group = boundGroups[index];
          if (!group) throw new MockValidationError(`dispatch ${currentPipeline?.entryPoint}: bind group ${index} is not set`);
          if (group.layout.label !== bgl.label) {
            throw new MockValidationError(`dispatch ${currentPipeline?.entryPoint}: bind group ${index} layout ${group.layout.label} ≠ ${bgl.label}`);
          }
          for (const e of bgl.entries) {
            const buf = group.buffers.get(e.binding);
            if (!buf) continue;
            if (e.kind === "storage") writable.set(buf, (writable.get(buf) ?? 0) + 1);
            else readable.add(buf);
          }
        });
        if (indirect && writable.has(indirect)) {
          throw new MockValidationError(
            `buffer ${indirect.label} usage (Indirect|Storage(read-write)) includes writable usage and another usage in the same synchronization scope`,
          );
        }
        for (const [buf, n] of writable) {
          if (n > 1 || readable.has(buf)) {
            throw new MockValidationError(`buffer ${buf.label} is bound as writable storage together with another usage in one dispatch`);
          }
        }
      };
      const pass = {
        setPipeline(p: GPUComputePipeline): void {
          const h = pipelineOf.get(p);
          if (!h) throw new Error("mock: unknown compute pipeline");
          currentPipeline = h;
          record("pass.setPipeline");
        },
        setBindGroup(index: number, group: GPUBindGroup | null, offsets?: Iterable<number> | Uint32Array): void {
          record("pass.setBindGroup");
          const entry = group ? bgOf.get(group) : undefined;
          boundGroups[index] = entry;
          const list = offsets === undefined ? [] : Array.from(offsets);
          const dynamic = entry ? entry.layout.entries.filter((e) => e.dynamic) : [];
          if (entry && dynamic.length !== list.length) {
            throw new MockValidationError(`setBindGroup(${index}): ${dynamic.length} dynamic offset(s) required, got ${list.length}`);
          }
          dynamic.forEach((e, k) => {
            const off = list[k] ?? 0;
            if (off % 256 !== 0) throw new MockValidationError(`setBindGroup(${index}): dynamic offset ${off} is not a multiple of 256`);
            const range = entry?.ranges.get(e.binding);
            const buf = entry?.buffers.get(e.binding);
            if (range && buf && range.offset + off + range.size > buf.size) {
              throw new MockValidationError(`setBindGroup(${index}): dynamic offset ${off} + size ${range.size} exceeds buffer ${buf.label}`);
            }
          });
          boundOffsets[index] = list.length > 0 ? list : null;
        },
        dispatchWorkgroups(x: number, y = 1, z = 1): void {
          record("pass.dispatchWorkgroups");
          if (!currentPipeline) throw new Error("mock: dispatch without pipeline");
          validateDispatch(null);
          dispatches.push({
            entryPoint: currentPipeline.entryPoint,
            groupOffsets: boundOffsets.slice(),
            kind: "direct",
            x,
            y,
            z,
            indirectBuffer: null,
            indirectOffset: 0,
            layoutLabel: currentPipeline.layout?.label ?? null,
            pass: passIndex,
          });
        },
        dispatchWorkgroupsIndirect(buffer: GPUBuffer, offset: number): void {
          record("pass.dispatchWorkgroupsIndirect");
          if (!currentPipeline) throw new Error("mock: dispatch without pipeline");
          const entry = requireBuffer(buffer);
          if ((entry.usage & USAGE_INDIRECT) === 0) throw new MockValidationError(`buffer ${entry.label} lacks INDIRECT usage`);
          if (offset % 4 !== 0) throw new MockValidationError(`indirect offset ${offset} is not a multiple of 4`);
          if (offset + 12 > entry.size) throw new MockValidationError(`indirect args out of range on ${entry.label}`);
          validateDispatch(entry);
          dispatches.push({
            entryPoint: currentPipeline.entryPoint,
            groupOffsets: boundOffsets.slice(),
            kind: "indirect",
            x: 0,
            y: 0,
            z: 0,
            indirectBuffer: entry.label,
            indirectOffset: offset,
            layoutLabel: currentPipeline.layout?.label ?? null,
            pass: passIndex,
          });
        },
        end(): void {
          record("pass.end");
        },
      };
      return pass as unknown as GPUComputePassEncoder;
    },
    beginRenderPass(): GPURenderPassEncoder {
      record("encoder.beginRenderPass");
      const passIndex = computePasses.length;
      const pass = {
        setPipeline(p: GPURenderPipeline): void {
          const h = pipelineOf.get(p);
          if (!h) throw new Error("mock: unknown render pipeline");
          currentPipeline = h;
          record("pass.setPipeline");
        },
        setBindGroup(): void {
          record("pass.setBindGroup");
        },
        setVertexBuffer(): void {
          record("pass.setVertexBuffer");
        },
        setIndexBuffer(): void {
          record("pass.setIndexBuffer");
        },
        draw(vertexCount: number, instanceCount = 1): void {
          record("pass.draw");
          if (!currentPipeline) throw new Error("mock: draw without pipeline");
          draws.push({ entryPoint: currentPipeline.entryPoint, vertexCount, instanceCount, pass: passIndex });
        },
        drawIndirect(buffer: GPUBuffer, offset: number): void {
          record("pass.drawIndirect");
          if (!currentPipeline) throw new Error("mock: drawIndirect without pipeline");
          const entry = requireBuffer(buffer);
          if ((entry.usage & USAGE_INDIRECT) === 0) throw new MockValidationError(`buffer ${entry.label} lacks INDIRECT usage`);
          if (offset % 4 !== 0) throw new MockValidationError(`indirect offset ${offset} is not a multiple of 4`);
          if (offset + 16 > entry.size) throw new MockValidationError(`drawIndirect args out of range on ${entry.label}`);
          const view = new DataView(entry.data);
          const vertexCount = view.getUint32(offset, true);
          const instanceCount = view.getUint32(offset + 4, true);
          draws.push({ entryPoint: currentPipeline.entryPoint, vertexCount, instanceCount, pass: passIndex });
          indirectDraws.push({
            entryPoint: currentPipeline.entryPoint,
            kind: "indirect",
            indirectBuffer: entry.label,
            indirectOffset: offset,
            vertexOrIndexCount: vertexCount,
            instanceCount,
            pass: passIndex,
          });
        },
        drawIndexedIndirect(buffer: GPUBuffer, offset: number): void {
          record("pass.drawIndexedIndirect");
          if (!currentPipeline) throw new Error("mock: drawIndexedIndirect without pipeline");
          const entry = requireBuffer(buffer);
          if ((entry.usage & USAGE_INDIRECT) === 0) throw new MockValidationError(`buffer ${entry.label} lacks INDIRECT usage`);
          if (offset % 4 !== 0) throw new MockValidationError(`indirect offset ${offset} is not a multiple of 4`);
          if (offset + 20 > entry.size) throw new MockValidationError(`drawIndexedIndirect args out of range on ${entry.label}`);
          const view = new DataView(entry.data);
          const indexCount = view.getUint32(offset, true);
          const instanceCount = view.getUint32(offset + 4, true);
          draws.push({ entryPoint: currentPipeline.entryPoint, vertexCount: indexCount, instanceCount, pass: passIndex });
          indirectDraws.push({
            entryPoint: currentPipeline.entryPoint,
            kind: "indexed-indirect",
            indirectBuffer: entry.label,
            indirectOffset: offset,
            vertexOrIndexCount: indexCount,
            instanceCount,
            pass: passIndex,
          });
        },
        executeBundles(bundles: Iterable<GPURenderBundle>): void {
          record("pass.executeBundles");
          for (const b of bundles) {
            const bundle = bundleOf.get(b);
            if (!bundle) throw new MockValidationError("executeBundles: unknown render bundle");
            onBundleExecuted();
            for (const d of bundle.draws) {
              draws.push({ ...d, pass: passIndex });
            }
            for (const id of bundle.indirectDraws) {
              indirectDraws.push({ ...id, pass: passIndex });
            }
          }
        },
        end(): void {
          record("pass.end");
        },
      };
      return pass as unknown as GPURenderPassEncoder;
    },
    clearBuffer(buffer: GPUBuffer, offset = 0, size?: number): void {
      record("encoder.clearBuffer");
      const entry = requireBuffer(buffer);
      const n = size ?? entry.size - offset;
      if (offset % 4 !== 0 || n % 4 !== 0) throw new MockValidationError(`clearBuffer ${entry.label} offset/size must be multiples of 4`);
      if ((entry.usage & USAGE_COPY_DST) === 0) throw new MockValidationError(`clearBuffer ${entry.label} lacks COPY_DST usage`);
      new Uint8Array(entry.data, offset, n).fill(0);
      clears.push({ target: entry.label, offset, size: n });
    },
    copyBufferToBuffer(src: GPUBuffer, srcOffset: number, dst: GPUBuffer, dstOffset: number, size: number): void {
      record("encoder.copyBufferToBuffer");
      const s = requireBuffer(src);
      const d = requireBuffer(dst);
      if (srcOffset % 4 !== 0 || dstOffset % 4 !== 0 || size % 4 !== 0) {
        throw new MockValidationError(`copyBufferToBuffer ${s.label}→${d.label}: offsets/size must be multiples of 4`);
      }
      if ((s.usage & USAGE_COPY_SRC) === 0) throw new MockValidationError(`copyBufferToBuffer source ${s.label} lacks COPY_SRC usage`);
      if ((d.usage & USAGE_COPY_DST) === 0) throw new MockValidationError(`copyBufferToBuffer destination ${d.label} lacks COPY_DST usage`);
      new Uint8Array(d.data, dstOffset, size).set(new Uint8Array(s.data, srcOffset, size));
      copies.push({ from: s.label, to: d.label, size });
    },
    copyTextureToBuffer(src: GPUTexelCopyTextureInfo, dst: GPUTexelCopyBufferInfo, size: GPUExtent3D): void {
      record("encoder.copyTextureToBuffer");
      const tex = textureOf.get(src.texture);
      if (!tex) throw new Error("mock: unknown texture");
      const d = requireBuffer(dst.buffer);
      const bytesPerRow = dst.bytesPerRow ?? 0;
      if (bytesPerRow % 256 !== 0) throw new MockValidationError(`copyTextureToBuffer bytesPerRow ${bytesPerRow} is not a multiple of 256`);
      if ((d.usage & USAGE_COPY_DST) === 0) throw new MockValidationError(`copyTextureToBuffer destination ${d.label} lacks COPY_DST usage`);
      const sizeArr = Array.isArray(size) ? size : null;
      const sizeDict = !Array.isArray(size) ? size : null;
      const w = sizeArr ? (sizeArr[0] ?? 1) : (sizeDict?.width ?? 1);
      const h = sizeArr ? (sizeArr[1] ?? 1) : (sizeDict?.height ?? 1);
      if (tex.data) {
        const bpp = 4;
        const out = new Uint8Array(d.data, dst.offset ?? 0);
        for (let y = 0; y < h; y += 1) {
          out.set(tex.data.subarray(y * w * bpp, (y + 1) * w * bpp), y * bytesPerRow);
        }
      }
      textureCopies.push({ from: tex.label, to: d.label, bytesPerRow });
    },
    resolveQuerySet(qs: GPUQuerySet, first: number, count: number, dst: GPUBuffer, dstOffset: number): void {
      record("encoder.resolveQuerySet");
      const q = querySetOf.get(qs);
      if (!q) throw new Error("mock: unknown query set");
      const d = requireBuffer(dst);
      if (dstOffset % 256 !== 0) {
        throw new MockValidationError(`The destination buffer ${d.label} offset (${dstOffset}) is not a multiple of 256`);
      }
      if ((d.usage & USAGE_QUERY_RESOLVE) === 0) throw new MockValidationError(`resolveQuerySet destination ${d.label} lacks QUERY_RESOLVE usage`);
      const view = new DataView(d.data);
      for (let i = 0; i < count; i += 1) {
        view.setBigUint64(dstOffset + i * 8, i % 2 === 0 ? timestampsNs[0] : timestampsNs[1], true);
      }
      resolves.push({ querySet: q.label, first, count, to: d.label });
    },
    finish(): GPUCommandBuffer {
      record("encoder.finish");
      return { label: "mock-commands" } as unknown as GPUCommandBuffer;
    },
  };
  return encoder as unknown as GPUCommandEncoder;
}
