import {
  COMFY_WORKFLOW_TEMPLATE_IDS,
  inspectComfyInputRasterBytes,
  type ComfyInputRasterMime,
  type ComfyWorkflowTemplateId,
} from "@toonstudio/contracts/scenario-node-pipeline";

export type ContiRoundtripTargetStage = "lineart" | "coloring";

export interface ComfyProvenanceRecipeSnapshot {
  readonly templateId: ComfyWorkflowTemplateId;
  readonly seed: number;
  readonly checkpointName: string;
  readonly controlNetName: string;
  readonly guideImageName: string;
  readonly faceReferenceImageName: string;
  readonly wanUnetName: string;
  readonly promptFingerprint: string;
  readonly imageContentHash: string;
  readonly capturedAtIso: string;
}

export interface ComfyProvenanceRecipeInput {
  readonly templateId: ComfyWorkflowTemplateId;
  readonly seed?: number | null;
  readonly workflowJson?: string;
  readonly checkpointName?: string;
  readonly controlNetName?: string;
  readonly guideImageName?: string;
  readonly faceReferenceImageName?: string;
  readonly wanUnetName?: string;
  readonly promptFingerprint?: string;
  readonly capturedAtIso?: string;
}

export interface StudioContiToLayeredStagePacket {
  readonly packetId: string;
  readonly actorScope: string;
  readonly targetStage: ContiRoundtripTargetStage;
  readonly sceneNumber: number;
  readonly cutId: string;
  readonly labelKo: string;
  readonly mime: ComfyInputRasterMime;
  readonly width: number;
  readonly height: number;
  readonly dataUrl: string;
  readonly recipeSnapshot?: ComfyProvenanceRecipeSnapshot;
  readonly createdAtIso: string;
}

const STORAGE_PREFIX = "ts_conti_layered_roundtrip:";
const DOM_EVENT_NAME = "toonstudio:conti-layered-roundtrip-changed";
const BROADCAST_CHANNEL_NAME = "toonstudio_conti_layered_roundtrip";
const MAX_ROUNDTRIP_IMAGE_BYTES = 16_000_000;

const memoryStore = new Map<string, StudioContiToLayeredStagePacket>();

function scopeOf(actorId: string | null | undefined): string {
  const trimmed = actorId?.trim();
  return trimmed ? trimmed.slice(0, 120) : "guest";
}

// 기본 원고의 구버전 주소는 유지한다. 작품이 있으면 전달·구독·삭제 모두 같은 주소를 쓴다.
function handoffScope(actorId: string | null | undefined, documentId?: string): string {
  return !documentId || documentId === "local-layered-document"
    ? scopeOf(actorId)
    : JSON.stringify(["layered-project", actorId ?? null, documentId]);
}

function storageKey(scope: string): string {
  return `${STORAGE_PREFIX}${encodeURIComponent(scope)}`;
}

export function roundtripStageLabelKo(
  stage: ContiRoundtripTargetStage
): string {
  return stage === "lineart" ? "02 선화" : "03 채색";
}

/** 이미지 바이너리 바이트에 대한 결정론 64비트 이중 레인 FNV-1a 해시(16자리 16진수). */
export function computeRasterContentHashHex(bytes: Uint8Array): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x84222325;
  for (let i = 0; i < bytes.byteLength; i += 1) {
    const b = bytes[i]!;
    h1 ^= b;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= (b + (i & 255)) & 255;
    h2 = Math.imul(h2, 0x01000193);
  }
  const hi = (h1 >>> 0).toString(16).padStart(8, "0");
  const lo = (h2 >>> 0).toString(16).padStart(8, "0");
  return `${hi}${lo}`;
}

/** 제출된 ComfyUI 워크플로 JSON 내부 KSampler 노드의 실제 정수 시드를 추출한다. */
export function extractSeedFromComfyWorkflowJson(
  workflowJson: string | undefined
): number | null {
  if (!workflowJson?.trim()) return null;
  try {
    const parsed = JSON.parse(workflowJson) as Record<string, unknown>;
    const graphObj =
      parsed.workflow &&
      typeof parsed.workflow === "object" &&
      !Array.isArray(parsed.workflow)
        ? (parsed.workflow as Record<string, unknown>)
        : parsed;
    for (const node of Object.values(graphObj)) {
      if (!node || typeof node !== "object" || Array.isArray(node)) continue;
      const inputs = (node as { inputs?: unknown }).inputs;
      if (!inputs || typeof inputs !== "object" || Array.isArray(inputs)) {
        continue;
      }
      const rec = inputs as Record<string, unknown>;
      const rawSeed =
        typeof rec.seed === "number"
          ? rec.seed
          : typeof rec.noise_seed === "number"
            ? rec.noise_seed
            : null;
      if (
        rawSeed !== null &&
        Number.isSafeInteger(rawSeed) &&
        rawSeed >= 0 &&
        rawSeed <= 0xffff_ffff
      ) {
        return rawSeed;
      }
    }
  } catch {
    return null;
  }
  return null;
}

