import { useState, type MouseEvent } from "react";
import { ArrowRight, Check, FileText } from "lucide-react";
import Link from "@/shared/navigation/router-link";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { TypographicCover } from "@/shared/components/typographic-cover";
import { STUDIO_START_GATEWAY_HREF } from "../studio-start-entry";
import { useResolvedStudioProjectThumbnailUrl } from "../studio-shell/useStudioProjectThumbnailUrl";
import { useStudioWorkspaceResume } from "./useStudioWorkspaceResume";
import type { StudioProjectKind, StudioProjectLibraryEntry } from "../studio-project-library-reader";

const KIND_LABELS: Record<StudioProjectKind, readonly [ko: string, en: string]> = {
  webtoon: ["웹툰", "Webtoon"],
  illustration: ["일러스트", "Illustration"],
  image: ["이미지", "Image"],
  design: ["디자인", "Design"],
  slides: ["슬라이드", "Slides"],
  storyboard: ["스토리보드", "Storyboard"],
  "three-d": ["3D", "3D"],
  animation: ["애니메이션", "Animation"],
};

/**
 * 작품 커버 — 저장된 대표 이미지(thumbnailUrl)가 있으면 실제 썸네일을,
 * 없으면 공용 타이포그래픽 커버를 보여 줘 빈칸처럼 보이지 않게 한다.
 * 이미지 로딩이 실패해도 커버로 자연스럽게 폴백한다.
 */
function WorkCover({ project, kindLabel }: {
  readonly project: StudioProjectLibraryEntry;
  readonly kindLabel: string;
}) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  // 로컬 저장 썸네일 로케이터는 IndexedDB Blob URL로 해석하고, 일반 URL은 그대로 쓴다.
  const thumbnailUrl = useResolvedStudioProjectThumbnailUrl(project.thumbnailUrl);
  return <span className="workspace-work-cover">
    {thumbnailUrl && failedUrl !== thumbnailUrl
      ? <img src={thumbnailUrl} alt="" aria-hidden="true" loading="lazy" decoding="async" onError={() => setFailedUrl(thumbnailUrl)} />
      : <TypographicCover title={project.title} seed={project.id} eyebrow={kindLabel} className="workspace-work-cover-art h-full w-full" />}
  </span>;
}

/** 표지는 작업 대상을 바꾸고, 아래 링크는 확인된 마지막 문서만 연다. */
function RecentWorkLink({ project, locale }: {
  readonly project: StudioProjectLibraryEntry;
  readonly locale: "ko" | "en";
}) {
  const bt = useBilingual("StudioWorkspaceRecentWorks");
  const { status, target, refresh } = useStudioWorkspaceResume(project, locale);
  if (!target) return null;
  const label = status === "storage-error"
    ? bt("저장 공간 확인", "Check storage")
    : status === "unavailable"
      ? bt("원고 목록 확인", "Check manuscripts")
      : target.documentId
        ? bt("이어서 작업하기", "Continue")
        : bt("작품 열기", "Open work");
  const verify = (event: MouseEvent) => {
    if (event.defaultPrevented) return;
    const latest = refresh();
    if (latest.target?.href !== target.href) event.preventDefault();
  };
  return <Link
    className="workspace-volume-link"
    href={target.href}
    aria-label={`${project.title} · ${label}`}
    onClickCapture={verify}
    onAuxClickCapture={verify}
  >
    {label}<ArrowRight size={16} aria-hidden="true" />
  </Link>;
}

export function StudioWorkspaceRecentWorks({ projects, selectedId, locale, onSelect, loading = false }: {
  readonly projects: readonly StudioProjectLibraryEntry[];
  readonly selectedId?: string;
  readonly locale: "ko" | "en";
  readonly onSelect: (id: string) => void;
  readonly loading?: boolean;
}) {
  const bt = useBilingual("StudioWorkspaceRecentWorks");
  return <section className="workspace-recent" aria-labelledby="workspace-recent-title" aria-busy={loading || undefined}>
    <header><div><h2 id="workspace-recent-title">{bt("최근 작품", "Recent work")}</h2></div>
      <Link href="/studio">{bt("작품 전체 보기", "View all works")}<ArrowRight size={16} aria-hidden="true" /></Link>
    </header>
    {loading
      ? <div className="workspace-recent-grid" aria-hidden="true">{[0, 1, 2, 3].map((index) => <div key={index} className="workspace-work-skeleton"><span className="workspace-work-skeleton-cover" /><span className="workspace-work-skeleton-body"><span className="workspace-work-skeleton-line" /><span className="workspace-work-skeleton-line workspace-work-skeleton-line-short" /></span></div>)}</div>
      : projects.length ? <div className="workspace-recent-grid">{projects.slice(0, 4).map((project) => {
        const timestamp = project.lastOpenedAt ?? project.updatedAt;
        const date = new Date(timestamp);
        const validDate = !Number.isNaN(date.valueOf());
        const selected = selectedId === project.id;
        const kindLabel = bt(...KIND_LABELS[project.kind]);
        const statusLabel = project.status === "archived"
          ? bt("보관됨", "Archived")
          : project.status === "trashed"
            ? bt("휴지통", "Trashed")
            : null;
        return <div key={project.id} className="workspace-volume" data-selected={selected}>
          <button type="button" onClick={() => onSelect(project.id)} aria-pressed={selected}>
            <WorkCover project={project} kindLabel={kindLabel} />
            {statusLabel ? <span className="workspace-work-status">{statusLabel}</span> : null}
            <span className="workspace-work-info">
              <strong>{project.title}</strong>
              <span className="workspace-work-meta">
                <small>{kindLabel}{validDate ? <> · <time dateTime={timestamp}>{new Intl.DateTimeFormat(locale, { month: "short", day: "numeric" }).format(date)}</time></> : null}</small>
                <span className="workspace-work-continue">{selected
                  ? <><Check size={14} aria-hidden="true" />{bt("현재 선택한 작품", "Selected work")}</>
                  : bt("작품 선택", "Select work")}</span>
              </span>
            </span>
          </button>
          {project.status === "active" ? <RecentWorkLink project={project} locale={locale} /> : null}
        </div>;
      })}</div>
      : <div className="workspace-recent-empty"><FileText size={24} aria-hidden="true" /><div><strong>{bt("아직 이 기기에 등록된 작품이 없어요.", "No works are registered on this device yet.")}</strong><p>{bt("새 작품을 만들거나 기존 파일을 가져오면, 여기서 언제든 다시 이어갈 수 있어요.", "Create or import a work to pick up where you left off, right here.")}</p></div><Link href={STUDIO_START_GATEWAY_HREF}>{bt("새 작품 만들기", "Create a new work")}<ArrowRight size={16} aria-hidden="true" /></Link><Link href="/studio/import">{bt("파일 가져오기", "Import files")}<ArrowRight size={16} aria-hidden="true" /></Link></div>}
  </section>;
}
