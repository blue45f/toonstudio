import { ChevronDown, Download, Link2 } from "lucide-react";
import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";

import { useAccountGate } from "@/domains/auth/public/account-gate";
import { useSession } from "@/domains/auth/public/session/auth-session-store";
import { computeBalance, useCurrentOwnerAssetPointEvents } from "@/domains/account/public/asset-points";
import { AtelierPageVisualHero } from "@/shared/components/AtelierPageVisualHero";
import { SurfaceTelemetryAudioHud } from "@/shared/components/SurfaceTelemetryAudioHud";
import { copyText } from "@/shared/lib/copy-text";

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

const LEVEL_LABELS: Readonly<Record<LearningLevel, string>> = {
  starter: "처음 시작",
  growing: "기초를 익힌 뒤",
  advanced: "완성·게시 단계",
};

function browserStorage(): Storage | null {
  return typeof window === "undefined" ? null : window.localStorage;
}

function lessonUrl(id: string): string {
  return `/learn/lessons/${encodeURIComponent(id)}`;
}

function formatEnrolledDate(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? "" : date.toLocaleDateString("ko-KR");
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
  const { ensureAccount } = useAccountGate();
  const [stage, setStage] = useState<FlowStage>("idle");
  const [submitting, setSubmitting] = useState(false);
  const [shortage, setShortage] = useState<{ balance: number; pointPrice: number } | null>(null);
  const [notice, setNotice] = useState("");
  const lessonIds = getClassLessonIds(product);
  const lessonsDone = lessonIds.filter((id) => getLessonState(learningStore.progress, id) === "completed").length;
  const enrolledDate = enrolledAt ? formatEnrolledDate(enrolledAt) : "";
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
          ? `${formatPoints(result.pointPricePaid)}를 사용해 수강 등록이 완료됐어요.`
          : "무료로 수강 등록이 완료됐어요.",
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
        ? `수강을 취소하고 ${formatPoints(refundedPoints)}를 돌려받았어요.`
        : "수강을 취소했어요.",
    );
  }

  return (
    <article className="learn-class-card" aria-labelledby={`class-${product.id}-title`}>
      <div className="learn-class-card-top">
        <span className="learn-tag">{LEVEL_LABELS[product.level]}</span>
        <span className="learn-small">{product.instructor}</span>
      </div>
      <h2 id={`class-${product.id}-title`}>{product.title}</h2>

      <details className="group mt-3 rounded-xl border border-line bg-panel/70 px-3 py-1 [word-break:keep-all]">
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 text-xs font-semibold text-fg-2 [&::-webkit-details-marker]:hidden focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
          <span className="inline-flex items-center gap-2">
            <span>클래스 소개 · 기대 결과</span>
            <span className="rounded-md border border-line bg-card px-1.5 py-0.5 font-mono text-[11px] font-semibold text-accent tabular-nums">
              {product.outcomes.length}
            </span>
          </span>
          <ChevronDown size={15} aria-hidden="true" className="shrink-0 transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none" />
        </summary>
        <div className="grid gap-2 border-t border-line/70 py-3 text-sm leading-relaxed text-fg-2">
          <p className="learn-class-summary">{product.summary}</p>
          <h3 className="m-0 mt-1 text-sm font-bold text-fg">이 클래스를 마치면</h3>
          <ul className="learn-class-outcomes">
            {product.outcomes.map((outcome) => <li key={outcome}>{outcome}</li>)}
          </ul>
        </div>
      </details>

      <h3 className="tabular-nums">커리큘럼 · {product.curriculum.length}주</h3>
      <ol className="learn-class-curriculum">
        {product.curriculum.map((week) => (
          <li key={week.week}>
            <span className="learn-class-week tabular-nums">W{String(week.week).padStart(2, "0")}</span>
            <div>
              <strong>{week.title}</strong>
              <div className="learn-class-lessons">
                {week.lessonIds.map((lessonId) => {
                  const lesson = learningStore.progress.lessons[lessonId];
                  const title = lessonTitle(lessonId);
                  return title ? (
                    <Link key={lessonId} className="inline-flex min-h-11 items-center" to={lessonUrl(lessonId)}>
                      {title}{lesson?.completed ? " · 완료" : ""}
                    </Link>
                  ) : null;
                })}
              </div>
            </div>
          </li>
        ))}
      </ol>

      <details className="group mt-3 rounded-xl border border-line bg-panel/70 px-3 py-1 [word-break:keep-all]">
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 text-xs font-semibold text-fg-2 [&::-webkit-details-marker]:hidden focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
          <span className="inline-flex items-center gap-2">
            <span>주차별 상세 설명 보기</span>
            <span className="rounded-md border border-line bg-card px-1.5 py-0.5 font-mono text-[11px] font-semibold text-accent tabular-nums">
              {product.curriculum.length}
            </span>
          </span>
          <ChevronDown size={15} aria-hidden="true" className="shrink-0 transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none" />
        </summary>
        <ul className="m-0 grid list-none gap-2 border-t border-line/70 py-3 p-0 text-xs leading-relaxed text-fg-2">
          {product.curriculum.map((week) => (
            <li key={week.week} className="grid gap-0.5">
              <strong className="font-semibold text-fg tabular-nums">
                W{String(week.week).padStart(2, "0")} · {week.title}
              </strong>
              <p className="m-0 text-fg-2">{week.summary}</p>
            </li>
          ))}
        </ul>
      </details>

      <p className="learn-class-progress" role="status">
        연결 강좌 {lessonsDone}/{lessonIds.length} 완료 — 등록 없이도 강좌와 실습 미션은 그대로 이용할 수 있어요.
      </p>

      <div className="learn-class-buybox">
        <div className="learn-class-price">
          <strong>{isFree ? "무료" : formatPoints(product.pointPrice)}</strong>
          <span className="learn-class-price-note">{isFree ? "포인트 없이 바로 등록" : "활동 포인트로 등록"}</span>
        </div>

        {enrolledAt ? (
          <div className="learn-class-enrolled">
            <p role="status">수강 중{enrolledDate ? ` · ${enrolledDate} 등록` : ""}</p>
            <button type="button" className="learn-secondary min-h-11" onClick={handleCancel}>수강 취소</button>
          </div>
        ) : stage === "confirming" ? (
          <div className="learn-class-confirm" role="group" aria-label={`${product.title} 등록 확인`}>
            <p>
              등록하면 <strong>{formatPoints(product.pointPrice)}</strong>가 차감돼요.
              현재 잔액 {formatPoints(balance)} → 등록 후 {formatPoints(balance - product.pointPrice)}.
              현금 결제는 없어요.
            </p>
            <div className="learn-actions">
              <button type="button" className="learn-primary min-h-11" disabled={submitting} onClick={() => void submitEnroll()}>
                {submitting ? "등록 중…" : "포인트 사용하고 등록"}
              </button>
              <button type="button" className="learn-secondary min-h-11" disabled={submitting} onClick={() => setStage("idle")}>
                돌아가기
              </button>
            </div>
          </div>
        ) : stage === "insufficient" ? (
          <div className="learn-class-confirm" role="group" aria-label={`${product.title} 포인트 부족 안내`}>
            <p>
              포인트가 <strong>{formatPoints(missingPoints)}</strong> 부족해요.
              필요 {formatPoints(product.pointPrice)} · 현재 잔액 {formatPoints(shortageBalance)}.
            </p>
            <p>
              포인트는 현금으로 살 수 없고 활동으로만 모을 수 있어요.
              하루 첫 로그인 10P, 컷츠 클립 게시 30P처럼 작품 활동과 학습을 이어 가면 쌓여요.
            </p>
            <div className="learn-actions">
              <button type="button" className="learn-secondary min-h-11" onClick={() => setStage("idle")}>
                닫기
              </button>
            </div>
          </div>
        ) : (
          <button type="button" className="learn-primary min-h-11" disabled={submitting} onClick={beginEnroll}>
            {submitting ? "등록 중…" : "수강 등록하기"}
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
  const [copiedClassesUrl, setCopiedClassesUrl] = useState(false);

  useEffect(() => {
    setEnrollments(loadClassEnrollments(browserStorage(), enrollmentOwnerKey));
  }, [enrollmentOwnerKey]);
  const pointEvents = useCurrentOwnerAssetPointEvents();
  const balance = computeBalance(pointEvents, new Date());
  const [warning, setWarning] = useState("");

  useEffect(() => { document.title = "클래스 · 툰스튜디오 아카데미"; }, []);

  const selectLevelFilter = (nextLevel: ClassLevelFilter) => {
    setLevelFilter(nextLevel);
    setCopiedClassesUrl(false);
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

  const handleCopyClassesUrl = async () => {
    const routerQuery = searchParams.toString();
    const query = routerQuery ? `?${routerQuery}` : window.location.search;
    const ok = await copyText(`${window.location.origin}/learn/classes${query}`);
    setCopiedClassesUrl(ok);
  };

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
    <div className="learn-page learn-classes-page" lang="ko">
      <header className="learn-lesson-header [word-break:keep-all]">
        <h1>강좌에서 끝내지 않고,<br />완성까지 가는 클래스.</h1>
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
          <div role="group" aria-label="클래스 단계 필터" className="flex flex-wrap gap-1.5">
            {(
              [
                { id: "all" as const, label: "전체 단계" },
                { id: "starter" as const, label: LEVEL_LABELS.starter },
                { id: "growing" as const, label: LEVEL_LABELS.growing },
                { id: "advanced" as const, label: LEVEL_LABELS.advanced },
              ]
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                aria-pressed={levelFilter === opt.id}
                onClick={() => selectLevelFilter(opt.id)}
                className={`min-h-11 rounded-full border px-3.5 text-xs font-semibold transition-colors ${
                  levelFilter === opt.id ? "border-accent bg-accent text-on-accent" : "border-line bg-panel text-fg-2 hover:text-fg"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={() => void handleCopyClassesUrl()} className="learn-secondary inline-flex min-h-11 items-center gap-1.5 px-3 text-xs font-semibold">
              <Link2 className="size-4" aria-hidden="true" />
              {copiedClassesUrl ? "클래스 주소 복사됨" : "클래스 주소 복사"}
            </button>
            <button type="button" onClick={handleExportClassesCsv} className="learn-secondary inline-flex min-h-11 items-center gap-1.5 px-3 text-xs font-semibold">
              <Download className="size-4" aria-hidden="true" />
              커리큘럼·수강 현황 CSV
            </button>
          </div>
        </div>
      </header>

      <div className="my-5">
        <AtelierPageVisualHero
          testId="learning-classes-visual-hero"
          imageSrc="/brand/atelier-page-heroes/hero-learn-classes.webp"
          imageAlt="주차별 웹툰 수업과 실습을 정리한 클래스 안내 일러스트"
          eyebrow="아카데미 클래스"
          title="작품 완성까지 잇는 클래스"
          subtitle="주차별 강좌와 실습을 무료·포인트로 수강해요."
          chips={[
            { label: "내 포인트", value: formatPoints(balance) },
            { label: "표시 과정", value: `${visibleProducts.length}개` },
            { label: "내 수강", value: `${enrolledCount}건` },
          ]}
          disclosureLabel="포인트는 활동으로 모아요 · 수강·기관 안내"
          disclosureCount={3}
        >
          <p className="m-0">
            주차별 강좌와 실습 미션을 묶은 과정이며, 무료 또는 활동 포인트로 등록해요(현금 결제 없음·개별 강좌 상시 무료).
          </p>
          <p className="m-0">
            활동으로만 쌓이며 하루 첫 로그인 10P, 컷츠 클립 게시 30P처럼 모아 써요. 수강을 취소하면 그대로 돌려받아요.
          </p>
          <p className="m-0">
            개인 수강 과정이에요. 교육기관용 설계 도구는{" "}
            <Link className="inline-flex min-h-11 items-center underline underline-offset-4" to="/learn/classroom">클래스룸(교육기관)</Link>에서 열 수 있어요.
          </p>
        </AtelierPageVisualHero>
      </div>

      <SurfaceTelemetryAudioHud
        testId="learning-classes-telemetry-hud"
        title="클래스 구성·등록 분포"
        summaryBadge={`표시 ${visibleProducts.length}개`}
        locale="ko"
        segments={[
          { id: "enrolled", label: "등록 과정", value: enrolledCount, unit: "건", tone: "good" },
          { id: "free", label: "무료 과정", value: freeClassCount, unit: "개", tone: "accent" },
          { id: "point", label: "포인트 과정", value: pointClassCount, unit: "개", tone: "cool" },
          { id: "done", label: "완료 연결 강좌", value: completedLinkedLessons, unit: "개", tone: "good" },
        ]}
      />

      {warning && <p className="learn-caution" role="status">{warning}</p>}
      {enrolledCount > 0 && <p className="learn-small" role="status">내 수강 클래스 {enrolledCount}건 · 등록 내역은 이 브라우저에 저장돼요.</p>}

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

      <section className="learn-banner [word-break:keep-all]">
        <div>
          <h2>먼저 무료 강좌로 시작해 보세요.</h2>
          <details className="group mt-1">
            <summary className="inline-flex min-h-11 cursor-pointer list-none items-center gap-1.5 text-xs font-semibold text-fg-2 [&::-webkit-details-marker]:hidden">
              <span>무료 강좌 이용 안내</span>
              <ChevronDown size={14} aria-hidden="true" className="shrink-0 transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none" />
            </summary>
            <p className="m-0 text-sm text-fg-2">클래스의 모든 연결 강좌는 무료로 열려 있어요. 진도를 쌓으며 포인트도 함께 모아 보세요.</p>
          </details>
        </div>
        <Link className="learn-secondary inline-flex min-h-11 items-center" to="/learn">전체 강좌 보기 →</Link>
      </section>
    </div>
  );
}
