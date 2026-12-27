import { sha256HexPortable } from "./sha256-portable";
import {
  StudioBg3dSixPassPngArtifactSchema,
  StudioBg3dSixPassSceneArtifactSchema,
  hashStudioBg3dSixPassCanonicalJson,
  parseStudioBg3dSixPassBundleManifest,
} from "./studio-bg3d-six-pass-manifest";
import { inspectStudioPngStructure } from "./studio-png-structure";

import type { StudioBg3dSixPassArtifact, StudioBg3dSixPassBundleManifest } from "./studio-bg3d-six-pass-manifest";
import type { StudioBg3dSixPassRole } from "./studio-bg3d-six-pass-reference";

export {
  STUDIO_BG3D_SIX_PASS_BUNDLE_CAPABILITY, STUDIO_BG3D_SIX_PASS_BUNDLE_MIN_PROJECT_VERSION,
  STUDIO_BG3D_SIX_PASS_IMAGE_BLEND_MODES, STUDIO_BG3D_SIX_PASS_ROLES,
  STUDIO_BG3D_SIX_PASS_VRM_BUNDLE_CAPABILITY, hasStudioBg3dSixPassBundleStateEnvelope,
  isStudioBg3dSixPassContentHash, isStudioBg3dSixPassImageBlendMode, isStudioBg3dSixPassRole,
  parseStudioBg3dSixPassArtifactSourceUri, parseStudioBg3dSixPassBundleImageReference,
  studioBg3dSixPassArtifactSourceUri,
} from "./studio-bg3d-six-pass-reference";
export type {
  StudioBg3dSixPassBundleImageReference, StudioBg3dSixPassContentHash, StudioBg3dSixPassImageBlendMode,
  StudioBg3dSixPassRole,
} from "./studio-bg3d-six-pass-reference";
export {
  STUDIO_BG3D_SIX_PASS_BUNDLE_CONTRACT, STUDIO_BG3D_SIX_PASS_BUNDLE_STATE_CONTRACT,
  STUDIO_BG3D_SIX_PASS_MANIFEST_MAX_BYTES, STUDIO_BG3D_SIX_PASS_MAX_PIXELS,
  STUDIO_BG3D_SIX_PASS_PNG_MAX_BYTES, STUDIO_BG3D_SIX_PASS_PNG_TOTAL_MAX_BYTES,
  STUDIO_BG3D_SIX_PASS_SCENE_MAX_BYTES, STUDIO_BG3D_SIX_PASS_STATE_MAX_BYTES,
  STUDIO_BG3D_SIX_PASS_VRM_BUNDLE_CONTRACT, StudioBg3dSixPassBundleActiveReferenceSchema,
  StudioBg3dSixPassBundleImageReferenceSchema, StudioBg3dSixPassBundleManifestSchema,
  StudioBg3dSixPassBundleReceiptSchema, StudioBg3dSixPassBundleStateSchema,
  StudioBg3dSixPassPngArtifactSchema, StudioBg3dSixPassPresentationSchema,
  StudioBg3dSixPassSceneArtifactSchema, StudioBg3dSixPassWorkVrmCutSchema,
  assertStudioBg3dSixPassBundleTransition, createStudioBg3dSixPassBundleReceipt,
  hashStudioBg3dSixPassBundleManifest, hashStudioBg3dSixPassCanonicalJson,
  parseStudioBg3dSixPassBundleActiveReference, parseStudioBg3dSixPassBundleManifest,
  parseStudioBg3dSixPassBundleReceipt, parseStudioBg3dSixPassBundleState,
  serializeStudioBg3dSixPassBundleManifest, serializeStudioBg3dSixPassCanonicalJson,
  studioBg3dSixPassBundleRequiredCapabilities, verifyStudioBg3dSixPassBundleReceipt,
} from "./studio-bg3d-six-pass-manifest";
export type {
  StudioBg3dSixPassArtifact, StudioBg3dSixPassBundleActiveReference, StudioBg3dSixPassBundleManifest,
  StudioBg3dSixPassBundleReceipt, StudioBg3dSixPassBundleState, StudioBg3dSixPassPngArtifact,
  StudioBg3dSixPassSceneArtifact, StudioBg3dSixPassWorkVrmCut,
} from "./studio-bg3d-six-pass-manifest";

