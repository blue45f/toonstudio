/**
 * WAL 타임랩스 · 인간 창작 증명 자가 점검 및 테스트용 결정적 시나리오 픽스처 생성기.
 *
 * - Wave 158 바이너리 WAL 스트림(커밋 다중 스트로크 + 2분 휴지 구간 + 중단 트랜잭션 + 끝단 잘림)과
 *   1:1 정합 필압·속도 텔레메트리를 생성한다.
 */

import {
  encodeJsonPayload,
  encodeWalStream,
  type WalFrameInput,
} from "../wasm64-wave158-opfs-wal-crash-recovery-and-quota-compactor";
import type {
  BrushStrokePointSample,
  BrushStrokeTelemetryEvent,
} from "./wal-timelapse-authorship-types";

function round4(value: number): number {
  if (!Number.isFinite(value)) return 0;
  const rounded = Math.round(value * 10_000) / 10_000;
  return Object.is(rounded, -0) ? 0 : rounded;
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, value));
}

/** 자가 점검 및 테스트용 결정적 인간 필압·속도 텔레메트리 픽스처를 생성한다. */
export function createSampleAuthorshipTelemetry(
  baseTimestampMs = 1764300000000,
): readonly BrushStrokeTelemetryEvent[] {
  const events: BrushStrokeTelemetryEvent[] = [];
  for (let s = 0; s < 8; s += 1) {
    const startMs = baseTimestampMs + 400 + s * 650 + (s >= 4 ? 120_000 : 0);
    const samples: BrushStrokePointSample[] = [];
    for (let p = 0; p < 10; p += 1) {
      const t = p / 9;
      const pressure = round4(0.18 + 0.72 * Math.sin(t * Math.PI) * (0.82 + ((s + p) % 3) * 0.08));
      samples.push({
        x: round4(120 + s * 35 + p * (8 + (p % 4) * 3.5)),
        y: round4(200 + Math.sin((s + p) * 0.65) * 42 + p * 6),
        pressure: clamp(pressure, 0.05, 0.99),
        timestampMs: startMs + p * (14 + (p % 3) * 7),
        tiltDeg: 18 + ((s * 5 + p * 3) % 24),
      });
    }
    events.push({
      strokeId: s === 0 ? "stroke-001" : `stroke-tele-${String(s + 1).padStart(3, "0")}`,
      layerId: "layer-ink",
      timestampMs: startMs,
      durationMs: 240,
      source: "human-stylus",
      samples,
      isUndoOrErase: s === 6,
    });
  }
  return events;
}

/**
 * 휴지 구간(2분)·다중 커밋 스트로크·중단 트랜잭션·끝단 잘림을 포함한
 * 검증 정합성 WAL + 텔레메트리 통합 시나리오를 생성한다.
 */
export function createSampleAuthorshipWalScenario(
  baseTimestampMs = 1764300000000,
): { readonly walStream: Uint8Array; readonly telemetry: readonly BrushStrokeTelemetryEvent[] } {
  const episodeId = "ep-042-seoul-rooftop";
  const telemetry = createSampleAuthorshipTelemetry(baseTimestampMs);
  const frames: WalFrameInput[] = [
    { lsn: 1, txId: 101, opType: "TX_BEGIN", timestampMs: baseTimestampMs, payload: encodeJsonPayload({ episodeId }) },
    {
      lsn: 2,
      txId: 101,
      opType: "LAYER_PATCH",
      timestampMs: baseTimestampMs + 20,
      payload: encodeJsonPayload({
        layerId: "layer-ink",
        name: "선화 최종",
        opacity: 1,
        visible: true,
        blendMode: "normal",
        zIndex: 1,
      }),
    },
  ];
  let lsn = 3;
  for (let i = 0; i < 4; i += 1) {
    const st = telemetry[i];
    if (st === undefined) continue;
    frames.push({
      lsn,
      txId: 101,
      opType: "STROKE_APPEND",
      timestampMs: st.timestampMs,
      payload: encodeJsonPayload({
        strokeId: st.strokeId,
        layerId: st.layerId,
        pointCount: st.samples.length,
        colorToken: "oklch(0.18 0.02 250)",
        widthPx: 2.4,
      }),
    });
    lsn += 1;
  }
  frames.push({
    lsn,
    txId: 101,
    opType: "TX_COMMIT",
    timestampMs: baseTimestampMs + 3_000,
    payload: encodeJsonPayload({ episodeId }),
  });
  lsn += 1;
  frames.push({
    lsn,
    txId: 102,
    opType: "TX_BEGIN",
    timestampMs: baseTimestampMs + 3_200,
    payload: encodeJsonPayload({ episodeId }),
  });
  lsn += 1;
  frames.push({
    lsn,
    txId: 102,
    opType: "STROKE_APPEND",
    timestampMs: baseTimestampMs + 3_300,
    payload: encodeJsonPayload({
      strokeId: "stroke-aborted",
      layerId: "layer-ink",
      pointCount: 12,
      colorToken: "oklch(0.5 0.1 25)",
      widthPx: 4,
    }),
  });
  lsn += 1;
  frames.push({
    lsn,
    txId: 102,
    opType: "TX_ABORT",
    timestampMs: baseTimestampMs + 3_400,
    payload: encodeJsonPayload({ episodeId }),
  });
  lsn += 1;

  const resumeStart = telemetry[4]?.timestampMs ?? baseTimestampMs + 123_000;
  frames.push({
    lsn,
    txId: 103,
    opType: "TX_BEGIN",
    timestampMs: resumeStart - 50,
    payload: encodeJsonPayload({ episodeId }),
  });
  lsn += 1;
  for (let i = 4; i < telemetry.length; i += 1) {
    const st = telemetry[i];
    if (st === undefined) continue;
    frames.push({
      lsn,
      txId: 103,
      opType: "STROKE_APPEND",
      timestampMs: st.timestampMs,
      payload: encodeJsonPayload({
        strokeId: st.strokeId,
        layerId: st.layerId,
        pointCount: st.samples.length,
        colorToken: "oklch(0.18 0.02 250)",
        widthPx: 2.2,
      }),
    });
    lsn += 1;
  }
  frames.push({
    lsn,
    txId: 103,
    opType: "TX_COMMIT",
    timestampMs: resumeStart + 4_000,
    payload: encodeJsonPayload({ episodeId }),
  });
  lsn += 1;
  frames.push({
    lsn,
    txId: 104,
    opType: "TX_BEGIN",
    timestampMs: resumeStart + 4_500,
    payload: encodeJsonPayload({ episodeId }),
  });
  lsn += 1;
  frames.push({
    lsn,
    txId: 104,
    opType: "STROKE_APPEND",
    timestampMs: resumeStart + 4_600,
    payload: encodeJsonPayload({
      strokeId: "stroke-torn",
      layerId: "layer-ink",
      pointCount: 20,
      colorToken: "oklch(0.2 0.02 250)",
      widthPx: 2,
    }),
  });

  const encoded = encodeWalStream(frames);
  return { walStream: encoded.slice(0, encoded.length - 10), telemetry };
}
