/**
 * 개인 홈 CPU+GPU P2P 원격 렌더 팜용 3단계 무마찰 페어링 · AV1→VP9→H.264 하드웨어 프리뷰 협상 ·
 * 양측 ICE 후보 TURN 0원 차단 · 미공개 원고 경계 불변식 · Cloudflare KV 쓰기 금지 allowlist 가드.
 */
import { resolveJosa } from "@/shared/lib/resolve-josa";
import {
  CLOUDFLARE_KV_EVENTUAL_CONSISTENCY_SECONDS,
  CLOUDFLARE_KV_FREE_DAILY_WRITE_LIMIT,
  FREE_PUBLIC_STUN_SERVERS,
  HOME_P2P_MAX_CHUNK_BYTES,
  LAN_DIRECT_ESTIMATED_RTT_MS,
  MAX_CONTROL_ONLY_OVER_TURN_BYTES,
  MAX_SESSION_TURN_CONTROL_BYTES,
  SAFE_SESSION_AND_PREFERENCE_STORES,
  TURN_FREE_MAX_CONFIGURABLE_CEILING_GB,
  TURN_FREE_SAFETY_CEILING_GB,
  type CloudflareKvGuardResult,
  type EffortlessPairingInput,
  type EffortlessPairingPlan,
  type HardwareViewportPreviewPlan,
  type HardwareViewportPreviewRequest,
  type IceCandidateKind,
  type IceZeroOverageDecision,
  type ManuscriptBoundaryCheckResult,
  type ManuscriptVisibility,
  type P2pPayloadTurnGuardInput,
  type P2pPayloadTurnGuardResult,
  type P2pTransferPayloadKind,
  type RenderDestinationKind,
  type SafeStorageTargetKind,
  type StorageDataCategory,
  type StorageTargetKind,
  type ViewportPreviewCodec,
} from "./personal-home-gpu-p2p-types";

const HARDWARE_PREVIEW_CODEC_PRIORITY: readonly ViewportPreviewCodec[] = ["AV1", "VP9", "H.264"];
const SAFE_STORE_SET = new Set<string>(SAFE_SESSION_AND_PREFERENCE_STORES);
const HEAVY_MEDIA_PAYLOAD_KINDS = new Set<P2pTransferPayloadKind>([
  "video-4k-frame",
  "media-stream",
  "model-weights",
]);

function isFiniteInRange(value: unknown, min: number, max: number): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= min && value <= max;
}

function clampMonthlyTurnSafetyCeilingGb(rawCeilingGb: number | undefined): number {
  if (rawCeilingGb === undefined) return TURN_FREE_SAFETY_CEILING_GB;
  if (!Number.isFinite(rawCeilingGb) || rawCeilingGb < 0) return 0;
  return Number(Math.min(TURN_FREE_MAX_CONFIGURABLE_CEILING_GB, rawCeilingGb).toFixed(4));
}

