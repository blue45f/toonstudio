/**
 * `toonstudio stream-pack` — 초대형 3D(`.skp`/`.glb`) 및 장편 `.psd`/`.psb`
 * 로컬 컴패니언 스트리밍 분할 팩 생성기.
 *
 * - 전체 파일을 메모리에 올리지 않고 `fs/promises` (`open` + `read`) 스트리밍으로만 처리한다.
 * - `.skp` / `.glb` / `.psd` / `.psb` 실제 바이너리 헤더를 검사한다.
 * - 브라우저 직접 로드 예산(`<= 256 MiB`) 초과 여부를 판정하고, 결정론적 청크 분할과
 *   SHA-256 인덱스 매니페스트(`stream-pack.manifest.json`) 및 로컬 루프백 인계 명령을 출력한다.
 */

import { createHash } from "node:crypto";
import { mkdir, open, stat, writeFile } from "node:fs/promises";
import { basename, extname, join, resolve } from "node:path";
import { parseArgs } from "node:util";

export const MIB = 1024 * 1024;
export const BROWSER_DIRECT_BUDGET_MIB = 256;
export const BROWSER_DIRECT_BUDGET_BYTES = BROWSER_DIRECT_BUDGET_MIB * MIB;
export const DEFAULT_MAX_CHUNK_MB = 64;
const MAX_ALLOWED_CHUNK_MB = 1024;
const HEADER_PROBE_BYTES = 65_536;
const MAX_GLB_JSON_CHUNK_BYTES = 4 * MIB;
const STREAM_COPY_BUFFER_BYTES = 1 * MIB;
const GLB_MAGIC = 0x46546c67; // "glTF" (little-endian)
const GLB_JSON_CHUNK_TYPE = 0x4e4f534a; // "JSON" (little-endian)

const PSD_COLOR_MODES = Object.freeze({
  0: "Bitmap",
  1: "Grayscale",
  2: "Indexed",
  3: "RGB",
  4: "CMYK",
  7: "Multichannel",
  8: "Duotone",
  9: "Lab",
});

export const STREAM_PACK_HELP = `사용법:
  toonstudio stream-pack <파일경로> [--max-chunk-mb 64] [--out <출력폴더>] [--dry-run] [--json]

설명:
  초대형 3D 배경(.skp/.glb)과 장편 원고(.psd/.psb)를 메모리 폭증 없이 스트리밍으로 검사하고,
  브라우저 안전 예산(256 MiB) 판정 및 로컬 컴패니언 분할 스트리밍 팩을 생성합니다.

옵션:
  --max-chunk-mb <MB>  청크 최대 크기 MiB (0 초과 ~ 1024 이하, 기본값: 64)
  --out <폴더>         청크(.chunk) 및 stream-pack.manifest.json 출력 폴더
  --dry-run            파일을 쓰지 않고 헤더 검사·분할 계획만 출력
  --json               기계 판독용 JSON 출력
  -h, --help           이 도움말 표시

예시:
  toonstudio stream-pack ./assets/academy-hall.skp --max-chunk-mb 64 --dry-run
  toonstudio stream-pack ./episodes/ep49-master.psb --max-chunk-mb 64 --out ./chunks/ep49
`;

function roundMiB(bytes) {
  return Number((bytes / MIB).toFixed(2));
}

function sanitizeBaseSlug(fileName) {
  const dotIndex = fileName.lastIndexOf(".");
  const stem = dotIndex >= 0 && dotIndex < fileName.length - 1 ? fileName.slice(0, dotIndex) : fileName;
  const cleaned = stem.trim().replace(/[^A-Za-z0-9가-힣._-]+/gu, "-");
  let start = 0;
  let end = cleaned.length;
  while (start < end && cleaned.charAt(start) === "-") start += 1;
  while (end > start && cleaned.charAt(end - 1) === "-") end -= 1;
  return cleaned.slice(start, end) || "asset";
}

function extractSkpVersion(text) {
  const afterMarker = text.replace(/^[\s\S]*?SketchUp(?:\s+Model)?/iu, "");
  const match = afterMarker.match(/\{?(\d{1,4}(?:\.\d+){1,3})\}?/u);
  return match ? match[1] : null;
}

/**
 * SketchUp `.skp` 헤더 시그니처와 버전 문자열을 검사한다.
 * @param {Buffer} buffer
 */
