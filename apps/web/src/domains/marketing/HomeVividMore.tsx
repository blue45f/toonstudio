import { ArrowRight, ChevronRight } from "lucide-react";
import { Suspense, useState } from "react";

import Link from "@/shared/navigation/router-link";
import { useBilingualLocalizer } from "@/shared/lib/i18n-bilingual-copy";
import { lazyRetry } from "@/shared/lib/lazy-retry";

import { HomeCoreStudios } from "./HomeCoreStudios";
import { ReferenceEditorPreview } from "./ReferenceEditorPreview";
import { ServiceFlowNext } from "./public/intro-primitives";
import { HOME_EXAMPLES, HOME_LEARN_MORE, homeArt } from "./reference-home-content";

const LazyDiscoverHomePreview = lazyRetry(
  () => import("@/domains/catalog/public/DiscoverHomePreview").then((m) => ({ default: m.DiscoverHomePreview })),
  "DiscoverHomePreview",
);

/** 상세 소개는 처음 펼칠 때 읽고, 닫아도 예시 편집 내용은 유지한다. */
export function HomeVividMore() {
  const bi = useBilingualLocalizer("domains.marketing.ReferenceCreatorDashboard");
  const [discoverPreviewOpen, setDiscoverPreviewOpen] = useState(false);
  return <>
        <section className="rd-examples" aria-labelledby="rd-examples-title">
          <div className="rd-examples-heading"><h2 id="rd-examples-title">{bi("예시 작품", "Example works")}</h2><Link href="/studio" className="min-h-11">{bi("내 프로젝트", "My projects")}<ChevronRight size={14} aria-hidden="true" /></Link></div>
          <div className="vivid-example-shelf">
            {HOME_EXAMPLES.slice(0, 3).map((example) => <figure className="vivid-example" key={example.image}>
              <img src={homeArt(example.image, 320)} alt="" width={320} height={240} decoding="async" loading="lazy" />
              <figcaption><strong>{bi(example.ko, example.en)}</strong></figcaption>
            </figure>)}
          </div>
        </section>
        <HomeCoreStudios />
        <div data-ink="settle">
          <ReferenceEditorPreview />
        </div>
        <details
          data-testid="home-vivid-discover-preview-disclosure"
          className="mt-6 rounded-2xl border border-line bg-panel p-4"
          onToggle={(event) => {
            if (event.currentTarget.open) setDiscoverPreviewOpen(true);
          }}
        >
          <summary
            onClick={() => setDiscoverPreviewOpen(true)}
            className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-lg px-2 text-sm font-semibold text-fg transition-colors duration-150 hover:bg-raised motion-reduce:transition-none [word-break:keep-all] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <span>{bi("웹툰·웹소설 탐색 미리보기 · 요일 연재표", "Story discovery preview · Weekday schedule")}</span>
            <span className="font-mono text-xs text-fg-3">{bi("탐색 허브 연결", "Discover hub")}</span>
          </summary>
          {discoverPreviewOpen ? (
            <div className="mt-4 border-t border-line pt-4">
              <Suspense fallback={<p role="status" className="text-xs text-fg-2">{bi("탐색 미리보기를 여는 중…", "Opening discovery preview…")}</p>}>
                <LazyDiscoverHomePreview />
              </Suspense>
            </div>
          ) : null}
        </details>
        <div className="rd-flow-next">
          <ServiceFlowNext current="home" title={bi("처음이라면 서비스 소개부터", "New here? Start with the introduction")} />
        </div>
        <nav className="rd-chapters" aria-label={bi("서비스 더 알아보기", "Learn more about ToonStudio")}>
          <span className="rd-chapters-label">{bi("더 알아보기", "Learn more")}</span>
          {HOME_LEARN_MORE.map((link) => (
            <Link key={link.href} href={link.href} className="ink-arrow min-h-11">
              {bi(link.ko, link.en)}
              <ArrowRight size={14} strokeWidth={1.6} aria-hidden="true" />
            </Link>
          ))}
        </nav>
  </>;
}
