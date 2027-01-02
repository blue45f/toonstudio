import { useEffect, useId, useMemo, useState, type ReactNode } from "react";
import { SafeInlineSvg } from "../components/SafeInlineSvg";
import { creatorSub2StatusText } from "../status-i18n/studio-sub-extended-status-i18n";

import type { SvgExportEl } from "../export/studio-svg-export-types";
import type { StudioSceneTemplateSummary } from "./studio-scene-template-summary";

import { resolveAssetUrl } from "@/shared/catalog/catalog-static";

/** 실제 내보내기 렌더러로 배경·말풍선·대사를 함께 표시한다. */
export function StudioIllustrationScenePreview({ summary, label, fallback }: {
  readonly summary: StudioSceneTemplateSummary;
  readonly label: string;
  readonly fallback: ReactNode;
}) {
  const [rendered, setRendered] = useState<{ summary: StudioSceneTemplateSummary; svg: string | null } | null>(null);
  const prefix = useId().replace(/[^a-zA-Z0-9-]/gu, "");
  useEffect(() => {
    let active = true;
    void import("../export/studio-svg-export").then(({ exportPageToSvg }) => {
      const elements: SvgExportEl[] = summary.seeds.map((seed, index) => ({
        ...seed,
        id: `preview-${index}`,
        ...(seed.type === "frame" && seed.bg ? { bg: resolveAssetUrl(seed.bg) } : {}),
      }));
      // 목록 미리보기는 젖은 종이 획을 굽지 않는다(굽기는 획 하나에 수백 ms 가 걸린다).
      const result = exportPageToSvg({ width: summary.width, height: summary.height, elements, theme: "classic", wetPaperBake: "base-wash" });
      if (active) setRendered({ summary, svg: result.svg });
    }).catch(() => {
      if (active) setRendered({ summary, svg: null });
    });
    return () => { active = false; };
  }, [summary]);
  // 같은 목록의 여러 SVG가 서로의 클립·그라데이션 ID를 참조하지 않게 격리한다.
  const svg = rendered?.summary === summary ? rendered.svg : null;
  const markup = useMemo(() => svg
    ?.replace(/id="([^"]+)"/gu, `id="${prefix}-$1"`)
    .replace(/url\(#([^)]+)\)/gu, `url(#${prefix}-$1)`)
    .replace(/href="#([^"]+)"/gu, `href="#${prefix}-$1"`), [svg, prefix]);
  if (!markup) return <div className="size-full" aria-busy={rendered?.summary !== summary}>
    {fallback}
    <span className="sr-only">{rendered?.summary === summary ? creatorSub2StatusText("studio.creatorSub2.status.catalog.illustrationPreview.loadFailed", "작화 미리보기를 불러오지 못해 구성도를 표시해요.") : creatorSub2StatusText("studio.creatorSub2.status.catalog.illustrationPreview.loading", "배경과 대사 미리보기를 불러오는 중이에요.")}</span>
  </div>;
  // 문자열은 XML 파서 정화를 거친 자체 SVG 내보내기 결과다.
  return <SafeInlineSvg role="img" aria-label={`${label} · 배경과 편집 가능한 대사 미리보기`}
    data-studio-illustration-scene-preview="true"
    className="size-full [&>svg]:size-full [&>svg]:object-contain"
    markup={markup} />;
}
