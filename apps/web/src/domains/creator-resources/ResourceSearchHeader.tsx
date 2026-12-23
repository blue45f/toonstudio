import { Link, useLocation } from "react-router-dom";
import type { ReactNode } from "react";

import type { SourceStageCopy } from "./OpenDataSourceStage";
import type { MoreItem } from "@/shared/components/scene/MoreMenu";

import { RESOURCE_BUTTON } from "./navigation";
import { ProviderStatus } from "./ProviderStatus";
import { researchNextSteps } from "./research-next-steps";
import { providerScene } from "./research-scenes";
import { researchSourceArtSrc, researchSourceIdentity } from "./research-source-identity";
import { ResearchNavigation } from "./ResearchNavigation";
import { OPEN_DATA_KEYLESS_PROVIDERS, RESOURCE_SEARCH_CONFIG, type ResourceSearchProvider } from "./resource-search-config";

import { PageExtra } from "@/shared/components/scene/PageExtras";
import { SceneHead } from "@/shared/components/scene/SceneHead";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

/** 제공처 장면과 제목 아래에 검색 칸을 바로 둔다. 제공처의 긴 설명은 그림 귀퉁이 단추 안에 있다. */
export function ResourceSearchHeader({ provider, children, more, stage = false, stageCopy }: {
  readonly provider: ResourceSearchProvider;
  readonly children: ReactNode;
  readonly more: readonly MoreItem[];
  readonly stage?: boolean;
  readonly stageCopy?: SourceStageCopy;
}) {
  const bt = useBilingual("ResourceSearchHeader");
  const config = RESOURCE_SEARCH_CONFIG[provider];
  const identity = researchSourceIdentity(provider);
  const { pathname } = useLocation();
  // 제공처 표지는 검색 결과의 작품·소재 이미지와 구분해 소개 안에만 둔다.
  const art = identity.sceneArt ? researchSourceArtSrc(identity) : null;
  const keyless = stageCopy?.keyless ?? OPEN_DATA_KEYLESS_PROVIDERS.has(provider);
  return (
    <section className="resource-search-header"
      aria-label={stage ? stageCopy?.ariaLabel ?? "공개 데이터 제공처 소개" : bt("자료 찾기", "Find resources")}>
      <SceneHead
        scene={providerScene(provider)}
        size="strip"
        title={bt(config.title, config.titleEn)}
        corner={<ResearchNavigation key={pathname} pathname={pathname} />}
        moreLabel={bt("더보기", "More")}
        more={[...more, ...researchNextSteps(bt)]}
      />
      <PageExtra>
        <div data-resource-source-info="" className="grid gap-3 text-sm leading-relaxed text-fg-2 [word-break:keep-all]">
          <p className="m-0"><strong className="text-fg">{identity.name}</strong> — {identity.tagline}</p>
          <p className="m-0">{config.intro}</p>
          {stage ? <p className="m-0">{bt("기본 연결 방식", "Connection type")} · {keyless ? bt("가입·키 없이 즉시 검색", "Search without an account or key") : bt("무료 서버 키 연결형", "Free server-key connection")}</p> : null}
          <ProviderStatus provider={provider} />
          <div className="flex flex-wrap gap-2">
            {stage ? <Link to={stageCopy?.crumbTo ?? "/research/open-data"} className={RESOURCE_BUTTON}>{stageCopy?.crumbLabel ?? bt("공개 데이터 창작실", "Open data studio")}</Link> : null}
            <a href={config.url} target="_blank" rel="noopener noreferrer" className={RESOURCE_BUTTON}>{bt("공식 사이트 열기", "Open official site")} <span aria-hidden="true">↗</span></a>
          </div>
          {art ? <figure className="m-0">
            <img src={art} alt="" aria-hidden="true" loading="lazy" width={960} height={640} className="max-h-44 w-full rounded-xl object-cover" />
            <figcaption className="mt-1.5 text-xs">{bt("자료 출처", "Source")} · {identity.name}</figcaption>
          </figure> : null}
          <p role="note" aria-label={bt("자료 검색 역할 안내", "What to search here")} className="m-0">
            {bt("단행본·작법서·창작 자료는 이곳에서 찾으세요. 웹툰 작품은", "Find books, craft guides and reference material here. For webtoons, use")}{" "}
            <Link to="/search" className="font-semibold text-accent underline">{bt("통합 검색", "Search")}</Link>{" "}·{" "}
            <Link to="/explore" className="font-semibold text-accent underline">{bt("탐색", "Explore")}</Link>{bt("을 이용하세요.", ".")}
          </p>
        </div>
      </PageExtra>
      {children}
    </section>
  );
}
