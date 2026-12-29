import { ChevronDown, Download, Film, GraduationCap, Headphones, Play } from "lucide-react";
import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";

import { useAccountGate } from "@/domains/auth/public/account-gate";
import { useSession } from "@/domains/auth/public/session/auth-session-store";
import { computeBalance, useCurrentOwnerAssetPointEvents } from "@/domains/account/public/asset-points";
import {
  ATELIER_CLARITY_PAGE_HEROES_24,
  NOTEBOOKLM_CLARITY_AUDIO_GUIDES_4,
  NOTEBOOKLM_CLARITY_VIDEO_OVERVIEWS_4,
} from "@/shared/audio/atelier-clarity-media-packs";
import { AtelierPageVisualHero } from "@/shared/components/AtelierPageVisualHero";
import { PAGE_EXTRAS_PANEL } from "@/shared/components/scene/page-extras-host";
import { SiteDisclosure } from "@/domains/legal/public/site-disclosure";
import { SurfaceTelemetryAudioHud } from "@/shared/components/SurfaceTelemetryAudioHud";
import { useI18n } from "@/shared/lib/i18n";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { useStudioUiExperienceLevel } from "@/shared/lib/studio-ui-experience-level";

import { LearnFilterRow } from "./LearnFilterRow";
import { LearnSceneHead } from "./LearnSceneHead";
import { LESSONS } from "./learning-content";
import {
  cancelClassEnrollment,
  enrollInClass,
  refundClassPoints,
  type ClassEnrollResult,
} from "./learning-class-points";
import {
  CLASS_PRODUCTS,
  formatPoints,
  getActiveEnrollment,
  getClassLessonIds,
  loadClassEnrollments,
  saveClassEnrollments,
  type ClassEnrollmentState,
  type ClassProduct,
} from "./learning-classes";
import {
  buildLearningClassesCsv,
  downloadLearningClassesCsv,
  parseClassLevelFilterParam,
  type ClassLevelFilter,
} from "./learning-classes-csv";
import { getLessonState, type LearningLevel } from "./learning-paths";
import { learnStatusText } from "./learn-status-i18n";
import { useLearningProgress, type LearningStore } from "./use-learning-progress";

import "./learning-classes.css";

const LEVEL_LABELS: Readonly<Record<LearningLevel, readonly [ko: string, en: string]>> = {
  starter: ["입문", "Starter"],
  growing: ["기초", "Basics"],
  advanced: ["완성", "Advanced"],
};

const CLASSES_HERO = ATELIER_CLARITY_PAGE_HEROES_24["atelier-live-classes"];
const CLASSES_AUDIO_GUIDE = NOTEBOOKLM_CLARITY_AUDIO_GUIDES_4[3];
const CLASSES_VIDEO_OVERVIEW = NOTEBOOKLM_CLARITY_VIDEO_OVERVIEWS_4[3];
const EMPTY_CAPTIONS_VTT = "data:text/vtt;charset=utf-8,WEBVTT";
const HERO_MEDIA_BTN_CLASS =
  "inline-flex min-h-11 items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition-colors duration-150 motion-reduce:transition-none [word-break:keep-all] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";
const THUMB_OUTLINE_CLASS =
  "outline-1 -outline-offset-1 outline-black/10 dark:outline-white/10 [[data-theme=light]_&]:outline-black/10 [[data-theme=dark]_&]:outline-white/10";

function browserStorage(): Storage | null {
  return typeof window === "undefined" ? null : window.localStorage;
}

function lessonUrl(id: string): string {
  return `/learn/lessons/${encodeURIComponent(id)}`;
}

function formatEnrolledDate(iso: string, locale: "ko-KR" | "en-US"): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? "" : date.toLocaleDateString(locale);
}

function readInitialLevelFilter(searchParams: URLSearchParams): ClassLevelFilter {
  const fromRouter = searchParams.get("level");
  if (fromRouter !== null) return parseClassLevelFilterParam(fromRouter);
  if (typeof window === "undefined") return "all";
  return parseClassLevelFilterParam(new URLSearchParams(window.location.search).get("level"));
}

type FlowStage = "idle" | "confirming" | "insufficient";

