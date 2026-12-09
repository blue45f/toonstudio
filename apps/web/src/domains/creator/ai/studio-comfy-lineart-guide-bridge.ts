import {
  inspectComfyInputRasterBytes,
  normalizeComfyUploadFileName,
  type ComfyInputRasterMime,
} from "@toonstudio/contracts/scenario-node-pipeline";

import type { BalloonSafeZoneMaskLayout } from "./studio-comfy-balloon-safezone-mask";

export type StudioComfyLineartGuideOrigin =
  | "2d-layered-canvas"
  | "3d-glb-viewport"
  | "3d-unified-stage"
  | "fresh-ideas-storyboard";

export interface StudioComfyLineartGuidePacket {
  readonly packetId: string;
  readonly actorScope: string;
  readonly origin: StudioComfyLineartGuideOrigin;
  readonly labelKo: string;
  readonly suggestedFileName: string;
  readonly mime: ComfyInputRasterMime;
  readonly width: number;
  readonly height: number;
  readonly dataUrl: string;
  readonly balloonSafeZoneLayout?: BalloonSafeZoneMaskLayout;
  readonly createdAtIso: string;
}

const STORAGE_PREFIX = "ts_comfy_lineart_guide_bridge:";
const DOM_EVENT_NAME = "toonstudio:comfy-lineart-guide-changed";
const BROADCAST_CHANNEL_NAME = "toonstudio_comfy_lineart_guide";
const MAX_BRIDGE_IMAGE_BYTES = 8_000_000;

const memoryStore = new Map<string, StudioComfyLineartGuidePacket>();

function scopeOf(actorId: string | null | undefined): string {
  const trimmed = actorId?.trim();
  return trimmed ? trimmed.slice(0, 120) : "guest";
}

function storageKey(scope: string): string {
  return `${STORAGE_PREFIX}${encodeURIComponent(scope)}`;
}

export function originBadgeKo(origin: StudioComfyLineartGuideOrigin): string {
  switch (origin) {
    case "2d-layered-canvas":
      return "2D 레이어 캔버스";
    case "3d-glb-viewport":
      return "3D GLB 카메라";
    case "3d-unified-stage":
      return "3D 통합 스테이지";
    case "fresh-ideas-storyboard":
      return "Fresh Ideas 콘티 여백";
  }
}