export function isValidComfyTemplateId(
  value: unknown
): value is ComfyWorkflowTemplateId {
  return (
    typeof value === "string" &&
    (COMFY_WORKFLOW_TEMPLATE_IDS as readonly string[]).includes(value)
  );
}

export function validateComfyProvenanceRecipeSnapshot(
  raw: unknown
): ComfyProvenanceRecipeSnapshot | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const rec = raw as Record<string, unknown>;
  if (
    !isValidComfyTemplateId(rec.templateId) ||
    typeof rec.seed !== "number" ||
    !Number.isSafeInteger(rec.seed) ||
    rec.seed < 0 ||
    rec.seed > 0xffff_ffff ||
    typeof rec.checkpointName !== "string" ||
    typeof rec.controlNetName !== "string" ||
    typeof rec.guideImageName !== "string" ||
    typeof rec.faceReferenceImageName !== "string" ||
    typeof rec.wanUnetName !== "string" ||
    typeof rec.promptFingerprint !== "string" ||
    typeof rec.imageContentHash !== "string" ||
    !/^[0-9a-f]{16}$/u.test(rec.imageContentHash) ||
    typeof rec.capturedAtIso !== "string"
  ) {
    return undefined;
  }
  return {
    templateId: rec.templateId,
    seed: rec.seed,
    checkpointName: rec.checkpointName.trim().slice(0, 160),
    controlNetName: rec.controlNetName.trim().slice(0, 160),
    guideImageName: rec.guideImageName.trim().slice(0, 160),
    faceReferenceImageName: rec.faceReferenceImageName.trim().slice(0, 160),
    wanUnetName: rec.wanUnetName.trim().slice(0, 160),
    promptFingerprint: rec.promptFingerprint.trim().slice(0, 120),
    imageContentHash: rec.imageContentHash,
    capturedAtIso: rec.capturedAtIso.slice(0, 48),
  };
}

export function buildComfyProvenanceRecipeSnapshot(
  input: ComfyProvenanceRecipeInput,
  imageBytes: Uint8Array
): ComfyProvenanceRecipeSnapshot {
  const extractedSeed =
    typeof input.seed === "number" &&
    Number.isSafeInteger(input.seed) &&
    input.seed >= 0
      ? input.seed
      : extractSeedFromComfyWorkflowJson(input.workflowJson) ?? 0;
  return {
    templateId: input.templateId,
    seed: Math.min(0xffff_ffff, Math.max(0, extractedSeed)),
    checkpointName: (input.checkpointName ?? "").trim().slice(0, 160),
    controlNetName: (input.controlNetName ?? "").trim().slice(0, 160),
    guideImageName: (input.guideImageName ?? "").trim().slice(0, 160),
    faceReferenceImageName: (input.faceReferenceImageName ?? "")
      .trim()
      .slice(0, 160),
    wanUnetName: (input.wanUnetName ?? "").trim().slice(0, 160),
    promptFingerprint: (input.promptFingerprint ?? "").trim().slice(0, 120),
    imageContentHash: computeRasterContentHashHex(imageBytes),
    capturedAtIso: (input.capturedAtIso ?? new Date().toISOString()).slice(
      0,
      48
    ),
  };
}

