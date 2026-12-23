import { useState } from "react";

import {
  resolveStudioMarketplaceCc0Entry,
  studioCc0AssetUrl,
} from "@/domains/creator/public/marketplace-asset-access";

import type { CreatorMarketplaceResourceRecord } from "@/shared/lib/creator-marketplace-resource-contract";

export interface MarketCc0AssetPreviewProps {
  readonly record: CreatorMarketplaceResourceRecord;
  readonly entryIndex?: number;
  readonly compact?: boolean;
}

const KNOWN_ASSET_EXTENSION = /\.(glb|gltf|webp|png|jpe?g|svg)$/iu;

function cleanAssetFilename(rawPath: string, fallback: string): string {
  const withoutQuery = rawPath.split(/[?#]/u, 1)[0] ?? "";
  const basename = withoutQuery.split("/").filter(Boolean).at(-1) ?? "";
  return basename && KNOWN_ASSET_EXTENSION.test(basename) ? basename : fallback;
}

/** Preview and downloads only use the version-controlled delivery, never a posted remote URL. */
export function MarketCc0AssetPreview({ record, entryIndex = 0, compact = false }: MarketCc0AssetPreviewProps) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const entry = record.entries[entryIndex];
  const asset = entry ? resolveStudioMarketplaceCc0Entry(record, entry) : null;
  if (!asset) return null;
  const model = asset.kind === "model";
  const preview = studioCc0AssetUrl(compact || model ? asset.previewPath ?? asset.path : asset.path);
  const previewFailed = failedSrc === preview;
  const downloadFilename = cleanAssetFilename(asset.path, `${asset.id}.${model ? "glb" : "webp"}`);

  if (compact) {
    if (previewFailed) {
      return (
        <span
          aria-hidden="true"
          data-market-cc0-preview={asset.id}
          data-market-cc0-fallback="true"
          className="absolute inset-0 flex items-center justify-center bg-panel p-2 text-center text-xs font-medium text-fg-3 [word-break:keep-all]"
        >
          {model ? "3D 미리보기 없음" : "이미지 없음"}
        </span>
      );
    }
    return <img src={preview} alt="" loading="lazy" decoding="async"
      data-market-cc0-preview={asset.id}
      onError={() => setFailedSrc(preview)}
      className="absolute inset-0 h-full w-full bg-panel object-contain" />;
  }
  return <figure className="mb-4 overflow-hidden rounded-xl border border-line bg-panel [word-break:keep-all]" data-market-cc0-preview={asset.id}>
    {previewFailed ? (
      <div
        role="img"
        aria-label={`${asset.name} 미리보기를 불러오지 못했어요`}
        data-market-cc0-fallback="true"
        className="flex min-h-48 w-full items-center justify-center bg-raised p-6 text-center text-sm text-fg-2"
      >
        미리보기 이미지를 불러오지 못했어요. 아래에서 원본 파일을 내려받을 수 있어요.
      </div>
    ) : (
      <img src={preview} alt={`${asset.name} 실제 ${model ? "모델 렌더" : "이미지"} 미리보기`}
        decoding="async" className="max-h-[32rem] w-full object-contain"
        onError={() => setFailedSrc(preview)}
        {...(!model ? { width: asset.width, height: asset.height } : {})} />
    )}
    <figcaption className="space-y-2 p-4 text-xs leading-relaxed text-fg-2">
      <p className="tabular-nums">{asset.name} · {model ? "PBR GLB 모델의 렌더 미리보기" : `${asset.width}×${asset.height}px 원본 이미지`} · {asset.provider} · CC0</p>
      <p>{model
        ? "미리보기는 한 시점의 렌더예요. Studio에서 실제 모델을 회전·확대하고 구도를 확인한 뒤 컷에 삽입하세요."
        : asset.kind === "background"
          ? "사진 기반 장면 레퍼런스예요. 웹툰 작화로 변환한 배경은 아니에요."
          : asset.kind === "prop-image"
            ? "표시한 3D 원본에서 렌더한 투명 2D 소품이에요."
            : asset.kind === "surface-texture"
              ? "고해상도 표면 재질 원본이에요. 바닥·벽·소품의 재질 제작에 사용할 수 있어요."
              : "불꽃·연기·마법·스파크 등의 연출 레이어에 사용할 수 있는 투명 효과 원본이에요."}</p>
      <a href={studioCc0AssetUrl(asset.path)} download={downloadFilename}
        className="inline-flex min-h-11 items-center rounded-md border border-line px-3 font-semibold underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent">
        {model ? "이 GLB 파일 다운로드" : "이 이미지 파일 다운로드"}
      </a>
    </figcaption>
  </figure>;
}
