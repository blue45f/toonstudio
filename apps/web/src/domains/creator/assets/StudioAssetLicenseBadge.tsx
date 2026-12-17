import type { StudioAssetRightsManifestAsset } from "./asset-rights-manifest";
import { assetLicenseBadge, summarizeAssetUsage, teamShelfState } from "./asset-license-badge";

const TONE_CLASS = {
  ok: "border-good/35 bg-good/10 text-good",
  warn: "border-warn/35 bg-warn/10 text-warn",
  bad: "border-bad/35 bg-bad/10 text-bad",
} as const;

/** 라이선스 배지, 사용 위치 요약, 팀 공유 가능 여부를 한 줄로 보여 준다. */
export function StudioAssetLicenseBadge({ asset }: { readonly asset: StudioAssetRightsManifestAsset }) {
  const badge = assetLicenseBadge(asset);
  const usage = summarizeAssetUsage(asset);
  const shelf = teamShelfState(asset);
  return (
    <div className="mt-2.5 flex flex-wrap items-center gap-1.5 text-xs">
      <span className={`inline-flex min-h-7 items-center rounded-full border px-2 font-bold ${TONE_CLASS[badge.tone]}`} title={badge.detailKo}>
        {badge.labelKo}
      </span>
      <span className="text-fg-3">{usage.labelKo}</span>
      <span className="text-fg-3">· {shelf.labelKo}</span>
    </div>
  );
}