function decodeGuideDataUrl(dataUrl: string): Uint8Array<ArrayBuffer> {
  const trimmed = dataUrl.trim();
  const match = /^data:image\/(?:png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$/u.exec(
    trimmed
  );
  if (!match?.[1]) {
    throw new Error("유효한 PNG·JPEG·WebP 가이드 데이터 URL이 아니에요.");
  }
  const b64 = match[1];
  const approx = Math.floor((b64.length * 3) / 4);
  if (approx < 1 || approx > MAX_BRIDGE_IMAGE_BYTES) {
    throw new Error("스튜디오 브리지 가이드는 8MB 이하 이미지만 전달할 수 있어요.");
  }
  let binary: string;
  try {
    binary = atob(b64);
  } catch {
    throw new Error("가이드 이미지 Base64 데이터를 복원하지 못했어요.");
  }
  if (binary.length < 1 || binary.length > MAX_BRIDGE_IMAGE_BYTES) {
    throw new Error("스튜디오 브리지 가이드는 8MB 이하 이미지만 전달할 수 있어요.");
  }
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function validatePacketRecord(
  raw: unknown,
  expectedScope: string
): StudioComfyLineartGuidePacket | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  if (
    typeof obj.packetId !== "string" ||
    !obj.packetId ||
    obj.actorScope !== expectedScope ||
    (obj.origin !== "2d-layered-canvas" &&
      obj.origin !== "3d-glb-viewport" &&
      obj.origin !== "3d-unified-stage" &&
      obj.origin !== "fresh-ideas-storyboard") ||
    typeof obj.labelKo !== "string" ||
    !obj.labelKo.trim() ||
    typeof obj.suggestedFileName !== "string" ||
    typeof obj.dataUrl !== "string" ||
    typeof obj.createdAtIso !== "string"
  ) {
    return null;
  }
  const rawMask = obj.balloonSafeZoneLayout;
  const safeMask: BalloonSafeZoneMaskLayout | undefined =
    rawMask === "none" ||
    rawMask === "top-right-lead" ||
    rawMask === "top-left-lead" ||
    rawMask === "dual-diagonal"
      ? rawMask
      : undefined;
  try {
    const bytes = decodeGuideDataUrl(obj.dataUrl);
    const inspected = inspectComfyInputRasterBytes(bytes);
    const safeName = normalizeComfyUploadFileName(
      obj.suggestedFileName,
      inspected.mime
    );
    return {
      packetId: obj.packetId.slice(0, 80),
      actorScope: expectedScope,
      origin: obj.origin,
      labelKo: obj.labelKo.trim().slice(0, 140),
      suggestedFileName: safeName,
      mime: inspected.mime,
      width: inspected.width,
      height: inspected.height,
      dataUrl: obj.dataUrl.trim(),
      ...(safeMask ? { balloonSafeZoneLayout: safeMask } : {}),
      createdAtIso: obj.createdAtIso.slice(0, 48),
    };
  } catch {
    return null;
  }
}

function notifyGuideChange(
  scope: string,
  packet: StudioComfyLineartGuidePacket | null
): void {
  if (typeof window !== "undefined") {
    window.dispatchEvent(
      new CustomEvent(DOM_EVENT_NAME, { detail: { scope, packet } })
    );
  }
  if (typeof BroadcastChannel !== "undefined") {
    try {
      const channel = new BroadcastChannel(BROADCAST_CHANNEL_NAME);
      channel.postMessage({ scope, packet });
      channel.close();
    } catch {
      // BroadcastChannel 미지원·차단 환경에서는 동일 탭 이벤트와 sessionStorage만 사용한다.
    }
  }
}

export function stageStudioComfyLineartGuide(input: {
  readonly actorId?: string | null;
  readonly origin: StudioComfyLineartGuideOrigin;
  readonly labelKo: string;
  readonly suggestedFileName: string;
  readonly dataUrl: string;
  readonly balloonSafeZoneLayout?: BalloonSafeZoneMaskLayout;
}): StudioComfyLineartGuidePacket {
  const scope = scopeOf(input.actorId);
  const bytes = decodeGuideDataUrl(input.dataUrl);
  const inspected = inspectComfyInputRasterBytes(bytes);
  const packetId = crypto.randomUUID();
  const safeFileName = normalizeComfyUploadFileName(
    input.suggestedFileName || "studio_guide.png",
    inspected.mime,
    packetId.slice(0, 8)
  );
  const packet: StudioComfyLineartGuidePacket = {
    packetId,
    actorScope: scope,
    origin: input.origin,
    labelKo: (input.labelKo.trim() || originBadgeKo(input.origin)).slice(0, 140),
    suggestedFileName: safeFileName,
    mime: inspected.mime,
    width: inspected.width,
    height: inspected.height,
    dataUrl: input.dataUrl.trim(),
    ...(input.balloonSafeZoneLayout && input.balloonSafeZoneLayout !== "none"
      ? { balloonSafeZoneLayout: input.balloonSafeZoneLayout }
      : {}),
    createdAtIso: new Date().toISOString(),
  };

  memoryStore.set(scope, packet);
  if (typeof sessionStorage !== "undefined") {
    try {
      sessionStorage.setItem(storageKey(scope), JSON.stringify(packet));
    } catch {
      // sessionStorage 용량 한도 초과 시 메모리 슬롯과 이벤트 브로드캐스트로 유지한다.
    }
  }
  notifyGuideChange(scope, packet);
  return packet;
}

export function readStagedStudioComfyLineartGuide(
  actorId?: string | null
): StudioComfyLineartGuidePacket | null {
  const scope = scopeOf(actorId);
  const inMemory = memoryStore.get(scope);
  if (inMemory) return inMemory;
  if (typeof sessionStorage === "undefined") return null;
  try {
    const raw = sessionStorage.getItem(storageKey(scope));
    if (!raw) return null;
    const validated = validatePacketRecord(JSON.parse(raw), scope);
    if (validated) memoryStore.set(scope, validated);
    return validated;
  } catch {
    return null;
  }
}

export function clearStagedStudioComfyLineartGuide(
  actorId?: string | null
): void {
  const scope = scopeOf(actorId);
  memoryStore.delete(scope);
  if (typeof sessionStorage !== "undefined") {
    try {
      sessionStorage.removeItem(storageKey(scope));
    } catch {
      // 무시
    }
  }
  notifyGuideChange(scope, null);
}

export function subscribeStudioComfyLineartGuide(
  actorId: string | null | undefined,
  onChange: (packet: StudioComfyLineartGuidePacket | null) => void
): () => void {
  const scope = scopeOf(actorId);
  const onDomEvent = (event: Event): void => {
    const detail = (event as CustomEvent<{ scope?: unknown; packet?: unknown }>)
      .detail;
    if (!detail || detail.scope !== scope) return;
    if (detail.packet === null) {
      memoryStore.delete(scope);
      onChange(null);
      return;
    }
    const validated = validatePacketRecord(detail.packet, scope);
    if (validated) {
      memoryStore.set(scope, validated);
      onChange(validated);
    }
  };
  if (typeof window !== "undefined") {
    window.addEventListener(DOM_EVENT_NAME, onDomEvent);
  }
  let channel: BroadcastChannel | null = null;
  if (typeof BroadcastChannel !== "undefined") {
    try {
      channel = new BroadcastChannel(BROADCAST_CHANNEL_NAME);
      channel.onmessage = (msg: MessageEvent<unknown>) => {
        const data =
          msg.data && typeof msg.data === "object"
            ? (msg.data as { scope?: unknown; packet?: unknown })
            : null;
        if (!data || data.scope !== scope) return;
        if (data.packet === null) {
          memoryStore.delete(scope);
          onChange(null);
          return;
        }
        const validated = validatePacketRecord(data.packet, scope);
        if (validated) {
          memoryStore.set(scope, validated);
          onChange(validated);
        }
      };
    } catch {
      channel = null;
    }
  }
  return () => {
    if (typeof window !== "undefined") {
      window.removeEventListener(DOM_EVENT_NAME, onDomEvent);
    }
    channel?.close();
  };
}

export function render3dCameraFramingLineartDataUrl(params: {
  readonly fovDegrees: number;
  readonly cameraPosition?: readonly [number, number, number];
  readonly cameraTarget?: readonly [number, number, number];
  readonly twoPointActive?: boolean;
  readonly actors?: ReadonlyArray<{
    readonly position?: readonly [number, number, number];
    readonly heightMeters?: number;
  }>;
  readonly liveViewportCanvas?: HTMLCanvasElement | null;
}): string {
  const width = 960;
  const height = 540;
  const out = document.createElement("canvas");
  out.width = width;
  out.height = height;
  const ctx = out.getContext("2d");
  if (!ctx) {
    throw new Error("3D 카메라 선화 가이드 캔버스를 생성하지 못했어요.");
  }

  ctx.fillStyle = "rgb(255, 255, 255)";
  ctx.fillRect(0, 0, width, height);

  if (
    params.liveViewportCanvas &&
    params.liveViewportCanvas.width > 0 &&
    params.liveViewportCanvas.height > 0
  ) {
    try {
      ctx.drawImage(params.liveViewportCanvas, 0, 0, width, height);
      const probe = ctx.getImageData(width >> 1, height >> 1, 1, 1).data;
      const centerLum = (probe[0] ?? 255) + (probe[1] ?? 255) + (probe[2] ?? 255);
      if ((probe[3] ?? 0) > 0 && centerLum < 760) {
        const captured = out.toDataURL("image/png");
        if (captured.startsWith("data:image/png;base64,")) return captured;
      }
    } catch {
      // WebGL 버퍼 비보존 또는 jsdom 환경에서는 아래 카메라 투영 선화 가이드로 합성한다.
    }
    ctx.fillStyle = "rgb(255, 255, 255)";
    ctx.fillRect(0, 0, width, height);
  }

  const camPos = params.cameraPosition ?? [0, 1.55, 3.2];
  const camTarget = params.cameraTarget ?? [0, 1.35, 0];
  const pitchRatio = Math.max(
    -0.38,
    Math.min(0.38, (camTarget[1] - camPos[1]) * 0.22)
  );
  const horizonY = Math.round(height * (0.5 - pitchRatio));
  const vpX = Math.round(
    width * (0.5 + Math.max(-0.3, Math.min(0.3, (camTarget[0] - camPos[0]) * 0.1)))
  );

  ctx.strokeStyle = "rgb(34, 34, 40)";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(0, horizonY);
  ctx.lineTo(width, horizonY);
  ctx.stroke();

  // 원근 소실선 격자
  ctx.lineWidth = 1.4;
  ctx.strokeStyle = "rgb(90, 92, 102)";
  const rays = 10;
  for (let i = 0; i <= rays; i += 1) {
    const edgeX = Math.round((width * i) / rays);
    ctx.beginPath();
    ctx.moveTo(vpX, horizonY);
    ctx.lineTo(edgeX, height);
    ctx.stroke();
    if (!params.twoPointActive) {
      ctx.beginPath();
      ctx.moveTo(vpX, horizonY);
      ctx.lineTo(edgeX, 0);
      ctx.stroke();
    }
  }
  if (params.twoPointActive) {
    for (let x = 80; x < width; x += 120) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, height);
      ctx.stroke();
    }
  }

  // 배치된 3D 캐릭터 실루엣 투영 (머리·어깨·몸통 중심선)
  const fovRad =
    (Math.max(14, Math.min(110, params.fovDegrees || 42)) * Math.PI) / 180;
  const focalPx = height / (2 * Math.tan(fovRad / 2));
  const actors =
    params.actors && params.actors.length > 0
      ? params.actors
      : [{ position: [0, 0, 0] as const, heightMeters: 1.7 }];

  ctx.strokeStyle = "rgb(18, 18, 22)";
  ctx.lineWidth = 2.6;
  actors.slice(0, 6).forEach((actor) => {
    const pos = actor.position ?? [0, 0, 0];
    const hMeters = Math.max(0.8, Math.min(2.6, actor.heightMeters ?? 1.7));
    const dz = Math.max(0.8, Math.hypot(pos[0] - camPos[0], pos[2] - camPos[2]));
    const screenH = Math.min(height * 0.86, (hMeters * focalPx) / dz);
    const dx = pos[0] - camTarget[0];
    const cx = Math.round(vpX + (dx * focalPx) / dz);
    const footY = Math.min(height - 18, Math.round(horizonY + screenH * 0.48));
    const topY = Math.round(footY - screenH);
    const headR = Math.max(10, Math.round(screenH * 0.075));
    const shoulderW = Math.max(24, Math.round(screenH * 0.24));

    ctx.beginPath();
    ctx.arc(cx, topY + headR, headR, 0, Math.PI * 2);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(cx - shoulderW * 0.5, topY + headR * 2.4);
    ctx.lineTo(cx + shoulderW * 0.5, topY + headR * 2.4);
    ctx.lineTo(cx + shoulderW * 0.36, footY);
    ctx.lineTo(cx - shoulderW * 0.36, footY);
    ctx.closePath();
    ctx.stroke();
  });

  const encoded = out.toDataURL("image/png");
  if (!encoded.startsWith("data:image/png;base64,")) {
    throw new Error("캔버스 PNG 인코딩을 지원하지 않는 환경이에요.");
  }
  return encoded;
}