export function parseSkpHeader(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 16) {
    return {
      format: "skp",
      valid: false,
      signature: null,
      version: null,
      encoding: null,
      warnings: ["파일 크기가 너무 작아 .skp 헤더를 확인할 수 없습니다."],
    };
  }

  const probe = buffer.subarray(0, Math.min(buffer.length, 1024));
  const hasUtf16Prefix = probe[0] === 0xff && probe[1] === 0xfe && probe[2] === 0xff;
  const utf16Even = probe.subarray(0, probe.length - (probe.length % 2)).toString("utf16le");
  const utf16Odd = probe.length >= 3
    ? probe.subarray(1, probe.length - ((probe.length - 1) % 2)).toString("utf16le")
    : "";
  const asciiText = probe.toString("latin1");

  if (utf16Even.includes("SketchUp Model") || utf16Odd.includes("SketchUp Model")) {
    const decoded = utf16Even.includes("SketchUp Model") ? utf16Even : utf16Odd;
    return {
      format: "skp",
      valid: true,
      signature: "SketchUp Model",
      version: extractSkpVersion(decoded),
      encoding: hasUtf16Prefix ? "utf16le-bom" : "utf16le",
      warnings: [],
    };
  }

  if (asciiText.includes("SketchUp Model") || asciiText.includes("SketchUp")) {
    return {
      format: "skp",
      valid: true,
      signature: asciiText.includes("SketchUp Model") ? "SketchUp Model" : "SketchUp",
      version: extractSkpVersion(asciiText),
      encoding: "ascii",
      warnings: [],
    };
  }

  return {
    format: "skp",
    valid: false,
    signature: null,
    version: null,
    encoding: null,
    warnings: ["SketchUp(.skp) 헤더 시그니처를 찾지 못했습니다. 파일 손상 또는 확장자 불일치를 확인해 주세요."],
  };
}

/**
 * glTF Binary(`.glb`) 헤더와 JSON 청크 메타데이터를 파싱한다.
 * @param {Buffer} buffer
 * @param {number} [fileSizeBytes]
 */
export function parseGlbHeader(buffer, fileSizeBytes = buffer.length) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) {
    return {
      format: "glb",
      valid: false,
      warnings: ["12바이트 GLB 헤더가 완전하지 않습니다."],
    };
  }

  const magic = buffer.readUInt32LE(0);
  const version = buffer.readUInt32LE(4);
  const declaredLength = buffer.readUInt32LE(8);
  const warnings = [];

  if (magic !== GLB_MAGIC) {
    return {
      format: "glb",
      valid: false,
      magicHex: `0x${magic.toString(16).padStart(8, "0")}`,
      warnings: ["glTF 바이너리 매직 시그니처(0x46546C67)와 일치하지 않습니다."],
    };
  }

  if (version !== 2) {
    warnings.push(`glTF 버전이 2가 아닙니다(감지값: ${version}).`);
  }

  const lengthMatchesFile = declaredLength === fileSizeBytes;
  if (!lengthMatchesFile) {
    warnings.push(
      `GLB 헤더 기록 크기(${declaredLength}B)와 실제 파일 크기(${fileSizeBytes}B)가 다릅니다.`,
    );
  }

  const result = {
    format: "glb",
    valid: magic === GLB_MAGIC && version === 2,
    magic: "glTF",
    version,
    declaredLength,
    lengthMatchesFile,
    assetVersion: null,
    generator: null,
    meshCount: 0,
    nodeCount: 0,
    materialCount: 0,
    imageCount: 0,
    textureCount: 0,
    jsonChunkLength: null,
    jsonParsed: false,
    warnings,
  };

  if (buffer.length < 20) {
    warnings.push("GLB 첫 번째 JSON 청크 헤더를 읽을 수 없습니다.");
    return result;
  }

  const chunkLength = buffer.readUInt32LE(12);
  const chunkType = buffer.readUInt32LE(16);
  result.jsonChunkLength = chunkLength;

  if (chunkType !== GLB_JSON_CHUNK_TYPE) {
    warnings.push("GLB 첫 번째 청크가 JSON(0x4E4F534A) 형식이 아닙니다.");
    return result;
  }

  if (20 + chunkLength > buffer.length) {
    warnings.push("JSON 청크 길이가 헤더 읽기 버퍼보다 커서 메타데이터 일부를 생략했습니다.");
    return result;
  }

  const jsonText = buffer.toString("utf8", 20, 20 + chunkLength);
  let jsonEnd = jsonText.length;
  while (jsonEnd > 0) {
    const last = jsonText.charAt(jsonEnd - 1);
    if (last !== "\0" && last.trim() !== "") break;
    jsonEnd -= 1;
  }
  const rawJson = jsonText.slice(0, jsonEnd);

  try {
    const parsed = JSON.parse(rawJson);
    result.jsonParsed = true;
    result.assetVersion = typeof parsed?.asset?.version === "string" ? parsed.asset.version : null;
    result.generator = typeof parsed?.asset?.generator === "string" ? parsed.asset.generator : null;
    result.meshCount = Array.isArray(parsed?.meshes) ? parsed.meshes.length : 0;
    result.nodeCount = Array.isArray(parsed?.nodes) ? parsed.nodes.length : 0;
    result.materialCount = Array.isArray(parsed?.materials) ? parsed.materials.length : 0;
    result.imageCount = Array.isArray(parsed?.images) ? parsed.images.length : 0;
    result.textureCount = Array.isArray(parsed?.textures) ? parsed.textures.length : 0;
  } catch {
    warnings.push("GLB JSON 청크를 파싱하지 못했습니다.");
  }

  return result;
}

