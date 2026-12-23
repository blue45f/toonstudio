import { useState } from "react";
import { CREATOR_MARKETPLACE_PROCEDURAL_RECIPE_PREFIX } from "@toonstudio/contracts/creator-marketplace-procedural-recipes";

import { marketKindMeta } from "../models/market-kind";
import { marketKindArtForRecord } from "../models/market-kind-tiles";
import {
  brushPreviewData,
  filterPreviewData,
  marketFilterCss,
  marketProceduralPreviewSource,
  marketSceneReferenceImage,
  palettePreviewColors,
  recipePreviewData,
  templatePreviewData,
} from "../models/market-preview";

import { MarketKindArt } from "./MarketKindArt";
import { MarketVerifiedAssetPreview } from "./MarketVerifiedAssetPreview";

import type { CreatorMarketplaceResourceRecord } from "@/shared/lib/creator-marketplace-resource-contract";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

const RASTER_EXTENSION_PATTERN = /\.(png|jpe?g|webp)$/iu;

function stripRasterExtension(src: string): string | null {
  const queryStart = src.search(/[?#]/u);
  if (queryStart !== -1) return null;
  if (!RASTER_EXTENSION_PATTERN.test(src)) return null;
  return src.replace(RASTER_EXTENSION_PATTERN, "");
}

function MarketCoverThumbnail({ src, className }: {
  readonly src: string;
  readonly className: string;
}) {
  const base = stripRasterExtension(src);
  const [useOriginal, setUseOriginal] = useState(base === null);
  const [failed, setFailed] = useState(false);

  if (failed) {
    return <span aria-hidden="true" data-market-cover-fallback="true" className="absolute inset-0 bg-panel" />;
  }

  return (
    <picture className="contents">
      {!useOriginal && base ? <source
        type="image/webp"
        srcSet={`${base}-320.webp 320w, ${base}-720.webp 720w`}
        sizes="auto, (max-width: 639px) calc(100vw - 44px), 420px"
      /> : null}
      <img
        src={src}
        alt=""
        loading="lazy"
        decoding="async"
        className={className}
        onError={() => {
          if (!useOriginal) setUseOriginal(true);
          else setFailed(true);
        }}
      />
    </picture>
  );
}

function ProceduralAssetCardArtwork({ recipeId }: { readonly recipeId: string }) {
  const common = "fill-none stroke-current";
  if (/sword|blade/u.test(recipeId)) {
    return <svg aria-hidden="true" className="absolute inset-0 size-full p-8 text-fg/55" viewBox="0 0 240 120">
      <path d="M51 88 160 20l19-3-8 19L62 96Z" className={common} strokeWidth="5" strokeLinejoin="round" />
      <path d="m63 77 25 25M45 99l17-3 7 12-14 8Z" className={common} strokeWidth="5" strokeLinecap="round" />
      <path d="m78 87 18 17" className={common} strokeWidth="11" strokeLinecap="round" opacity=".45" />
    </svg>;
  }
  if (/phone|tablet|device/u.test(recipeId)) {
    return <svg aria-hidden="true" className="absolute inset-0 size-full p-7 text-fg/55" viewBox="0 0 240 120">
      <rect x="55" y="20" width="54" height="88" rx="10" className={common} strokeWidth="5"/><rect x="122" y="27" width="68" height="76" rx="8" className={common} strokeWidth="5"/>
      <path d="M66 32h32M133 38h46" className={common} strokeWidth="3" strokeLinecap="round" opacity=".55"/>
      <circle cx="82" cy="96" r="3" fill="currentColor"/><circle cx="156" cy="91" r="3" fill="currentColor"/>
    </svg>;
  }
  if (/tea|table/u.test(recipeId)) {
    return <svg aria-hidden="true" className="absolute inset-0 size-full p-6 text-fg/55" viewBox="0 0 240 120">
      <ellipse cx="120" cy="54" rx="59" ry="24" className={common} strokeWidth="5"/><path d="M86 64 74 108M154 64l12 44M120 78v29" className={common} strokeWidth="5" strokeLinecap="round"/>
      <path d="M45 52v45M45 61h28v36M195 52v45M167 61h28v36" className={common} strokeWidth="4" strokeLinecap="round" strokeLinejoin="round"/>
    </svg>;
  }
  return <svg aria-hidden="true" className="absolute inset-0 size-full p-6 text-fg/55" viewBox="0 0 240 120">
    <path d="M47 61 105 35l63 24-60 29Z" className={common} strokeWidth="5" strokeLinejoin="round"/><path d="M47 61v32l61 24V88M168 59v32l-60 26" className={common} strokeWidth="5" strokeLinejoin="round"/>
    <path d="M128 28v48M115 35l13-12 13 12" className={common} strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" opacity=".65"/>
  </svg>;
}

function TemplateCardArtwork({ templateId }: { readonly templateId: string }) {
  const fourCut = /4cut|4-cut|yonkoma/u.test(templateId);
  const scroll = /scroll|vertical|webtoon/u.test(templateId);
  return <div aria-hidden="true" className="absolute inset-4 rounded-xl border border-line/70 bg-canvas/70 p-2 shadow-inner">
    {fourCut ? <div className="grid h-full grid-rows-4 gap-1.5">{[0,1,2,3].map(i => <span key={i} className="rounded-md border border-line-strong/60 bg-card/80" />)}</div>
      : scroll ? <div className="grid h-full grid-rows-[1.3fr_.8fr_.8fr_1.4fr] gap-1.5"><span className="rounded-md border border-line-strong/60 bg-card/80"/><span className="rounded-md border border-line-strong/60 bg-card/80"/><span className="rounded-md border border-line-strong/60 bg-card/80"/><span className="rounded-md border border-line-strong/60 bg-card/80"/></div>
        : <div className="grid h-full grid-cols-2 grid-rows-2 gap-1.5"><span className="col-span-2 rounded-md border border-line-strong/60 bg-card/80"/><span className="rounded-md border border-line-strong/60 bg-card/80"/><span className="rounded-md border border-line-strong/60 bg-card/80"/></div>}
  </div>;
}

/**
 * 마켓 리소스 커버 아트 — 종류별 프리뷰 데이터(팔레트·브러시·템플릿·필터·3D 레시피)로
 * 만드는 표지 비주얼 레이어. 탐색 카드(MarketResourceCard) 전용이던 커버를
 * 비교·관리 목록처럼 카드가 아닌 표면과 공유하기 위해 분리했다.
 *
 * 부모가 `relative` 컨테이너여야 하며, 레이어는 전부 absolute로 컨테이너를 채운다.
 * 장식 전용이다 — 리소스 식별 정보는 각 표면의 텍스트가 담당한다.
 */
export function MarketResourceCover({ record }: { readonly record: CreatorMarketplaceResourceRecord }) {
  const t = useBilingual("MarketResourceCover");
  const [filterBgFailed, setFilterBgFailed] = useState(false);
  const [failedPreview, setFailedPreview] = useState<string | null>(null);
  const kind = marketKindMeta(record.kind);
  const paletteColors = palettePreviewColors(record);
  const brushPreviews = brushPreviewData(record);
  const filterPreview = filterPreviewData(record)?.[0];
  const templatePreview = templatePreviewData(record)?.[0];
  const recipe = recipePreviewData(record)?.[0];
  const kindHueGradient = `radial-gradient(110% 90% at 18% 12%, oklch(0.72 0.14 ${kind.hue} / 0.24), transparent 64%), linear-gradient(145deg, color-mix(in oklch, oklch(0.66 0.14 ${kind.hue}) 16%, var(--color-card)) 0%, var(--color-panel) 58%, var(--color-canvas) 100%)`;

  return (
    <>
      {!paletteColors ? (
        <span
          aria-hidden="true"
          data-market-cover-base={record.kind}
          className="absolute inset-0 bg-[linear-gradient(140deg,var(--color-card)_0%,var(--color-panel)_55%,var(--color-canvas)_100%)]"
          style={{ background: kindHueGradient }}
        />
      ) : null}

      <span
        aria-hidden="true"
        data-market-kind-band={record.kind}
        className="pointer-events-none absolute inset-x-0 top-0 z-[2] h-[2px]"
        style={{ background: `oklch(0.68 0.15 ${kind.hue})` }}
      />

      {paletteColors ? (
        <span className="absolute inset-0 flex" aria-hidden="true">
          {paletteColors.slice(0, 10).map((color, index) => (
            <span
              key={`${color}-${index}`}
              className="h-full flex-1 transition-[flex-grow] duration-200 ease-out-expo group-hover:grow-[1.35]"
              style={{ backgroundColor: color }}
            />
          ))}
        </span>
      ) : null}

      {record.kind === "brush" && !paletteColors ? (
        <span
          aria-hidden="true"
          className="absolute inset-0"
          style={{
            background: (brushPreviews?.[0]?.color && /^#[0-5][0-9a-f][0-5][0-9a-f][0-5][0-9a-f]$/iu.test(brushPreviews[0].color))
              ? "linear-gradient(155deg, #f7f3eb 0%, #eae3d5 100%)"
              : undefined,
          }}
        >
          <svg
            aria-hidden="true"
            className="absolute inset-0 size-full opacity-90 transition-opacity duration-200 group-hover:opacity-100 motion-reduce:transition-none"
            viewBox="0 0 240 120"
            preserveAspectRatio="none"
          >
            {(brushPreviews ?? []).slice(0, 3).map((brush, index) => (
              <path
                key={`${brush.name}-${index}`}
                d={`M 12 ${34 + index * 27} C 58 ${8 + index * 18}, 103 ${72 + index * 8}, 148 ${35 + index * 16} S 207 ${28 + index * 22}, 230 ${42 + index * 23}`}
                fill="none"
                stroke={brush.color ?? `oklch(0.82 0.12 ${kind.hue + index * 24})`}
                strokeOpacity={brush.opacity ?? 0.9}
                strokeWidth={Math.max(3, Math.min(16, (brush.size ?? 8) * (0.7 + index * 0.14)))}
                strokeLinecap="round"
              />
            ))}
          </svg>
        </span>
      ) : null}

      {record.kind === "template" && !paletteColors && templatePreview ? (
        <div
          aria-hidden="true"
          data-market-procedural-cover="template"
          className="absolute inset-0"
          style={{ background: kindHueGradient }}
        >
          <TemplateCardArtwork templateId={templatePreview.templateId} />
        </div>
      ) : null}

      {record.kind === "filter" && filterPreview && !filterBgFailed ? (
        <div aria-hidden="true" className="absolute inset-0 overflow-hidden">
          <img
            src="/assets/studio/backgrounds/webtoon_creator_room.png"
            alt=""
            loading="lazy"
            decoding="async"
            onError={() => setFilterBgFailed(true)}
            className="size-full object-cover opacity-80"
          />
          <div className="absolute inset-y-0 left-0 w-1/2 overflow-hidden border-r-2 border-accent/70">
            <img
              src="/assets/studio/backgrounds/webtoon_creator_room.png"
              alt=""
              loading="lazy"
              decoding="async"
              onError={() => setFilterBgFailed(true)}
              className="h-full max-w-none object-cover opacity-95"
              style={{ width: "200%", filter: marketFilterCss({ ...filterPreview.values, blur: 0 }) }}
            />
          </div>
        </div>
      ) : null}

      {record.kind === "3d-preset" && recipe ? (() => {
        if (recipe.recipeId.startsWith(CREATOR_MARKETPLACE_PROCEDURAL_RECIPE_PREFIX)) {
          const src = marketProceduralPreviewSource(recipe);
          if (src && failedPreview !== src) {
            return <div className="absolute inset-0 overflow-hidden bg-panel">
              <img src={src} alt="" loading="lazy" decoding="async" width={640} height={480}
                className="size-full object-contain" onError={() => setFailedPreview(src)} />
              <span className="absolute bottom-2 right-2 rounded border border-line bg-canvas px-2 py-1 text-xs font-semibold text-fg">
                {t("구성 미리보기", "Composition preview")}
              </span>
            </div>;
          }
          return <span className="absolute inset-0 flex items-center justify-center p-4 text-center text-sm font-medium text-fg-2 [word-break:keep-all]">
            {t("3D 장면 · Studio에서 확인", "3D scene · View in Studio")}
          </span>;
        }
        const referenceImage = marketSceneReferenceImage(recipe.recipeId);
        return referenceImage ? (
          <div aria-hidden="true" className="absolute inset-0 overflow-hidden">
            <MarketCoverThumbnail key={referenceImage} src={referenceImage} className="size-full object-cover opacity-90 transition-transform duration-300 group-hover:scale-[1.035]" />
            <span className="absolute bottom-2 right-2 rounded border border-line/70 bg-canvas/90 px-2 py-1 text-xs font-semibold text-fg-2 shadow-sm">{t("씬 참고", "Scene ref")}</span>
          </div>
        ) : null;
      })() : null}

      {record.kind === "3d-asset" && !paletteColors && recipe ? (
        <div
          data-market-procedural-cover="3d-asset"
          className="absolute inset-0"
          style={{
            background: `radial-gradient(circle at 50% 42%, oklch(0.72 0.14 ${kind.hue} / 0.24), transparent 64%), linear-gradient(148deg, color-mix(in oklch, oklch(0.66 0.14 ${kind.hue}) 16%, var(--color-raised)), var(--color-panel))`,
          }}
        >
          <ProceduralAssetCardArtwork recipeId={recipe.recipeId} />
          <span className="absolute bottom-2 right-2 rounded border border-line/70 bg-canvas/90 px-2 py-1 text-xs font-semibold text-fg-3 shadow-sm">{t("레시피", "Recipe")}</span>
        </div>
      ) : null}

      {record.kind === "asset" && recipe && !paletteColors ? (
        <div
          aria-hidden="true"
          data-market-procedural-cover="asset"
          className="absolute inset-0"
          style={{
            background: `radial-gradient(circle at 40% 38%, oklch(0.72 0.14 ${kind.hue} / 0.24), transparent 62%), linear-gradient(148deg, color-mix(in oklch, oklch(0.66 0.14 ${kind.hue}) 16%, var(--color-card)), var(--color-panel))`,
          }}
        >
          <MarketKindArt kind={marketKindArtForRecord(record.kind, record.tags)} />
        </div>
      ) : null}

      {(!paletteColors && !brushPreviews?.length && (!filterPreview || filterBgFailed) && !templatePreview && !recipe) ? (
        <span aria-hidden="true" data-market-kind-cover={record.kind} className="absolute inset-0">
          <MarketKindArt kind={marketKindArtForRecord(record.kind, record.tags)} />
        </span>
      ) : null}

      {recipe ? <MarketVerifiedAssetPreview reference={recipe.recipeId} compact /> : null}
    </>
  );
}
