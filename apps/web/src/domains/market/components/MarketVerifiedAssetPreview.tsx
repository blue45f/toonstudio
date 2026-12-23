import { useEffect, useState } from "react";
import {
  findGeneratedStudio2dAsset,
  findStudioMarketplaceCc0Asset,
  findStudioOriginalFreeAsset,
  studioCc0AssetUrl,
  type StudioCc0Asset,
} from "@/domains/creator/public/marketplace-asset-access";
import { findMarketModelFile } from "../models/market-turntable-source";
import { useT } from "@/shared/lib/i18n";

interface Preview {
  reference: string; src: string; download: string; name: string;
  width: number; height: number; note: string; fileName: string;
}

function describeVerifiedAsset(asset: StudioCc0Asset): string {
  if (asset.kind === "model") {
    return "해당 GLB에서 렌더한 미리보기 · CC0 · 회전과 확대는 Studio에서 확인하세요.";
  }
  if (asset.kind === "background") {
    return `${asset.width}×${asset.height}px · 사진 기반 레퍼런스 배경 · CC0`;
  }
  if (asset.kind === "prop-image") {
    return `${asset.width}×${asset.height}px · 실제 3D 원본에서 렌더한 투명 2D 소품 · CC0`;
  }
  if (asset.kind === "surface-texture") {
    return `${asset.width}×${asset.height}px · 검수된 PBR 표면 재질 · CC0`;
  }
  return `${asset.width}×${asset.height}px · 투명 효과 마스크 · CC0`;
}
export function MarketVerifiedAssetPreview({ reference, compact = false }: {
  readonly reference: string; readonly compact?: boolean;
}) {
  const t = useT();
  const [preview, setPreview] = useState<Preview | null>(null);
  const [failedReference, setFailedReference] = useState<string | null>(null);
  useEffect(() => {
    let current = true;
    const cc0 = findStudioMarketplaceCc0Asset(reference);
    if (cc0) {
      setPreview({ reference, src: studioCc0AssetUrl(compact ? cc0.previewPath ?? cc0.path : cc0.kind === "model" ? cc0.previewPath! : cc0.path),
        download: studioCc0AssetUrl(cc0.path), name: cc0.name, width: cc0.width ?? 768, height: cc0.height ?? 768,
        fileName: cc0.path.split("/").at(-1) ?? `${cc0.id}.${cc0.kind === "model" ? "glb" : "webp"}`,
        note: describeVerifiedAsset(cc0),
      });
      return () => { current = false; };
    }
    const model = findMarketModelFile(reference);
    if (model) {
      const fileName = model.url.split("/").at(-1) ?? "model.glb";
      setPreview({ reference, src: model.poster, download: model.url, name: fileName.replace(/\.glb$/u, ""), width: 768, height: 768, fileName,
        note: "이 GLB를 그린 그림 · CC0" });
      return () => { current = false; };
    }
    const normalizedReference = reference.replace(/^studio-asset:/u, "");
    const generated = findGeneratedStudio2dAsset(normalizedReference);
    if (generated) {
      setPreview({
        reference,
        src: generated.src,
        download: generated.src,
        name: generated.title,
        width: generated.width,
        height: generated.height,
        fileName: `${generated.id}.png`,
        note: `${generated.width}×${generated.height}px · 전체 프레임 시각 검수 완료 · ToonStudio 1차 AI 생성 배경`,
      });
      return () => { current = false; };
    }
    const asset = findStudioOriginalFreeAsset(normalizedReference);
    if (current && asset) {
      setPreview({
        reference,
        src: `data:image/svg+xml,${encodeURIComponent(asset.svg)}`,
        download: `data:image/svg+xml,${encodeURIComponent(asset.svg)}`,
        name: asset.name,
        width: asset.width,
        height: asset.height,
        fileName: `${asset.id}.svg`,
        note: "실제 원본 SVG 미리보기 · 확대 가능한 벡터 · CC0",
      });
    } else if (current) {
      setFailedReference(reference);
    }
    return () => { current = false; };
  }, [reference, compact]);
  if (!preview || preview.reference !== reference) return null;
  if (failedReference === reference) return compact ? null : <p role="status" className="p-4 text-sm text-fg-2">{t("market.verifiedPreview.loadFailed", "원본 미리보기를 불러오지 못했어요. 잠시 후 다시 시도해 주세요.")}</p>;
  // Dark GLB turntable frames disappear on dark cards; stage them on a warm paper field.
  const stageClass = compact
    ? "absolute inset-0 h-full w-full object-contain bg-[linear-gradient(180deg,#efe8dc_0%,#d9d0c2_100%)]"
    : "max-h-[32rem] w-full object-contain bg-[linear-gradient(180deg,#efe8dc_0%,#d9d0c2_100%)]";
  const image = <img src={preview.src} alt={compact ? "" : `${preview.name} 실제 소재 미리보기`}
    loading="lazy" decoding="async" width={preview.width} height={preview.height}
    onError={() => setFailedReference(reference)}
    className={stageClass} />;
  if (compact) return image;
  return <figure className="overflow-hidden rounded-xl border border-line bg-card" data-market-verified-preview={reference}>
    {image}<figcaption className="flex flex-wrap items-center justify-between gap-3 p-4 text-xs text-fg-2">
      <span>{preview.note}</span><a href={preview.download} download={preview.fileName}
        className="inline-flex min-h-11 items-center rounded-lg border border-line px-3 font-semibold text-accent">검증된 소재 파일 받기</a>
    </figcaption>
  </figure>;
}