/** 선택형 저지연 3D 뷰포트 스트림 메타데이터를 AV1 → VP9 → H.264 하드웨어 인코더 우선순위로 협상한다. */
export function buildHardwareViewportPreviewPlan(
  request: HardwareViewportPreviewRequest,
): HardwareViewportPreviewPlan {
  const hwSet = new Set(request.supportedHardwareCodecs);
  const swSet = new Set(request.supportedSoftwareCodecs ?? ["H.264"]);
  const width = isFiniteInRange(request.targetWidth, 1, 16384) ? Math.max(320, Math.min(3840, Math.round(request.targetWidth))) : 1280;
  const height = isFiniteInRange(request.targetHeight, 1, 16384) ? Math.max(180, Math.min(2160, Math.round(request.targetHeight))) : 720;
  const fps = isFiniteInRange(request.targetFps ?? 60, 1, 240) ? Math.max(15, Math.min(120, Math.round(request.targetFps ?? 60))) : 60;

  if (request.localIceCandidateType === "relay" || request.remoteIceCandidateType === "relay") {
    const fallbackCodec = HARDWARE_PREVIEW_CODEC_PRIORITY.find((codec) => hwSet.has(codec) || swSet.has(codec)) ?? "H.264";
    return {
      enabled: false,
      selectedCodec: fallbackCodec,
      hardwareAccelerated: false,
      width,
      height,
      fps: 0,
      bitrateKbps: 0,
      lowLatencyProfile: "ultra-low-latency-p2p",
      fallbackTarget: "local-webgpu",
      notes: "TURN 릴레이 경로에서는 4K/3D 원격 뷰포트 영상 스트림을 차단하고 로컬 기기 WebGPU 렌더링으로 즉시 폴백합니다(유료 TURN 소진 ₩0).",
    };
  }

  const hwCodec = HARDWARE_PREVIEW_CODEC_PRIORITY.find((codec) => hwSet.has(codec));
  if (hwCodec) {
    const defaultBitrate = hwCodec === "AV1" ? 4500 : hwCodec === "VP9" ? 6000 : 8000;
    const maxBitrate = isFiniteInRange(request.maxBitrateKbps ?? defaultBitrate, 100, 100_000)
      ? (request.maxBitrateKbps ?? defaultBitrate)
      : defaultBitrate;
    return {
      enabled: true,
      selectedCodec: hwCodec,
      hardwareAccelerated: true,
      width,
      height,
      fps,
      bitrateKbps: Math.min(defaultBitrate, maxBitrate),
      lowLatencyProfile: "ultra-low-latency-p2p",
      notes: `${hwCodec} 하드웨어 인코더로 저지연 3D 뷰포트 프리뷰(${width}x${height}@${fps}fps)를 전송합니다.`,
    };
  }

  const swCodec = HARDWARE_PREVIEW_CODEC_PRIORITY.find((codec) => swSet.has(codec)) ?? "H.264";
  const cappedFps = Math.min(30, fps);
  const maxBitrate = isFiniteInRange(request.maxBitrateKbps ?? 4000, 100, 100_000) ? (request.maxBitrateKbps ?? 4000) : 4000;
  return {
    enabled: true,
    selectedCodec: swCodec,
    hardwareAccelerated: false,
    width: Math.min(1920, width),
    height: Math.min(1080, height),
    fps: cappedFps,
    bitrateKbps: Math.min(4000, maxBitrate),
    lowLatencyProfile: "ultra-low-latency-p2p",
    notes: `하드웨어 인코더 미감지로 ${swCodec} 소프트웨어 안전 프로파일(최대 1080p@${cappedFps}fps)로 폴백합니다.`,
  };
}

/**
 * 3단계 무마찰 페어링:
 * - 동일 계정 DO Presence 자동 탐색 시에도 **계정 서명 기기 인증서**가 검증된 기기만 무인 원클릭을 허용하며,
 *   인증서가 없으면 동일 계정이라도 최초 1회 6자리 SAS 대면 확인을 강제해 시그널링 MITM을 차단한다.
 */
