import { FileCheck2 } from "lucide-react";
import { useMemo } from "react";

import type { ProductionProjectAggregate } from "@toonstudio/contracts/production";

import type { EpisodeCutInput, PreflightRightsBomAsset } from "../publishing/platform-preflight/platform-preflight-reflow-engine";
import { ProductionFold } from "./ProductionFold";

import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { lazyRetry } from "@/shared/lib/lazy-retry";

function mapCutPlansToPreflightCuts(aggregate: ProductionProjectAggregate): readonly EpisodeCutInput[] | undefined {
  if (aggregate.cutPlans.length === 0) return undefined;
  return [...aggregate.cutPlans]
    .sort((left, right) => left.order - right.order)
    .map((plan) => {
      const layerCount = Math.max(1, plan.layerRequirements.length);
      return {
        cutId: plan.cutId || plan.id,
        order: plan.order,
        widthPx: 690,
        heightPx: 920 + Math.max(0, plan.complexity - 1) * 320,
        estimatedBytes: (380 + layerCount * 96) * 1024,
        format: "jpg",
        colorProfile: "sRGB",
        dpi: 72,
        balloons: plan.dialogueRefs.map((ref, idx) => ({
          id: `${plan.cutId}-balloon-${idx + 1}`,
          text: `${ref} 대사`,
          x: 72,
          y: 140 + idx * 140,
          width: 300,
          height: 108,
        })),
        emotionIntensity: Math.min(95, 36 + plan.complexity * 12),
        actionIntensity: Math.min(95, 32 + plan.complexity * 13),
        isKeyBeat: plan.complexity >= 4,
        caption: [plan.framing, plan.camera].filter(Boolean).join(" · ") || undefined,
      };
    });
}

function mapAggregateAssetsToRightsBom(aggregate: ProductionProjectAggregate): readonly PreflightRightsBomAsset[] | undefined {
  if (aggregate.assetRequirements.length === 0) return undefined;
  const usedByAssetId = new Map<string, string[]>();
  for (const cutPlan of aggregate.cutPlans) {
    for (const assetId of cutPlan.assetRequirementIds) {
      const list = usedByAssetId.get(assetId) ?? [];
      list.push(cutPlan.cutId || cutPlan.id);
      usedByAssetId.set(assetId, list);
    }
  }
  return aggregate.assetRequirements.map((asset) => {
    const reqText = asset.rightsRequirements.join(" ");
    const commercialAllowed = asset.sourcing !== "external" || /상업|commercial|cc0/iu.test(reqText);
    const verified = asset.status === "ready" || asset.rightsRequirements.length > 0;
    const category = asset.category === "3d" || asset.category === "location" ? "3d-bg"
      : asset.category === "brush" ? "brush"
      : asset.category === "font" ? "font" : "prop";
    return {
      assetId: asset.id,
      name: asset.title,
      category,
      licenseCode: commercialAllowed ? "COMMERCIAL-PERPETUAL" : "UNKNOWN",
      commercialAllowed,
      verified,
      usedInCutIds: usedByAssetId.get(asset.id) ?? [],
      sourceOrigin: asset.sourcing,
    };
  });
}

const StudioPublishingPreflightPanel = lazyRetry(
  () =>
    import("../publishing/platform-preflight/StudioPublishingPreflightPanel").then((module) => ({
      default: module.StudioPublishingPreflightPanel,
    })),
  "StudioPublishingPreflightPanel",
);

/** 여섯 플랫폼 납품 전 점검. 컷 계획이 있으면 그 컷으로, 없으면 예시 60컷으로 본다. */
export function ProductionPreflightFold({ aggregate }: { readonly aggregate: ProductionProjectAggregate }) {
  const bt = useBilingual("ProductionPreflightFold");
  const initialCuts = useMemo(() => mapCutPlansToPreflightCuts(aggregate), [aggregate]);
  const initialRightsBomAssets = useMemo(() => mapAggregateAssetsToRightsBom(aggregate), [aggregate]);
  return (
    <ProductionFold
      icon={FileCheck2}
      label={bt("플랫폼 납품 점검", "Platform delivery check")}
      testId="studio-publishing-preflight-disclosure"
      note={(
        <span className="text-xs font-normal text-fg-3">
          {initialCuts ? formatI18nTemplate(bt("{v0}컷", "{v0} cuts"), { v0: initialCuts.length }) : bt("예시 60컷", "60 sample cuts")}
        </span>
      )}
    >
      <StudioPublishingPreflightPanel
        projectId={aggregate.projectId}
        seriesTitle={aggregate.title}
        episodeNumber={Math.max(1, aggregate.episodes.length)}
        initialCuts={initialCuts}
        initialRightsBomAssets={initialRightsBomAssets}
      />
    </ProductionFold>
  );
}
