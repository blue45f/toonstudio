/**
 * `toonstudio companion` — 올인원 로컬 컴패니언(Native GPU/NPU Bridge + Ollama + MCP) 진단·번들 생성기.
 *
 * 브라우저 샌드박스(WASM64/WASM32 + SIMD128 + WebGPU WGSL)와 설치형 로컬 컴패니언
 * (Apple Metal/ANE/NEON · NVIDIA CUDA/TensorRT · x86 AVX-512/AVX2 · Ollama · MCP)의
 * 물리적 실행 경계를 정직하게 구분해 실제 호스트 역량만 실측한다.
 *
 * 외부 런타임 의존성 0개(순수 Node 24 내장 모듈), 시크릿 원문 하드코딩 0건.
 */

import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

import { inspectLocalHardware } from "./gpu-pair.mjs";
import { buildMcpConfig } from "./mcp.mjs";

const MODULE_DIR = dirname(fileURLToPath(import.meta.url));
const PACKAGE_DIR = resolve(MODULE_DIR, "..", "..");
const REPO_ROOT_CANDIDATE = resolve(PACKAGE_DIR, "..", "..");

export const COMPANION_SCHEMA_VERSION = 1;
export const DEFAULT_BRIDGE_PORT = 19318;
export const DEFAULT_OLLAMA_BASE_URL = "http://127.0.0.1:11434";
export const COMPANION_MCP_CLIENT_TARGETS = Object.freeze(["claude", "cursor", "antigravity"]);

export const COMPANION_HELP = `사용법:
  toonstudio companion --check [--offline] [--json]
  toonstudio companion --generate-bundle-config [--client claude|cursor|antigravity|all] [--out <폴더>] [--dry-run] [--toonstudio-only] [--offline] [--json]

설명:
  로컬 PC의 CPU ISA(NEON/AVX2/AVX-512), GPU/NPU(Apple Metal·NVIDIA CUDA), Ollama 로컬 모델 서버,
  ToonStudio Native Bridge 데몬 및 MCP 브리지를 한 번에 점검하고 올인원 로컬 컴패니언 매니페스트를 생성합니다.

옵션:
  --check                   로컬 하드웨어·ISA·Ollama·Native Bridge·MCP 역량 실측 점검
  --generate-bundle-config  올인원 컴패니언 번들 매니페스트 및 클라이언트별 MCP 설정 생성
  --client <이름>           claude | cursor | antigravity | all (기본값: all)
  --out <폴더>              생성된 번들 매니페스트와 MCP 설정을 저장할 폴더 (--dry-run 시 미기록)
  --dry-run                 디스크에 쓰지 않고 생성 계획과 매니페스트 미리보기만 출력
  --toonstudio-only         MCP 설정에서 Blender/Tripo/Meshy 보조 서버 제외
  --offline                 Ollama 로컬 HTTP 조회(127.0.0.1:11434)를 건너뛰고 오프라인 점검
  --json                    기계 판독용 JSON 출력
  -h, --help                이 도움말 표시
`;

/**
 * 기본 명령 실행기 (테스트에서 주입 가능).
 * @param {string} command
 * @param {string[]} args
 * @param {{ timeoutMs?: number }} [opts]
 */
function defaultExecCommand(command, args, opts = {}) {
  const result = spawnSync(command, args, {
    encoding: "utf8",
    timeout: opts.timeoutMs ?? 2_000,
    stdio: ["ignore", "pipe", "pipe"],
  });
  if (result.error) {
    return { ok: false, status: -1, stdout: "", stderr: result.error.message };
  }
  return {
    ok: result.status === 0,
    status: result.status ?? -1,
    stdout: (result.stdout ?? "").trim(),
    stderr: (result.stderr ?? "").trim(),
  };
}

/**
 * 기본 로컬 HTTP JSON 조회기 (루프백 127.0.0.1 전용, 테스트 주입 가능).
 * @param {string} url
 * @param {number} timeoutMs
 */