export function stageUnified3dCameraGuide(params: {
  readonly actorId?: string | null;
  readonly fovDegrees?: number;
  readonly cameraPosition?: readonly [number, number, number];
  readonly cameraTarget?: readonly [number, number, number];
  readonly twoPointActive?: boolean;
  readonly actors?: ReadonlyArray<{
    readonly position?: readonly [number, number, number];
    readonly heightMeters?: number;
  }>;
  readonly cutLabel?: string | null;
}): StudioComfyLineartGuidePacket {
  const liveCanvas =
    typeof document !== "undefined"
      ? document.querySelector<HTMLCanvasElement>(
          "[data-bg3d-viewport] canvas, [data-studio-3d-viewport] canvas"
        )
      : null;
  const fov = params.fovDegrees ?? 42;
  const dataUrl = render3dCameraFramingLineartDataUrl({
    fovDegrees: fov,
    cameraPosition: params.cameraPosition,
    cameraTarget: params.cameraTarget,
    twoPointActive: params.twoPointActive,
    actors: params.actors,
    liveViewportCanvas: liveCanvas,
  });
  const tag = params.cutLabel?.trim() || `${Math.round(fov)}° 카메라 구도`;
  return stageStudioComfyLineartGuide({
    actorId: params.actorId,
    origin: "3d-unified-stage",
    labelKo: `3D 스테이지 · ${tag}`,
    suggestedFileName: "stage3d_camera_guide.png",
    dataUrl,
  });
}