export function planEffortlessHomePairing(input: EffortlessPairingInput): EffortlessPairingPlan {
  const wakeLockSupported = input.wakeLockApiAvailable ?? true;
  const wakeLockGuidance = {
    supported: wakeLockSupported,
    recommendedAction: wakeLockSupported
      ? "장시간 4K 타일 렌더 중 절전을 막기 위해 Screen Wake Lock을 자동 활성화합니다."
      : "브라우저가 Screen Wake Lock을 미지원하므로 렌더 중 집 PC 화면 절전 해제를 권장합니다.",
    apiCall: wakeLockSupported
      ? ("navigator.wakeLock.request('screen')" as const)
      : ("manual-power-setting-fallback" as const),
  };

  if (input.targetPeerScope === "same-account-device") {
    const matched = input.presenceDevices
      .filter((dev) => dev.accountId === input.localAccountId && dev.online && isFiniteInRange(dev.lastSeenAgeMs, 0, 30_000))
      .sort(
        (a, b) =>
          Number(Boolean(b.accountSignedDeviceCertVerified)) - Number(Boolean(a.accountSignedDeviceCertVerified))
          || Number(Boolean(b.sameLanSubnet)) - Number(Boolean(a.sameLanSubnet))
          || a.lastSeenAgeMs - b.lastSeenAgeMs,
      )[0];

    if (matched) {
      const certVerified = Boolean(matched.accountSignedDeviceCertVerified);
      const lanDirect = Boolean(input.sameLanDetected || matched.sameLanSubnet);
      return {
        stage: "same-account-one-click",
        discoverySource: "cloudflare-durable-object-presence",
        deviceKeyAuthMode: certVerified ? "account-signed-device-cert" : "ecdh-sas-required",
        requiredUserClicks: certVerified ? 1 : 2,
        estimatedSetupSeconds: certVerified ? 2 : 8,
        requiresPortForwardingOrIpInput: false,
        requiresSasConfirmation: !certVerified,
        matchedDeviceId: matched.deviceId,
        lanDirectEligible: lanDirect,
        estimatedLatencyMs: lanDirect ? LAN_DIRECT_ESTIMATED_RTT_MS : 18,
        stunRoundTripRequired: !lanDirect,
        iceServers: lanDirect ? [] : [...FREE_PUBLIC_STUN_SERVERS],
        wakeLockGuidance,
        userInstructionKo: certVerified
          ? (lanDirect
            ? `계정 서명 인증서가 확인된 같은 Wi-Fi(LAN)의 '${matched.displayName}'에 버튼 1번으로 1~3ms 직결합니다.`
            : `계정 서명 인증서가 확인된 '${matched.displayName}'에 버튼 1번으로 무료 STUN 직결 P2P를 시작합니다.`)
          : resolveJosa(`동일 계정 '${matched.displayName}'을(를) 찾았으나 기기 인증서가 미등록 상태입니다. 시그널링 위조 방지를 위해 최초 1회 6자리 SAS 화면 확인 후 연결하세요.`),
      };
    }
  }

  const lanDirect = Boolean(input.sameLanDetected);
  return {
    stage: "qr-sas-10s-pairing",
    discoverySource: "qr-sas-handshake",
    deviceKeyAuthMode: "ecdh-sas-required",
    requiredUserClicks: 2,
    estimatedSetupSeconds: 10,
    requiresPortForwardingOrIpInput: false,
    requiresSasConfirmation: true,
    matchedDeviceId: null,
    lanDirectEligible: lanDirect,
    estimatedLatencyMs: lanDirect ? LAN_DIRECT_ESTIMATED_RTT_MS : 22,
    stunRoundTripRequired: !lanDirect,
    iceServers: lanDirect ? [] : [...FREE_PUBLIC_STUN_SERVERS],
    wakeLockGuidance,
    userInstructionKo:
      "QR 코드를 스캔하고 양쪽 화면의 6자리 확인 코드(SAS)를 직접 대조하면 10초 안에 ECDH P-256 + AES-256-GCM 연결이 완료됩니다.",
  };
}

/**
 * 초과 과금 0원 강제 규칙:
 * - 로컬·원격 **양쪽** ICE 후보를 모두 검사해 어느 한쪽이라도 `relay`면 TURN 경로로 판정한다.
 * - `relay` 경로의 4K 영상·미디어 스트림·모델 가중치·`tiles` 바이너리 및 16KB 초과 메시지는
 *   즉시 차단하고 로컬 기기 WebGPU로 폴백한다.
 * - 월 무료 TURN 안전 상한(기본 800GB = 80%, 최대 950GB 클램프) 도달·미확인 또는
 *   세션 누적 TURN 예산(`maxSessionTurnBytes`) 초과 시 제어 신호까지 차단해 ₩0을 보장한다.
 */
