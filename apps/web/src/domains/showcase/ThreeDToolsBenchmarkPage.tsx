/**
 * 3D 전용 서비스 간 상호 비교 벤치마크 페이지 (`/about/technology/3d-benchmarks`).
 *
 * - 도메인 경계(`domains/marketing/public/`)를 통해 `ThreeDCompetitorBenchmarkDeck`을 조합한다.
 * - 자체 문서 제목·메타 설명(`app-route-title-ownership.ts`에서 자식 소유 지정)과
 *   한·영 로케일 전환을 지원한다.
 */

import type { ReactElement } from "react";

import {
  ThreeDCompetitorBenchmarkDeck,
  type ThreeDBenchmarkLocale,
} from "@/domains/marketing/public/three-d-competitor-benchmark";
import { PageShell } from "@/shared/components/layout/PageShell";
import { useI18n } from "@/shared/lib/i18n";
import { useDocumentTitle, useMetaDescription } from "@/shared/seo/use-document-title";

export interface ThreeDToolsBenchmarkPageProps {
  readonly localeOverride?: ThreeDBenchmarkLocale;
}

const META = {
  ko: {
    docTitle: "웹툰·창작 3D 보조 서비스 19종 상호 비교 벤치마크 — ToonStudio",
    metaDescription:
      "Tooning Plus, Clip Studio Paint 3D (4.x), 3D Shaper, VRoid Studio, ABLER, Snaptoon, Toonit, Magic Poser, EasyPoser, Poseit, DesignDoll, Blender 5.x, Tripo, Meshy 등 19개 3D 서비스를 10대 축으로 상호 비교합니다.",
  },
  en: {
    docTitle: "19 Webtoon & Creative 3D Assist Services Peer-to-Peer Benchmark — ToonStudio",
    metaDescription:
      "Compare 19 real 3D tools side by side — Tooning Plus, CSP 3D (4.x), 3D Shaper, VRoid Studio, ABLER, Snaptoon, Toonit, Magic Poser, EasyPoser, Poseit, DesignDoll, Blender 5.x, Tripo and Meshy across 10 axes.",
  },
} as const;

export function ThreeDToolsBenchmarkPage(
  props: ThreeDToolsBenchmarkPageProps = {},
): ReactElement {
  const storeLang = useI18n((state) => state.lang);
  const locale: ThreeDBenchmarkLocale = props.localeOverride ?? (storeLang === "en" ? "en" : "ko");
  const meta = META[locale];

  useDocumentTitle(meta.docTitle);
  useMetaDescription(meta.metaDescription);

  return (
    <PageShell surfaceKind="explanation">
      <div
        data-testid="three-d-tools-benchmark-page"
        lang={props.localeOverride}
      >
        <ThreeDCompetitorBenchmarkDeck
          locale={locale}
          currentPath="/about/technology/3d-benchmarks"
        />
      </div>
    </PageShell>
  );
}