export interface StudioComfyFaceSheetPacket {
  readonly packetId: string;
  readonly actorScope: string;
  readonly characterName: string;
  readonly view: "front" | "side" | "back";
  readonly modality: "color" | "lineart";
  readonly labelKo: string;
  readonly suggestedFileName: string;
  readonly mime: ComfyInputRasterMime;
  readonly width: number;
  readonly height: number;
  readonly dataUrl: string;
  readonly createdAtIso: string;
}

const FACE_STORAGE_PREFIX = "ts_comfy_face_sheet_bridge:";
const FACE_DOM_EVENT_NAME = "toonstudio:comfy-face-sheet-changed";
const FACE_BROADCAST_CHANNEL = "toonstudio_comfy_face_sheet";
const faceMemoryStore = new Map<string, StudioComfyFaceSheetPacket>();

function faceStorageKey(scope: string): string {
  return `${FACE_STORAGE_PREFIX}${encodeURIComponent(scope)}`;
}

function validateFacePacketRecord(
  raw: unknown,
  expectedScope: string
): StudioComfyFaceSheetPacket | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  if (
    typeof obj.packetId !== "string" ||
    !obj.packetId ||
    obj.actorScope !== expectedScope ||
    typeof obj.characterName !== "string" ||
    !obj.characterName.trim() ||
    (obj.view !== "front" && obj.view !== "side" && obj.view !== "back") ||
    (obj.modality !== "color" && obj.modality !== "lineart") ||
    typeof obj.labelKo !== "string" ||
    typeof obj.suggestedFileName !== "string" ||
    typeof obj.dataUrl !== "string" ||
    typeof obj.createdAtIso !== "string"
  ) {
    return null;
  }
  try {
    const bytes = decodeGuideDataUrl(obj.dataUrl);
    const inspected = inspectComfyInputRasterBytes(bytes);
    const safeName = normalizeComfyUploadFileName(
      obj.suggestedFileName,
      inspected.mime
    );
    return {
      packetId: obj.packetId.slice(0, 80),
      actorScope: expectedScope,
      characterName: obj.characterName.trim().slice(0, 80),
      view: obj.view,
      modality: obj.modality,
      labelKo: obj.labelKo.trim().slice(0, 140),
      suggestedFileName: safeName,
      mime: inspected.mime,
      width: inspected.width,
      height: inspected.height,
      dataUrl: obj.dataUrl.trim(),
      createdAtIso: obj.createdAtIso.slice(0, 48),
    };
  } catch {
    return null;
  }
}