/**
 * `.psd` / `.psb` (`8BPS`) 26바이트 헤더를 파싱한다.
 * @param {Buffer} buffer
 */
export function parsePsdHeader(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 26) {
    return {
      format: "psd",
      valid: false,
      warnings: ["26바이트 PSD/PSB 헤더가 완전하지 않습니다."],
    };
  }

  const magic = buffer.toString("ascii", 0, 4);
  if (magic !== "8BPS") {
    return {
      format: "psd",
      valid: false,
      magic,
      warnings: ["PSD/PSB 매직 시그니처(8BPS)와 일치하지 않습니다."],
    };
  }

  const version = buffer.readUInt16BE(4);
  const channels = buffer.readUInt16BE(12);
  const height = buffer.readUInt32BE(14);
  const width = buffer.readUInt32BE(18);
  const bitDepth = buffer.readUInt16BE(22);
  const colorModeCode = buffer.readUInt16BE(24);
  const colorMode = PSD_COLOR_MODES[colorModeCode] ?? `Unknown(${colorModeCode})`;
  const format = version === 2 ? "psb" : "psd";
  const warnings = [];

  if (version !== 1 && version !== 2) {
    warnings.push(`지원하지 않는 8BPS 버전(${version})입니다.`);
  }
  if (colorModeCode === 4) {
    warnings.push("CMYK 컬러 모드입니다. 웹툰 플랫폼 연재본은 sRGB(RGB) 모드로 변환해 인계하세요.");
  }
  if (bitDepth > 8) {
    warnings.push(`${bitDepth}bit 채널 파일입니다. 장편 편집·납품에는 8bit 채널이 메모리와 호환성 면에서 안전합니다.`);
  }
  if (version === 1 && height > 30_000) {
    warnings.push("세로 길이가 30,000px을 초과합니다. 표준 .psd 한계를 넘으므로 .psb 저장을 권장합니다.");
  }

  return {
    format,
    valid: version === 1 || version === 2,
    magic,
    version,
    documentKind: version === 2 ? "PSB (Large Document)" : "PSD (Standard)",
    channels,
    height,
    width,
    bitDepth,
    colorModeCode,
    colorMode,
    warnings,
  };
}

/**
 * 확장자·시그니처 기준으로 헤더 버퍼를 판독한다.
 * @param {Buffer} buffer
 * @param {string} extensionWithDot
 * @param {number} [fileSizeBytes]
 */
