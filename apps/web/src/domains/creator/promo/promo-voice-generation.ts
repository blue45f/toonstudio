/** 생성 당시 API 응답과 실제 오디오에서 확인한 출처만 보관한다. */
export interface PromoVoiceGenerationClip {
  readonly clipId: string;
  /** 퇴역한 공급자의 저장본도 읽을 수 있도록 실행용 provider 열거형과 분리한다. */
  readonly provider: string;
  readonly model?: string;
  readonly voice?: string;
  readonly generatedAt?: string;
  readonly durationSec: number;
  readonly startSec?: number;
  readonly inputHash?: string;
  readonly outputHash?: string;
}

export interface PromoVoiceGeneration {
  readonly version: 1;
  readonly clips: readonly PromoVoiceGenerationClip[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function requiredText(value: unknown, max: number): string {
  if (
    typeof value !== "string"
    || !value.trim()
    || value.length > max
    || Array.from(value).some((character) => {
      const code = character.charCodeAt(0);
      return code < 32 || code === 127;
    })
  ) throw new Error("음성 생성 출처의 텍스트가 올바르지 않아요.");
  return value;
}

function duration(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0 || value > 180) {
    throw new Error("생성된 음성 길이가 올바르지 않아요.");
  }
  return value;
}

function placement(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > 60) {
    throw new Error("생성된 음성 배치 시간이 올바르지 않아요.");
  }
  return value;
}

function timestamp(value: unknown): string {
  const text = requiredText(value, 64);
  const parts = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d{1,9})?(?:Z|[+-](\d{2}):(\d{2}))$/u.exec(text);
  if (!parts) throw new Error("음성 생성 시각이 올바르지 않아요.");
  const year = Number(parts[1]);
  const month = Number(parts[2]);
  const day = Number(parts[3]);
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1] ?? 0;
  if (
    day < 1 || day > days
    || Number(parts[4]) > 23 || Number(parts[5]) > 59 || Number(parts[6]) > 59
    || Number(parts[7] ?? 0) > 23 || Number(parts[8] ?? 0) > 59
    || !Number.isFinite(Date.parse(text))
  ) throw new Error("음성 생성 시각이 올바르지 않아요.");
  return text;
}

function sha256(value: unknown): string {
  if (typeof value !== "string" || !/^[a-f0-9]{64}$/u.test(value)) {
    throw new Error("음성 생성 출처의 SHA-256 값이 올바르지 않아요.");
  }
  return value;
}

/** 모델명이 바뀌어도 과거 출처를 수정하지 않으며, 없는 정보를 추정하지 않는다. */
export function parsePromoVoiceGeneration(value: unknown): PromoVoiceGeneration {
  if (
    !isRecord(value)
    || value.version !== 1
    || !Array.isArray(value.clips)
    || value.clips.length < 1
    || value.clips.length > 48
  ) throw new Error("음성 생성 출처 형식이 올바르지 않아요.");

  const ids = new Set<string>();
  const clips = value.clips.map((input: unknown): PromoVoiceGenerationClip => {
    if (!isRecord(input)) throw new Error("음성 생성 출처의 대사가 올바르지 않아요.");
    const clipId = requiredText(input.clipId, 80);
    if (!/^[A-Za-z0-9_-]{1,80}$/u.test(clipId) || ids.has(clipId)) {
      throw new Error("음성 생성 출처의 대사 ID가 없거나 중복되었어요.");
    }
    ids.add(clipId);
    return {
      clipId,
      provider: requiredText(input.provider, 64),
      durationSec: duration(input.durationSec),
      ...(input.model === undefined ? {} : { model: requiredText(input.model, 200) }),
      ...(input.voice === undefined ? {} : { voice: requiredText(input.voice, 120) }),
      ...(input.generatedAt === undefined ? {} : { generatedAt: timestamp(input.generatedAt) }),
      ...(input.startSec === undefined ? {} : { startSec: placement(input.startSec) }),
      ...(input.inputHash === undefined ? {} : { inputHash: sha256(input.inputHash) }),
      ...(input.outputHash === undefined ? {} : { outputHash: sha256(input.outputHash) }),
    };
  });
  return { version: 1, clips };
}