export function evaluateIcePathZeroOveragePolicy(input: {
  readonly localCandidateType: IceCandidateKind;
  readonly remoteCandidateType: IceCandidateKind;
  readonly channel: "control" | "tiles";
  readonly payloadBytes: number;
  readonly payloadKind?: P2pTransferPayloadKind;
  readonly e2eeVerified?: boolean;
  readonly sessionTurnBytesUsed?: number;
  readonly maxSessionTurnBytes?: number;
  readonly monthlyTurnUsedGb?: number | null;
  readonly monthlyTurnSafetyCeilingGb?: number;
}): IceZeroOverageDecision {
  const used = input.sessionTurnBytesUsed ?? 0;
  const maxBudget = input.maxSessionTurnBytes ?? MAX_SESSION_TURN_CONTROL_BYTES;
  if (!Number.isSafeInteger(input.payloadBytes) || input.payloadBytes < 0 || !Number.isSafeInteger(used) || used < 0 || !Number.isSafeInteger(maxBudget) || maxBudget < 0) {
    return {
      allowed: false,
      code: "INVALID_PAYLOAD_BYTES",
      transportPath: "local-fallback",
      fallbackTarget: "local-webgpu",
      forceStunOnly: true,
      turnBytesConsumed: 0,
      cumulativeTurnBytes: Number.isSafeInteger(used) && used >= 0 ? used : 0,
      overageCostKrw: 0,
      reason: "payloadBytes 및 TURN 누적 예산 값은 비음수 안전 정수여야 합니다.",
    };
  }

  const eitherRelayed = input.localCandidateType === "relay" || input.remoteCandidateType === "relay";
  if (!eitherRelayed) {
    if (input.e2eeVerified === false) {
      return {
        allowed: false,
        code: "BLOCKED_UNENCRYPTED_TURN_RELAY",
        transportPath: "local-fallback",
        fallbackTarget: "local-webgpu",
        forceStunOnly: true,
        turnBytesConsumed: 0,
        cumulativeTurnBytes: used,
        overageCostKrw: 0,
        reason: "E2EE(ECDH P-256 + AES-256-GCM) 검증 없이 P2P 페이로드를 전송할 수 없어 로컬 WebGPU로 폴백했습니다.",
      };
    }
    const bothLanHost = input.localCandidateType === "host" && input.remoteCandidateType === "host";
    return bothLanHost
      ? {
          allowed: true,
          code: "ALLOWED_LAN_HOST_DIRECT",
          transportPath: "lan-host-direct",
          forceStunOnly: false,
          turnBytesConsumed: 0,
          cumulativeTurnBytes: used,
          overageCostKrw: 0,
          reason: "양측 ICE host 직결(LAN 1~3ms)로 STUN/TURN 비용 0원 전송을 승인합니다.",
        }
      : {
          allowed: true,
          code: "ALLOWED_STUN_DIRECT_P2P",
          transportPath: "stun-direct-p2p",
          forceStunOnly: false,
          turnBytesConsumed: 0,
          cumulativeTurnBytes: used,
          overageCostKrw: 0,
          reason: "양측 비릴레이 무료 STUN 직결 P2P 경로로 대용량 타일 전송(₩0)을 승인합니다.",
        };
  }

  if (input.payloadKind && HEAVY_MEDIA_PAYLOAD_KINDS.has(input.payloadKind)) {
    return {
      allowed: false,
      code: "BLOCKED_HEAVY_MEDIA_OVER_TURN",
      transportPath: "local-fallback",
      fallbackTarget: "local-webgpu",
      forceStunOnly: true,
      turnBytesConsumed: 0,
      cumulativeTurnBytes: used,
      overageCostKrw: 0,
      reason: `대용량 바이너리/4K 미디어(${input.payloadKind})는 TURN 릴레이 전송이 영구 금지됩니다. 로컬 기기 WebGPU로 폴백해 유료 TURN 바이트 소진을 ₩0으로 막았습니다.`,
    };
  }

  if (input.monthlyTurnUsedGb !== undefined) {
    const ceilingGb = clampMonthlyTurnSafetyCeilingGb(input.monthlyTurnSafetyCeilingGb);
    const usedGb = input.monthlyTurnUsedGb;
    const withinMonthlyCap =
      usedGb !== null && Number.isFinite(usedGb) && usedGb >= 0 && usedGb < ceilingGb;
    if (!withinMonthlyCap) {
      return {
        allowed: false,
        code: "BLOCKED_TURN_MONTHLY_FREE_CAP_REACHED",
        transportPath: "local-fallback",
        fallbackTarget: "local-webgpu",
        forceStunOnly: true,
        turnBytesConsumed: 0,
        cumulativeTurnBytes: used,
        overageCostKrw: 0,
        reason: `월 무료 TURN 안전 상한(${ceilingGb} GB)에 도달했거나 사용량이 미확인되어 릴레이를 차단하고 STUN 전용/로컬 WebGPU로 강등했습니다.`,
      };
    }
  }

  if (input.e2eeVerified === false) {
    return {
      allowed: false,
      code: "BLOCKED_UNENCRYPTED_TURN_RELAY",
      transportPath: "local-fallback",
      fallbackTarget: "local-webgpu",
      forceStunOnly: true,
      turnBytesConsumed: 0,
      cumulativeTurnBytes: used,
      overageCostKrw: 0,
      reason: "E2EE가 검증되지 않은 제어 신호는 TURN 릴레이를 통과할 수 없습니다(로컬 폴백).",
    };
  }

  if (
    input.channel === "control"
    && input.payloadKind !== "tile-binary"
    && input.payloadBytes <= MAX_CONTROL_ONLY_OVER_TURN_BYTES
  ) {
    const nextTotal = used + input.payloadBytes;
    if (nextTotal > maxBudget) {
      return {
        allowed: false,
        code: "BLOCKED_TURN_SESSION_BUDGET_EXCEEDED",
        transportPath: "local-fallback",
        fallbackTarget: "local-webgpu",
        forceStunOnly: true,
        turnBytesConsumed: 0,
        cumulativeTurnBytes: used,
        overageCostKrw: 0,
        reason: `세션 누적 TURN 제어 예산(${maxBudget}B)을 초과(${nextTotal}B)해 16KB 단편화 우회를 차단했습니다.`,
      };
    }
    return {
      allowed: true,
      code: "ALLOWED_CONTROL_ONLY_OVER_TURN",
      transportPath: "turn-control-only",
      forceStunOnly: false,
      turnBytesConsumed: input.payloadBytes,
      cumulativeTurnBytes: nextTotal,
      overageCostKrw: 0,
      reason: `대칭 NAT 환경에서 세션 누적 예산(${nextTotal}/${maxBudget}B) 내 소용량 control 신호만 제한 허용합니다.`,
    };
  }

  return {
    allowed: false,
    code: "BLOCKED_LARGE_RENDER_OVER_TURN",
    transportPath: "local-fallback",
    fallbackTarget: "local-webgpu",
    forceStunOnly: true,
    turnBytesConsumed: 0,
    cumulativeTurnBytes: used,
    overageCostKrw: 0,
    reason: "로컬 또는 원격 ICE 후보가 TURN 릴레이이므로 대용량 렌더 타일 전송을 차단하고 로컬 기기 WebGPU로 폴백했습니다(월 1TB TURN 무료 한도 보호).",
  };
}