export function parseLargeAssetHeaderFromBuffer(buffer, extensionWithDot, fileSizeBytes = buffer.length) {
  const ext = String(extensionWithDot || "").toLowerCase();
  if (ext === ".glb") return parseGlbHeader(buffer, fileSizeBytes);
  if (ext === ".psd" || ext === ".psb") return parsePsdHeader(buffer);
  if (ext === ".skp") return parseSkpHeader(buffer);

  if (buffer.length >= 4 && buffer.readUInt32LE(0) === GLB_MAGIC) {
    return parseGlbHeader(buffer, fileSizeBytes);
  }
  if (buffer.length >= 4 && buffer.toString("ascii", 0, 4) === "8BPS") {
    return parsePsdHeader(buffer);
  }
  return {
    format: ext.replace(/^\./u, "") || "unknown",
    valid: false,
    warnings: [
      `지원 대상 확장자(.skp, .glb, .psd, .psb)가 아닙니다(감지: ${ext || "없음"}). 분할 범위 계산만 수행합니다.`,
    ],
  };
}

/**
 * 전체 파일을 메모리에 올리지 않고 파일 앞부분만 스트리밍 `open`+`read`로 읽어 헤더를 검사한다.
 * @param {string} filePath
 */
export async function inspectLargeAssetHeader(filePath) {
  const stats = await stat(filePath);
  const ext = extname(filePath).toLowerCase();
  const handle = await open(filePath, "r");
  try {
    const initialSize = Math.min(stats.size, HEADER_PROBE_BYTES);
    const initialBuf = Buffer.allocUnsafe(initialSize);
    const firstRead = initialSize > 0 ? await handle.read(initialBuf, 0, initialSize, 0) : { bytesRead: 0 };
    let headerBuf = initialBuf.subarray(0, firstRead.bytesRead);

    // GLB JSON 청크가 초기 64 KiB보다 크고 상한(4 MiB) 이하이면 해당 JSON 청크까지만 추가 읽기
    if (
      (ext === ".glb" || (headerBuf.length >= 4 && headerBuf.readUInt32LE(0) === GLB_MAGIC))
      && headerBuf.length >= 20
      && headerBuf.readUInt32LE(16) === GLB_JSON_CHUNK_TYPE
    ) {
      const jsonChunkLength = headerBuf.readUInt32LE(12);
      const needed = 20 + jsonChunkLength;
      if (needed > headerBuf.length && jsonChunkLength <= MAX_GLB_JSON_CHUNK_BYTES && needed <= stats.size) {
        const expanded = Buffer.allocUnsafe(needed);
        headerBuf.copy(expanded, 0, 0, headerBuf.length);
        let filled = headerBuf.length;
        while (filled < needed) {
          const res = await handle.read(expanded, filled, needed - filled, filled);
          if (res.bytesRead === 0) break;
          filled += res.bytesRead;
        }
        headerBuf = expanded.subarray(0, filled);
      }
    }

    return {
      fileSizeBytes: stats.size,
      header: parseLargeAssetHeaderFromBuffer(headerBuf, ext, stats.size),
    };
  } finally {
    await handle.close();
  }
}

/**
 * 브라우저 단일 로드 예산(`<= 256 MiB`) 대비 상태를 판정한다.
 * @param {number} fileSizeBytes
 */
export function evaluateBrowserBudget(fileSizeBytes) {
  const safeBytes = Math.max(0, Number(fileSizeBytes) || 0);
  const requiresLocalCompanion = safeBytes > BROWSER_DIRECT_BUDGET_BYTES;
  return {
    limitMiB: BROWSER_DIRECT_BUDGET_MIB,
    limitBytes: BROWSER_DIRECT_BUDGET_BYTES,
    fileSizeBytes: safeBytes,
    fileSizeMiB: roundMiB(safeBytes),
    status: requiresLocalCompanion ? "local-companion-stream-required" : "browser-direct",
    requiresLocalCompanion,
    labelKo: requiresLocalCompanion
      ? "로컬 컴패니언 분할 스트리밍 필수 (> 256 MiB)"
      : "브라우저 직접 로드 가능 (<= 256 MiB)",
    reasonKo: requiresLocalCompanion
      ? `파일 크기(${roundMiB(safeBytes)} MiB)가 브라우저 단일 메모리 안전 예산(${BROWSER_DIRECT_BUDGET_MIB} MiB)을 초과해 로컬 루프백 분할 스트리밍이 필요합니다.`
      : `파일 크기(${roundMiB(safeBytes)} MiB)가 브라우저 안전 예산(${BROWSER_DIRECT_BUDGET_MIB} MiB) 이내라 바로 열 수 있습니다. 팀 공유나 저사양 기기에서는 분할 팩도 활용할 수 있습니다.`,
  };
}