async function defaultFetchLocalJson(url, timeoutMs = 1_200) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, { signal: controller.signal });
    if (!response.ok) {
      return { ok: false, status: response.status, data: null };
    }
    const data = await response.json();
    return { ok: true, status: response.status, data };
  } catch (error) {
    return {
      ok: false,
      status: 0,
      data: null,
      error: error instanceof Error ? error.message : String(error),
    };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * 컴파일된 `studio-gpu-npu-bridge-daemon` 실행 파일 경로를 탐색한다.
 * @param {string} repoRoot
 */
export function resolveNativeBridgeBinaryPath(repoRoot = REPO_ROOT_CANDIDATE) {
  const exeName =
    process.platform === "win32"
      ? "studio-gpu-npu-bridge-daemon.exe"
      : "studio-gpu-npu-bridge-daemon";
  const candidates = [
    join(repoRoot, "crates", "studio-native-gpu-npu-bridge", "target", "release", exeName),
    join(repoRoot, "crates", "studio-native-gpu-npu-bridge", "target", "debug", exeName),
  ];
  for (const candidate of candidates) {
    if (existsSync(candidate)) {
      return candidate;
    }
  }
  return null;
}

/**
 * OS 기본 인터페이스(`sysctl` 또는 `/proc/cpuinfo`)로 CPU SIMD ISA를 실측한다.
 */
function probeCpuIsaFromOs({ platform, arch, execCommand, readFile }) {
  const features = {
    avx512f: false,
    avx512bw: false,
    avx2: false,
    fma: false,
    sse4_2: false,
    neon: false,
    dotprod: false,
    fp16: false,
    i8mm: false,
  };

  if (platform === "darwin" && arch === "arm64") {
    features.neon = true;
    const dotprod = execCommand("sysctl", ["-n", "hw.optional.arm.FEAT_DotProd"]);
    const fp16 = execCommand("sysctl", ["-n", "hw.optional.arm.FEAT_FP16"]);
    const i8mm = execCommand("sysctl", ["-n", "hw.optional.arm.FEAT_I8MM"]);
    features.dotprod = dotprod.ok && dotprod.stdout === "1";
    features.fp16 = fp16.ok && fp16.stdout === "1";
    features.i8mm = i8mm.ok && i8mm.stdout === "1";
  } else if (platform === "darwin" && arch === "x64") {
    const basic = execCommand("sysctl", ["-n", "machdep.cpu.features"]);
    const leaf7 = execCommand("sysctl", ["-n", "machdep.cpu.leaf7_features"]);
    const tokenSet = new Set(
      `${basic.ok ? basic.stdout : ""} ${leaf7.ok ? leaf7.stdout : ""}`
        .toUpperCase()
        .split(/\s+/)
        .filter(Boolean),
    );
    features.sse4_2 = tokenSet.has("SSE4.2");
    features.fma = tokenSet.has("FMA");
    features.avx2 = tokenSet.has("AVX2");
    features.avx512f = tokenSet.has("AVX512F");
    features.avx512bw = tokenSet.has("AVX512BW");
  } else if (platform === "linux") {
    const cpuinfo = readFile("/proc/cpuinfo");
    if (cpuinfo) {
      const flagLine = cpuinfo
        .split("\n")
        .find((line) => line.startsWith("flags") || line.startsWith("Features"));
      if (flagLine) {
        const flags = new Set(flagLine.toLowerCase().split(/[\s:]+/).filter(Boolean));
        features.sse4_2 = flags.has("sse4_2");
        features.fma = flags.has("fma");
        features.avx2 = flags.has("avx2");
        features.avx512f = flags.has("avx512f");
        features.avx512bw = flags.has("avx512bw");
        features.neon = flags.has("asimd") || flags.has("neon");
        features.dotprod = flags.has("asimddp");
        features.fp16 = flags.has("fphp") || flags.has("asimdhp");
        features.i8mm = flags.has("i8mm");
      }
    }
  } else if (arch === "arm64") {
    features.neon = true;
  }

  let bestSimdTier = "scalar";
  let vectorWidthBits = 64;
  if (features.avx512f && features.avx512bw) {
    bestSimdTier = "avx512bw";
    vectorWidthBits = 512;
  } else if (features.avx512f) {
    bestSimdTier = "avx512f";
    vectorWidthBits = 512;
  } else if (features.avx2) {
    bestSimdTier = "avx2";
    vectorWidthBits = 256;
  } else if (features.neon && features.i8mm) {
    bestSimdTier = "neon-i8mm";
    vectorWidthBits = 128;
  } else if (features.neon && features.dotprod) {
    bestSimdTier = "neon-dotprod";
    vectorWidthBits = 128;
  } else if (features.neon) {
    bestSimdTier = "neon";
    vectorWidthBits = 128;
  } else if (features.sse4_2) {
    bestSimdTier = "sse4.2";
    vectorWidthBits = 128;
  }

  return {
    source: "os-probe",
    arch: arch === "x64" ? "x86_64" : arch === "arm64" ? "aarch64" : arch,
    bestSimdTier,
    vectorWidthBits,
    features,
  };
}

/**
 * NVIDIA CUDA GPU를 `nvidia-smi`로 실측한다 (미설치 시 추측하지 않고 `detected: false`).
 */
function probeNvidiaCuda(execCommand) {
  const smi = execCommand("nvidia-smi", [
    "--query-gpu=name,memory.total,driver_version",
    "--format=csv,noheader,nounits",
  ]);
  if (!smi.ok || !smi.stdout) {
    return {
      detected: false,
      gpus: [],
    };
  }
  const gpus = smi.stdout
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const [name = "NVIDIA GPU", memRaw = "0", driverVersion = "unknown"] = line
        .split(",")
        .map((part) => part.trim());
      const vramMb = Number.parseInt(memRaw, 10);
      return {
        name,
        vramMb: Number.isFinite(vramMb) ? vramMb : 0,
        driverVersion,
      };
    });
  return {
    detected: gpus.length > 0,
    gpus,
  };
}