/**
 * 대용량 바이너리·4K 미디어·청크 E2EE 전송을 무료 STUN 직결 또는 64KB 청크 E2EE 가드로 강제한다.
 * TURN 릴레이로 무거운 페이로드가 흐르지 않도록 로컬 WebGPU/WASM64 폴백으로 전환한다.
 */
export function guardP2pPayloadAgainstPaidTurn(
  input: P2pPayloadTurnGuardInput,
): P2pPayloadTurnGuardResult {
  const fallbackTarget = input.preferCpuLocalFallback ? "local-wasm64" : "local-webgpu";
  const eitherRelayed = input.localCandidateType === "relay" || input.remoteCandidateType === "relay";
  const maxPermittedChunkBytes = eitherRelayed
    ? MAX_CONTROL_ONLY_OVER_TURN_BYTES
    : HOME_P2P_MAX_CHUNK_BYTES;
  const effectiveChunkBytes = input.chunkBytes ?? input.payloadBytes;

  const baseDecision = evaluateIcePathZeroOveragePolicy({
    localCandidateType: input.localCandidateType,
    remoteCandidateType: input.remoteCandidateType,
    channel: input.channel,
    payloadBytes: input.payloadBytes,
    payloadKind: input.payloadKind,
    e2eeVerified: input.e2eeVerified,
    sessionTurnBytesUsed: input.sessionTurnBytesUsed,
    maxSessionTurnBytes: input.maxSessionTurnBytes,
    monthlyTurnUsedGb: input.monthlyTurnUsedGb,
    monthlyTurnSafetyCeilingGb: input.monthlyTurnSafetyCeilingGb,
  });

  if (!baseDecision.allowed) {
    return {
      ...baseDecision,
      fallbackTarget,
      forceStunOnly: true,
      payloadKind: input.payloadKind,
      recommendedIceServers: [...FREE_PUBLIC_STUN_SERVERS],
      maxPermittedChunkBytes,
    };
  }

  if (!Number.isSafeInteger(effectiveChunkBytes) || effectiveChunkBytes < 0) {
    return {
      allowed: false,
      code: "INVALID_PAYLOAD_BYTES",
      transportPath: "local-fallback",
      fallbackTarget,
      forceStunOnly: true,
      turnBytesConsumed: 0,
      cumulativeTurnBytes: baseDecision.cumulativeTurnBytes,
      overageCostKrw: 0,
      reason: "청크 크기는 비음수 안전 정수여야 합니다.",
      payloadKind: input.payloadKind,
      recommendedIceServers: [...FREE_PUBLIC_STUN_SERVERS],
      maxPermittedChunkBytes,
    };
  }

  if (effectiveChunkBytes > maxPermittedChunkBytes) {
    return {
      allowed: false,
      code: "BLOCKED_E2EE_CHUNK_CAP_EXCEEDED",
      transportPath: "local-fallback",
      fallbackTarget,
      forceStunOnly: true,
      turnBytesConsumed: 0,
      cumulativeTurnBytes: baseDecision.cumulativeTurnBytes,
      overageCostKrw: 0,
      reason: `E2EE 청크 크기(${effectiveChunkBytes}B)가 안전 상한(${maxPermittedChunkBytes}B)을 초과했습니다. 64KB 이하 청크 분할 전송 또는 로컬 ${fallbackTarget} 폴백을 사용하세요.`,
      payloadKind: input.payloadKind,
      recommendedIceServers: [...FREE_PUBLIC_STUN_SERVERS],
      maxPermittedChunkBytes,
    };
  }

  return {
    ...baseDecision,
    payloadKind: input.payloadKind,
    recommendedIceServers:
      baseDecision.transportPath === "lan-host-direct" ? [] : [...FREE_PUBLIC_STUN_SERVERS],
    maxPermittedChunkBytes,
  };
}

