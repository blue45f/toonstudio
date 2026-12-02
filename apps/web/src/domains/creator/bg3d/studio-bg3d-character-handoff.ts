/**
 * `/studio/character`(캐릭터 셰이퍼) → `/studio/bg3d`(배경 3D 스튜디오) 단방향 핸드오프 소비·생성 유틸.
 *
 * - sessionStorage(`toonstudio:character-handoff:v1`)와 라우터 state(`characterHandoff`)를 모두 안전하게 읽는다.
 * - 세부 슬라이더를 BG3D에 중복 노출하지 않고 프리셋·등신대 신장·조명/바닥 접지 메타만 연결한다.
 */
import type { CharacterArchetype } from "../scene-3d/studio-3d-shaper-toon-maker";

export const BG3D_CHARACTER_HANDOFF_STORAGE_KEY = "toonstudio:character-handoff:v1";

export interface Bg3dCharacterHandoffSnapshot {
  readonly schema: string;
  readonly bodyBaseId: string;
  readonly archetype: CharacterArchetype;
  readonly labelKo: string;
  readonly metricHeightMeters: number;
  readonly headRatio: number;
  readonly handDofCount: number;
  readonly checksum: string;
  readonly createdAt?: string;
}

const VALID_ARCHETYPES: ReadonlySet<string> = new Set<CharacterArchetype>([
  "rofan-heroine-75",
  "rofan-duke-85",
  "school-boy-70",
  "school-girl-68",
  "hunter-athletic-82",
  "shonen-hero-8head",
  "action-titan-90",
  "chibi-sd-45",
  "chibi-sd-4head",
  "cyber-agent-80",
  "mature-veteran-85",
]);

function mapBodyBaseIdToArchetype(bodyBaseId: string): CharacterArchetype {
  if (VALID_ARCHETYPES.has(bodyBaseId)) return bodyBaseId as CharacterArchetype;
  switch (bodyBaseId) {
    case "rofan-noble":
      return "rofan-heroine-75";
    case "rofan-duke":
      return "rofan-duke-85";
    case "school-teen":
      return "school-girl-68";
    case "modern-action":
    case "hunter":
      return "hunter-athletic-82";
    case "sd-chibi":
      return "chibi-sd-45";
    case "cyber-noir":
      return "cyber-agent-80";
    default:
      return "rofan-heroine-75";
  }
}

export function normalizeCharacterShaperHandoff(raw: unknown): Bg3dCharacterHandoffSnapshot | null {
  if (!raw || typeof raw !== "object") return null;
  const candidate = raw as Record<string, unknown>;
  const bodyBaseId = typeof candidate.bodyBaseId === "string" && candidate.bodyBaseId.trim()
    ? candidate.bodyBaseId.trim()
    : "rofan-noble";
  const proportions = (candidate.proportions && typeof candidate.proportions === "object")
    ? (candidate.proportions as Record<string, unknown>)
    : null;
  const rawHeadRatio = typeof proportions?.headRatio === "number"
    ? proportions.headRatio
    : (typeof candidate.headRatio === "number" ? candidate.headRatio : 7.5);
  const headRatio = Math.min(9.0, Math.max(4.0, Number.isFinite(rawHeadRatio) ? rawHeadRatio : 7.5));
  const rawHeight = typeof candidate.metricHeightMeters === "number" ? candidate.metricHeightMeters : 1.7;
  const metricHeightMeters = Math.min(2.4, Math.max(0.8, Number.isFinite(rawHeight) ? rawHeight : 1.7));
  const exportSpec = (candidate.exportSpec && typeof candidate.exportSpec === "object")
    ? (candidate.exportSpec as Record<string, unknown>)
    : null;
  const rawHandDof = typeof exportSpec?.handDofCount === "number" ? exportSpec.handDofCount : 15;
  const archetype = mapBodyBaseIdToArchetype(bodyBaseId);
  const labelKo = typeof candidate.labelKo === "string" && candidate.labelKo.trim()
    ? candidate.labelKo.trim()
    : `셰이퍼 캐릭터 (${headRatio.toFixed(1)}등신)`;
  const checksum = typeof candidate.checksum === "string" && candidate.checksum.trim()
    ? candidate.checksum.trim()
    : "shaper-v1";
  const schema = typeof candidate.schema === "string" && candidate.schema.trim()
    ? candidate.schema.trim()
    : "toonstudio.character-shaper-handoff/1";
  return {
    schema,
    bodyBaseId,
    archetype,
    labelKo,
    metricHeightMeters,
    headRatio,
    handDofCount: Math.max(0, Math.round(rawHandDof)),
    checksum,
    createdAt: typeof candidate.createdAt === "string" ? candidate.createdAt : undefined,
  };
}

