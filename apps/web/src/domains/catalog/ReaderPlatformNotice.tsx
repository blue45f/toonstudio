import { ArrowUpRight } from "lucide-react";
import type { ReactNode } from "react";

import { TitlePoster } from "@/shared/components/title-poster";
import type { Title } from "@/shared/lib/types";
import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import Link from "@/shared/navigation/router-link";

import "./reader-reference-layout.css";

/** 표지 한 장과 실제 감상 경로 하나. 안내 글은 더보기의 ReaderPlatformNote에 둔다. */
export function ReaderPlatformNotice({
  title,
  children,
  platformLink,
  detailPath,
}: {
  readonly title: Title;
  readonly children: ReactNode;
  readonly platformLink: { name: string; href: string } | null;
  readonly detailPath: string;
}) {
  const bt = useBilingual("TitleReaderPage");
  return (
    <section className="reader-platform-notice" aria-label={bt("회차 내용", "Episode content")}>
      <div className="reader-platform-cover">
        <TitlePoster title={title} size="hero" titleAs="div" hideOverlayText priority />
      </div>
      {children}
      {platformLink ? (
        <a className="reader-platform-primary" href={platformLink.href} target="_blank" rel="noopener noreferrer"
          aria-label={formatI18nTemplate(bt("{v0}에서 읽기 (새 탭)", "Read on {v0} (new tab)"), { v0: platformLink.name })}>
          {formatI18nTemplate(bt("{v0}에서 읽기", "Read on {v0}"), { v0: platformLink.name })}
          <ArrowUpRight size={18} aria-hidden="true" />
        </a>
      ) : (
        <Link className="reader-platform-primary" href={detailPath}>{bt("감상 경로 찾기", "Find where to read")}</Link>
      )}
    </section>
  );
}

/** 이 화면에 원고가 없는 까닭과 진도를 적지 않는다는 안내. */
export function ReaderPlatformNote({ linked }: { readonly linked: boolean }) {
  const bt = useBilingual("TitleReaderPage");
  return (
    <p className="reader-platform-note">
      {bt("이 사이트에는 회차 컷이 제공되지 않아요.", "Episode panels are not provided on this site.")}{" "}
      {linked ? null : <>{bt("작품 상세에서 공식 감상 경로를 확인해 주세요.", "Check the title details for its official reading links.")}{" "}</>}
      {bt("컷이 제공되지 않아 읽기 진도를 기록하지 않아요.", "Reading progress is not recorded because panels are not provided.")}{" "}
      {bt("빈 곳을 탭하면 메뉴를 켜고 끌 수 있어요", "Tap an empty area to show or hide the menus")}
    </p>
  );
}