/**
 * 로컬 Ollama CLI 및 루프백 데몬(`127.0.0.1:11434`) 상태를 실측한다.
 */
async function probeLocalOllama({ offline, ollamaBaseUrl, execCommand, fetchLocalJson }) {
  const versionRes = execCommand("ollama", ["--version"]);
  const installed = versionRes.ok;
  const version = installed ? versionRes.stdout.replace(/^ollama version is\s*/i, "").trim() : null;

  if (offline) {
    return {
      installed,
      version,
      endpoint: ollamaBaseUrl,
      reachable: false,
      skippedOffline: true,
      models: [],
    };
  }

  let baseEnd = ollamaBaseUrl.length;
  while (baseEnd > 0 && ollamaBaseUrl.charAt(baseEnd - 1) === "/") baseEnd -= 1;
  const tagsUrl = `${ollamaBaseUrl.slice(0, baseEnd)}/api/tags`;
  const tagsRes = await fetchLocalJson(tagsUrl, 1_200);
  if (!tagsRes.ok || !tagsRes.data || !Array.isArray(tagsRes.data.models)) {
    return {
      installed,
      version,
      endpoint: ollamaBaseUrl,
      reachable: false,
      skippedOffline: false,
      models: [],
    };
  }

  const models = tagsRes.data.models
    .map((entry) => (typeof entry?.name === "string" ? entry.name : null))
    .filter(Boolean);

  return {
    installed: true,
    version,
    endpoint: ollamaBaseUrl,
    reachable: true,
    skippedOffline: false,
    models,
  };
}