function ClassCard({
  product,
  enrolledAt,
  balance,
  learningStore,
  onEnroll,
  onCancel,
}: {
  product: ClassProduct;
  enrolledAt: string | null;
  balance: number;
  learningStore: LearningStore;
  onEnroll: (product: ClassProduct) => Promise<ClassEnrollResult>;
  onCancel: (product: ClassProduct) => number;
}) {
  const bt = useBilingual("LearningClassesPage");
  const isKo = useI18n((state) => state.lang).startsWith("ko");
  const { ensureAccount } = useAccountGate();
  const [stage, setStage] = useState<FlowStage>("idle");
  const [submitting, setSubmitting] = useState(false);
  const [shortage, setShortage] = useState<{ balance: number; pointPrice: number } | null>(null);
  const [notice, setNotice] = useState("");
  const lessonIds = getClassLessonIds(product);
  const lessonsDone = lessonIds.filter((id) => getLessonState(learningStore.progress, id) === "completed").length;
  const enrolledDate = enrolledAt ? formatEnrolledDate(enrolledAt, isKo ? "ko-KR" : "en-US") : "";
  const isFree = product.pointPrice <= 0;
  const shortageBalance = shortage?.balance ?? balance;
  const missingPoints = Math.max(0, product.pointPrice - shortageBalance);

  function beginEnroll() {
    if (!ensureAccount("save")) return;
    setNotice("");
    if (isFree) {
      void submitEnroll();
      return;
    }
    if (balance < product.pointPrice) {
      setShortage({ balance, pointPrice: product.pointPrice });
      setStage("insufficient");
      return;
    }
    setStage("confirming");
  }

  async function submitEnroll() {
    setSubmitting(true);
    const result = await onEnroll(product);
    setSubmitting(false);
    if (result.kind === "enrolled") {
      setStage("idle");
      setNotice(
        result.pointPricePaid > 0
          ? bt(`${formatPoints(result.pointPricePaid)}를 사용해 수강 등록이 완료됐어요.`, `You are enrolled. ${formatPoints(result.pointPricePaid)} used.`)
          : bt("무료로 수강 등록이 완료됐어요.", "You are enrolled for free."),
      );
      return;
    }
    if (result.kind === "insufficient-points") {
      setShortage({ balance: result.balance, pointPrice: result.pointPrice });
      setStage("insufficient");
      setNotice("");
      return;
    }
    setStage("idle");
    setNotice(
      result.kind === "storage-unavailable"
        ? learnStatusText("learn.status.classes.walletLoadFailed", "포인트 지갑을 불러오지 못했어요. 잠시 뒤 다시 시도하세요.")
        : learnStatusText("learn.status.classes.enrollFailed", "수강 등록을 완료하지 못했어요. 잠시 뒤 다시 시도하세요."),
    );
  }

  function handleCancel() {
    const refundedPoints = onCancel(product);
    setNotice(
      refundedPoints > 0
        ? bt(`수강을 취소하고 ${formatPoints(refundedPoints)}를 돌려받았어요.`, `Enrollment canceled. ${formatPoints(refundedPoints)} returned.`)
        : bt("수강을 취소했어요.", "Enrollment canceled."),
    );
  }

  return (
    <article className="learn-class-card [word-break:keep-all]" aria-labelledby={`class-${product.id}-title`}>
      <div className="learn-class-card-top">
        <span className="learn-tag">{bt(...LEVEL_LABELS[product.level])}</span>
        <span className="learn-small">{product.instructor}</span>
      </div>
      <h2 id={`class-${product.id}-title`}>{product.title}</h2>

      <SiteDisclosure
        className="learn-class-details border-0 bg-raised/45"
        title={bt("커리큘럼", "Curriculum")}
        badge={<span className="learn-class-meta tabular-nums">{bt(`${product.curriculum.length}주 · ${lessonsDone}/${lessonIds.length}`, `${product.curriculum.length} wk · ${lessonsDone}/${lessonIds.length}`)}</span>}
      >
        <p className="learn-class-summary">{product.summary}</p>
        <ol className="learn-class-curriculum">
          {product.curriculum.map((week) => (
            <li key={week.week}>
              <span className="learn-class-week tabular-nums">W{String(week.week).padStart(2, "0")}</span>
              <div>
                <strong>{week.title}</strong>
                <p>{week.summary}</p>
                <div className="learn-class-lessons">
                  {week.lessonIds.map((lessonId) => {
                    const lesson = learningStore.progress.lessons[lessonId];
                    const title = lessonTitle(lessonId);
                    return title ? (
                      <Link key={lessonId} className="inline-flex min-h-11 items-center" to={lessonUrl(lessonId)}>
                        {title}{lesson?.completed ? ` · ${bt("완료", "Done")}` : ""}
                      </Link>
                    ) : null;
                  })}
                </div>
              </div>
            </li>
          ))}
        </ol>
        <h3>{bt("이 클래스를 마치면", "What you will be able to do")}</h3>
        <ul className="learn-class-outcomes">
          {product.outcomes.map((outcome) => <li key={outcome}>{outcome}</li>)}
        </ul>
        <p className="learn-class-progress tabular-nums" role="status">{bt(`연결 강좌 ${lessonsDone}/${lessonIds.length} 완료`, `${lessonsDone}/${lessonIds.length} linked lessons done`)}</p>
      </SiteDisclosure>

      <div className="learn-class-buybox">
        <div className="learn-class-price">
          <strong className="tabular-nums">{isFree ? bt("무료", "Free") : formatPoints(product.pointPrice)}</strong>
          <span className="learn-class-price-note">{isFree ? bt("포인트 없이 바로 등록", "No points needed") : bt("활동 포인트로 등록", "Enroll with activity points")}</span>
        </div>

        {enrolledAt ? (
          <div className="learn-class-enrolled">
            <p className="tabular-nums" role="status">{bt("수강 중", "Enrolled")}{enrolledDate ? ` · ${bt(`${enrolledDate} 등록`, enrolledDate)}` : ""}</p>
            <button type="button" className="learn-secondary min-h-11" onClick={handleCancel}>{bt("수강 취소", "Cancel enrollment")}</button>
          </div>
        ) : stage === "confirming" ? (
          <div className="learn-class-confirm" role="group" aria-label={bt(`${product.title} 등록 확인`, `Confirm enrollment: ${product.title}`)}>
            <p className="tabular-nums">
              {bt("등록하면", "Enrolling uses")} <strong>{formatPoints(product.pointPrice)}</strong>{bt("가 차감돼요.", ".")}{" "}
              {bt(
                `현재 잔액 ${formatPoints(balance)} → 등록 후 ${formatPoints(balance - product.pointPrice)}. 현금 결제는 없어요.`,
                `Balance ${formatPoints(balance)} → ${formatPoints(balance - product.pointPrice)} after enrolling. No cash payment.`,
              )}
            </p>
            <div className="learn-actions">
              <button type="button" className="learn-primary min-h-11" disabled={submitting} onClick={() => void submitEnroll()}>
                {submitting ? bt("등록 중…", "Enrolling…") : bt("포인트 사용하고 등록", "Use points and enroll")}
              </button>
              <button type="button" className="learn-secondary min-h-11" disabled={submitting} onClick={() => setStage("idle")}>
                {bt("돌아가기", "Back")}
              </button>
            </div>
          </div>
        ) : stage === "insufficient" ? (
          <div className="learn-class-confirm" role="group" aria-label={bt(`${product.title} 포인트 부족 안내`, `Not enough points: ${product.title}`)}>
            <p className="tabular-nums">
              {bt("포인트가", "You are short by")} <strong>{formatPoints(missingPoints)}</strong>{isKo ? " " : ""}{bt("부족해요.", ".")}{" "}
              {bt(
                `필요 ${formatPoints(product.pointPrice)} · 현재 잔액 ${formatPoints(shortageBalance)}.`,
                `Needed ${formatPoints(product.pointPrice)} · balance ${formatPoints(shortageBalance)}.`,
              )}
            </p>
            <p>
              {bt(
                "포인트는 현금으로 살 수 없고 활동으로만 모을 수 있어요. 하루 첫 로그인 10P, 컷츠 클립 게시 30P처럼 작품 활동과 학습을 이어 가면 쌓여요.",
                "Points cannot be bought. You earn them by creating and learning, such as 10P for the first login of the day and 30P for posting a Cuts clip.",
              )}
            </p>
            <div className="learn-actions">
              <button type="button" className="learn-secondary min-h-11" onClick={() => setStage("idle")}>
                {bt("닫기", "Close")}
              </button>
            </div>
          </div>
        ) : (
          <button type="button" className="learn-secondary min-h-11" disabled={submitting} onClick={beginEnroll}>
            {submitting ? bt("등록 중…", "Enrolling…") : bt("수강 등록하기", "Enroll")}
          </button>
        )}
        {notice && <p className="learn-small" role="status">{notice}</p>}
      </div>
    </article>
  );
}

