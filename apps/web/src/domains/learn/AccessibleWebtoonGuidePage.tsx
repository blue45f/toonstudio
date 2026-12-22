import {
  Accessibility,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  Clock3,
  Download,
  ExternalLink,
  Info,
  ListChecks,
  PenLine,
  RotateCcw,
  TriangleAlert,
} from "lucide-react";
import { Fragment, useId, useState, type ReactNode } from "react";
import { Link, useLocation, useSearchParams } from "react-router-dom";

import { AtelierPageVisualHero } from "@/shared/components/AtelierPageVisualHero";
import { PageExtra } from "@/shared/components/scene/PageExtras";
import { SurfaceTelemetryAudioHud } from "@/shared/components/SurfaceTelemetryAudioHud";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { useI18n } from "@/shared/lib/i18n";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";
import { useDocumentTitle } from "@/shared/seo/use-document-title";

import {
  ACCESSIBLE_WEBTOON_GUIDE_VERIFIED_AT,
  GUIDE_CHECKLIST,
  GUIDE_DICTATION_MESSAGES,
  GUIDE_LIMITS,
  GUIDE_REFERENCES,
  GUIDE_SECTIONS,
  GUIDE_SHORTCUTS,
  GUIDE_STATUS_LABELS,
  type GuideSection,
  type GuideStatus,
  type GuideText,
} from "./accessible-webtoon-guide";
import {
  buildAccessibleChecklistCsv,
  downloadAccessibleChecklistCsv,
  parseReadingAidParam,
  parseVisionSimParam,
  type ReadingAidId,
  type VisionSimId,
} from "./accessible-webtoon-guide-csv";
import { LearnSceneHead } from "./LearnSceneHead";

const SCOPE = "learnAccessibilityGuide";

const FOCUS_RING =
  "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";
const TEXT_LINK = cn(
  "inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line px-3 py-2 text-sm font-bold text-fg-2",
  "hover:border-accent/60 hover:text-accent",
  FOCUS_RING,
);
const TABLE_HEAD = "border-b border-line px-3 py-2 text-left text-xs font-bold text-fg-2";
const TABLE_CELL = "border-b border-line px-3 py-3 align-top";

const STATUS_TONE: Readonly<Record<GuideStatus, string>> = {
  available: "border-good/40 bg-good/10 text-fg",
  partial: "border-warn/40 bg-warn/10 text-fg",
  planned: "border-line bg-raised text-fg-2",
};

const STATUS_ICON = {
  available: CheckCircle2,
  partial: TriangleAlert,
  planned: Clock3,
} as const;

function StatusChip({ status }: { readonly status: GuideStatus }) {
  const t = useBilingual(SCOPE);
  const label = GUIDE_STATUS_LABELS[status];
  const Icon = STATUS_ICON[status];
  return (
    <span
      className={cn("inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-bold", STATUS_TONE[status])}
    >
      <Icon size={14} aria-hidden />
      {t(label.ko, label.en)}
    </span>
  );
}

function Kbd({ children }: { readonly children: string }) {
  return (
    <kbd className="rounded-md border border-line bg-raised px-1.5 py-0.5 font-mono text-[0.85em] text-fg">
      {children}
    </kbd>
  );
}