function notifyFaceChange(
  scope: string,
  packet: StudioComfyFaceSheetPacket | null
): void {
  if (typeof window !== "undefined") {
    window.dispatchEvent(
      new CustomEvent(FACE_DOM_EVENT_NAME, { detail: { scope, packet } })
    );
  }
  if (typeof BroadcastChannel !== "undefined") {
    try {
      const channel = new BroadcastChannel(FACE_BROADCAST_CHANNEL);
      channel.postMessage({ scope, packet });
      channel.close();
    } catch {
      // BroadcastChannel 미지원 환경에서는 동일 탭 이벤트와 sessionStorage만 사용한다.
    }
  }
}

export function stageStudioComfyFaceSheet(input: {
  readonly actorId?: string | null;
  readonly characterName: string;
  readonly view?: "front" | "side" | "back";
  readonly modality?: "color" | "lineart";
  readonly suggestedFileName?: string;
  readonly dataUrl: string;
}): StudioComfyFaceSheetPacket {
  const scope = scopeOf(input.actorId);
  const bytes = decodeGuideDataUrl(input.dataUrl);
  const inspected = inspectComfyInputRasterBytes(bytes);
  const packetId = crypto.randomUUID();
  const view = input.view ?? "front";
  const modality = input.modality ?? "color";
  const charName = (input.characterName.trim() || "캐릭터").slice(0, 80);
  const viewKo = view === "front" ? "정면" : view === "side" ? "측면" : "후면";
  const modKo = modality === "color" ? "채색" : "선화";
  const safeFileName = normalizeComfyUploadFileName(
    input.suggestedFileName || `faceid_${view}_${modality}.png`,
    inspected.mime,
    packetId.slice(0, 8)
  );
  const packet: StudioComfyFaceSheetPacket = {
    packetId,
    actorScope: scope,
    characterName: charName,
    view,
    modality,
    labelKo: `${charName} · ${viewKo} ${modKo} 시트`,
    suggestedFileName: safeFileName,
    mime: inspected.mime,
    width: inspected.width,
    height: inspected.height,
    dataUrl: input.dataUrl.trim(),
    createdAtIso: new Date().toISOString(),
  };

  faceMemoryStore.set(scope, packet);
  if (typeof sessionStorage !== "undefined") {
    try {
      sessionStorage.setItem(faceStorageKey(scope), JSON.stringify(packet));
    } catch {
      // 용량 한도 초과 시 메모리 슬롯과 이벤트 브로드캐스트로 유지한다.
    }
  }
  notifyFaceChange(scope, packet);
  return packet;
}