function lessonTitle(lessonId: string): string | null {
  return LESSONS.find((lesson) => lesson.id === lessonId)?.title ?? null;
}

export function LearningClassesPage() {
  const bt = useBilingual("LearningClassesPage");
  const isKo = useI18n((state) => state.lang).startsWith("ko");
  const [searchParams, setSearchParams] = useSearchParams();
  const { data: session } = useSession();
  const learningStore = useLearningProgress();
  const enrollmentOwnerKey = session?.user?.id ?? "guest";
  const [enrollments, setEnrollments] = useState<ClassEnrollmentState>(() =>
    loadClassEnrollments(browserStorage(), enrollmentOwnerKey),
  );
  const [levelFilter, setLevelFilter] = useState<ClassLevelFilter>(() =>
    readInitialLevelFilter(searchParams),
  );

  useEffect(() => {
    setEnrollments(loadClassEnrollments(browserStorage(), enrollmentOwnerKey));
  }, [enrollmentOwnerKey]);
  const pointEvents = useCurrentOwnerAssetPointEvents();
  const balance = computeBalance(pointEvents, new Date());
  const [warning, setWarning] = useState("");
  const [guideAudioOpen, setGuideAudioOpen] = useState(false);
  const [overviewVideoOpen, setOverviewVideoOpen] = useState(false);
  const { level: experienceLevel, isExpert } = useStudioUiExperienceLevel();
  const [telemetryOpen, setTelemetryOpen] = useState(isExpert);

  useEffect(() => {
    setTelemetryOpen(isExpert);
  }, [isExpert]);

  useEffect(() => {
    document.title = isKo ? "클래스 · 툰스튜디오 아카데미" : "Classes · ToonStudio Academy";
  }, [isKo]);

  const selectLevelFilter = (nextLevel: ClassLevelFilter) => {
    setLevelFilter(nextLevel);
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (nextLevel === "all") next.delete("level");
        else next.set("level", nextLevel);
        return next;
      },
      { replace: true },
    );
  };

  const visibleProducts =
    levelFilter === "all"
      ? CLASS_PRODUCTS
      : CLASS_PRODUCTS.filter((product) => product.level === levelFilter);

  const handleExportClassesCsv = () => {
    const completedByClass: Record<string, number> = {};
    for (const product of visibleProducts) {
      completedByClass[product.id] = getClassLessonIds(product).filter(
        (id) => getLessonState(learningStore.progress, id) === "completed",
      ).length;
    }
    const csv = buildLearningClassesCsv(visibleProducts, enrollments, completedByClass);
    downloadLearningClassesCsv("toonstudio-learning-classes.csv", csv);
  };

  function persist(next: ClassEnrollmentState): boolean {
    setEnrollments(next);
    const saved = saveClassEnrollments(browserStorage(), next, enrollmentOwnerKey);
    setWarning(saved ? "" : learnStatusText("learn.status.classes.saveWarning", "수강 등록 기록을 이 기기에 저장하지 못했어요. 새로고침하면 등록 내역이 사라질 수 있어요."));
    return saved;
  }

  async function handleEnroll(product: ClassProduct): Promise<ClassEnrollResult> {
    const result = enrollInClass({
      enrollments,
      classId: product.id,
      userId: session?.user?.id ?? null,
    });
    if (result.kind === "enrolled") {
      const saved = persist(result.state);
      if (!saved && result.spendEventId) {
        refundClassPoints(result.spendEventId);
      }
    }
    return result;
  }

  function handleCancel(product: ClassProduct): number {
    const { state, refundedPoints } = cancelClassEnrollment({
      enrollments,
      classId: product.id,
    });
    persist(state);
    return refundedPoints;
  }

  const enrolledCount = CLASS_PRODUCTS.filter((product) => getActiveEnrollment(enrollments, product.id)).length;
  const freeClassCount = visibleProducts.filter((product) => product.pointPrice <= 0).length;
  const pointClassCount = visibleProducts.filter((product) => product.pointPrice > 0).length;
  const completedLinkedLessons = Array.from(new Set(visibleProducts.flatMap((product) => getClassLessonIds(product)))).filter(
    (id) => getLessonState(learningStore.progress, id) === "completed",
  ).length;

  return (
    <div
      data-testid="learning-classes-root"
      data-ui-experience={experienceLevel}
      className="learn-page learn-classes-page [word-break:keep-all]"
      lang={isKo ? "ko" : "en"}
    >
      <LearnSceneHead
        scene="calendar"
        title={bt("클래스", "Classes")}
        action={{ label: bt("무료 강좌", "Free lessons"), icon: Play, to: "/learn" }}
        more={[
          { id: "classes-csv", label: bt("커리큘럼·수강 현황 CSV", "Curriculum & enrollment CSV"), icon: Download, onSelect: handleExportClassesCsv },
          { id: "classes-school", label: bt("교육기관용 클래스룸", "Classroom for schools"), icon: GraduationCap, to: "/learn/classroom" },
        ]}
      />

      <LearnFilterRow
        label={bt("클래스 단계 필터", "Filter classes by level")}
        value={levelFilter}
        onChange={selectLevelFilter}
        options={[
          { id: "all", label: bt("전체", "All") },
          { id: "starter", label: bt(...LEVEL_LABELS.starter) },
          { id: "growing", label: bt(...LEVEL_LABELS.growing) },
          { id: "advanced", label: bt(...LEVEL_LABELS.advanced) },
        ]}
      />

      {warning && <p className="learn-caution" role="status">{warning}</p>}
      {enrolledCount > 0 && <p className="learn-small tabular-nums" role="status">{bt(`내 수강 클래스 ${enrolledCount}건 · 등록 내역은 이 브라우저에 저장돼요.`, `${enrolledCount} enrolled · saved in this browser.`)}</p>}

      <div className="learn-class-grid">
        {visibleProducts.map((product) => (
          <ClassCard
            key={product.id}
            product={product}
            enrolledAt={getActiveEnrollment(enrollments, product.id)?.enrolledAt ?? null}
            balance={balance}
            learningStore={learningStore}
            onEnroll={handleEnroll}
            onCancel={handleCancel}
          />
        ))}
      </div>

      <details
        data-testid="learning-classes-telemetry-disclosure"
        className="group/classes-telemetry mt-6 rounded-2xl border border-line bg-panel/50 px-3.5 py-1"
        open={telemetryOpen}
        onToggle={(event) => setTelemetryOpen(event.currentTarget.open)}
      >
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 text-sm font-semibold text-fg [word-break:keep-all] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent [&::-webkit-details-marker]:hidden">
          <span>{bt("클래스 구성 · 오디오 요약", "Class breakdown & audio summary")}</span>
          <ChevronDown
            size={16}
            aria-hidden="true"
            className="shrink-0 text-fg-2 transition-transform duration-150 group-open/classes-telemetry:rotate-180 motion-reduce:transition-none"
          />
        </summary>
        <div className="border-t border-line/70 pb-3 pt-2" {...{ [PAGE_EXTRAS_PANEL]: "" }}>
          <SurfaceTelemetryAudioHud
            testId="learning-classes-telemetry-hud"
            audioButtonTestId="learning-classes-audio-btn"
            active={telemetryOpen}
            title={bt("클래스 구성·등록 분포", "Class and enrollment breakdown")}
            summaryBadge={bt(`표시 ${visibleProducts.length}개`, `${visibleProducts.length} shown`)}
            locale={isKo ? "ko" : "en"}
            segments={[
              { id: "enrolled", label: bt("등록 과정", "Enrolled"), value: enrolledCount, unit: isKo ? "건" : undefined, tone: "good" },
              { id: "free", label: bt("무료 과정", "Free classes"), value: freeClassCount, unit: isKo ? "개" : undefined, tone: "accent" },
              { id: "point", label: bt("포인트 과정", "Point classes"), value: pointClassCount, unit: isKo ? "개" : undefined, tone: "cool" },
              { id: "done", label: bt("완료 연결 강좌", "Linked lessons done"), value: completedLinkedLessons, unit: isKo ? "개" : undefined, tone: "good" },
            ]}
          />
        </div>
      </details>

      <div className="mt-6">
        <AtelierPageVisualHero
          testId="learning-classes-visual-hero"
          imageSrc={CLASSES_HERO.src}
          imageAlt={bt(CLASSES_HERO.altKo, CLASSES_HERO.altEn)}
          eyebrow={bt("아카데미 클래스", "Academy classes")}
          title={bt("작품 완성까지 잇는 클래스", "Classes that take you to a finished work")}
          subtitle={bt("주차별 강좌와 실습을 무료·포인트로 수강해요.", "Weekly lessons and practice, free or with points.")}
          chips={[
            { label: bt("내 포인트", "My points"), value: formatPoints(balance) },
            { label: bt("표시 과정", "Shown"), value: bt(`${visibleProducts.length}개`, `${visibleProducts.length}`) },
            { label: bt("내 수강", "Enrolled"), value: bt(`${enrolledCount}건`, `${enrolledCount}`) },
          ]}
          disclosureLabel={bt("포인트는 활동으로 모아요 · 수강·기관 안내", "Points come from activity · enrollment and school info")}
          disclosureCount={5}
        >
          <p className="m-0">
            {bt("주차별 강좌와 실습 미션을 묶은 과정이며, 무료 또는 활동 포인트로 등록해요(현금 결제 없음·개별 강좌 상시 무료). 등록 없이도 강좌와 실습 미션은 그대로 이용할 수 있어요.", "Each class bundles weekly lessons and practice missions. Enroll for free or with activity points (no cash payments, and single lessons are always free). You can use the lessons and missions without enrolling.")}
          </p>
          <p className="m-0">
            {bt("활동으로만 쌓이며 하루 첫 로그인 10P, 컷츠 클립 게시 30P처럼 모아 써요. 수강을 취소하면 그대로 돌려받아요.", "Points come only from activity, such as 10P for the first login of the day and 30P for posting a Cuts clip. Cancel a class and you get them back.")}
          </p>
          <p className="m-0">
            {bt("개인 수강 과정이에요. 교육기관용 설계 도구는", "These classes are for individual learners. Planning tools for schools are in the")}{" "}
            <Link className="inline-flex min-h-11 items-center underline underline-offset-4" to="/learn/classroom">{bt("클래스룸(교육기관)", "Classroom (for schools)")}</Link>{bt("에서 열 수 있어요.", ".")}
          </p>
          <div className="flex flex-wrap gap-2 pt-1">
            <button
              type="button"
              data-testid="learning-classes-guide-audio-toggle"
              aria-pressed={guideAudioOpen}
              onClick={() => setGuideAudioOpen((open) => !open)}
              className={`${HERO_MEDIA_BTN_CLASS} ${guideAudioOpen ? "border-accent/60 bg-accent-soft text-accent" : "border-line bg-card text-fg hover:border-accent"}`}
            >
              <Headphones size={14} aria-hidden="true" />
              <span>{bt(CLASSES_AUDIO_GUIDE.titleKo, CLASSES_AUDIO_GUIDE.titleEn)}</span>
            </button>
            <button
              type="button"
              data-testid="learning-classes-overview-video-toggle"
              aria-pressed={overviewVideoOpen}
              onClick={() => setOverviewVideoOpen((open) => !open)}
              className={`${HERO_MEDIA_BTN_CLASS} ${overviewVideoOpen ? "border-accent/60 bg-accent-soft text-accent" : "border-line bg-card text-fg hover:border-accent"}`}
            >
              <Film size={14} aria-hidden="true" />
              <span>{bt(`${CLASSES_VIDEO_OVERVIEW.titleKo} (${CLASSES_VIDEO_OVERVIEW.durationLabel})`, `${CLASSES_VIDEO_OVERVIEW.titleEn} (${CLASSES_VIDEO_OVERVIEW.durationLabel})`)}</span>
            </button>
          </div>
          {guideAudioOpen ? (
            <div className="rounded-xl bg-card p-2.5">
              <audio controls preload="none" src={CLASSES_AUDIO_GUIDE.src} aria-label={bt(CLASSES_AUDIO_GUIDE.titleKo, CLASSES_AUDIO_GUIDE.titleEn)} className="w-full">
                <track kind="captions" src={CLASSES_AUDIO_GUIDE.captionsSrc} srcLang="ko" label={bt("한국어 자막", "Korean captions")} default />
              </audio>
            </div>
          ) : null}
          {overviewVideoOpen ? (
            <div className="rounded-xl bg-card p-2.5">
              <video controls playsInline preload="none" poster={CLASSES_VIDEO_OVERVIEW.posterSrc} src={CLASSES_VIDEO_OVERVIEW.videoSrc} aria-label={bt(CLASSES_VIDEO_OVERVIEW.titleKo, CLASSES_VIDEO_OVERVIEW.titleEn)} className={`aspect-video w-full rounded-lg bg-panel object-cover ${THUMB_OUTLINE_CLASS}`}>
                <track kind="captions" src={EMPTY_CAPTIONS_VTT} srcLang={isKo ? "ko" : "en"} label={bt("자막", "Captions")} />
              </video>
            </div>
          ) : null}
        </AtelierPageVisualHero>
      </div>

    </div>
  );
}
