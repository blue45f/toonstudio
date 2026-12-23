import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  CircleDashed,
  CircleDot,
  Clock3,
  FlaskConical,
  Presentation,
  LayoutGrid,
} from "lucide-react";
import type { ReactNode } from "react";
import { useLocation } from "react-router-dom";

import { DocumentToneSurface } from "../document-tone-surface";
import { COPY_ADDRESS_ITEM_ID, copyAddressItem, neighborItems, relatedItems } from "./engineering-page-menu";
import { ENGINEERING_PAGE_SCENES } from "./engineering-page-scenes";
import {
  ENGINEERING_PAGES,
  findEngineeringPage,
  type EngineeringPageEntry,
  type EngineeringPageId,
} from "./engineering-tech-pages";
import { ENGINEERING_STATUS_META, type EngineeringStatus } from "./engineering-story-content";
import { useOpenGuideDetailsForPrint } from "./use-open-guide-details-for-print";
import { useRevealEngineeringTarget } from "./use-reveal-engineering-target";

import Link from "@/shared/navigation/router-link";
import type { MoreItem } from "@/shared/components/scene/MoreMenu";
import { PageExtra } from "@/shared/components/scene/PageExtras";
import type { SceneActionSpec } from "@/shared/components/scene/SceneAction";
import { SceneHead } from "@/shared/components/scene/SceneHead";
import { SceneSwitch } from "@/shared/components/scene/SceneSwitch";
import { Container } from "@/shared/components/section";
import { cx } from "@/shared/lib/cx";
import {
  formatI18nTemplate,
  translateBilingualValueForActiveLocale,
  useBilingualI18nRevision,
} from "@/shared/lib/i18n-bilingual-copy";

const bi = <TKo, TEn>(ko: TKo, en: TEn): TKo =>
  translateBilingualValueForActiveLocale("EngineeringStoryUi", ko, en);

const STATUS_STYLES: Record<EngineeringStatus, string> = {
  live: "border-good/40 bg-good/12 text-good",
  configured: "border-accent/40 bg-accent-soft text-accent",
  experimental: "border-warn/40 bg-warn/12 text-warn",
  documented: "border-line-strong bg-raised text-fg-2",
  planned: "border-cool/40 bg-cool/12 text-cool",
  retired: "border-bad/40 bg-bad/12 text-bad",
  "reference-only": "border-line bg-card text-fg-3",
};

const STATUS_ICONS = {
  live: CheckCircle2,
  configured: CircleDot,
  experimental: FlaskConical,
  documented: BookOpen,
  planned: CircleDashed,
  retired: CircleDashed,
  "reference-only": CircleDot,
} as const;

export function EngineeringStatusBadge({
  status,
  className,
}: {
  readonly status: EngineeringStatus;
  readonly className?: string;
}) {
  useBilingualI18nRevision();
  const Icon = STATUS_ICONS[status];
  const meta = ENGINEERING_STATUS_META[status];

  return (
    <span
      className={cx(
        "inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-1 font-display text-xs font-bold",
        STATUS_STYLES[status],
        className,
      )}
      title={bi(meta.description.ko, meta.description.en)}
    >
      <Icon size={12} aria-hidden="true" />
      {bi(meta.label.ko, meta.label.en)}
    </span>
  );
}

/** 접힌 줄에 다는 상태 표시. 색과 모양으로만 알리고, 이름은 화면 읽기와 도움말에 남긴다. */
export function EngineeringStatusMark({ status }: { readonly status: EngineeringStatus }) {
  useBilingualI18nRevision();
  const Icon = STATUS_ICONS[status];
  const meta = ENGINEERING_STATUS_META[status];
  const label = bi(meta.label.ko, meta.label.en);
  return (
    <span className={cx("grid size-7 shrink-0 place-items-center rounded-full border", STATUS_STYLES[status])} title={label}>
      <Icon size={14} aria-hidden="true" />
      <span className="sr-only">{label}</span>
    </span>
  );
}

function StepMark({ step, active }: { readonly step: number; readonly active: boolean }) {
  return (
    <span
      className={cx(
        "grid size-6 shrink-0 place-items-center rounded-full font-display text-xs font-bold",
        active ? "bg-accent text-on-accent" : "bg-accent-soft text-accent",
      )}
      aria-hidden="true"
    >
      {step}
    </span>
  );
}