function ShortcutTable() {
  const t = useBilingual(SCOPE);
  return (
    <div className="mt-6">
      <h3 className="text-lg font-bold">{t("자주 쓰는 단축키", "Common shortcuts")}</h3>
      <p className="mt-1 text-sm leading-6 text-fg-3">
        {t(
          "기본 설정 기준이에요. Ctrl/⌘는 윈도우·리눅스에서는 Ctrl, 맥에서는 Command 키예요. 단축키를 바꿨거나 글자를 입력하는 중이면 다르게 동작할 수 있어요.",
          "These are the defaults. Ctrl/⌘ means Ctrl on Windows and Linux and Command on Mac. If you changed shortcuts or are typing, they may behave differently.",
        )}
      </p>
      <div
        role="region"
        aria-label={t("단축키 표", "Shortcut table")}
        // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- 가로로 넘칠 수 있는 표를 키보드만으로 스크롤하려면 영역에 포커스가 필요하다(WCAG 2.1.1).
        tabIndex={0}
        className={cn("mt-3 overflow-x-auto rounded-2xl border border-line", FOCUS_RING)}
      >
        <table className="w-full min-w-[26rem] border-collapse text-sm">
          <caption className="sr-only">{t("Studio 기본 단축키", "Studio default shortcuts")}</caption>
          <thead>
            <tr>
              <th scope="col" className={TABLE_HEAD}>{t("동작", "Action")}</th>
              <th scope="col" className={TABLE_HEAD}>{t("키", "Keys")}</th>
            </tr>
          </thead>
          <tbody>
            {GUIDE_SHORTCUTS.map((row) => (
              <tr key={row.id}>
                <th scope="row" className={cn(TABLE_CELL, "text-left font-medium text-fg")}>
                  {t(row.action.ko, row.action.en)}
                </th>
                <td className={cn(TABLE_CELL, "text-fg-2")}>
                  {row.combos.map((combo, index) => (
                    <Fragment key={combo.ko}>
                      {index > 0 ? <span className="mx-1.5 text-fg-3">{t("또는", "or")}</span> : null}
                      <Kbd>{combo.ko === combo.en ? combo.ko : t(combo.ko, combo.en)}</Kbd>
                    </Fragment>
                  ))}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function DictationMessageTable() {
  const t = useBilingual(SCOPE);
  return (
    <div className="mt-6">
      <h3 className="text-lg font-bold">{t("이런 안내가 나오면", "If you see one of these messages")}</h3>
      <p className="mt-1 text-sm leading-6 text-fg-3">
        {t(
          "받아쓰기 부품이 보여 주는 안내와 해결 방법이에요. 안내 문구는 화면에 나오는 한국어 그대로 적었어요.",
          "These are the messages the dictation part shows and how to resolve them. The message column quotes the Korean text exactly as it appears on screen.",
        )}
      </p>
      <div
        role="region"
        aria-label={t("받아쓰기 안내 표", "Dictation messages table")}
        // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- 가로로 넘칠 수 있는 표를 키보드만으로 스크롤하려면 영역에 포커스가 필요하다(WCAG 2.1.1).
        tabIndex={0}
        className={cn("mt-3 overflow-x-auto rounded-2xl border border-line", FOCUS_RING)}
      >
        <table className="w-full min-w-[36rem] border-collapse text-sm">
          <caption className="sr-only">{t("받아쓰기 안내와 해결 방법", "Dictation messages and fixes")}</caption>
          <thead>
            <tr>
              <th scope="col" className={TABLE_HEAD}>{t("화면에 나오는 안내", "Message on screen")}</th>
              <th scope="col" className={TABLE_HEAD}>{t("뜻", "Meaning")}</th>
              <th scope="col" className={TABLE_HEAD}>{t("할 일", "What to do")}</th>
            </tr>
          </thead>
          <tbody>
            {GUIDE_DICTATION_MESSAGES.map((row) => (
              <tr key={row.id}>
                <th scope="row" lang="ko" className={cn(TABLE_CELL, "text-left font-medium text-fg")}>
                  {row.message}
                </th>
                <td className={cn(TABLE_CELL, "text-fg-2")}>{t(row.meaning.ko, row.meaning.en)}</td>
                <td className={cn(TABLE_CELL, "text-fg-2")}>{t(row.action.ko, row.action.en)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** 안내 한 구간. 제목과 상태만 보이고, 주소의 해시가 가리키면 펼쳐진 채 나온다. */
function GuideFold({ id, title, badge, defaultOpen = false, children }: {
  readonly id: string;
  readonly title: string;
  readonly badge?: ReactNode;
  readonly defaultOpen?: boolean;
  readonly children: ReactNode;
}) {
  const { hash } = useLocation();
  const headingId = `${id}-title`;
  return (
    <section id={id} aria-labelledby={headingId} className="scroll-mt-24 rounded-2xl border border-line bg-panel" data-own-control-size="">
      <details className="group" open={defaultOpen || hash === `#${id}`}>
        <summary className={cn("grid min-h-14 cursor-pointer list-none grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5 rounded-2xl px-4 py-2.5 sm:grid-cols-[minmax(0,1fr)_auto_auto] [&::-webkit-details-marker]:hidden [word-break:keep-all]", FOCUS_RING)}>
          <h2 id={headingId} className="min-w-0 text-base font-bold sm:text-lg">{title}</h2>
          {/* 좁은 화면에서는 상태가 제목 아래로 내려가 제목이 낱말 중간에서 끊기지 않는다. */}
          {badge ? <span className="col-start-1 row-start-2 justify-self-start sm:col-start-2 sm:row-start-1">{badge}</span> : null}
          <ChevronDown size={18} aria-hidden="true" className="col-start-2 row-start-1 text-accent transition-transform sm:col-start-3 group-open:rotate-180 motion-reduce:transition-none" />
        </summary>
        <div className="border-t border-line p-4 sm:p-6">{children}</div>
      </details>
    </section>
  );
}

function GuidePoints({ points }: { readonly points: readonly { readonly id: string; readonly title: GuideText; readonly body: GuideText }[] }) {
  const t = useBilingual(SCOPE);
  return (
    <ul className="mt-4 grid gap-x-8 gap-y-5 md:grid-cols-2">
      {points.map((point) => (
        <li key={point.id}>
          <h3 className="font-bold text-fg">{t(point.title.ko, point.title.en)}</h3>
          <p className="mt-1 text-sm leading-7 text-fg-2">{t(point.body.ko, point.body.en)}</p>
        </li>
      ))}
    </ul>
  );
}

function GuideSectionBlock({ section }: { readonly section: GuideSection }) {
  const t = useBilingual(SCOPE);
  return (
    <GuideFold id={`guide-${section.id}`} title={t(section.title.ko, section.title.en)} badge={<StatusChip status={section.status} />}>
      <p className="max-w-3xl leading-7 text-fg-2">{t(section.summary.ko, section.summary.en)}</p>
      <GuidePoints points={section.points} />
      {section.id === "keyboard" ? <ShortcutTable /> : null}
      {section.id === "dictation" ? <DictationMessageTable /> : null}
      <ul className="mt-6 flex flex-wrap gap-2" aria-label={t(`${section.title.ko} 관련 링크`, `Links for ${section.title.en}`)}>
        {section.links.map((link) => (
          <li key={link.href}>
            <Link to={link.href} className={TEXT_LINK}>
              {t(link.label.ko, link.label.en)}
              <ArrowRight size={14} aria-hidden />
            </Link>
          </li>
        ))}
      </ul>
    </GuideFold>
  );
}

function LimitsSection() {
  const t = useBilingual(SCOPE);
  return (
    <GuideFold id="guide-limits" title={t("알아 둘 한계", "Limits to know")} badge={<span className="text-sm text-fg-2 tabular-nums">{GUIDE_LIMITS.length}</span>}>
      <p className="max-w-3xl leading-7 text-fg-2">
        {t(
          "이 안내가 약속하지 않는 것들이에요. 접근성 문제가 작업을 막고 있다면 화면 이름, 사용 장치, 막힌 행동을 알려 주세요.",
          "Things this guide does not promise. If an accessibility problem blocks your work, tell us the screen, your device and the blocked action.",
        )}
      </p>
      <GuidePoints points={GUIDE_LIMITS} />
      <Link to="/feedback?type=bug&tag=accessibility" className={cn(TEXT_LINK, "mt-6")}>
        {t("접근성 문제 제보", "Report an accessibility problem")}
        <ArrowRight size={14} aria-hidden />
      </Link>
    </GuideFold>
  );
}

function ChecklistSection({
  visionSim,
  readingAid,
}: {
  readonly visionSim: VisionSimId;
  readonly readingAid: ReadingAidId;
}) {
  const t = useBilingual(SCOPE);
  const [checked, setChecked] = useState<ReadonlySet<string>>(() => new Set());
  const total = GUIDE_CHECKLIST.length;

  const toggle = (id: string) => {
    setChecked((previous) => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleExportChecklistCsv = () => {
    const csv = buildAccessibleChecklistCsv(GUIDE_CHECKLIST, checked, visionSim, readingAid);
    downloadAccessibleChecklistCsv("toonstudio-accessible-webtoon-checklist.csv", csv);
  };

  return (
    <GuideFold
      id="guide-checklist"
      title={t("게시 전 점검표", "Pre-publish checklist")}
      defaultOpen
      badge={<span className="shrink-0 text-sm text-fg-2 tabular-nums" aria-hidden="true">{checked.size}/{total}</span>}
    >
      <SurfaceTelemetryAudioHud
        testId="accessible-guide-telemetry-hud"
        audioButtonTestId="accessible-guide-audio-btn"
        locale={t("ko", "en") === "en" ? "en" : "ko"}
        className="mt-4"
        title={t("게시 전 접근성 점검 진행도", "Pre-publish accessibility progress")}
        summaryBadge={`${checked.size}/${total}`}
        segments={[
          { id: "done", label: t("점검 완료", "Checked"), value: checked.size, tone: "good" },
          { id: "left", label: t("미점검", "Unchecked"), value: Math.max(0, total - checked.size), tone: "warn" },
          { id: "areas", label: t("안내 구역", "Guide areas"), value: GUIDE_SECTIONS.length, tone: "accent" },
        ]}
      />
      <fieldset className="mt-5 min-w-0 border-0 p-0">
        <legend className="sr-only">{t("게시 전 점검 항목", "Pre-publish checks")}</legend>
        <ul className="grid gap-3">
          {GUIDE_CHECKLIST.map((item) => (
            <li key={item.id} className="flex flex-col gap-2 border-b border-line pb-3 sm:flex-row sm:items-center sm:justify-between">
              <label className="flex min-h-11 flex-1 cursor-pointer items-start gap-3 text-sm leading-6 text-fg">
                <input
                  type="checkbox"
                  checked={checked.has(item.id)}
                  onChange={() => toggle(item.id)}
                  className={cn("mt-1 size-5 shrink-0 rounded accent-[var(--color-accent)]", FOCUS_RING)}
                />
                <span>{t(item.label.ko, item.label.en)}</span>
              </label>
              {item.link ? (
                <Link to={item.link.href} className={cn(TEXT_LINK, "shrink-0")}>
                  {t(item.link.label.ko, item.link.label.en)}
                  <ArrowRight size={14} aria-hidden />
                </Link>
              ) : null}
            </li>
          ))}
        </ul>
      </fieldset>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <p role="status" aria-live="polite" className="text-sm font-bold text-fg">
          {t(`${checked.size}/${total}개 확인했어요`, `${checked.size} of ${total} checked`)}
        </p>
        <button
          type="button"
          onClick={() => setChecked(new Set())}
          disabled={checked.size === 0}
          className={buttonClass({ variant: "outline", size: "sm", className: cn("min-h-11 h-auto py-2 gap-1.5", FOCUS_RING) })}
        >
          <RotateCcw size={14} aria-hidden />
          {t("점검표 처음으로", "Clear the checklist")}
        </button>
        <button
          type="button"
          onClick={handleExportChecklistCsv}
          className={buttonClass({ variant: "outline", size: "sm", className: cn("min-h-11 h-auto py-2 gap-1.5", FOCUS_RING) })}
        >
          <Download size={14} aria-hidden />
          {t("접근성 점검표 CSV", "Export checklist CSV")}
        </button>
      </div>
    </GuideFold>
  );
}

function ReferencesSection() {
  const t = useBilingual(SCOPE);
  return (
    <GuideFold id="guide-references" title={t("참고 자료", "References")} badge={<span className="text-sm text-fg-2 tabular-nums">{GUIDE_REFERENCES.length}</span>}>
      <p className="mt-2 max-w-3xl leading-7 text-fg-2">
        {t(
          "표준과 브라우저 공식 문서예요. 외부 사이트는 새 창으로 열려요.",
          "Standards and official browser documentation. External sites open in a new tab.",
        )}
      </p>
      <ul className="mt-5 grid gap-3 md:grid-cols-2">
        {GUIDE_REFERENCES.map((reference) => (
          <li key={reference.id}>
            <a
              href={reference.href}
              target="_blank"
              rel="noopener noreferrer"
              className={cn("inline-flex min-h-11 items-center gap-1.5 rounded-lg font-bold text-accent hover:underline", FOCUS_RING)}
            >
              {t(reference.label.ko, reference.label.en)}
              <ExternalLink size={14} aria-hidden />
              <span className="sr-only">{t("(새 창)", "(opens in a new tab)")}</span>
            </a>
            <p className="mt-1 text-sm leading-6 text-fg-2">{t(reference.note.ko, reference.note.en)}</p>
          </li>
        ))}
      </ul>
    </GuideFold>
  );
}

const VISION_SIM_OPTIONS: readonly {
  readonly id: VisionSimId;
  readonly ko: string;
  readonly en: string;
  readonly detailKo: string;
  readonly detailEn: string;
}[] = [
  {
    id: "wcag-aa-contrast-45",
    ko: "WCAG 4.5:1 명도 대비 검증",
    en: "WCAG 4.5:1 Contrast Check",
    detailKo: "말풍선 바탕과 대사 글자색의 명도 대비가 본문 4.5:1 · 큰 글씨 3:1 이상인지 점검해요.",
    detailEn: "Verifies speech balloon background and dialogue text meet 4.5:1 body and 3:1 large text contrast.",
  },
  {
    id: "deuteranopia-safe",
    ko: "적록 색각이상 안전 팔레트",
    en: "Deuteranopia-Safe Palette",
    detailKo: "적록 색각이상(Deuteranopia) 독자도 캐릭터 진영과 감정 이펙트를 명도·패턴으로 구분하게 해요.",
    detailEn: "Ensures faction colors and emotion effects remain distinguishable via luminance and pattern cues.",
  },
  {
    id: "screenreader-alt-script",
    ko: "스크린리더 상황해설 대본",
    en: "Screen Reader Alt Script",
    detailKo: "시각장애 독자를 위해 배경·인물 표정·행동을 컷 단위 대체 텍스트 대본으로 구조화해요.",
    detailEn: "Structures scene descriptions, facial expressions, and actions into per-panel alt-text scripts.",
  },
];

const READING_AID_OPTIONS: readonly {
  readonly id: ReadingAidId;
  readonly ko: string;
  readonly en: string;
  readonly detailKo: string;
  readonly detailEn: string;
}[] = [
  {
    id: "panel-order-aria-flow",
    ko: "컷 읽기 순서 ARIA 흐름",
    en: "Panel Order ARIA Flow",
    detailKo: "복잡한 연출 컷에서도 스크린리더와 키보드 초점이 의도한 대사 순서대로 이동하도록 고정해요.",
    detailEn: "Locks DOM and ARIA reading order so assistive focus follows intended panel and balloon sequence.",
  },
  {
    id: "sfx-caption-brackets",
    ko: "효과음(SFX) 대괄호 자막",
    en: "SFX Bracket Captions",
    detailKo: "손글씨 효과음을 [쾅], [바스락] 형태의 텍스트 자막으로 병기해 청각·시각 보조기기에 전달해요.",
    detailEn: "Pairs hand-lettered sound effects with bracketed text captions like [THUD] and [RUSTLE].",
  },
  {
    id: "dyslexia-line-height",
    ko: "난독증 친화 행간·자간",
    en: "Dyslexia-Friendly Spacing",
    detailKo: "세로쓰기 대신 가로 정렬과 1.6배 이상 줄간격을 확보해 인지 피로를 줄여요.",
    detailEn: "Enforces horizontal alignment with 1.6x+ line spacing to reduce reading cognitive load.",
  },
];

export function AccessibleWebtoonGuidePage() {
  const t = useBilingual(SCOPE);
  const lang = useI18n((state) => state.lang);
  const isKo = lang.startsWith("ko");
  const pickLang = (ko: string, en: string) => (isKo ? ko : en);
  const titleId = useId();
  useDocumentTitle(t("접근성 있는 웹툰 만들기 · 툰스튜디오", "Making webtoons accessible · ToonStudio"));
  const [searchParams, setSearchParams] = useSearchParams();
  const [visionSim, setVisionSim] = useState<VisionSimId>(() =>
    parseVisionSimParam(searchParams.get("vision")),
  );
  const [readingAid, setReadingAid] = useState<ReadingAidId>(() =>
    parseReadingAidParam(searchParams.get("aid")),
  );

  const selectVisionSim = (nextVision: VisionSimId) => {
    setVisionSim(nextVision);
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (nextVision === "wcag-aa-contrast-45") next.delete("vision");
        else next.set("vision", nextVision);
        return next;
      },
      { replace: true },
    );
  };

  const selectReadingAid = (nextAid: ReadingAidId) => {
    setReadingAid(nextAid);
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (nextAid === "panel-order-aria-flow") next.delete("aid");
        else next.set("aid", nextAid);
        return next;
      },
      { replace: true },
    );
  };

  const activeVision = VISION_SIM_OPTIONS.find((item) => item.id === visionSim) ?? VISION_SIM_OPTIONS[0];
  const activeAid = READING_AID_OPTIONS.find((item) => item.id === readingAid) ?? READING_AID_OPTIONS[0];

  const visionFromUrl = searchParams.has("vision") || searchParams.has("aid");
  const statuses: readonly GuideStatus[] = ["available", "partial", "planned"];
  const toc = [
    ...GUIDE_SECTIONS.map((section) => ({ id: `guide-${section.id}`, label: t(section.title.ko, section.title.en) })),
    { id: "guide-limits", label: t("알아 둘 한계", "Limits to know") },
    { id: "guide-checklist", label: t("게시 전 점검표", "Pre-publish checklist") },
    { id: "guide-references", label: t("참고 자료", "References") },
  ];

  return (
    <article
      aria-labelledby={titleId}
      className="learn-page space-y-3 pb-10 text-fg"
      data-own-control-size=""
    >
      <LearnSceneHead
        scene="scroll"
        title={t("모두의 웹툰", "Accessible webtoons")}
        titleId={titleId}
        action={{ label: t("점검하기", "Check my work"), icon: ListChecks, href: "#guide-checklist" }}
        more={[
          { id: "a11y-start", label: t("새 작업 시작", "Start a project"), icon: PenLine, to: "/studio/new" },
          { id: "a11y-statement", label: t("접근성 안내", "Accessibility statement"), icon: Accessibility, to: "/accessibility" },
        ]}
      />
      <PageExtra>
        <ul aria-label={t("상태 표시", "Status labels")} className="flex flex-wrap gap-2">
          {statuses.map((status) => (
            <li key={status}><StatusChip status={status} /></li>
          ))}
        </ul>
        <nav aria-label={t("이 안내의 목차", "On this page")} className="mt-3">
          <ol className="flex flex-wrap gap-2">
            {toc.map((entry) => (
              <li key={entry.id}><a href={`#${entry.id}`} className={cn(TEXT_LINK, "py-1.5")}>{entry.label}</a></li>
            ))}
          </ol>
        </nav>
        <p className="mt-3 text-sm leading-6 text-fg-2">
          {t(
            "Studio를 열어 F1로 ‘애플리케이션 설정’을 찾고, 내게 맞는 프로필을 골라 보세요.",
            "Open Studio, find Application settings with F1, and try the profile that suits you.",
          )}
        </p>
      </PageExtra>

      <AtelierPageVisualHero
        testId="accessible-guide-visual-hero"
        imageSrc="/brand/atelier-page-heroes/hero-a11y-guide.webp"
        imageAlt={t("다양한 독자가 편안하게 웹툰을 읽는 접근성 안내 일러스트", "Illustration of accessible webtoon reading for every reader")}
        eyebrow={t("접근성 제작 안내", "ACCESSIBILITY GUIDE")}
        title={t("모두가 읽는 웹툰 만들기", "Making webtoons readable for everyone")}
        subtitle={t("키보드·음성·대체 텍스트와 점검표까지 한눈에 확인해요.", "Review keyboard, dictation, alt text, and the checklist at a glance.")}
        chips={[
          { label: t("안내 구간", "Sections"), value: String(GUIDE_SECTIONS.length) },
          { label: t("점검 항목", "Checks"), value: String(GUIDE_CHECKLIST.length) },
          { label: t("참고 기준", "Ref"), value: "WCAG 2.2" },
        ]}
        disclosureLabel={t("안내 범위·확인 기준", "Scope & verification notes")}
        disclosureCount={2}
      >
        <p className="m-0 leading-6 text-fg-2">
          {t(
            "키보드로 작업하고, 말로 대사를 넣고, 보기 편한 화면을 고르고, 이미지를 볼 수 없는 독자도 이야기를 따라올 수 있게 만드는 방법을 ToonStudio 기능과 함께 정리했어요.",
            "How to work from the keyboard, put dialogue in by voice, choose a comfortable display, and let readers follow the story even if they cannot see the images — mapped to ToonStudio features.",
          )}
        </p>
        <div role="note" className="flex items-start gap-2.5 rounded-xl border border-line bg-canvas p-3 text-xs leading-6 text-fg-2">
          <Info size={16} className="mt-0.5 shrink-0 text-accent" aria-hidden />
          <p className="m-0">
            {t(
              `${ACCESSIBLE_WEBTOON_GUIDE_VERIFIED_AT} 기준으로 ToonStudio 화면과 코드에서 확인한 내용만 적었어요. 아직 화면에 연결되지 않은 기능은 ‘준비 중’, 브라우저나 기기에 따라 달라지는 기능은 ‘일부만’으로 표시했어요. 이 안내는 접근성 기준을 참고할 뿐, 어떤 작품이나 화면이 특정 기준을 충족한다고 보증하지 않아요.`,
              `Only what we verified in ToonStudio's screens and code as of ${ACCESSIBLE_WEBTOON_GUIDE_VERIFIED_AT} is listed. Features not yet wired into a screen are marked Coming soon, and ones that depend on your browser or device are marked Partly. This guide draws on accessibility standards but does not guarantee that any work or screen meets a given standard.`,
            )}
          </p>
        </div>
      </AtelierPageVisualHero>

      <ChecklistSection
        visionSim={visionSim}
        readingAid={readingAid}
      />
      <GuideFold id="guide-preview" title={t("읽기 환경 미리보기", "Preview reading conditions")} defaultOpen={visionFromUrl}>
        <section
          data-own-control-size=""
          data-testid="accessible-guide-rea-wcag-bar"
          aria-label={pickLang("읽기 환경 미리보기", "Preview reading conditions")}
          className="text-fg"
        >
          <div
            className="mt-3 flex flex-wrap items-center gap-2"
            role="group"
            aria-label={pickLang("시각 접근성 시뮬레이션", "Vision accessibility simulation")}
          >
            <span className="text-xs font-semibold text-fg-2">
              {pickLang("시각 검증", "Vision Sim")}
            </span>
            {VISION_SIM_OPTIONS.map((item) => {
              const active = item.id === visionSim;
              return (
                <button
                  key={item.id}
                  type="button"
                  data-testid={`a11y-guide-rea-vision-${item.id}`}
                  aria-pressed={active}
                  onClick={() => selectVisionSim(item.id)}
                  className={cn(
                    "inline-flex min-h-11 items-center rounded-lg border px-3.5 py-2 text-xs font-semibold transition-colors",
                    FOCUS_RING,
                    active
                      ? "border-accent bg-accent-soft text-accent"
                      : "border-line bg-panel text-fg-2 hover:border-accent/50",
                  )}
                >
                  {pickLang(item.ko, item.en)}
                </button>
              );
            })}
          </div>
          <div
            className="mt-2 flex flex-wrap items-center gap-2"
            role="group"
            aria-label={pickLang("읽기 보조 규칙", "Reading aid rule")}
          >
            <span className="text-xs font-semibold text-fg-2">
              {pickLang("읽기 보조", "Reading Aid")}
            </span>
            {READING_AID_OPTIONS.map((item) => {
              const active = item.id === readingAid;
              return (
                <button
                  key={item.id}
                  type="button"
                  data-testid={`a11y-guide-rea-aid-${item.id}`}
                  aria-pressed={active}
                  onClick={() => selectReadingAid(item.id)}
                  className={cn(
                    "inline-flex min-h-11 items-center rounded-lg border px-3.5 py-2 text-xs font-semibold transition-colors",
                    FOCUS_RING,
                    active
                      ? "border-accent bg-accent-soft text-accent"
                      : "border-line bg-panel text-fg-2 hover:border-accent/50",
                  )}
                >
                  {pickLang(item.ko, item.en)}
                </button>
              );
            })}
          </div>
          <details className="mt-3 rounded-xl border border-line bg-panel px-3 py-2">
            <summary className="min-h-11 cursor-pointer py-2 text-sm font-semibold text-fg-2">{pickLang("보기 방식의 기준과 설명", "Guidelines for the selected display options")}</summary>
            <p className="text-xs text-fg-2">{pickLang("참고 기준: WCAG 2.2 AA · 읽기 보조와 오디오 웹툰", "Reference: WCAG 2.2 AA · Reading aids and audio webtoons")}</p>
            <p
              data-testid="accessible-guide-rea-status"
              aria-live="polite"
              className="mt-3 rounded-xl border border-line bg-panel px-3 py-1.5 font-mono text-xs text-fg"
            >
              {pickLang(
                `${activeVision.ko} + ${activeAid.ko} · ${activeVision.detailKo} (${activeAid.detailKo})`,
                `${activeVision.en} + ${activeAid.en} · ${activeVision.detailEn} (${activeAid.detailEn})`,
              )}
            </p>
          </details>
        </section>
      </GuideFold>
      {GUIDE_SECTIONS.map((section) => (
        <GuideSectionBlock key={section.id} section={section} />
      ))}
      <LimitsSection />
      <ReferencesSection />

    </article>
  );
}
