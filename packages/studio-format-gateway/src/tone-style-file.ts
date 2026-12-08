export interface ParsedToneFilePayload {
  readonly fileName: string;
  readonly labelKo: string;
  readonly sentenceCadence:
    | "concise-hardboiled"
    | "lyrical-descriptive"
    | "webnovel-fast-dialogue";
  readonly endingRegister: "plain-narrative" | "polite-warm" | "classical-epic";
  readonly sensoryDensity: number;
  readonly signatureDirectivesKo: string;
}

export const MAX_TONE_FILE_BYTES = 64 * 1024;
const CADENCES = [
  "concise-hardboiled",
  "lyrical-descriptive",
  "webnovel-fast-dialogue",
] as const;
const REGISTERS = ["plain-narrative", "polite-warm", "classical-epic"] as const;
const FIELDS = new Set([
  "fileName",
  "labelKo",
  "sentenceCadence",
  "endingRegister",
  "sensoryDensity",
  "signatureDirectivesKo",
]);

function invalid(message: string): never {
  throw new Error(`.ton 문체 파일을 읽을 수 없어요: ${message}`);
}
function stringField(
  value: unknown,
  fallback: string,
  max: number,
  field: string
): string {
  if (value === undefined) return fallback;
  if (
    typeof value !== "string" ||
    !value.trim() ||
    value.trim().length > max ||
    Array.from(value).some(
      (character) =>
        character.charCodeAt(0) < 32 &&
        ![9, 10, 13].includes(character.charCodeAt(0))
    )
  ) {
    return invalid(`${field} 값은 1~${max}자의 텍스트여야 해요.`);
  }
  return value.trim();
}
function enumField<T extends string>(
  value: unknown,
  values: readonly T[],
  fallback: T
): T {
  if (value === undefined) return fallback;
  return (
    values.find((item) => item === value) ??
    invalid("지원하지 않는 문체 또는 종결 방식이에요.")
  );
}

export function parseToneStyleFileContent(
  rawContent: string,
  fileName = "custom-style.ton"
): ParsedToneFilePayload {
  if (
    rawContent.length > MAX_TONE_FILE_BYTES ||
    new TextEncoder().encode(rawContent).byteLength > MAX_TONE_FILE_BYTES
  )
    invalid("파일은 64KiB 이하여야 해요.");
  const safeFileName = fileName.toLowerCase().endsWith(".ton")
    ? fileName
    : `${fileName}.ton`;
  if (
    !safeFileName.trim() ||
    safeFileName.length > 120 ||
    Array.from(safeFileName).some(
      (character) => character.charCodeAt(0) < 32
    ) ||
    /[/\\]/u.test(safeFileName)
  )
    invalid("파일 이름은 경로 없이 120자 이하여야 해요.");
  const trimmed = rawContent.trim();
  if (!trimmed) invalid("파일 내용이 비어 있어요.");
  const defaultLabel = `${safeFileName.slice(0, 65)} 사용자 문체`;
  if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      return invalid("JSON 형식이 올바르지 않아요.");
    }
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed))
      return invalid("JSON 객체가 필요해요.");
    const data: Record<string, unknown> = Object.fromEntries(
      Object.entries(parsed)
    );
    if (Object.keys(data).some((key) => !FIELDS.has(key)))
      invalid("알 수 없는 프로필 항목이 있어요.");
    const density =
      data.sensoryDensity === undefined ? 0.65 : data.sensoryDensity;
    if (
      typeof density !== "number" ||
      !Number.isFinite(density) ||
      density < 0 ||
      density > 1
    )
      invalid("묘사 밀도는 0~1 사이의 수여야 해요.");
    if (data.fileName !== undefined)
      stringField(data.fileName, safeFileName, 120, "파일 이름");
    return {
      fileName: safeFileName,
      labelKo: stringField(data.labelKo, defaultLabel, 80, "문체 이름"),
      sentenceCadence: enumField(
        data.sentenceCadence,
        CADENCES,
        "webnovel-fast-dialogue"
      ),
      endingRegister: enumField(
        data.endingRegister,
        REGISTERS,
        "plain-narrative"
      ),
      sensoryDensity: density,
      signatureDirectivesKo: stringField(
        data.signatureDirectivesKo,
        "작가 고유 호흡과 시선 묘사를 유지한다.",
        600,
        "문체 지침"
      ),
    };
  }
  const fields = new Map<string, string>();
  for (const line of trimmed.split(/\r?\n/u)) {
    const separator = line.indexOf(":");
    if (separator > 0)
      fields.set(
        line.slice(0, separator).trim().toLowerCase(),
        line.slice(separator + 1).trim()
      );
  }
  const cadence = fields.get("cadence") ?? fields.get("문체") ?? "";
  const sentenceCadence = /누아르|단문|hardboiled/iu.test(cadence)
    ? "concise-hardboiled"
    : /서정|감성|lyrical/iu.test(cadence)
    ? "lyrical-descriptive"
    : "webnovel-fast-dialogue";
  return {
    fileName: safeFileName,
    labelKo: stringField(
      fields.get("label") ?? fields.get("이름"),
      defaultLabel,
      80,
      "문체 이름"
    ),
    sentenceCadence,
    endingRegister: "plain-narrative",
    sensoryDensity: 0.7,
    signatureDirectivesKo: stringField(
      fields.get("directives") ?? fields.get("지침") ?? trimmed,
      "",
      600,
      "문체 지침"
    ),
  };
}

export function serializeToneStyleFileContent(
  profile: ParsedToneFilePayload
): string {
  const canonical = parseToneStyleFileContent(
    JSON.stringify(profile),
    profile.fileName
  );
  return JSON.stringify(canonical, null, 2);
}