/** 미공개 원고의 외부 클라우드 미전송 불변식을 검증한다. */
export function assertManuscriptNeverLeavesPersonalBoundary(input: {
  readonly visibility: ManuscriptVisibility;
  readonly destination: RenderDestinationKind;
  readonly e2eeAndPeerAuthVerified?: boolean;
}): ManuscriptBoundaryCheckResult {
  if (input.visibility === "public-published") {
    return { allowed: true, code: "ALLOWED_PUBLIC_ASSET", reason: "공개 발행된 에셋은 지정 경로 전송이 허용됩니다." };
  }
  if (input.destination === "local-webgpu" || input.destination === "local-wasm64") {
    return { allowed: true, code: "ALLOWED_PERSONAL_BOUNDARY", reason: "미공개 원고가 작가 본인 기기 내부에서만 처리됩니다." };
  }
  if (input.destination === "home-gpu-p2p" && input.e2eeAndPeerAuthVerified === true) {
    return {
      allowed: true,
      code: "ALLOWED_PERSONAL_BOUNDARY",
      reason: "E2EE 및 SAS/계정 기기 인증이 완료된 작가 본인·NDA 인가 홈 PC 직결 경계 내에서만 전송됩니다.",
    };
  }
  return {
    allowed: false,
    code: "MANUSCRIPT_CLOUD_EXFILTRATION_BLOCKED",
    reason: `미공개 원고(${input.visibility})는 외부 클라우드/미검증 경로(${input.destination})로 절대 전송할 수 없습니다.`,
  };
}