/**
 * 로컬 PC의 하드웨어·CPU ISA·Native Bridge·Ollama·MCP 역량을 통합 프로브한다.
 * @param {{
 *   repoRoot?: string;
 *   offline?: boolean;
 *   ollamaBaseUrl?: string;
 *   platform?: string;
 *   arch?: string;
 *   execCommand?: typeof defaultExecCommand;
 *   fetchLocalJson?: typeof defaultFetchLocalJson;
 *   readFile?: (path: string) => string | null;
 *   bridgeBinaryPath?: string | null;
 *   localHardware?: ReturnType<typeof inspectLocalHardware>;
 * }} [options]
 */
export async function probeLocalCompanionCapabilities(options = {}) {
  const repoRoot = options.repoRoot ?? REPO_ROOT_CANDIDATE;
  const offline = Boolean(options.offline);
  const ollamaBaseUrl = options.ollamaBaseUrl ?? DEFAULT_OLLAMA_BASE_URL;
  const platform = options.platform ?? os.platform();
  const arch = options.arch ?? os.arch();
  const execCommand = options.execCommand ?? defaultExecCommand;
  const fetchLocalJson = options.fetchLocalJson ?? defaultFetchLocalJson;
  const readFile =
    options.readFile ??
    ((targetPath) => {
      try {
        return readFileSync(targetPath, "utf8");
      } catch {
        return null;
      }
    });

  const hardware = options.localHardware ?? inspectLocalHardware();
  const bridgeBinaryPath =
    options.bridgeBinaryPath !== undefined
      ? options.bridgeBinaryPath
      : resolveNativeBridgeBinaryPath(repoRoot);

  let nativeBridgeProbe = null;
  if (bridgeBinaryPath) {
    const daemonRes = execCommand(bridgeBinaryPath, ["--probe-host"]);
    if (daemonRes.ok && daemonRes.stdout) {
      try {
        nativeBridgeProbe = JSON.parse(daemonRes.stdout);
      } catch {
        nativeBridgeProbe = null;
      }
    }
  }

  const cpuIsa = nativeBridgeProbe?.cpu_isa
    ? {
        source: "native-bridge-daemon",
        arch: nativeBridgeProbe.cpu_isa.arch,
        bestSimdTier: nativeBridgeProbe.cpu_isa.best_simd_tier,
        vectorWidthBits: nativeBridgeProbe.cpu_isa.vector_width_bits,
        features: nativeBridgeProbe.cpu_isa.features,
      }
    : probeCpuIsaFromOs({ platform, arch, execCommand, readFile });

  const nvidiaCuda = probeNvidiaCuda(execCommand);
  const ollama = await probeLocalOllama({ offline, ollamaBaseUrl, execCommand, fetchLocalJson });
  const mcpServerPath = join(repoRoot, "tools", "toonstudio-mcp", "server.mjs");
  const mcpBridgeDetected = existsSync(mcpServerPath);

  const isAppleSilicon = platform === "darwin" && arch === "arm64";
  let gpuAccelerationProfile = "webgpu-wgsl-fallback";
  if (nvidiaCuda.detected) {
    gpuAccelerationProfile = "nvidia-cuda-tensorrt-native";
  } else if (isAppleSilicon) {
    gpuAccelerationProfile = "apple-silicon-metal3-metalfx-ane";
  } else if (nativeBridgeProbe?.plan?.backend) {
    gpuAccelerationProfile = `native-${nativeBridgeProbe.plan.backend}`;
  }

  const recommendationsKo = [];
  if (!bridgeBinaryPath) {
    recommendationsKo.push(
      "네이티브 GPU/NPU 브리지 데몬이 아직 빌드되지 않았습니다: `cargo build --release --manifest-path crates/studio-native-gpu-npu-bridge/Cargo.toml --bin studio-gpu-npu-bridge-daemon`",
    );
  }
  if (!ollama.installed) {
    recommendationsKo.push(
      "로컬 오프라인 AI 보조 추론을 쓰려면 Ollama(https://ollama.com)를 설치한 뒤 `OLLAMA_HOST=127.0.0.1:11434 ollama serve`로 실행하세요.",
    );
  } else if (!ollama.reachable && !offline) {
    recommendationsKo.push(
      "Ollama는 설치되어 있으나 데몬이 꺼져 있습니다: `OLLAMA_HOST=127.0.0.1:11434 ollama serve`",
    );
  }

  return {
    ok: true,
    exitCode: 0,
    schemaVersion: COMPANION_SCHEMA_VERSION,
    runtimeBoundary: {
      browserSandbox: {
        supported: ["wasm64-memory64", "wasm32-simd128", "webgpu-wgsl", "shared-array-buffer-workers"],
        unsupportedByWebSpec: ["cuda", "tensorrt", "dlss", "avx512", "metal-iosurface-zero-copy"],
      },
      localCompanionNative: {
        supported: [
          cpuIsa.bestSimdTier,
          gpuAccelerationProfile,
          "loopback-ipc-127.0.0.1",
          "ollama-local-llm",
          "local-mcp-stdio",
        ],
      },
    },
    hardware,
    cpuIsa,
    gpu: {
      profile: gpuAccelerationProfile,
      appleSiliconMetal: isAppleSilicon,
      nvidiaCuda,
      negotiatedPlan: nativeBridgeProbe?.plan ?? null,
    },
    nativeBridge: {
      binaryDetected: Boolean(bridgeBinaryPath),
      binaryPath: bridgeBinaryPath,
      simdCompositorBackend: nativeBridgeProbe?.simd_compositor_backend ?? cpuIsa.bestSimdTier,
      loopbackEndpoint: `http://127.0.0.1:${DEFAULT_BRIDGE_PORT}`,
    },
    ollama,
    mcp: {
      localServerDetected: mcpBridgeDetected,
      serverPath: mcpBridgeDetected ? mcpServerPath : null,
    },
    recommendationsKo,
  };
}