export function decodeContiRoundtripDataUrl(
  dataUrl: string
): Uint8Array<ArrayBuffer> {
  const trimmed = dataUrl.trim();
  const match = /^data:image\/(?:png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$/u.exec(
    trimmed
  );
  if (!match?.[1]) {
    throw new Error("유효한 PNG·JPEG·WebP 콘티 이미지 데이터 URL이 아니에요.");
  }
  const b64 = match[1];
  const approx = Math.floor((b64.length * 3) / 4);
  if (approx < 1 || approx > MAX_ROUNDTRIP_IMAGE_BYTES) {
    throw new Error("2D 작화대 역전송 이미지는 16MB 이하만 허용돼요.");
  }
  let binary: string;
  try {
    binary = atob(b64);
  } catch {
    throw new Error("콘티 이미지 Base64 데이터를 복원하지 못했어요.");
  }
  if (binary.length < 1 || binary.length > MAX_ROUNDTRIP_IMAGE_BYTES) {
    throw new Error("2D 작화대 역전송 이미지는 16MB 이하만 허용돼요.");
  }
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function validateRoundtripRecord(
  raw: unknown,
  expectedScope: string
): StudioContiToLayeredStagePacket | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  if (
    typeof obj.packetId !== "string" ||
    !obj.packetId ||
    obj.actorScope !== expectedScope ||
    (obj.targetStage !== "lineart" && obj.targetStage !== "coloring") ||
    typeof obj.sceneNumber !== "number" ||
    !Number.isInteger(obj.sceneNumber) ||
    obj.sceneNumber < 1 ||
    typeof obj.cutId !== "string" ||
    !obj.cutId.trim() ||
    typeof obj.labelKo !== "string" ||
    !obj.labelKo.trim() ||
    typeof obj.dataUrl !== "string" ||
    typeof obj.createdAtIso !== "string"
  ) {
    return null;
  }
  try {
    const bytes = decodeContiRoundtripDataUrl(obj.dataUrl);
    const inspected = inspectComfyInputRasterBytes(bytes);
    const recipeSnapshot = validateComfyProvenanceRecipeSnapshot(
      obj.recipeSnapshot
    );
    return {
      packetId: obj.packetId.slice(0, 80),
      actorScope: expectedScope,
      targetStage: obj.targetStage,
      sceneNumber: obj.sceneNumber,
      cutId: obj.cutId.trim().slice(0, 120),
      labelKo: obj.labelKo.trim().slice(0, 140),
      mime: inspected.mime,
      width: inspected.width,
      height: inspected.height,
      dataUrl: obj.dataUrl.trim(),
      ...(recipeSnapshot ? { recipeSnapshot } : {}),
      createdAtIso: obj.createdAtIso.slice(0, 48),
    };
  } catch {
    return null;
  }
}

function notifyRoundtripChange(
  scope: string,
  packet: StudioContiToLayeredStagePacket | null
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
      // BroadcastChannel 미지원 환경에서는 동일 탭 이벤트와 sessionStorage만 사용한다.
    }
  }
}

