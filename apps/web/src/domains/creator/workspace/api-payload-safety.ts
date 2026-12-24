export const STUDIO_API_MAX_JSON_BYTES = 15 * 1024 * 1024;

export class StudioApiPayloadSafetyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "StudioApiPayloadSafetyError";
  }
}

export function studioApiJsonByteLength(value: unknown): number {
  let serialized: string | undefined;
  try {
    serialized = JSON.stringify(value);
  } catch {
    throw new StudioApiPayloadSafetyError(
      "저장 데이터를 JSON으로 바꾸지 못했어요."
    );
  }
  if (serialized === undefined) {
    throw new StudioApiPayloadSafetyError("저장할 JSON 데이터가 올바르지 않아요.");
  }
  return new TextEncoder().encode(serialized).byteLength;
}
