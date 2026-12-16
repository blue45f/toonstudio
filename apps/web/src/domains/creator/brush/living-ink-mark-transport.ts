import {
  prepareWorkerBinary,
  readWorkerBinary,
  type SabByteRingBuffer,
  type WorkerBinaryPacket,
} from "@/shared/runtime/zero-copy-transport-buffers";
import { STUDIO_LIVING_INK_EXECUTION_LIMITS } from "../studio-living-ink-execution-protocol";

import type { StudioLivingInkOperation } from "../studio-living-ink-field";

const channels = ["x", "y", "radius", "pressure", "speed", "waterMass"] as const;
const maxMarks = STUDIO_LIVING_INK_EXECUTION_LIMITS.maximumMarksPerRequest;
export const MARK_RING_BYTES = maxMarks * 11 * Float64Array.BYTES_PER_ELEMENT;

/** 해시·재생 정밀도를 보존한다. 비정상 구조는 강제 변환하지 않고 원래 검증기에 넘긴다. */
export function packLivingInkMarks(operation: StudioLivingInkOperation, ring: SabByteRingBuffer | null) {
  if (operation.kind !== "ink" && operation.kind !== "water") return null;
  const { marks } = operation;
  if (!Array.isArray(marks) || marks.length < 1 || marks.length > maxMarks) return null;
  const ink = operation.kind === "ink";
  const stride = ink ? 11 : 6;
  for (const mark of operation.marks) {
    if (!mark || Object.keys(mark).length !== (ink ? 8 : 6)
      || !channels.every((key) => Object.hasOwn(mark, key) && typeof mark[key] === "number")) return null;
    if (ink && (!("pigmentMass" in mark) || typeof mark.pigmentMass !== "number"
      || !Array.isArray(mark.color) || mark.color.length !== 4
      || !mark.color.every((value: unknown) => typeof value === "number"))) return null;
  }
  return prepareWorkerBinary({
    byteLength: marks.length * stride * Float64Array.BYTES_PER_ELEMENT,
    writeInto(bytes) {
      const output = new Float64Array(bytes.buffer, bytes.byteOffset, marks.length * stride);
      let cursor = 0;
      for (const mark of operation.marks) {
        for (const key of channels) output[cursor++] = mark[key];
        if ("pigmentMass" in mark) {
          output[cursor++] = mark.pigmentMass;
          output.set(mark.color, cursor);
          cursor += 4;
        }
      }
    },
  }, ring);
}

/** 저널은 링 대여 기간보다 오래 남으므로 워커 쪽에서만 불변 연산의 입력을 복원한다. */
export function unpackLivingInkMarks(packet: WorkerBinaryPacket, ink: boolean) {
  const bytes = readWorkerBinary(packet);
  const stride = ink ? 11 : 6;
  const count = bytes.byteLength / (stride * Float64Array.BYTES_PER_ELEMENT);
  if (!Number.isInteger(count) || count < 1 || count > maxMarks) throw new RangeError("invalid-ink-marks");
  const values = new Float64Array(bytes.buffer, bytes.byteOffset, count * stride);
  return Array.from({ length: count }, (_, index) => {
    const start = index * stride;
    const mark = {
      x: values[start], y: values[start + 1], radius: values[start + 2],
      pressure: values[start + 3], speed: values[start + 4], waterMass: values[start + 5],
    };
    return ink ? {
      ...mark, pigmentMass: values[start + 6], color: Array.from(values.subarray(start + 7, start + 11)),
    } : mark;
  });
}
