/** 실제 검사 보고서에 연결된 기록으로 새 선택 가능 여부만 판단한다. 권리와 런타임 검사는 별도다. */
export const STUDIO_BG3D_ASSET_REVIEW_CHECKS = Object.freeze([
  "integrity", "structure", "geometry", "topology", "grounding", "textures", "runtime", "render", "visual",
] as const);

export type StudioBg3dAssetReviewCheck = (typeof STUDIO_BG3D_ASSET_REVIEW_CHECKS)[number];
export type StudioBg3dAssetReviewResult = "passed" | "failed";

export interface StudioBg3dAssetReviewReceipt {
  readonly schema: "toonstudio.bg3d-asset-review/1";
  readonly receiptId: string;
  readonly assetId: string;
  readonly sha256: `sha256:${string}`;
  readonly checkedAt: string;
  readonly checker: string;
  readonly executed: true;
  readonly reportRef: string;
  readonly reportSha256: `sha256:${string}`;
  readonly checks: Readonly<Partial<Record<StudioBg3dAssetReviewCheck, StudioBg3dAssetReviewResult>>>;
  /** 같은 파일의 앞선 실패를 명시적으로 재검사했을 때만 기록한다. */
  readonly resolves?: readonly string[];
}

interface AssetIdentity {
  readonly id: string;
  readonly sha256: string;
}

export interface StudioBg3dAssetReview {
  readonly status: "unreviewed" | "checks-recorded" | "quarantined";
  readonly allowNewSelection: boolean;
  readonly recordedChecks: readonly StudioBg3dAssetReviewCheck[];
  readonly failedChecks: readonly StudioBg3dAssetReviewCheck[];
  readonly receiptIds: readonly string[];
  readonly unresolvedReceiptIds: readonly string[];
}

const SHA256 = /^sha256:[a-f0-9]{64}$/u;
const CHECK_KEYS = new Set<string>(STUDIO_BG3D_ASSET_REVIEW_CHECKS);
const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  value !== null && typeof value === "object" && !Array.isArray(value);
const text = (value: unknown, maximum = 512): value is string =>
  typeof value === "string" && value.trim().length > 0 && value.length <= maximum
  && [...value].every((character) => character.charCodeAt(0) >= 32 && character.charCodeAt(0) !== 127);

function isTimestamp(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/u.test(value)) return false;
  const time = Date.parse(value);
  return Number.isFinite(time) && new Date(time).toISOString() === (value.includes(".") ? value : value.replace("Z", ".000Z"));
}

/** 메타데이터 형식 검사다. 보고서 파일의 해시 확인과 실행 출처 검토는 등록할 때 수행한다. */
export function isStudioBg3dAssetReviewReceipt(value: unknown): value is StudioBg3dAssetReviewReceipt {
  if (!isRecord(value) || value.schema !== "toonstudio.bg3d-asset-review/1" || value.executed !== true
    || !text(value.receiptId, 160) || !text(value.assetId, 240) || !text(value.checker, 240)
    || !text(value.reportRef, 1_024) || !isTimestamp(value.checkedAt)
    || typeof value.sha256 !== "string" || !SHA256.test(value.sha256)
    || typeof value.reportSha256 !== "string" || !SHA256.test(value.reportSha256)
    || !isRecord(value.checks)) return false;
  const checks = Object.entries(value.checks);
  if (checks.length === 0 || checks.some(([key, result]) => !CHECK_KEYS.has(key) || (result !== "passed" && result !== "failed"))) return false;
  return value.resolves === undefined || (Array.isArray(value.resolves)
    && value.resolves.every((id: unknown) => text(id, 160) && id !== value.receiptId)
    && new Set(value.resolves).size === value.resolves.length);
}

export function evaluateStudioBg3dAssetReview(
  asset: AssetIdentity,
  receipts: readonly unknown[],
): StudioBg3dAssetReview {
  const matching = receipts.filter(isStudioBg3dAssetReviewReceipt)
    .filter((receipt) => receipt.assetId === asset.id && receipt.sha256 === asset.sha256);
  const idCounts = new Map<string, number>();
  for (const receipt of matching) idCounts.set(receipt.receiptId, (idCounts.get(receipt.receiptId) ?? 0) + 1);
  const failures = matching.filter((receipt) => Object.values(receipt.checks).includes("failed"));
  const unresolved = failures.filter((failure) => !matching.some((retest) =>
    idCounts.get(failure.receiptId) === 1 && idCounts.get(retest.receiptId) === 1
    && retest.resolves?.includes(failure.receiptId)
    && Date.parse(retest.checkedAt) > Date.parse(failure.checkedAt)
    && !Object.values(retest.checks).includes("failed")
    && STUDIO_BG3D_ASSET_REVIEW_CHECKS.every((check) => failure.checks[check] !== "failed" || retest.checks[check] === "passed")));
  const recordedChecks = STUDIO_BG3D_ASSET_REVIEW_CHECKS.filter((check) => matching.some((receipt) => receipt.checks[check] !== undefined));
  const failedChecks = STUDIO_BG3D_ASSET_REVIEW_CHECKS.filter((check) => unresolved.some((receipt) => receipt.checks[check] === "failed"));
  return Object.freeze({
    status: unresolved.length > 0 ? "quarantined" : matching.length > 0 ? "checks-recorded" : "unreviewed",
    allowNewSelection: unresolved.length === 0,
    recordedChecks: Object.freeze(recordedChecks),
    failedChecks: Object.freeze(failedChecks),
    receiptIds: Object.freeze([...new Set(matching.map((receipt) => receipt.receiptId))]),
    unresolvedReceiptIds: Object.freeze([...new Set(unresolved.map((receipt) => receipt.receiptId))]),
  });
}

/** 미검사 모델을 품질 통과로 승격하지 않으며, 원본 배열이나 저장 문서의 조회 경로를 바꾸지 않는다. */
export function selectStudioBg3dReviewedAssets<T extends AssetIdentity>(
  assets: readonly T[],
  receipts: readonly unknown[],
): readonly T[] {
  return Object.freeze(assets.filter((asset) => evaluateStudioBg3dAssetReview(asset, receipts).allowNewSelection));
}
