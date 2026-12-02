import { PageMotionExplainerBanner } from "@/shared/components/PageMotionExplainerBanner";

export function MarketCatalogEyebrowBadge({ label }: { readonly label: string }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <p className="inline-flex items-center gap-1.5 text-xs font-medium text-fg-3">
        <span className="size-1.5 rounded-full bg-accent" aria-hidden="true" />
        {label}
      </p>
      <span aria-hidden="true" className="inline-flex items-center gap-1.5">
        <img
          src="/assets/studio/vibrant-sprites/emblem-market.webp"
          alt=""
          width={22}
          height={22}
          decoding="async"
          className="size-5.5 rounded object-contain"
        />
        <img
          src="/brand/luminous-atelier-20261114/scene-market-discover-aurora.webp"
          alt=""
          width={36}
          height={20}
          decoding="async"
          className="h-5 w-9 rounded border border-line/60 object-cover"
        />
      </span>
    </div>
  );
}

export interface MarketBrowseGuideSectionProps {
  readonly locale: "ko" | "en";
  readonly t: (ko: string, en: string) => string;
}

export function MarketBrowseGuideSection({ locale, t }: MarketBrowseGuideSectionProps) {
  return (
    <div className="mt-6">
      <PageMotionExplainerBanner
        id="market-browse-guide"
        locale={locale}
        domain="market"
        defaultCollapsed
        kicker={t("4초 소재 탐색 가이드", "4s Asset Market Guide")}
        heading={t(
          "상업용 사용권과 원고 호환성을 먼저 확인하고 장착하세요",
          "Verify commercial license terms and manuscript fit before equipping assets",
        )}
        summary={t(
          "문장형 조건 검색과 라이선스 필터로 후보를 고른 뒤, Fit Lab에서 내 원고 선 굵기와의 어울림을 미리 살핍니다.",
          "Filter verified assets by license and engine, then preview style harmony against your pages in Fit Lab.",
        )}
        steps={[
          {
            id: "market-license",
            label: t("권리·조건 필터", "License filter"),
            detail: t("상업적 이용·CC0·AI 미포함 여부를 먼저 골라요.", "Narrow down commercial, CC0, and No-AI assets cleanly."),
            previewTimeSec: 0,
          },
          {
            id: "market-fit",
            label: t("원고 위 시험", "Fit Lab check"),
            detail: t("내 원고 화풍·선 굵기와 맞는지 미리 맞춰 봐요.", "Check line weight and tone harmony before installing."),
            previewTimeSec: 1.4,
          },
          {
            id: "market-equip",
            label: t("보관함 장착", "Equip in Studio"),
            detail: t("확정한 브러시·3D 배경을 스튜디오에 바로 연결해요.", "Sync confirmed brushes and 3D sets to Studio."),
            previewTimeSec: 2.8,
          },
        ]}
        cta={{ label: t("원고 호환성 실험 열기", "Open Fit Lab"), href: "/market/fit" }}
        videoSrc="/brand/page-guides/market-browse.mp4"
        posterSrc="/brand/luminous-atelier-20261114/scene-market-discover-aurora.webp"
        posterAlt={t("라이선스 확인부터 스튜디오 장착까지 이어지는 소재 마켓 안내 화면", "Asset market preview from license checks to studio sync")}
      />
    </div>
  );
}
