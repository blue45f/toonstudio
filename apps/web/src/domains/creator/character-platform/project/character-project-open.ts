/**
 * `.toonchar.zip` 한 개를 열기 계획으로 만든다 — 프로젝트 파일과 Blender 캐릭터 패키지를 한 입구에서 알아본다.
 *
 * 같은 매니페스트 이름(`character-package.json`)의 `kind`로 가른다. Blender 패키지는 기존 검증기
 * (`prepareBlenderCharacterPackage`: 스키마·품질 게이트·SHA-256)를 그대로 거쳐 모델만 담은 계획이 된다.
 * Blender 쪽 표시 이름은 1~100자 문자열이면 통과하므로(탭·줄바꿈·공백만인 이름 포함) 합성 매니페스트를 만들기 전에
 * 프로젝트 규칙(한 줄·제어 문자 없음)으로 다듬고, 비면 `characterId`를 쓴다. 이 단계는 앱 상태를 바꾸지 않는다.
 */
import { prepareBlenderCharacterPackage } from "../../vrm/studio-vrm-blender-package-import";
import { inspectVrmGlbBytes } from "../../vrm/vrm-library";

import { readCharacterProjectArchive, type CharacterProjectReadOptions } from "./character-project-archive-read";
import { decodeCharacterProjectEntries, type CharacterProjectOpenPlan } from "./character-project-decode";
import {
  CHARACTER_PROJECT_KIND,
  CHARACTER_PROJECT_SCHEMA_VERSION,
  CHARACTER_PROJECT_TEXT_LIMITS,
  CharacterProjectError,
  characterProjectModelFileName,
  characterProjectName,
  parseCharacterProjectManifest,
  sha256Hex,
} from "./character-project-format";
import { describeCharacterProjectModelLicense } from "./character-project-license";

async function planFromBlenderPackage(file: File, options: CharacterProjectReadOptions): Promise<CharacterProjectOpenPlan> {
  let preview: Awaited<ReturnType<typeof prepareBlenderCharacterPackage>>;
  try {
    preview = await prepareBlenderCharacterPackage([file], { signal: options.signal });
  } catch (error) {
    if (options.signal?.aborted) throw new CharacterProjectError("aborted", "프로젝트 파일 읽기를 취소했어요.");
    throw new CharacterProjectError("model-invalid", "Blender 캐릭터 패키지를 검증하지 못했어요.", error instanceof Error ? error.message : null);
  }
  const bytes = new Uint8Array(await preview.runtimeFile.arrayBuffer());
  const sha256 = await sha256Hex(bytes);
  const mediaType = preview.asset.role === "vrm" ? "model/vrm" as const : "model/gltf-binary" as const;
  let gltfJson: unknown = null;
  try {
    if (mediaType === "model/vrm") gltfJson = inspectVrmGlbBytes(bytes).json;
  } catch {
    gltfJson = null;
  }
  const path = characterProjectModelFileName(preview.manifest.characterId, mediaType);
  const now = new Date().toISOString();
  const displayName = characterProjectName(preview.manifest.displayName, preview.manifest.characterId, CHARACTER_PROJECT_TEXT_LIMITS.displayName);
  const manifest = parseCharacterProjectManifest({
    kind: CHARACTER_PROJECT_KIND,
    schemaVersion: CHARACTER_PROJECT_SCHEMA_VERSION,
    projectId: `blender-${preview.manifest.configDigest.slice(0, 24)}`,
    displayName,
    createdAt: now,
    savedAt: now,
    generator: { app: "toonstudio-web", surface: "character-shaper", build: null },
    model: {
      name: displayName,
      mediaType,
      sha256,
      bytes: bytes.byteLength,
      storage: "embedded",
      referenceReason: null,
      source: { kind: "library" },
      sourceModelId: `blender:${preview.manifest.characterId}`,
      sourceDocumentId: `blender:${preview.manifest.characterId}`,
      license: describeCharacterProjectModelLicense({ gltfJson, unknownReason: "Blender 패키지 모델의 VRM 이용 조건을 읽지 못했어요." }),
    },
    entries: [{ role: "model", path, mediaType, bytes: bytes.byteLength, sha256 }],
  });
  return Object.freeze({
    origin: "blender-package" as const,
    manifest,
    model: { kind: "embedded" as const, bytes, fileName: path.slice("model/".length) },
    license: manifest.model.license,
    // 이용 조건은 패키지 매니페스트가 아니라 모델 바이트에서 읽었다(GLB면 확인 안 됨으로 나온다).
    licenseSource: "model" as const,
    avatarForge: null,
    documentV3: null,
    surfaceInk: null,
    groom: null,
    surfacePaint: null,
    presets: null,
    thumbnail: null,
    issues: Object.freeze([]),
  });
}

/** 파일을 끝까지 검증해 열기 계획을 돌려준다. 실패하면 이유를 담은 `CharacterProjectError`를 던진다. */
export async function openCharacterProjectFile(file: File, options: CharacterProjectReadOptions = {}): Promise<CharacterProjectOpenPlan> {
  const read = await readCharacterProjectArchive(file, options);
  if (read.kind === "blender-package") return planFromBlenderPackage(file, options);
  return decodeCharacterProjectEntries(read);
}
