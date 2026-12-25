/**
 * 아바타 정보 검증 · 썸네일 검사 · VRM 내보내기가 돌려주는 사유의 ko/en 사전.
 *
 * 사유의 한국어 정본은 검증기와 `StudioVrmExportError`에 있고 화면까지 글로만 넘어온다. 그래서 정본 글을 id로 되짚어
 * 고른 언어로 보여 주고, 표에 없는 글(이미 고른 언어로 만든 상태 문구 등)은 받은 그대로 둔다.
 */
import {
  STUDIO_VRM_EXPORT_ERROR_CODES,
  studioVrmExportErrorMessage,
  type StudioVrmExportErrorCode,
} from "./studio-vrm-export-error";
import {
  STUDIO_VRM_EXPORT_META_LIMITS,
  STUDIO_VRM_THUMBNAIL_MAX_SIZE,
  STUDIO_VRM_THUMBNAIL_MIN_SIZE,
  STUDIO_VRM_THUMBNAIL_TOO_LARGE_REASON,
} from "./studio-vrm-generate-export-meta";
import { STUDIO_VRM_GENERATE_UNAVAILABLE_MESSAGE } from "./studio-vrm-generate-mcp";
import { defineStudioVrmTexts } from "./studio-vrm-i18n";

const REASONS_KO = {
  tooLong: "{max}자 이하로 적어 주세요.",
  nameMissing: "아바타 이름은 꼭 적어야 해요.",
  authorsMissing: "제작자를 한 명 이상 적어 주세요.",
  authorsTooMany: "제작자는 {max}명까지 적을 수 있어요.",
  authorTooLong: "제작자 이름은 한 명당 {max}자 이하로 적어 주세요.",
  referencesTooMany: "참조는 {max}개까지 적을 수 있어요.",
  referenceTooLong: "참조는 한 줄에 {max}자 이하로 적어 주세요.",
  urlInvalid: "http:// 또는 https:// 로 시작하는 주소를 적어 주세요.",
  permissionMissing: "아바타 사용 허가 범위를 골라 주세요.",
  commercialMissing: "상업 이용 범위를 골라 주세요.",
  modificationMissing: "개변 허용 범위를 골라 주세요.",
  creditMissing: "크레딧 표기 여부를 골라 주세요.",
  thumbnailTooLarge: STUDIO_VRM_THUMBNAIL_TOO_LARGE_REASON,
  thumbnailEmpty: "빈 이미지 파일이에요.",
  thumbnailFormat: "PNG 또는 JPEG 이미지만 썸네일로 넣을 수 있어요.",
  thumbnailSize: "썸네일은 가로·세로 {min}~{max}px 사이여야 해요.",
  hostUnavailable: STUDIO_VRM_GENERATE_UNAVAILABLE_MESSAGE,
  notHumanoid: "생성 MCP가 휴머노이드 VRM을 반환하지 않았어요.",
} as const;
type ReasonId = keyof typeof REASONS_KO;

const REASONS_EN: Readonly<Record<ReasonId, string>> = {
  tooLong: "Use {max} characters or fewer.",
  nameMissing: "An avatar name is required.",
  authorsMissing: "Enter at least one author.",
  authorsTooMany: "You can enter up to {max} authors.",
  authorTooLong: "Use {max} characters or fewer for each author name.",
  referencesTooMany: "You can enter up to {max} references.",
  referenceTooLong: "Use {max} characters or fewer per reference line.",
  urlInvalid: "Enter an address that starts with http:// or https://.",
  permissionMissing: "Pick who can use the avatar.",
  commercialMissing: "Pick the scope of commercial use.",
  modificationMissing: "Pick what modification is allowed.",
  creditMissing: "Pick whether credit is required.",
  thumbnailTooLarge: "Thumbnail images can be up to 4 MB.",
  thumbnailEmpty: "This image file is empty.",
  thumbnailFormat: "Only PNG or JPEG images can be used as the thumbnail.",
  thumbnailSize: "Thumbnail width and height must be between {min} and {max} px.",
  hostUnavailable: "The VRM generation MCP host is unavailable. Connect Blender MCP or the studio generation host.",
  notHumanoid: "The generation MCP did not return a humanoid VRM.",
};

