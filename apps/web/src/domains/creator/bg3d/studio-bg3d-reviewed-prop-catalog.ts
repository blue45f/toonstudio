import reviewedPropsManifest from "../../../../public/assets/3d/toonstudio-props/reviewed-v1/manifest.json";

import { defineEnvironment, type StudioBg3dEnvironmentAsset, type StudioBg3dEnvironmentProvenance } from "./studio-bg3d-environment-definition";

type ReviewedPropManifest = typeof reviewedPropsManifest;
type ReviewedPropEntry = ReviewedPropManifest["assets"][number];
type ReviewedPropTier = "desktop" | "mobile";
const PROP_DIRECTORY = "/assets/3d/toonstudio-props/reviewed-v1";

function readSha256(value: string): `sha256:${string}` {
  if (!/^sha256:[a-f0-9]{64}$/u.test(value)) throw new Error("검토 소품의 SHA-256 기록을 확인하세요.");
  return `sha256:${value.slice(7)}`;
}

function readVector(values: readonly number[], positive = false): readonly [number, number, number] {
  const [x, y, z] = values;
  if (values.length !== 3 || typeof x !== "number" || typeof y !== "number" || typeof z !== "number"
    || ![x, y, z].every(Number.isFinite) || (positive && values.some(value => value <= 0))) {
    throw new Error("검토 소품의 미터 단위 경계와 카메라를 확인하세요.");
  }
  return [x, y, z];
}

function defineReviewedProp(
  entry: ReviewedPropEntry,
  tier: ReviewedPropTier,
  provenance: StudioBg3dEnvironmentProvenance,
): StudioBg3dEnvironmentAsset {
  const file = entry[tier];
  const fileName = `${entry.slug}-${tier}.glb` as const;
  const url = `${PROP_DIRECTORY}/${fileName}` as const;
  const thumbnailUrl = `${PROP_DIRECTORY}/${entry.slug}.png` as const;
  const sha256 = readSha256(file.sha256);
  const sourceGlbSha256 = readSha256(entry.sourceGlbSha256);
  if (!/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/u.test(entry.slug)
    || entry.kind !== "prop" || (entry.theme !== "urban" && entry.theme !== "home")
    || file.id !== `ts-bg3d-${entry.slug}-meshy-v1${tier === "mobile" ? "-mobile" : ""}`
    || file.fileName !== fileName || file.url !== url || file.thumbnailUrl !== thumbnailUrl
    || entry.thumbnailUrl !== thumbnailUrl || !Number.isSafeInteger(file.byteSize) || file.byteSize <= 0
    || !Number.isSafeInteger(entry.creditCost) || entry.creditCost <= 0) {
    throw new Error("검토 소품의 파일·출처 기록이 카탈로그와 일치하지 않아요.");
  }
  if (!entry.visualReview.passed || entry.visualReview.scope !== "desktop-eight-view-static-prop"
    || file.qa.tool !== "glbforge" || !file.qa.passed || file.qa.profile !== `${tier}-hero@1`
    || file.qa.sourceSha256 !== sha256.slice(7)
    || file.qa.geometryNonManifoldEdges !== 0 || file.qa.geometryDegenerateTriangles !== 0) {
    throw new Error("현재 파일 해시에 연결된 소품 검토 기록이 필요해요.");
  }
  if (!Number.isFinite(file.camera.fovDegrees) || file.camera.fovDegrees <= 0 || file.camera.fovDegrees >= 180) {
    throw new Error("검토 소품의 카메라 시야각을 확인하세요.");
  }
  return defineEnvironment({
    id: file.id,
    kind: "prop",
    name: entry.name,
    description: entry.description,
    theme: entry.theme,
    tags: entry.tags,
    fileName,
    url,
    thumbnailUrl,
    byteSize: file.byteSize,
    sha256,
    bounds: readVector(file.bounds, true),
    camera: {
      position: readVector(file.camera.position),
      target: readVector(file.camera.target),
      fovDegrees: file.camera.fovDegrees,
    },
  }, Object.freeze({ ...provenance, sourceGlbSha256, creditCost: entry.creditCost }));
}

/** 공개 검토 기록을 읽는다. 실행 시 GLB 바이트 검사는 기존 로더가 별도로 수행한다. */
export function createStudioBg3dReviewedPropCatalog(source: ReviewedPropManifest) {
  if (source.schemaVersion !== 1 || source.provider !== "Meshy" || source.sourcePlan !== "Premium"
    || source.billingMode !== "paid-agent-credits" || source.blenderVersion !== "5.3.0"
    || source.license !== "Meshy Terms of Service - Paid User Output"
    || source.licenseUrl !== "https://www.meshy.ai/terms-of-use") {
    throw new Error("검토 소품의 공급자와 유료 플랜 출처를 확인하세요.");
  }
  const provenance: StudioBg3dEnvironmentProvenance = Object.freeze({
    origin: "ai-generated-paid-plan",
    author: "ToonStudio",
    generator: "meshy-agent",
    provider: source.provider,
    sourcePlan: source.sourcePlan,
    billingMode: source.billingMode,
    blenderVersion: source.blenderVersion,
    license: source.license,
    licenseUrl: source.licenseUrl,
    attributionRequired: false,
    commercialUse: true,
    externalResources: 0,
    sources: Object.freeze([`${PROP_DIRECTORY}/manifest.json`]),
  });
  const desktop = Object.freeze(source.assets.map(entry => defineReviewedProp(entry, "desktop", provenance)));
  const mobile = Object.freeze(source.assets.map(entry => defineReviewedProp(entry, "mobile", provenance)));
  const all = [...desktop, ...mobile];
  if (new Set(all.map(asset => asset.id)).size !== all.length || new Set(all.map(asset => asset.sha256)).size !== all.length) {
    throw new Error("검토 소품의 ID나 파일 해시가 중복됐어요.");
  }
  return Object.freeze({ desktop, mobile });
}

const REVIEWED_PROPS = createStudioBg3dReviewedPropCatalog(reviewedPropsManifest);
export const STUDIO_BG3D_REVIEWED_PROPS = REVIEWED_PROPS.desktop;
export const STUDIO_BG3D_REVIEWED_PROPS_MOBILE = REVIEWED_PROPS.mobile;