/**
 * 결정론적 청크 바이트 구간 계획을 산출한다.
 * @param {{ fileSizeBytes: number; maxChunkBytes: number; fileName: string }} params
 */
export function planStreamChunks({ fileSizeBytes, maxChunkBytes, fileName }) {
  const safeFileSize = Math.max(0, Math.floor(fileSizeBytes));
  const safeChunkSize = Math.max(1, Math.floor(maxChunkBytes));
  const slug = sanitizeBaseSlug(fileName);
  const chunks = [];

  if (safeFileSize === 0) {
    return {
      maxChunkBytes: safeChunkSize,
      maxChunkMiB: roundMiB(safeChunkSize),
      chunkCount: 0,
      chunks,
    };
  }

  let offset = 0;
  let index = 0;
  while (offset < safeFileSize) {
    const sizeBytes = Math.min(safeChunkSize, safeFileSize - offset);
    const endOffsetBytes = offset + sizeBytes;
    const partLabel = String(index).padStart(4, "0");
    chunks.push({
      index,
      fileName: `${slug}.part-${partLabel}.chunk`,
      offsetBytes: offset,
      endOffsetBytes,
      sizeBytes,
      sha256: null,
    });
    offset = endOffsetBytes;
    index += 1;
  }

  return {
    maxChunkBytes: safeChunkSize,
    maxChunkMiB: roundMiB(safeChunkSize),
    chunkCount: chunks.length,
    chunks,
  };
}

/**
 * 고정 크기 버퍼 스트리밍으로 `.chunk` 슬라이스들과 SHA-256 해시를 생성하고 매니페스트를 저장한다.
 * @param {{
 *   filePath: string;
 *   outDir: string;
 *   chunkPlan: ReturnType<typeof planStreamChunks>;
 *   manifestBase: Record<string, unknown>;
 * }} params
 */
async function writeStreamPackSlices({ filePath, outDir, chunkPlan, manifestBase }) {
  await mkdir(outDir, { recursive: true });
  const copyBufferSize = Math.min(STREAM_COPY_BUFFER_BYTES, Math.max(4096, chunkPlan.maxChunkBytes));
  const copyBuffer = Buffer.allocUnsafe(copyBufferSize);
  const wholeFileHash = createHash("sha256");
  const writtenChunks = [];

  const sourceHandle = await open(filePath, "r");
  try {
    for (const chunk of chunkPlan.chunks) {
      const chunkPath = join(outDir, chunk.fileName);
      const chunkHash = createHash("sha256");
      const outHandle = await open(chunkPath, "w");
      let remaining = chunk.sizeBytes;
      let cursor = chunk.offsetBytes;

      try {
        while (remaining > 0) {
          const toRead = Math.min(copyBuffer.length, remaining);
          const { bytesRead } = await sourceHandle.read(copyBuffer, 0, toRead, cursor);
          if (bytesRead === 0) {
            throw new Error(`예상보다 일찍 파일 끝에 도달했습니다(offset=${cursor}).`);
          }
          const view = copyBuffer.subarray(0, bytesRead);
          chunkHash.update(view);
          wholeFileHash.update(view);

          let written = 0;
          while (written < bytesRead) {
            const writeResult = await outHandle.write(view, written, bytesRead - written);
            written += writeResult.bytesWritten;
          }
          cursor += bytesRead;
          remaining -= bytesRead;
        }
      } finally {
        await outHandle.close();
      }

      writtenChunks.push({
        ...chunk,
        sha256: chunkHash.digest("hex"),
      });
    }
  } finally {
    await sourceHandle.close();
  }

  const sourceSha256 = wholeFileHash.digest("hex");
  const manifestPath = join(outDir, "stream-pack.manifest.json");
  const manifest = {
    ...manifestBase,
    sourceFile: {
      ...manifestBase.sourceFile,
      sha256: sourceSha256,
    },
    chunking: {
      ...chunkPlan,
      written: true,
      outDir,
      manifestPath,
      chunks: writtenChunks,
    },
  };

  await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
  return { manifest, manifestPath };
}

/**
 * 로컬 루프백 컴패니언 인계 명령과 실행 체크리스트를 만든다.
 * @param {{ fileName: string; outDir: string | null; maxChunkMb: number; requiresLocalCompanion: boolean }} params
 */