export function stageContiForLayeredStage(input: {
  readonly actorId?: string | null;
  readonly documentId?: string;
  readonly targetStage: ContiRoundtripTargetStage;
  readonly projectTitle?: string;
  readonly sceneNumber: number;
  readonly cutId: string;
  readonly dataUrl: string;
  readonly recipe?: ComfyProvenanceRecipeInput | ComfyProvenanceRecipeSnapshot;
}): StudioContiToLayeredStagePacket {
  const scope = handoffScope(input.actorId, input.documentId);
  const bytes = decodeContiRoundtripDataUrl(input.dataUrl);
  const inspected = inspectComfyInputRasterBytes(bytes);
  const packetId = crypto.randomUUID();
  const safeScene =
    Number.isInteger(input.sceneNumber) && input.sceneNumber >= 1
      ? input.sceneNumber
      : 1;
  const titlePrefix = input.projectTitle?.trim()
    ? `${input.projectTitle.trim()} · `
    : "";
  const labelKo =
    `${titlePrefix}씬 #${safeScene} 콘티 (${roundtripStageLabelKo(
      input.targetStage
    )})`.slice(0, 140);

  const recipeSnapshot = input.recipe
    ? validateComfyProvenanceRecipeSnapshot(input.recipe) ??
      buildComfyProvenanceRecipeSnapshot(input.recipe, bytes)
    : undefined;

  const packet: StudioContiToLayeredStagePacket = {
    packetId,
    actorScope: scope,
    targetStage: input.targetStage,
    sceneNumber: safeScene,
    cutId: (input.cutId.trim() || `scene-${safeScene}-cut-1`).slice(0, 120),
    labelKo,
    mime: inspected.mime,
    width: inspected.width,
    height: inspected.height,
    dataUrl: input.dataUrl.trim(),
    ...(recipeSnapshot ? { recipeSnapshot } : {}),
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
  notifyRoundtripChange(scope, packet);
  return packet;
}

export function readStagedContiForLayeredStage(
  actorId?: string | null,
  documentId?: string
): StudioContiToLayeredStagePacket | null {
  const scope = handoffScope(actorId, documentId);
  const inMemory = memoryStore.get(scope);
  if (inMemory) return inMemory;
  if (typeof sessionStorage === "undefined") return null;
  try {
    const raw = sessionStorage.getItem(storageKey(scope));
    if (!raw) return null;
    const validated = validateRoundtripRecord(JSON.parse(raw), scope);
    if (validated) memoryStore.set(scope, validated);
    return validated;
  } catch {
    return null;
  }
}

export function clearStagedContiForLayeredStage(
  actorId?: string | null,
  documentId?: string
): void {
  const scope = handoffScope(actorId, documentId);
  memoryStore.delete(scope);
  if (typeof sessionStorage !== "undefined") {
    try {
      sessionStorage.removeItem(storageKey(scope));
    } catch {
      // 무시
    }
  }
  notifyRoundtripChange(scope, null);
}

export function subscribeContiForLayeredStage(
  actorId: string | null | undefined,
  onChange: (packet: StudioContiToLayeredStagePacket | null) => void,
  documentId?: string
): () => void {
  const scope = handoffScope(actorId, documentId);
  const onDomEvent = (event: Event): void => {
    const detail = (event as CustomEvent<{ scope?: unknown; packet?: unknown }>)
      .detail;
    if (!detail || detail.scope !== scope) return;
    if (detail.packet === null) {
      memoryStore.delete(scope);
      onChange(null);
      return;
    }
    const validated = validateRoundtripRecord(detail.packet, scope);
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
        const validated = validateRoundtripRecord(data.packet, scope);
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

const RECIPE_RESTORE_EVENT = "toonstudio:comfy-recipe-restore-requested";
const RECIPE_RESTORE_CHANNEL = "toonstudio_comfy_recipe_restore";

export function publishComfyRecipeRestoreRequest(
  recipe: ComfyProvenanceRecipeSnapshot,
  actorId?: string | null
): void {
  const scope = scopeOf(actorId);
  const validated = validateComfyProvenanceRecipeSnapshot(recipe);
  if (!validated) return;
  if (typeof window !== "undefined") {
    window.dispatchEvent(
      new CustomEvent(RECIPE_RESTORE_EVENT, {
        detail: { scope, recipe: validated },
      })
    );
  }
  if (typeof BroadcastChannel !== "undefined") {
    try {
      const channel = new BroadcastChannel(RECIPE_RESTORE_CHANNEL);
      channel.postMessage({ scope, recipe: validated });
      channel.close();
    } catch {
      // BroadcastChannel 미지원 환경 무시
    }
  }
}

export function subscribeComfyRecipeRestoreRequest(
  actorId: string | null | undefined,
  onRestore: (recipe: ComfyProvenanceRecipeSnapshot) => void
): () => void {
  const scope = scopeOf(actorId);
  const onDomEvent = (event: Event): void => {
    const detail = (
      event as CustomEvent<{ scope?: unknown; recipe?: unknown }>
    ).detail;
    if (!detail || detail.scope !== scope) return;
    const validated = validateComfyProvenanceRecipeSnapshot(detail.recipe);
    if (validated) onRestore(validated);
  };
  if (typeof window !== "undefined") {
    window.addEventListener(RECIPE_RESTORE_EVENT, onDomEvent);
  }
  let channel: BroadcastChannel | null = null;
  if (typeof BroadcastChannel !== "undefined") {
    try {
      channel = new BroadcastChannel(RECIPE_RESTORE_CHANNEL);
      channel.onmessage = (msg: MessageEvent<unknown>) => {
        const data =
          msg.data && typeof msg.data === "object"
            ? (msg.data as { scope?: unknown; recipe?: unknown })
            : null;
        if (!data || data.scope !== scope) return;
        const validated = validateComfyProvenanceRecipeSnapshot(data.recipe);
        if (validated) onRestore(validated);
      };
    } catch {
      channel = null;
    }
  }
  return () => {
    if (typeof window !== "undefined") {
      window.removeEventListener(RECIPE_RESTORE_EVENT, onDomEvent);
    }
    channel?.close();
  };
}