function PageMeta({ page }: { readonly page: EngineeringPageEntry }) {
  if (page.readingMinutes) {
    return (
      <span className="inline-flex items-center gap-1.5">
        <Clock3 size={13} aria-hidden="true" />
        {formatI18nTemplate(String(bi("읽기 약 {value0}분", "About {value0} min read")), { value0: page.readingMinutes })}
      </span>
    );
  }
  if (page.talkMinutes) {
    return (
      <span className="inline-flex items-center gap-1.5">
        <Presentation size={13} aria-hidden="true" />
        {formatI18nTemplate(String(bi("발표 {value0}분", "{value0}-minute talk")), { value0: page.talkMinutes })}
      </span>
    );
  }
  return null;
}

function nextEngineeringPage(id: EngineeringPageId): EngineeringPageEntry | undefined {
  const index = ENGINEERING_PAGES.findIndex((page) => page.id === id);
  return index >= 0 ? ENGINEERING_PAGES[index + 1] : undefined;
}

function PageGuide({ page }: { readonly page: EngineeringPageEntry }) {
  const next = nextEngineeringPage(page.id);
  if (!page.question && !page.audience) return null;
  const labelClass = "text-xs font-bold tracking-[0.025em] text-fg-3";
  return (
    <dl className="grid max-w-3xl gap-x-6 gap-y-2 text-sm sm:grid-cols-[auto_minmax(0,1fr)] sm:gap-y-3">
      {page.question ? (
        <>
          <dt className={labelClass}>{bi("이 페이지가 답하는 질문", "Question this page answers")}</dt>
          <dd className="font-bold leading-6 text-fg">{bi(page.question.ko, page.question.en)}</dd>
        </>
      ) : null}
      {page.audience ? (
        <>
          <dt className={labelClass}>{bi("이런 분께", "Who it is for")}</dt>
          <dd className="leading-6 text-fg-2">{bi(page.audience.ko, page.audience.en)}</dd>
        </>
      ) : null}
      <dt className={labelClass}>{bi("다음에 읽을 것", "Read next")}</dt>
      <dd className="leading-6 text-fg-2">
        <Link
          href={next ? next.href : "/about/technology"}
          className="inline-flex min-h-11 min-w-11 items-center gap-1.5 font-bold text-accent underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        >
          {next ? bi(next.label.ko, next.label.en) : bi("기술 허브로 돌아가 다른 길 고르기", "Back to the hub to pick another route")}
          <ArrowRight size={14} aria-hidden="true" />
        </Link>
        {next ? <span className="ml-2 text-xs text-fg-3">{bi(next.purpose.ko, next.purpose.en)}</span> : null}
      </dd>
    </dl>
  );
}

/** 쪽 머리의 그림 귀퉁이 단추 안에 담기는 소개: 긴 제목·설명·읽는 안내·순서와 읽는 시간·주의 문구. */
export function EngineeringPageIntro({
  title,
  description,
  aside,
  pageId,
}: {
  readonly title: string;
  readonly description: string;
  readonly aside?: ReactNode;
  readonly pageId: EngineeringPageId;
}) {
  useBilingualI18nRevision();
  const pageIndex = ENGINEERING_PAGES.findIndex((entry) => entry.id === pageId);
  const page = findEngineeringPage(pageId);
  return (
    <PageExtra>
      <div className="grid gap-4 text-sm leading-7 text-fg-2 [word-break:keep-all]">
        <p className="text-base font-bold text-fg">{title}</p>
        <p>{description}</p>
        <PageGuide page={page} />
        <p className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs font-bold text-fg-3">
          <span data-testid="engineering-doc-position" className="font-mono tabular-nums text-fg-2">
            {`${pageIndex + 1} / ${ENGINEERING_PAGES.length}`}
          </span>
          {page.step ? (
            <span>{formatI18nTemplate(String(bi("발표 동선 {value0}/5", "Talk path {value0}/5")), { value0: page.step })}</span>
          ) : null}
          <PageMeta page={page} />
        </p>
        {aside}
      </div>
    </PageExtra>
  );
}

function PagerCard({
  page,
  direction,
}: {
  readonly page: EngineeringPageEntry;
  readonly direction: "previous" | "next";
}) {
  const Icon = page.icon;
  const next = direction === "next";
  return (
    <Link
      href={page.href}
      className={cx(
        "group flex min-h-24 flex-col justify-center gap-1.5 rounded-3xl border p-5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent",
        next
          ? "border-accent/40 bg-accent-soft/25 text-right hover:border-accent sm:items-end"
          : "border-line/70 bg-card/60 hover:border-accent/40",
      )}
    >
      <span className={cx("inline-flex items-center gap-2 text-xs font-bold text-fg-3", next && "sm:flex-row-reverse")}>
        {next ? <ArrowRight size={14} aria-hidden="true" /> : <ArrowLeft size={14} aria-hidden="true" />}
        {next ? bi("다음 글", "Next article") : bi("이전 글", "Previous article")}
      </span>
      <span className={cx("inline-flex items-center gap-2 text-lg font-bold text-fg group-hover:text-accent", next && "sm:flex-row-reverse")}>
        {page.step ? <StepMark step={page.step} active={next} /> : <Icon size={18} aria-hidden="true" />}
        {bi(page.label.ko, page.label.en)}
      </span>
      <span className="text-sm leading-6 text-fg-2">{bi(page.purpose.ko, page.purpose.en)}</span>
    </Link>
  );
}