export function readPendingCharacterShaperHandoff(routeState?: unknown): Bg3dCharacterHandoffSnapshot | null {
  if (routeState && typeof routeState === "object") {
    const stateCandidate = (routeState as { readonly characterHandoff?: unknown }).characterHandoff;
    const fromState = normalizeCharacterShaperHandoff(stateCandidate);
    if (fromState) return fromState;
  }
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(BG3D_CHARACTER_HANDOFF_STORAGE_KEY);
    if (!raw) return null;
    return normalizeCharacterShaperHandoff(JSON.parse(raw));
  } catch {
    return null;
  }
}

export function writeCharacterShaperDockHandoff(input: {
  readonly modelName: string;
  readonly bodyBaseId?: string;
  readonly headRatio?: number;
  readonly metricHeightMeters?: number;
}): Bg3dCharacterHandoffSnapshot {
  const snapshot: Bg3dCharacterHandoffSnapshot = {
    schema: "toonstudio.character-shaper-handoff/1",
    bodyBaseId: input.bodyBaseId ?? "rofan-heroine-75",
    archetype: mapBodyBaseIdToArchetype(input.bodyBaseId ?? "rofan-heroine-75"),
    labelKo: input.modelName.trim() || "셰이퍼 캐릭터",
    metricHeightMeters: input.metricHeightMeters ?? 1.7,
    headRatio: input.headRatio ?? 7.5,
    handDofCount: 15,
    checksum: `shaper-${Date.now().toString(36)}`,
    createdAt: new Date().toISOString(),
  };
  if (typeof window !== "undefined") {
    try {
      window.sessionStorage.setItem(BG3D_CHARACTER_HANDOFF_STORAGE_KEY, JSON.stringify({
        ...snapshot,
        target: "studio-bg3d-stage",
        proportions: { headRatio: snapshot.headRatio },
        exportSpec: { handDofCount: snapshot.handDofCount },
      }));
    } catch {
      // sessionStorage 차단 환경 폴백
    }
  }
  return snapshot;
}

export function clearPendingCharacterShaperHandoff(): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.removeItem(BG3D_CHARACTER_HANDOFF_STORAGE_KEY);
  } catch {
    // 무시
  }
}

export async function placeCharacterShaperHandoffOnBg3dHost(input: {
  readonly importMarketplaceModelFiles?: (
    files: readonly File[],
    rights: { readonly status: "owned"; readonly commercialUse: boolean; readonly attributionRequired: boolean },
  ) => Promise<boolean>;
  readonly addPrimitive: (kind: "cylinder") => void;
  readonly applyWebtoonAtmospherePreset?: (preset: "noon-clear") => void;
  readonly setLineArtPreview: (enabled: boolean) => void;
  readonly loadPoseFile: () => Promise<File | null>;
}): Promise<void> {
  let placed = false;
  if (input.importMarketplaceModelFiles) {
    try {
      const file = await input.loadPoseFile();
      if (file) {
        placed = await input.importMarketplaceModelFiles([file], {
          status: "owned",
          commercialUse: true,
          attributionRequired: false,
        });
      }
    } catch {
      placed = false;
    }
  }
  if (!placed) input.addPrimitive("cylinder");
  input.applyWebtoonAtmospherePreset?.("noon-clear");
  input.setLineArtPreview(true);
  clearPendingCharacterShaperHandoff();
}