export type StudioBg3dSixPassArtifactRole = StudioBg3dSixPassRole | "scene";
function fail(message: string): never { throw new Error(`6패스 본문 검증 실패: ${message}`); }
function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function readScene(bytes: Uint8Array, activeShotId: string | null): Record<string, unknown> {
  let scene: unknown;
  try { scene = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)); }
  catch { fail("장면 JSON·UTF-8이 올바르지 않아요."); }
  if (!record(scene) || scene.kind !== "toonstudio.bg3d-scene" || scene.version !== 4
    || !record(scene.camera) || !record(scene.output) || !record(scene.output.sixPassLt)
    || !Array.isArray(scene.nodes) || scene.nodes.length > 512
    || (scene.shots !== undefined && (!Array.isArray(scene.shots) || scene.shots.length > 64))
    || !Array.isArray(scene.attachments) || scene.attachments.length > 256
    || (scene.activeShotId ?? null) !== activeShotId) fail("장면 v4·현재 6패스·활성 컷 결박이 올바르지 않아요.");
  if (scene.attachments.length !== 0 || scene.nodes.some((node) => !record(node) || node.kind !== "primitive"))
    fail("묶음 v1은 원본 첨부가 없는 primitive 장면만 지원해요. 외부 모델 원본 입장을 검증하지 못했어요.");
  const settings = scene.output.sixPassLt;
  if (Object.keys(settings).sort().join(",") !== "depthFogOpacity,fogFarMeters,fogNearMeters,fogTintHex,shadowOpacity,version"
    || settings.version !== 1 || typeof settings.fogTintHex !== "string" || !/^#[0-9a-f]{6}$/u.test(settings.fogTintHex)) fail("장면 6패스 설정이 올바르지 않아요.");
  for (const key of ["shadowOpacity", "depthFogOpacity"] as const) {
    const value = settings[key];
    if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > 1) fail("장면 불투명도가 올바르지 않아요.");
  }
  const near = settings.fogNearMeters, far = settings.fogFarMeters;
  if (typeof near !== "number" || typeof far !== "number" || !Number.isFinite(near) || !Number.isFinite(far)
    || near < 0 || near >= far || far > 100_000) fail("장면 안개 거리가 올바르지 않아요.");
  const shots = Array.isArray(scene.shots) ? scene.shots : [];
  if (activeShotId !== null && !shots.some((shot) => record(shot) && shot.id === activeShotId)) fail("활성 컷 원본이 장면에 없어요.");
  return scene;
}
/** 본문 길이·digest·PNG 구조/CRC 또는 최소 scene 봉투를 검사한다. 전체 SceneDocument 의미 검사는 제품 reader가 담당한다. */
export function verifyStudioBg3dSixPassArtifactBytes(artifactValue: StudioBg3dSixPassArtifact, bytes: Uint8Array): void {
  const artifact = artifactValue.mimeType === "image/png" ? StudioBg3dSixPassPngArtifactSchema.parse(artifactValue)
    : StudioBg3dSixPassSceneArtifactSchema.parse(artifactValue);
  if (!(bytes instanceof Uint8Array) || bytes.byteLength !== artifact.byteSize) fail("본문 길이가 영수증과 달라요.");
  if (`sha256:${sha256HexPortable(bytes)}` !== artifact.contentHash) fail("본문 SHA-256이 영수증과 달라요.");
  if (artifact.mimeType === "image/png") inspectStudioPngStructure(bytes, artifact.width, artifact.height);
  else readScene(bytes, artifact.activeShotId);
}
export function getStudioBg3dSixPassBundleArtifacts(manifestValue: StudioBg3dSixPassBundleManifest): readonly {
  readonly role: StudioBg3dSixPassArtifactRole; readonly artifact: StudioBg3dSixPassArtifact;
}[] {
  const manifest = parseStudioBg3dSixPassBundleManifest(manifestValue);
  return [...manifest.layers.map(({ role, artifact }) => ({ role, artifact })), { role: "scene", artifact: manifest.scene }];
}
export function verifyStudioBg3dSixPassBundleBodies(manifestValue: StudioBg3dSixPassBundleManifest,
  bodies: ReadonlyMap<StudioBg3dSixPassArtifactRole, Uint8Array>): void {
  const manifest = parseStudioBg3dSixPassBundleManifest(manifestValue);
  const artifacts = getStudioBg3dSixPassBundleArtifacts(manifest);
  if (bodies.size !== artifacts.length) fail("장면과 여섯 PNG가 모두 필요해요.");
  for (const { role, artifact } of artifacts) {
    const bytes = bodies.get(role);
    if (!bytes) fail(`${role} 본문이 없어요.`);
    verifyStudioBg3dSixPassArtifactBytes(artifact, bytes);
  }
  const sceneBytes = bodies.get("scene");
  if (!sceneBytes) fail("장면 본문이 없어요.");
  verifyStudioBg3dSixPassBundleSceneBytes(manifest, sceneBytes);
}
/** 역할별 스트리밍 검증에서도 장면의 카메라·출력 결박을 같은 계약으로 확인한다. */
export function verifyStudioBg3dSixPassBundleSceneBytes(manifestValue: StudioBg3dSixPassBundleManifest,
  sceneBytes: Uint8Array, scope: "origin" | "work" = "origin"): string | null {
  const manifest = parseStudioBg3dSixPassBundleManifest(manifestValue);
  verifyStudioBg3dSixPassArtifactBytes(manifest.scene, sceneBytes);
  const scene = readScene(sceneBytes, manifest.scene.activeShotId);
  const cut = scene.pinnedVersionedCut;
  const linked = record(cut) && record(cut.source) ? cut.source.linkedVrm : undefined;
  if (manifest.version === 2 && (!record(linked) || linked.version !== 1 || !Array.isArray(linked.characters) || !linked.characters.length))
    fail("팀 캐릭터의 고정 원본이 6패스 장면에 없어요.");
  if (manifest.version === 1 && scope === "work" && linked !== undefined)
    fail("작품의 6패스 저장 형식에는 고정한 VRM 컷의 모델과 페인트 파일을 넣을 수 없어요.");
  if (hashStudioBg3dSixPassCanonicalJson(scene.camera) !== manifest.cameraHash
    || hashStudioBg3dSixPassCanonicalJson(scene.output) !== manifest.outputSettingsHash) fail("장면 카메라·출력 설정 hash가 달라요.");
  return manifest.version === 2 ? hashStudioBg3dSixPassCanonicalJson(linked) : null;
}
