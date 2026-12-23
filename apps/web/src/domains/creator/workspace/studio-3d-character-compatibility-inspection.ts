import {
  AVATAR_FORGE_VERSION,
  parseAvatarForgeState,
} from "../vrm/studio-vrm-avatar-forge";
import { isStudioVrmBodyShapeEnvelope } from "../vrm/studio-vrm-body-shape-core";
import { parseCostumeState, serializeCostume, VRM_COSTUME_VERSION } from "../vrm/studio-vrm-costume";
import { createStudioVrmLinkedAppearanceProjectionPlan } from "../vrm/studio-vrm-linked-appearance-projection-plan";
import { STUDIO_VRM_PROPORTION_KEYS } from "../vrm/studio-vrm-proportion-core";
import type {
  StudioVrmCanonicalData,
  StudioVrmSceneDocument,
} from "../vrm/studio-vrm-scene-document";
import type {
  StudioShared3dCharacterCompatibility,
  StudioShared3dPreviewOmission,
} from "./shared-3d-scene-bridge";

const PREVIEW_SUPPORTED = Object.freeze([
  "모델 참조",
  "몸·손가락 포즈",
  "루트 위치·회전",
  "표정",
  "체형 배율",
  "두신·골격 비율",
  "헤어·얼굴 조형",
  "옷장 레이어",
  "원본 의상 숨김과 색상",
  "착용하거나 손에 든 소품",
  "기본 색·MToon 재질 효과",
  "재질별 표면 채색",
] as const);

const AVATAR_FORGE_TOP_LEVEL_KEYS = new Set([
  "version",
  "presetId",
  "bodyPresetId",
  "face",
  "semanticFaceMorphs",
  "bodyMatrix",
  "proportions",
  "body",
  "legacyHipWidth",
  "hair",
  "faceAccents",
]);
const AVATAR_FORGE_FACE_KEYS = new Set([
  "headWidth",
  "headHeight",
  "headDepth",
  "cheekVolume",
  "chinLength",
]);
const AVATAR_FORGE_BODY_KEYS = new Set([
  "shoulderWidth",
  "torsoLength",
  "hipWidth",
  "armLength",
  "legLength",
]);
const AVATAR_FORGE_ACCENT_KEYS = new Set(["id", "enabled", "color", "intensity"]);
const AVATAR_FORGE_ACCENT_IDS = new Set(["blush", "freckles", "beauty-mark"]);
const AVATAR_FORGE_PROPORTION_KEYS = new Set([
  "version",
  "presetId",
  "bodyShape",
  ...STUDIO_VRM_PROPORTION_KEYS,
]);

type AvatarForgePreviewOmissionReason = "legacy-hip-width" | "unsupported-envelope";

function hasCanonicalContent(value: StudioVrmCanonicalData): boolean {
  if (value === null || value === false || value === "" || value === 0) return false;
  if (Array.isArray(value)) return value.some(hasCanonicalContent);
  if (typeof value === "object") {
    return Object.values(value).some(hasCanonicalContent);
  }
  return true;
}