/**
 * 올인원 ToonStudio Local Companion 번들 매니페스트 및 클라이언트별 MCP 설정을 생성한다.
 * @param {{
 *   client?: string;
 *   includeWorkflowServers?: boolean;
 *   outDir?: string | null;
 *   dryRun?: boolean;
 *   repoRoot?: string;
 *   offline?: boolean;
 *   probeResult?: Awaited<ReturnType<typeof probeLocalCompanionCapabilities>>;
 * }} [options]
 */
export async function generateCompanionBundleConfig(options = {}) {
  const clientArg = String(options.client ?? "all").toLowerCase();
  const targets =
    clientArg === "all"
      ? [...COMPANION_MCP_CLIENT_TARGETS]
      : COMPANION_MCP_CLIENT_TARGETS.includes(clientArg)
        ? [clientArg]
        : null;

  if (!targets) {
    return {
      ok: false,
      exitCode: 2,
      error: `지원하지 않는 --client 값입니다: ${options.client} (허용: claude, cursor, antigravity, all)`,
    };
  }

  const probe =
    options.probeResult ??
    (await probeLocalCompanionCapabilities({
      repoRoot: options.repoRoot,
      offline: options.offline,
    }));

  const mcpConfigs = {};
  for (const target of targets) {
    const built = buildMcpConfig({
      client: target,
      includeWorkflowServers: options.includeWorkflowServers !== false,
    });
    if (!built.ok) {
      return built;
    }
    mcpConfigs[target] = {
      clientLabelKo: built.clientLabelKo,
      configPathHint: built.configPathHint,
      config: built.config,
    };
  }

  const bridgeCommand = probe.nativeBridge.binaryPath
    ? {
        command: probe.nativeBridge.binaryPath,
        args: [],
        probeArgs: ["--probe-host"],
        ready: true,
      }
    : {
        command: "cargo",
        args: [
          "run",
          "--release",
          "--manifest-path",
          "crates/studio-native-gpu-npu-bridge/Cargo.toml",
          "--bin",
          "studio-gpu-npu-bridge-daemon",
        ],
        probeArgs: ["--", "--probe-host"],
        ready: false,
      };

  const bundleManifest = {
    schemaVersion: COMPANION_SCHEMA_VERSION,
    packageName: "toonstudio-local-companion",
    generatedBy: "@toonstudio/cli",
    securityPolicy: {
      bindAddress: "127.0.0.1",
      zeroSecretsInConfig: true,
      zeroBillGuard: true,
    },
    hostCapabilities: {
      os: probe.hardware.os,
      arch: probe.hardware.arch,
      cpuModel: probe.hardware.cpuModel,
      cpuCores: probe.hardware.cpuCores,
      totalMemoryGb: probe.hardware.totalMemoryGb,
      cpuIsa: probe.cpuIsa,
      gpuProfile: probe.gpu.profile,
      appleSiliconMetal: probe.gpu.appleSiliconMetal,
      nvidiaCudaDetected: probe.gpu.nvidiaCuda.detected,
      ollamaReachable: probe.ollama.reachable,
    },
    launchers: {
      nativeGpuNpuBridge: {
        ...bridgeCommand,
        env: {
          TOONSTUDIO_BRIDGE_HOST: "127.0.0.1",
          TOONSTUDIO_BRIDGE_PORT: String(DEFAULT_BRIDGE_PORT),
        },
      },
      ollama: {
        command: "ollama",
        args: ["serve"],
        endpoint: probe.ollama.endpoint,
        env: {
          OLLAMA_HOST: "127.0.0.1:11434",
        },
        recommendedManualModels: ["qwen2.5:7b-instruct", "llava:7b"],
        autoDownload: false,
      },
      mcpBridge: {
        serverPath: probe.mcp.serverPath,
        clients: Object.keys(mcpConfigs),
      },
    },
    mcpConfigs,
  };

  const outDir = options.outDir ? resolve(options.outDir) : null;
  const dryRun = Boolean(options.dryRun) || !outDir;
  const filesPlan = [
    {
      relativePath: "toonstudio-companion.bundle.json",
      content: `${JSON.stringify(bundleManifest, null, 2)}\n`,
    },
    ...targets.map((target) => ({
      relativePath: `mcp.${target}.json`,
      content: `${JSON.stringify(mcpConfigs[target].config, null, 2)}\n`,
    })),
  ];

  const writtenFiles = [];
  if (!dryRun && outDir) {
    mkdirSync(outDir, { recursive: true });
    for (const file of filesPlan) {
      const fullPath = join(outDir, file.relativePath);
      writeFileSync(fullPath, file.content, "utf8");
      writtenFiles.push(fullPath);
    }
  }

  return {
    ok: true,
    exitCode: 0,
    dryRun,
    outDir,
    filesToWrite: filesPlan.map((file) => (outDir ? join(outDir, file.relativePath) : file.relativePath)),
    writtenFiles,
    manifest: bundleManifest,
  };
}