function EngineeringPathPager({ current, className }: { readonly current: EngineeringPageId; readonly className?: string }) {
  useBilingualI18nRevision();
  const index = ENGINEERING_PAGES.findIndex((page) => page.id === current);
  const previous = index > 0 ? ENGINEERING_PAGES[index - 1] : undefined;
  const next = index >= 0 && index < ENGINEERING_PAGES.length - 1 ? ENGINEERING_PAGES[index + 1] : undefined;

  return (
    <nav aria-label={bi("기술 문서 이어보기", "Continue through the engineering documents")} className={cx("mt-14 grid gap-3 sm:grid-cols-2", className)}>
      {previous ? <PagerCard page={previous} direction="previous" /> : <HubCard />}
      {next ? <PagerCard page={next} direction="next" /> : <HubCard alignEnd />}
    </nav>
  );
}

function HubCard({ alignEnd = false }: { readonly alignEnd?: boolean }) {
  return (
    <Link
      href="/about/technology"
      className={cx(
        "group flex min-h-24 flex-col justify-center gap-1.5 rounded-3xl border border-line/70 bg-card/60 p-5 transition-colors hover:border-accent/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent",
        alignEnd && "sm:items-end sm:text-right",
      )}
    >
      <span className="inline-flex items-center gap-2 text-xs font-bold text-fg-3">
        <LayoutGrid size={14} aria-hidden="true" />
        {bi("기술 허브", "Engineering hub")}
      </span>
      <span className="text-lg font-bold text-fg group-hover:text-accent">{bi("읽는 길 모두 보기", "See every reading route")}</span>
      <span className="text-sm leading-6 text-fg-2">{bi("3분, 15분, 30분 읽기 코스를 한 화면에서 고릅니다.", "Pick a 3/15/30-minute reading course on one screen.")}</span>
    </Link>
  );
}

const FRAME_ID = "engineering-document";
/** 주소 앵커와 인쇄를 스스로 다루는 문서. */
const SELF_MANAGED: ReadonlySet<EngineeringPageId> = new Set<EngineeringPageId>(["atlas", "deck"]);

/** 기술 문서 한 쪽의 틀: 장면 하나·제목 하나·할 일 하나, 그 아래 본문과 이어 보기. */
export function EngineeringPageFrame({
  pageId,
  action,
  more = [],
  children,
  className,
  pager = true,
}: {
  readonly pageId: EngineeringPageId;
  readonly action?: SceneActionSpec;
  /** 이 쪽에만 있는 할 일. 주소 복사를 따로 주지 않으면 지금 거른 상태가 담긴 주소를 복사한다. */
  readonly more?: readonly MoreItem[];
  readonly children: ReactNode;
  readonly className?: string;
  readonly pager?: boolean;
}) {
  useBilingualI18nRevision();
  const location = useLocation();
  const page = findEngineeringPage(pageId);
  const managedRoot = SELF_MANAGED.has(pageId) ? null : FRAME_ID;
  useRevealEngineeringTarget(managedRoot, location.hash);
  useOpenGuideDetailsForPrint(managedRoot);
  const hasCopy = more.some((item) => item.id === COPY_ADDRESS_ITEM_ID);
  const items = [
    ...(hasCopy ? [] : [copyAddressItem(`${page.href}${location.search}${location.hash}`)]),
    ...more,
    ...relatedItems(),
  ];

  return (
    <DocumentToneSurface kind="explanation">
      <Container size="wide" className={cx("py-4 sm:py-6", className)}>
        <div id={FRAME_ID} className="mx-auto min-w-0 max-w-5xl">
          <SceneHead
            scene={ENGINEERING_PAGE_SCENES[pageId]}
            size="strip"
            title={bi(page.label.ko, page.label.en)}
            corner={(
              <span className="contents" data-engineering-catalog-menu="">
                <SceneSwitch label={bi("기술 문서", "Engineering documents")} items={neighborItems(pageId, page.href)} />
              </span>
            )}
            action={action}
            moreLabel={bi("더보기", "More")}
            more={items}
          />
          {children}
          {pager ? <EngineeringPathPager current={pageId} /> : null}
        </div>
      </Container>
    </DocumentToneSurface>
  );
}
