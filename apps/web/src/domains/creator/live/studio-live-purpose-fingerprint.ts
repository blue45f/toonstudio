import type {
  StudioLiveEnvelope,
  StudioLiveMessageKind,
} from "./studio-live-collaboration-protocol";

export type StudioLiveAnyEnvelope = {
  [Kind in StudioLiveMessageKind]: StudioLiveEnvelope<Kind>;
}[StudioLiveMessageKind];

/**
 * 키 순서에 무관한 결정적 문자열 직렬화를 생성해 병합 중복 판별의 입력을 만든다.
 */
export function canonicalValue(value: unknown): string {
  if (value === undefined) return "undefined";
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value) ?? String(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map(canonicalValue).join(",")}]`;
  }
  const record = value as Record<string, unknown>;
  return `{${Object.keys(record)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${canonicalValue(record[key])}`)
    .join(",")}}`;
}

/**
 * 주 경로와 목적별 공급자 경로에서 이중 도착한 실시간 봉투를 식별하는
 * 이중 32비트 해시 지문을 계산한다.
 */
export function mergedFingerprint(envelope: StudioLiveAnyEnvelope): string {
  const canonical = canonicalValue({
    workId: envelope.workId,
    senderSessionId: envelope.sender.sessionId,
    targetSessionId: envelope.targetSessionId,
    kind: envelope.kind,
    payload: envelope.payload,
  });
  let first = 2_166_136_261;
  let second = 2_246_822_519;
  for (let index = 0; index < canonical.length; index += 1) {
    const code = canonical.charCodeAt(index);
    first = Math.imul(first ^ code, 16_777_619);
    second = Math.imul(second ^ code, 3_266_489_917);
  }
  return `${canonical.length}:${(first >>> 0).toString(16)}:${(
    second >>> 0
  ).toString(16)}`;
}