export function readStagedStudioComfyFaceSheet(
  actorId?: string | null
): StudioComfyFaceSheetPacket | null {
  const scope = scopeOf(actorId);
  const inMemory = faceMemoryStore.get(scope);
  if (inMemory) return inMemory;
  if (typeof sessionStorage === "undefined") return null;
  try {
    const raw = sessionStorage.getItem(faceStorageKey(scope));
    if (!raw) return null;
    const validated = validateFacePacketRecord(JSON.parse(raw), scope);
    if (validated) faceMemoryStore.set(scope, validated);
    return validated;
  } catch {
    return null;
  }
}

export function clearStagedStudioComfyFaceSheet(
  actorId?: string | null
): void {
  const scope = scopeOf(actorId);
  faceMemoryStore.delete(scope);
  if (typeof sessionStorage !== "undefined") {
    try {
      sessionStorage.removeItem(faceStorageKey(scope));
    } catch {
      // 무시
    }
  }
  notifyFaceChange(scope, null);
}

export function subscribeStudioComfyFaceSheet(
  actorId: string | null | undefined,
  onChange: (packet: StudioComfyFaceSheetPacket | null) => void
): () => void {
  const scope = scopeOf(actorId);
  const onDomEvent = (event: Event): void => {
    const detail = (event as CustomEvent<{ scope?: unknown; packet?: unknown }>)
      .detail;
    if (!detail || detail.scope !== scope) return;
    if (detail.packet === null) {
      faceMemoryStore.delete(scope);
      onChange(null);
      return;
    }
    const validated = validateFacePacketRecord(detail.packet, scope);
    if (validated) {
      faceMemoryStore.set(scope, validated);
      onChange(validated);
    }
  };
  if (typeof window !== "undefined") {
    window.addEventListener(FACE_DOM_EVENT_NAME, onDomEvent);
  }
  let channel: BroadcastChannel | null = null;
  if (typeof BroadcastChannel !== "undefined") {
    try {
      channel = new BroadcastChannel(FACE_BROADCAST_CHANNEL);
      channel.onmessage = (msg: MessageEvent<unknown>) => {
        const data =
          msg.data && typeof msg.data === "object"
            ? (msg.data as { scope?: unknown; packet?: unknown })
            : null;
        if (!data || data.scope !== scope) return;
        if (data.packet === null) {
          faceMemoryStore.delete(scope);
          onChange(null);
          return;
        }
        const validated = validateFacePacketRecord(data.packet, scope);
        if (validated) {
          faceMemoryStore.set(scope, validated);
          onChange(validated);
        }
      };
    } catch {
      channel = null;
    }
  }
  return () => {
    if (typeof window !== "undefined") {
      window.removeEventListener(FACE_DOM_EVENT_NAME, onDomEvent);
    }
    channel?.close();
  };
}