const EXPORT_ERRORS_EN: Readonly<Record<StudioVrmExportErrorCode, string>> = {
  "invalid-snapshot": "Can’t read the character data to export. Refresh the workspace.",
  "node-tree-invalid": "The character’s bone hierarchy is not valid. Load the character again.",
  "node-cycle": "The character’s bone hierarchy refers back to itself. Load the character again.",
  "scene-root-invalid": "Can’t find the root node of the character scene. Load the character again.",
  "mesh-invalid": "The character’s mesh structure is not valid, so it can’t be exported as VRM.",
  "accessor-empty": "A mesh with no vertices can’t be exported as VRM.",
  "accessor-length-mismatch": "The vertex counts of the mesh attributes don’t match. Load the character again.",
  "material-invalid": "The character’s material data is not valid, so it can’t be exported as VRM.",
  "texture-invalid": "The character’s texture references are not valid, so it can’t be exported as VRM.",
  "image-invalid": "Images in a VRM must be PNG, JPEG, or WebP. Convert the texture.",
  "skin-invalid": "The character’s skin (rigging) data is not valid, so it can’t be exported as VRM.",
  "meta-name-missing": "The VRM license info needs a model name. Enter a name.",
  "meta-authors-missing": "The VRM license info needs at least one author.",
  "meta-license-url-invalid":
    "The VRM 1.0 license URL must be https://vrm.dev/licenses/1.0/. Put other terms in the additional license URL.",
  "meta-field-invalid": "A VRM license value is outside the allowed range. Check the usage permission settings.",
  "meta-thumbnail-invalid": "Can’t find the image set as the VRM thumbnail. Pick the thumbnail again.",
  "humanoid-bone-missing": "A required VRM humanoid bone is missing. Finish rigging, then export again.",
  "humanoid-node-invalid": "A humanoid bone points to a node that doesn’t exist. Check the rigging again.",
  "humanoid-node-duplicate": "One node can’t be assigned to several humanoid bones. Clean up the rigging.",
  "expression-invalid": "The expression settings are not valid, so the character can’t be exported as VRM.",
  "look-at-invalid": "The gaze (lookAt) settings are not valid, so the character can’t be exported as VRM. Check the eye bones or gaze expressions.",
  "spring-bone-invalid": "The sway (spring bone) settings are not valid, so the character can’t be exported as VRM.",
  "mtoon-invalid": "An MToon toon shading value is outside the allowed range. Check the material settings.",
  "json-not-serializable": "Can’t convert the character data to VRM scene data. Refresh the workspace.",
  "json-too-large": "The VRM scene data is over the safe processing limit. Simplify the character.",
  "output-too-large": "The VRM file is over the maximum size. Optimize the textures and meshes.",
  "glb-truncated": "The generated VRM file is incomplete. Export it again.",
  "glb-magic-mismatch": "The generated file is not a GLB 2.0 container. Export it again.",
  "glb-version-unsupported": "Only GLB 2.0 containers are supported. Export it again.",
  "glb-length-mismatch": "The VRM container length doesn’t match its actual byte length. Export it again.",
  "glb-chunk-alignment": "A block in the VRM is not aligned to 4 bytes. Export it again.",
  "glb-chunk-bounds": "A block in the VRM extends past the end of the file. Export it again.",
  "glb-json-chunk-missing": "The VRM file has no scene data block. Export it again.",
  "glb-json-chunk-duplicate": "The VRM file has a duplicate scene data block. Export it again.",
  "glb-bin-chunk-duplicate": "The VRM file has a duplicate binary resource block. Export it again.",
  "glb-chunk-type-unsupported": "The file contains an unsupported block. Export it again.",
  "glb-json-encoding-invalid": "The text encoding of the VRM scene data is not valid. Export it again.",
  "glb-json-parse-failed": "Can’t read the VRM scene data. Export it again.",
  "glb-vrm-extension-missing": "The generated file has no VRMC_vrm extension. Export it again.",
};

const reasons = defineStudioVrmTexts("studio.vrmAvatarGenerateReasons.", REASONS_KO, REASONS_EN);
const exportErrors = defineStudioVrmTexts(
  "studio.vrmAvatarGenerateExportErrors.",
  Object.fromEntries(STUDIO_VRM_EXPORT_ERROR_CODES.map((code) => [code, studioVrmExportErrorMessage(code)])) as Record<StudioVrmExportErrorCode, string>,
  EXPORT_ERRORS_EN,
);

type ReasonValues = Readonly<Record<string, number>>;
const limits = STUDIO_VRM_EXPORT_META_LIMITS;
/** 사유에 들어갈 수 있는 숫자. 여기에 없는 사유는 숫자가 없다. */
const REASON_VALUES: Readonly<Partial<Record<ReasonId, readonly ReasonValues[]>>> = {
  tooLong: [
    limits.avatarName, limits.version, limits.copyrightInformation, limits.contactInformation, limits.otherLicenseUrl,
  ].map((max) => ({ max })),
  authorsTooMany: [{ max: limits.authors }],
  authorTooLong: [{ max: limits.author }],
  referencesTooMany: [{ max: limits.references }],
  referenceTooLong: [{ max: limits.reference }],
  thumbnailSize: [{ min: STUDIO_VRM_THUMBNAIL_MIN_SIZE, max: STUDIO_VRM_THUMBNAIL_MAX_SIZE }],
};
const NO_VALUES: readonly ReasonValues[] = [{}];
const REASON_BY_CANONICAL = new Map((Object.keys(REASONS_KO) as ReasonId[]).flatMap((id) =>
  (REASON_VALUES[id] ?? NO_VALUES).map((values) => [
    REASONS_KO[id].replace(/\{(\w+)\}/gu, (_, name: string) => String(values[name])),
    { id, values },
  ] as const)));
const EXPORT_ERROR_BY_CANONICAL = new Map(
  STUDIO_VRM_EXPORT_ERROR_CODES.map((code) => [studioVrmExportErrorMessage(code), code] as const),
);

/** 사유의 정본 글을 고른 언어로 바꾸는 함수를 돌려준다. */
export function useAvatarGenerateReason(): (canonical: string) => string {
  const reasonText = reasons.useText();
  const exportErrorText = exportErrors.useText();
  return (canonical) => {
    const reason = REASON_BY_CANONICAL.get(canonical);
    if (reason) return reasonText(reason.id, reason.values);
    const code = EXPORT_ERROR_BY_CANONICAL.get(canonical);
    return code ? exportErrorText(code) : canonical;
  };
}