function canonicalDataText(value: unknown): string | null {
  const serialized = JSON.stringify(value, (_key, nested) =>
    nested && typeof nested === "object" && !Array.isArray(nested)
      ? Object.fromEntries(Object.entries(nested).sort(([left], [right]) =>
          left.localeCompare(right),
        ))
      : nested,
  );
  return typeof serialized === "string" ? serialized : null;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasOnlyKeys(value: Record<string, unknown>, allowed: ReadonlySet<string>): boolean {
  return Object.keys(value).every((key) => allowed.has(key));
}

function hasKnownOptionalRecord(
  envelope: Record<string, unknown>,
  key: string,
  allowed: ReadonlySet<string>,
): boolean {
  if (!Object.hasOwn(envelope, key) || envelope[key] === null) return true;
  const value = envelope[key];
  return isPlainRecord(value) && hasOnlyKeys(value, allowed);
}

function parseAvatarForgeEnvelope(value: StudioVrmCanonicalData): Record<string, unknown> | null {
  if (isPlainRecord(value)) return value;
  if (typeof value !== "string") return null;
  try {
    const parsed: unknown = JSON.parse(value);
    return isPlainRecord(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function inspectAvatarForgePreviewOmission(
  value: StudioVrmCanonicalData,
): AvatarForgePreviewOmissionReason | null {
  if (!hasCanonicalContent(value)) return null;
  const envelope = parseAvatarForgeEnvelope(value);
  if (!envelope || !hasOnlyKeys(envelope, AVATAR_FORGE_TOP_LEVEL_KEYS)) {
    return "unsupported-envelope";
  }

  const rawVersion = Object.hasOwn(envelope, "version") ? Number(envelope.version) : 0;
  if (
    !Number.isInteger(rawVersion)
    || rawVersion < 0
    || rawVersion > AVATAR_FORGE_VERSION
    || !hasKnownOptionalRecord(envelope, "face", AVATAR_FORGE_FACE_KEYS)
    || !hasKnownOptionalRecord(envelope, "body", AVATAR_FORGE_BODY_KEYS)
    || !hasKnownOptionalRecord(envelope, "proportions", AVATAR_FORGE_PROPORTION_KEYS)
    || !isStudioVrmBodyShapeEnvelope((envelope.proportions as { bodyShape?: unknown } | null | undefined)?.bodyShape)
  ) {
    return "unsupported-envelope";
  }

  if (Object.hasOwn(envelope, "faceAccents") && envelope.faceAccents !== null) {
    if (
      !Array.isArray(envelope.faceAccents)
      || envelope.faceAccents.some((entry) =>
        !isPlainRecord(entry)
        || !hasOnlyKeys(entry, AVATAR_FORGE_ACCENT_KEYS)
        || !AVATAR_FORGE_ACCENT_IDS.has(String(entry.id)),
      )
    ) {
      return "unsupported-envelope";
    }
  }

  const canonical = parseAvatarForgeState(value);
  if ((canonical.legacyHipWidth ?? 1) !== 1) return "legacy-hip-width";
  for (const key of ["hair", "face", "semanticFaceMorphs"] as const) {
    const record = envelope[key];
    if (record == null) continue;
    const parsed = canonical[key];
    if (!isPlainRecord(record) || !parsed) return "unsupported-envelope";
    for (const [field, raw] of Object.entries(record)) {
      if (!Object.hasOwn(parsed, field)) return "unsupported-envelope";
      const normalized = typeof raw === "string" && /^#[0-9a-f]{6}$/iu.test(raw) ? raw.toLowerCase() : raw;
      if (Reflect.get(parsed, field) !== normalized) return "unsupported-envelope";
    }
  }
  if (envelope.bodyMatrix !== undefined && (!envelope.proportions
    || canonicalDataText(envelope.bodyMatrix) !== canonicalDataText(canonical.bodyMatrix))) {
    return "unsupported-envelope";
  }
  return null;
}

function supportsLinkedCostume(raw: StudioVrmCanonicalData): boolean {
  if (!hasCanonicalContent(raw)) return true;
  if (!isPlainRecord(raw) || raw.version !== VRM_COSTUME_VERSION) return false;
  const costume = parseCostumeState(raw);
  const serialized = serializeCostume(costume);
  return canonicalDataText(raw) === canonicalDataText(serialized ?? {
    version: VRM_COSTUME_VERSION, hidden: [], recolor: {},
  });
}

function hasNonDefaultPhysics(scene: StudioVrmSceneDocument): boolean {
  const { physics } = scene;
  return physics.stiffnessScale !== 1 || physics.gravityScale !== 1
    || physics.windDirectionDeg !== 0 || physics.windStrength !== 0;
}

export function inspectStudioShared3dCharacterCompatibility(
  scene: StudioVrmSceneDocument,
): StudioShared3dCharacterCompatibility {
  const appearanceProjection = createStudioVrmLinkedAppearanceProjectionPlan(scene);
  const omissions: StudioShared3dPreviewOmission[] = [];
  const avatarForgeOmission = inspectAvatarForgePreviewOmission(scene.appearance.avatarForge);
  if (avatarForgeOmission) {
    omissions.push({
      code: "avatar-forge",
      label: avatarForgeOmission === "legacy-hip-width"
        ? "기존 골반 너비 조형"
        : "지원하지 않는 아바타 포지 조형",
    });
  }
  if (!supportsLinkedCostume(scene.appearance.costume)) {
    omissions.push({ code: "costume", label: "의상 조립 상태" });
  }
  if (scene.appearance.mannequin) {
    omissions.push({ code: "mannequin-material", label: "마네킹 재질 모드" });
  }
  if (hasNonDefaultPhysics(scene)) {
    omissions.push({ code: "physics", label: "머리카락·의상 물리 미리보기" });
  }
  if (appearanceProjection.handProps.status === "unsupported") {
    omissions.push({ code: "props", label: "착용하거나 손에 든 소품" });
  }
  if (scene.pose.ikConstraints.length > 0) {
    omissions.push({ code: "rig-constraints", label: "실시간 IK 고정점" });
  }
  if (hasCanonicalContent(scene.sceneProps)) {
    omissions.push({ code: "scene-props", label: "캐릭터 포저 장면 소품" });
  }
  if (appearanceProjection.wardrobe.status === "unsupported") {
    omissions.push({ code: "wardrobe", label: "옷장 레이어 상태" });
  }
  return Object.freeze({
    roundTrip: "source-authority-preserved" as const,
    supportedPreview: PREVIEW_SUPPORTED,
    appearanceProjection,
    previewOmissions: Object.freeze(omissions),
  });
}
