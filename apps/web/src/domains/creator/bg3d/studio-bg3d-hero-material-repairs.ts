import manifest from "../../../../public/assets/3d/environments/hero-v1/material-restored/manifest.json";
import type { StudioBg3dEnvironmentAsset } from "./studio-bg3d-environment-definition";

const SHA256 = /^[a-f0-9]{64}$/u;
const record = (value: unknown): value is Readonly<Record<string, unknown>> =>
  value !== null && typeof value === "object" && !Array.isArray(value);

/** 실행 기록과 원본 해시가 일치하는 재질 복원본만 새 ID로 투영한다. 원본은 변경하지 않는다. */
export function applyStudioBg3dHeroMaterialRepair(
  slug: string,
  original: StudioBg3dEnvironmentAsset,
  evidence: unknown = manifest,
): StudioBg3dEnvironmentAsset | null {
  if (!record(evidence) || evidence.schema !== "toonstudio.hero-material-repair/1"
    || evidence.originalFilesPreserved !== true || !Array.isArray(evidence.models)
    || typeof evidence.sourceFixSha256 !== "string" || !SHA256.test(evidence.sourceFixSha256)
    || typeof evidence.noiseKey !== "string" || !evidence.noiseKey.trim()
    || original.id !== `ts-bg3d-hero-v1-${slug}-desktop` || original.fileName !== `${slug}.glb`) return null;
  const matches = evidence.models.filter(record).filter((item) => item.sceneSlug === slug);
  if (matches.length !== 1) return null;
  const repair = matches[0]!;
  if (typeof repair.sourceSha256 !== "string" || !SHA256.test(repair.sourceSha256)
    || original.sha256 !== `sha256:${repair.sourceSha256}`
    || typeof repair.sha256 !== "string" || !SHA256.test(repair.sha256) || repair.sha256 === repair.sourceSha256
    || typeof repair.byteSize !== "number" || !Number.isSafeInteger(repair.byteSize) || repair.byteSize <= 0
    || repair.fileName !== original.fileName
    || repair.url !== `/assets/3d/environments/hero-v1/material-restored/${slug}.glb`
    || repair.sourceBinPrefixPreserved !== true || repair.normalAndOrmMapsReplaced !== 4
    || repair.noisePolicy !== "new-noise; original stochastic phase cannot be reconstructed"
    || !record(repair.inspection) || repair.inspection.executed !== true
    || repair.inspection.tool !== "glbforge" || repair.inspection.version !== "0.10.0"
    || repair.inspection.exitCode !== 0 || typeof repair.inspection.analysisSha256 !== "string"
    || !SHA256.test(repair.inspection.analysisSha256)) return null;

  // 원본 구도의 썸네일을 유지한다. 새 재질의 시각·제품 배치 승인을 뜻하지 않는다.
  return Object.freeze({
    ...original,
    id: `${original.id}-material-restored`,
    name: `${original.name} · 재질 복원`,
    description: `${original.description} · 재질 맵 복원본(시각·제품 배치 검토 대기)`,
    tags: Object.freeze([...original.tags, "material-restored"]),
    url: repair.url as StudioBg3dEnvironmentAsset["url"],
    byteSize: repair.byteSize,
    sha256: `sha256:${repair.sha256}` as const,
  });
}
