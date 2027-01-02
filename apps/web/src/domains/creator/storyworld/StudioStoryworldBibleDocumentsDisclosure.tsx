/**
 * 스토리월드 개요 탭의 바이블 문서(피치 · 시즌 아크 · 연속성) 펼침 상자.
 *
 * 처음 펼칠 때만 문서 섹션을 지연 로드한다. 실험실 탭 파일(StudioStoryworldLabTabs)이 줄 수 래칫
 * 기준선을 넘지 않도록 개요 탭에서 떼어 냈고, 로딩 문구는 studio.storyworldStatus.* 키로 번역한다.
 */
import { Suspense, useState } from "react";

import { useT } from "@/shared/lib/i18n";
import { lazyRetry } from "@/shared/lib/lazy-retry";

import type { StoryworldProject } from "./studio-storyworld-causality";

import "./storyworld-status-i18n";

const LazyStoryworldBibleDocumentsSection = lazyRetry(
  () =>
    import("./StudioStoryworldBibleDocumentsSection").then((m) => ({
      default: m.StudioStoryworldBibleDocumentsSection,
    })),
  "StudioStoryworldBibleDocumentsSection",
);

export function StudioStoryworldBibleDocumentsDisclosure({ project }: { readonly project: StoryworldProject }) {
  const t = useT();
  const [opened, setOpened] = useState(false);
  return (
    <details
      data-testid="storyworld-bible-documents-disclosure"
      onToggle={(event) => {
        if (event.currentTarget.open) setOpened(true);
      }}
      className="rounded-xl border border-line bg-panel p-3"
    >
      <summary
        onClick={() => setOpened(true)}
        className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-lg px-2 text-sm font-semibold text-fg transition-colors duration-150 hover:bg-raised motion-reduce:transition-none [word-break:keep-all] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
      >
        <span>피치 · 시즌 아크 · 연속성 문서</span>
        <span className="font-mono text-xs text-fg-3">3종 바이블 스탬프</span>
      </summary>
      {opened ? (
        <div className="mt-3 border-t border-line pt-3">
          <Suspense fallback={<p role="status" className="text-xs text-fg-2">{t("studio.storyworldStatus.overview.loadingBibleDocs", "바이블 문서를 여는 중…")}</p>}>
            <LazyStoryworldBibleDocumentsSection project={project} />
          </Suspense>
        </div>
      ) : null}
    </details>
  );
}