/**
 * `toonstudio companion` CLI 핸들러.
 * @param {string[]} argv
 * @param {{ cwd: string; stdout: (text: string) => void; stderr: (text: string) => void }} io
 */
export async function runCompanionCommand(argv, io) {
  let parsed;
  try {
    parsed = parseArgs({
      args: argv,
      allowPositionals: false,
      strict: true,
      options: {
        check: { type: "boolean", default: false },
        "generate-bundle-config": { type: "boolean", default: false },
        client: { type: "string", default: "all" },
        out: { type: "string" },
        "dry-run": { type: "boolean", default: false },
        "toonstudio-only": { type: "boolean", default: false },
        offline: { type: "boolean", default: false },
        json: { type: "boolean", default: false },
        help: { type: "boolean", short: "h", default: false },
      },
    });
  } catch (error) {
    io.stderr(`인자 오류: ${error instanceof Error ? error.message : String(error)}\n${COMPANION_HELP}`);
    return 2;
  }

  if (parsed.values.help) {
    io.stdout(COMPANION_HELP);
    return 0;
  }

  const doGenerate = parsed.values["generate-bundle-config"];
  const doCheck = parsed.values.check || !doGenerate;

  if (doGenerate) {
    const outDir = parsed.values.out ? resolve(io.cwd, parsed.values.out) : null;
    const result = await generateCompanionBundleConfig({
      client: parsed.values.client,
      includeWorkflowServers: !parsed.values["toonstudio-only"],
      outDir,
      dryRun: parsed.values["dry-run"],
      offline: parsed.values.offline,
    });
    if (!result.ok) {
      if (parsed.values.json) {
        io.stdout(`${JSON.stringify(result, null, 2)}\n`);
      } else {
        io.stderr(`오류: ${result.error}\n`);
      }
      return result.exitCode;
    }
    if (parsed.values.json) {
      io.stdout(`${JSON.stringify(result, null, 2)}\n`);
      return 0;
    }
    const modeLabel = result.dryRun ? "미리보기(dry-run)" : "파일 생성 완료";
    const lines = [
      `ToonStudio Local Companion 번들 설정 [${modeLabel}]`,
      `  호스트 ISA: ${result.manifest.hostCapabilities.cpuIsa.bestSimdTier} (${result.manifest.hostCapabilities.cpuIsa.vectorWidthBits}-bit)`,
      `  GPU 가속 프로필: ${result.manifest.hostCapabilities.gpuProfile}`,
      `  포함 MCP 클라이언트: ${result.manifest.launchers.mcpBridge.clients.join(", ")}`,
      `  대상 파일:`,
      ...result.filesToWrite.map((p) => `    - ${p}`),
    ];
    io.stdout(`${lines.join("\n")}\n`);
    return 0;
  }

  if (doCheck) {
    const probe = await probeLocalCompanionCapabilities({
      offline: parsed.values.offline,
    });
    if (parsed.values.json) {
      io.stdout(`${JSON.stringify(probe, null, 2)}\n`);
      return 0;
    }
    const lines = [
      "ToonStudio Local Companion 하드웨어·런타임 점검",
      `  OS / 아키텍처: ${probe.hardware.os} (${probe.hardware.arch}) · ${probe.hardware.cpuModel} (${probe.hardware.cpuCores}코어, ${probe.hardware.totalMemoryGb} GiB)`,
      `  CPU SIMD ISA: ${probe.cpuIsa.bestSimdTier} (${probe.cpuIsa.vectorWidthBits}-bit, 출처: ${probe.cpuIsa.source})`,
      `  GPU 가속 프로필: ${probe.gpu.profile} (NVIDIA CUDA: ${probe.gpu.nvidiaCuda.detected ? probe.gpu.nvidiaCuda.gpus.map((g) => g.name).join(", ") : "미감지"})`,
      `  Native Bridge 데몬: ${probe.nativeBridge.binaryDetected ? `준비됨 (${probe.nativeBridge.binaryPath})` : "미빌드"}`,
      `  Ollama 로컬 추론: ${probe.ollama.reachable ? `실행 중 (${probe.ollama.models.length}개 모델)` : probe.ollama.installed ? `설치됨(${probe.ollama.version ?? "버전 미상"}, 데몬 대기)` : "미설치"}`,
      `  ToonStudio MCP 서버: ${probe.mcp.localServerDetected ? "감지됨" : "미감지"}`,
    ];
    if (probe.recommendationsKo.length > 0) {
      lines.push("", "권장 다음 단계:");
      for (const rec of probe.recommendationsKo) {
        lines.push(`  - ${rec}`);
      }
    }
    io.stdout(`${lines.join("\n")}\n`);
    return 0;
  }

  return 0;
}