export function buildLocalCompanionHandoff({ fileName, outDir, maxChunkMb, requiresLocalCompanion }) {
  const targetOut = outDir ?? "./chunks";
  return {
    serveCommand: "toonstudio gpu-pair --serve",
    packCommand: `toonstudio stream-pack "${fileName}" --max-chunk-mb ${maxChunkMb} --out "${targetOut}"`,
    loopbackEndpoint: "http://127.0.0.1:47189",
    recommendedMode: requiresLocalCompanion ? "local-companion-stream" : "browser-direct-or-companion",
    checklist: [
      "1. 로컬 터미널에서 `toonstudio gpu-pair --serve`를 실행해 127.0.0.1 루프백 컴패니언 브리지를 엽니다.",
      "2. 웹 스튜디오 `/devices` 화면에서 페어링 코드를 연결해 브라우저와 로컬 브리지를 신뢰 쌍으로 묶습니다.",
      `3. 출력 폴더(${targetOut})의 \`stream-pack.manifest.json\`을 스튜디오에 불러오면 각 \`.chunk\` 슬라이스를 SHA-256 검증과 함께 스트리밍 로드합니다.`,
    ],
  };
}

/**
 * 프로그래매틱 API: 대형 `.skp`/`.glb`/`.psd`/`.psb` 파일 검사 및 선택적 스트리밍 분할 팩 생성.
 * @param {{
 *   filePath: string;
 *   maxChunkMb?: number;
 *   outDir?: string | null;
 *   dryRun?: boolean;
 * }} options
 */
export async function createStreamPack({
  filePath,
  maxChunkMb = DEFAULT_MAX_CHUNK_MB,
  outDir = null,
  dryRun = false,
}) {
  if (!Number.isFinite(maxChunkMb) || maxChunkMb <= 0 || maxChunkMb > MAX_ALLOWED_CHUNK_MB) {
    throw new Error(`--max-chunk-mb 값은 0 초과 ${MAX_ALLOWED_CHUNK_MB} 이하 숫자여야 합니다.`);
  }

  const resolvedFile = resolve(filePath);
  const stats = await stat(resolvedFile);
  if (!stats.isFile()) {
    throw new Error(`일반 파일 경로가 아닙니다: ${resolvedFile}`);
  }

  const { fileSizeBytes, header } = await inspectLargeAssetHeader(resolvedFile);
  const fileName = basename(resolvedFile);
  const maxChunkBytes = Math.max(1, Math.floor(maxChunkMb * MIB));
  const browserBudget = evaluateBrowserBudget(fileSizeBytes);
  const chunkPlan = planStreamChunks({ fileSizeBytes, maxChunkBytes, fileName });
  const resolvedOutDir = outDir ? resolve(outDir) : null;
  const handoff = buildLocalCompanionHandoff({
    fileName,
    outDir: resolvedOutDir,
    maxChunkMb,
    requiresLocalCompanion: browserBudget.requiresLocalCompanion,
  });

  const manifestBase = {
    schema: "toonstudio.stream-pack-manifest/1",
    generatedAtIso: new Date().toISOString(),
    dryRun: Boolean(dryRun || !resolvedOutDir),
    sourceFile: {
      fileName,
      filePath: resolvedFile,
      format: header.format,
      sizeBytes: fileSizeBytes,
      sizeMiB: roundMiB(fileSizeBytes),
      sha256: null,
    },
    header,
    browserBudget,
    chunking: {
      ...chunkPlan,
      written: false,
      outDir: resolvedOutDir,
      manifestPath: resolvedOutDir ? join(resolvedOutDir, "stream-pack.manifest.json") : null,
    },
    handoff,
  };

  if (resolvedOutDir && !dryRun) {
    const { manifest } = await writeStreamPackSlices({
      filePath: resolvedFile,
      outDir: resolvedOutDir,
      chunkPlan,
      manifestBase,
    });
    return manifest;
  }

  return manifestBase;
}

