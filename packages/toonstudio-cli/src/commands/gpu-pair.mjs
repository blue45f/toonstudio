/**
 * `toonstudio gpu-pair` — 로컬 PC GPU/NPU 하드웨어 점검 및 원클릭 웹 스튜디오 페어링 코드 생성.
 */

import { randomBytes } from "node:crypto";
import os from "node:os";
import { parseArgs } from "node:util";

const PAIRING_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const DEFAULT_TTL_SECONDS = 300;
const MIN_TTL_SECONDS = 60;
const MAX_TTL_SECONDS = 1800;
const DEFAULT_DEVICES_BASE_URL = "https://www.toonstudio.cloud/devices";

export const GPU_PAIR_HELP = `사용법:
  toonstudio gpu-pair [--ttl <초>] [--json]

설명:
  현재 PC의 CPU·메모리·OS·가속기(Apple Silicon/GPU/NPU) 구성을 확인하고,
  IP 주소 입력 없이 웹 스튜디오와 1클릭으로 연결할 수 있는 단기 페어링 코드와 딥링크를 발급합니다.

옵션:
  --ttl <초>    페어링 코드 유효 시간 (60~1800초, 기본값: 300)
  --json        기계 판독용 JSON 출력
  -h, --help    이 도움말 표시
`;

/**
 * 혼동 문자를 제외한 단기 페어링 코드(TS-XXXX-XXXX)를 생성한다.
 */
export function generatePairingCode() {
  const bytes = randomBytes(8);
  let raw = "";
  for (let i = 0; i < 8; i += 1) {
    raw += PAIRING_ALPHABET[bytes[i] % PAIRING_ALPHABET.length];
  }
  return `TS-${raw.slice(0, 4)}-${raw.slice(4, 8)}`;
}

/**
 * 로컬 하드웨어 역량을 Node os API로 실측한다(미확인 GPU VRAM은 추측하지 않고 힌트만 표시).
 */
export function inspectLocalHardware() {
  const platform = os.platform();
  const release = os.release();
  const arch = os.arch();
  const cpus = os.cpus() ?? [];
  const cpuCores = cpus.length;
  const cpuModel = cpus[0]?.model?.trim() || "알 수 없음";
  const totalMemoryGb = Number((os.totalmem() / (1024 ** 3)).toFixed(1));
  const freeMemoryGb = Number((os.freemem() / (1024 ** 3)).toFixed(1));

  let acceleratorHint = "표준 CPU/WebGPU 보조 연산";
  let appleSilicon = false;

  if (platform === "darwin" && arch === "arm64") {
    appleSilicon = true;
    acceleratorHint = "Apple Silicon 통합 메모리 (Metal · WebGPU · CoreML/NPU 가속 권장)";
  } else if (platform === "win32") {
    acceleratorHint = "Windows PC (DirectX 12 · WebGPU / 외장 GPU 브리지 권장)";
  } else if (platform === "linux") {
    acceleratorHint = "Linux 워크스테이션 (Vulkan · WebGPU / 로컬 GPU 브리지 권장)";
  }

  return {
    os: platform,
    osRelease: release,
    arch,
    cpuModel,
    cpuCores,
    totalMemoryGb,
    freeMemoryGb,
    appleSilicon,
    acceleratorHint,
  };
}

/**
 * 단기 페어링 세션과 딥링크를 생성한다.
 * @param {{ ttlSeconds?: number; nowMs?: number }} options
 */
export function createGpuPairingSession(options = {}) {
  const ttlSeconds = Number(options.ttlSeconds ?? DEFAULT_TTL_SECONDS);
  if (!Number.isFinite(ttlSeconds) || ttlSeconds < MIN_TTL_SECONDS || ttlSeconds > MAX_TTL_SECONDS) {
    return {
      ok: false,
      exitCode: 2,
      error: `--ttl 값은 ${MIN_TTL_SECONDS}~${MAX_TTL_SECONDS}초 사이의 숫자여야 합니다.`,
    };
  }

  const nowMs = options.nowMs ?? Date.now();
  const pairingCode = generatePairingCode();
  const hardware = inspectLocalHardware();
  const issuedAt = new Date(nowMs).toISOString();
  const expiresAt = new Date(nowMs + Math.round(ttlSeconds) * 1000).toISOString();

  const params = new URLSearchParams({
    pair: pairingCode,
    os: hardware.os,
    arch: hardware.arch,
    cores: String(hardware.cpuCores),
    ramGb: String(hardware.totalMemoryGb),
  });
  const deepLink = `${DEFAULT_DEVICES_BASE_URL}?${params.toString()}`;

  return {
    ok: true,
    exitCode: 0,
    pairingCode,
    ttlSeconds: Math.round(ttlSeconds),
    issuedAt,
    expiresAt,
    deepLink,
    hardware,
    instructionsKo: [
      "위 딥링크를 웹 스튜디오가 열린 브라우저에서 여세요(수동 IP 입력 불필요).",
      "보조 기기 허브(/devices)에서 표시된 페어링 코드가 일치하는지 확인한 뒤 연결을 승인하세요.",
      `보안을 위해 코드는 ${Math.round(ttlSeconds)}초 뒤 자동 만료됩니다.`,
    ],
  };
}

/**
 * `toonstudio gpu-pair` CLI 핸들러.
 * @param {string[]} argv
 * @param {{ stdout: (text: string) => void; stderr: (text: string) => void }} io
 */
export function runGpuPairCommand(argv, io) {
  let parsed;
  try {
    parsed = parseArgs({
      args: argv,
      allowPositionals: false,
      strict: true,
      options: {
        ttl: { type: "string" },
        json: { type: "boolean", default: false },
        help: { type: "boolean", short: "h", default: false },
      },
    });
  } catch (error) {
    io.stderr(`인자 오류: ${error instanceof Error ? error.message : String(error)}\n${GPU_PAIR_HELP}`);
    return 2;
  }

  if (parsed.values.help) {
    io.stdout(GPU_PAIR_HELP);
    return 0;
  }

  const result = createGpuPairingSession({
    ttlSeconds: parsed.values.ttl !== undefined ? Number(parsed.values.ttl) : DEFAULT_TTL_SECONDS,
  });

  if (parsed.values.json) {
    io.stdout(`${JSON.stringify(result, null, 2)}\n`);
    return result.exitCode;
  }

  if (!result.ok) {
    io.stderr(`오류: ${result.error}\n`);
    return result.exitCode;
  }

  const hw = result.hardware;
  const lines = [
    "ToonStudio PC GPU·NPU 원클릭 페어링 코드가 발급되었습니다.",
    "",
    `  페어링 코드: ${result.pairingCode}`,
    `  원클릭 연결 링크: ${result.deepLink}`,
    `  만료 시각: ${result.expiresAt} (${result.ttlSeconds}초 유효)`,
    "",
    "감지된 로컬 하드웨어:",
    `  • OS / 아키텍처: ${hw.os} ${hw.osRelease} (${hw.arch})`,
    `  • CPU: ${hw.cpuModel} (${hw.cpuCores}코어)`,
    `  • 메모리: 총 ${hw.totalMemoryGb}GB (가용 ${hw.freeMemoryGb}GB)`,
    `  • 가속기 힌트: ${hw.acceleratorHint}`,
    "",
    "연결 방법:",
    ...result.instructionsKo.map((line, index) => `  ${index + 1}. ${line}`),
  ];
  io.stdout(`${lines.join("\n")}\n`);
  return 0;
}