/**
 * 3대 안전 저장소(`opfs-indexeddb`, `signed-stateless-cookie`, `onpod-pg17-explicit`)만 allowlist로 허용하고
 * Cloudflare KV(대소문자 변형·약칭 포함) 및 미승인 저장소를 모두 fail-closed 차단한다.
 */
export function guardStorageTargetAgainstCloudflareKv(input: {
  readonly dataCategory: StorageDataCategory;
  readonly targetStore: StorageTargetKind;
  readonly operation: "read" | "write";
}): CloudflareKvGuardResult {
  const recommendedStores: readonly SafeStorageTargetKind[] = SAFE_SESSION_AND_PREFERENCE_STORES;
  const rawStore = typeof input.targetStore === "string" ? input.targetStore.trim() : "";

  if (SAFE_STORE_SET.has(rawStore)) {
    return {
      allowed: true,
      code: "ALLOWED_SAFE_STORE",
      targetStore: rawStore,
      dataCategory: input.dataCategory,
      recommendedStores,
      reason: `${rawStore} 저장소는 승인된 3대 안전 저장소 allowlist에 포함되어 있습니다.`,
    };
  }

  const lower = rawStore.toLowerCase();
  if (lower === "cloudflare-kv" && input.dataCategory === "read-only-edge-manifest" && input.operation === "read") {
    return {
      allowed: true,
      code: "ALLOWED_READ_ONLY_MANIFEST",
      targetStore: rawStore,
      dataCategory: input.dataCategory,
      recommendedStores,
      reason: "읽기 전용 엣지 매니페스트 조회는 예외적으로 허용됩니다.",
    };
  }

  const isKvLike = /kv|cloudflare[-_\s]?kv/iu.test(lower);
  return {
    allowed: false,
    code: isKvLike ? "FORBIDDEN_CLOUDFLARE_KV_SESSION_OR_SETTINGS_WRITE" : "FORBIDDEN_UNAPPROVED_STORE",
    targetStore: rawStore,
    dataCategory: input.dataCategory,
    recommendedStores,
    reason: isKvLike
      ? `Cloudflare Workers KV는 무료 일 ${CLOUDFLARE_KV_FREE_DAILY_WRITE_LIMIT}회 쓰기 제한($0.50/M 과금)과 최대 ${CLOUDFLARE_KV_EVENTUAL_CONSISTENCY_SECONDS}초 최종 일관성 지연이 있으므로 '${input.dataCategory}' 저장을 금지합니다. OPFS/IndexedDB(0ms)·서명 Stateless 쿠키·명시적 Onpod PG17을 사용하세요.`
      : `승인되지 않은 저장소('${rawStore}')입니다. 허용 allowlist(${recommendedStores.join(", ")})만 사용하세요.`,
  };
}