function formatHeaderLine(header) {
  if (header.format === "glb") {
    if (!header.valid) return "GLB 헤더 검증 실패";
    return `glTF v${header.version} · 메시 ${header.meshCount} · 노드 ${header.nodeCount} · 머티리얼 ${header.materialCount} · 이미지 ${header.imageCount}`;
  }
  if (header.format === "psd" || header.format === "psb") {
    if (!header.valid) return "PSD/PSB 헤더 검증 실패";
    return `${header.documentKind} · ${header.width}×${header.height}px · ${header.channels}채널 · ${header.bitDepth}bit · ${header.colorMode}`;
  }
  if (header.format === "skp") {
    if (!header.valid) return "SketchUp(.skp) 시그니처 미확인";
    return `SketchUp Model${header.version ? ` v${header.version}` : ""} (${header.encoding})`;
  }
  return `미지원 헤더(${header.format})`;
}

/**
 * `toonstudio stream-pack` CLI 명령 핸들러.
 * @param {string[]} argv
 * @param {{ cwd: string; stdout: (text: string) => void; stderr: (text: string) => void }} io
 */
export async function runStreamPackCommand(argv, io) {
  let parsed;
  try {
    parsed = parseArgs({
      args: argv,
      allowPositionals: true,
      options: {
        "max-chunk-mb": { type: "string" },
        out: { type: "string" },
        "dry-run": { type: "boolean", default: false },
        json: { type: "boolean", default: false },
        help: { type: "boolean", short: "h", default: false },
      },
    });
  } catch (error) {
    io.stderr(`옵션 오류: ${error instanceof Error ? error.message : String(error)}\n${STREAM_PACK_HELP}`);
    return 2;
  }

  if (parsed.values.help) {
    io.stdout(STREAM_PACK_HELP);
    return 0;
  }

  const targetArg = parsed.positionals[0];
  if (!targetArg) {
    io.stderr(`분할 검사할 파일 경로를 지정해 주세요.\n${STREAM_PACK_HELP}`);
    return 2;
  }

  const maxChunkMb = parsed.values["max-chunk-mb"] !== undefined
    ? Number(parsed.values["max-chunk-mb"])
    : DEFAULT_MAX_CHUNK_MB;
  if (!Number.isFinite(maxChunkMb) || maxChunkMb <= 0 || maxChunkMb > MAX_ALLOWED_CHUNK_MB) {
    io.stderr(`--max-chunk-mb 값은 0 초과 ${MAX_ALLOWED_CHUNK_MB} 이하 숫자여야 합니다.\n`);
    return 2;
  }

  const filePath = resolve(io.cwd, targetArg);
  const outDir = parsed.values.out ? resolve(io.cwd, parsed.values.out) : null;
  const dryRun = Boolean(parsed.values["dry-run"]);

  let report;
  try {
    report = await createStreamPack({ filePath, maxChunkMb, outDir, dryRun });
  } catch (error) {
    io.stderr(`스트림 팩 처리 실패: ${error instanceof Error ? error.message : String(error)}\n`);
    return 2;
  }

  if (parsed.values.json) {
    io.stdout(`${JSON.stringify(report, null, 2)}\n`);
    return 0;
  }

  const lines = [
    `ToonStudio 로컬 컴패니언 스트림 팩 (${report.dryRun ? "사전 계획 · 쓰기 없음" : "분할 저장 완료"})`,
    `- 원본 파일: ${report.sourceFile.fileName} (${report.sourceFile.sizeMiB} MiB · ${report.sourceFile.sizeBytes} bytes)`,
    `- 바이너리 헤더: ${formatHeaderLine(report.header)}`,
    `- 브라우저 예산: ${report.browserBudget.labelKo}`,
    `  ${report.browserBudget.reasonKo}`,
    `- 청크 계획: 총 ${report.chunking.chunkCount}개 (최대 ${report.chunking.maxChunkMiB} MiB/청크)`,
  ];

  if (report.chunking.written && report.chunking.manifestPath) {
    lines.push(`- 매니페스트 저장: ${report.chunking.manifestPath}`);
    lines.push(`- 원본 SHA-256: ${report.sourceFile.sha256}`);
  }

  if (Array.isArray(report.header.warnings) && report.header.warnings.length > 0) {
    lines.push("- 헤더 주의 사항:");
    for (const warning of report.header.warnings) {
      lines.push(`  • ${warning}`);
    }
  }

  lines.push("", "로컬 루프백 컴패니언 인계 명령:", `  ${report.handoff.serveCommand}`, "", "체크리스트:");
  for (const step of report.handoff.checklist) {
    lines.push(`  ${step}`);
  }

  io.stdout(`${lines.join("\n")}\n`);
  return 0;
}
