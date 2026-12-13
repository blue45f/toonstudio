import { WorkflowIllustration } from "@/shared/components/site-experience/WorkflowIllustration";
import type { WorkflowVisual } from "@/shared/components/site-experience/workflow-illustration";
import {
  ArrowRight,
  BookOpen,
  Boxes,
  Brush,
  Clock3,
  FileOutput,
  PackageCheck,
  Search,
  Workflow,
  type LucideIcon,
} from "lucide-react";
import { motion, useReducedMotion } from "motion/react";

import { useSession } from "@/domains/auth/public/session/auth-session-store";
import { useTabManuscript } from "@/domains/creator/public/manuscript-return";
import Link from "@/shared/navigation/router-link";
import { useApp } from "@/shared/lib/store";
import { useI18n } from "@/shared/lib/i18n";
import {
  PRODUCT_START_DESTINATIONS,
  resolveProductLocale,
  type ProductStartDestinationId,
} from "@/shared/lib/product-identity";
import { useUi } from "@/shared/lib/ui-store";
import {
  translateBilingualValueForActiveLocale,
  useBilingualI18nRevision,
} from "@/shared/lib/i18n-bilingual-copy";

const bi = <TKo, TEn>(ko: TKo, en: TEn): TKo =>
  translateBilingualValueForActiveLocale("ProductIntentStart", ko, en);

interface IntentVisual {
  readonly icon: LucideIcon;
  readonly kind: WorkflowVisual;
}

const INTENT_VISUALS: Record<ProductStartDestinationId, IntentVisual> = {
  plan: { icon: BookOpen, kind: "plan" },
  draw: { icon: Brush, kind: "create" },
  "three-d": { icon: Boxes, kind: "create" },
  assets: { icon: PackageCheck, kind: "assets" },
  collaborate: { icon: Workflow, kind: "collaborate" },
  publish: { icon: FileOutput, kind: "publish" },
};

const COPY = {
  ko: {
    eyebrow: "작업실 바로가기",
    title: "오늘은 어디부터 시작할까요?",
    hint: "회차별 마감은 연재 관리에서, 원고 파일은 검수·내보내기에서 확인하세요.",
    search: "프로젝트·컷·도구·소재를 바로 찾기",
    recent: "이 탭에서 열었던 원고",
    resume: "원고 이어 그리기",
    resumeBody: "마지막에 열어 본 원고로 돌아가요.",
    fallback: "작업 홈 열기",
    fallbackBody: "작품을 고르고 회차, 검수와 내보내기로 이동해요.",
    all: "내 작업 보기",
  },
  en: {
    eyebrow: "Studio shortcuts",
    title: "What would you like to work on?",
    hint: "Find deadlines in Manage series and prepare files in Review & export.",
    search: "Find projects, panels, tools and assets",
    recent: "Last page in this tab",
    resume: "Continue drawing",
    resumeBody: "Go back to the page you last opened.",
    fallback: "Open work home",
    fallbackBody: "Choose a work to see episodes, review pages and export files.",
    all: "My work",
  },
} as const;

export function ProductIntentStart({ headingId = "product-intent-title" }: { headingId?: string }) {
  useBilingualI18nRevision();
  const language = useI18n((state) => state.lang);
  const locale = resolveProductLocale(language);
  const copy = bi((COPY).ko, (COPY).en);
  const openSearch = useUi((state) => state.openCommandPalette);
  const prefersReducedMotion = useReducedMotion();
  const { data, ready, status } = useSession();
  const userId = useApp((state) => state.userId);
  const sameOwner = status === "authenticated"
    ? data.user.id === userId
    : status === "unauthenticated" && userId === null;
  // 계정과 탭이 맞는 실제 원고만 이어 그리기로 표시한다.
  const manuscript = useTabManuscript(userId, ready && sameOwner);

  return (
    <section className="cf-intent cf-intent-visual" lang={locale} aria-labelledby={headingId}>
      <div className="cf-intent-main">
        <p className="cf-intent-eyebrow">{copy.eyebrow}</p>
        <h2 id={headingId} tabIndex={-1}>{copy.title}</h2>
        <p className="cf-intent-hint">{copy.hint}</p>

        <button type="button" className="cf-intent-search" onClick={openSearch}>
          <Search size={18} aria-hidden="true" />
          <span>{copy.search}</span>
        </button>

        <nav className="cf-intent-visual-nav" aria-label={copy.title}>
          {PRODUCT_START_DESTINATIONS.map((destination, index) => {
            const visual = INTENT_VISUALS[destination.id];
            const Icon = visual.icon;
            return (
              <motion.div
                key={destination.id}
                className="cf-intent-motion-card"
                initial={false}
                transition={{ duration: 0.2, delay: index * 0.015, ease: [0.16, 1, 0.3, 1] }}
                whileHover={prefersReducedMotion ? undefined : { y: -4 }}
              >
                <Link href={destination.href} prefetch={false}>
                  <span className="cf-intent-card-media" aria-hidden="true">
                    <WorkflowIllustration kind={visual.kind} decorative sizes="(max-width: 600px) 40vw, 200px" />
                    <span className="cf-intent-card-icon"><Icon size={18} /></span>
                  </span>
                  <span className="cf-intent-card-copy">
                    <strong>{bi((destination.label).ko, (destination.label).en)}</strong>
                    <small>{bi((destination.description).ko, (destination.description).en)}</small>
                  </span>
                  <ArrowRight size={15} aria-hidden="true" />
                </Link>
              </motion.div>
            );
          })}
        </nav>
      </div>
      <aside>
        <div className="cf-intent-recent">
          <p><Clock3 size={16} aria-hidden="true" />{manuscript ? copy.recent : copy.all}</p>
          <Link className="cf-recent-card grid gap-1.5" href={manuscript ?? "/home"} prefetch={false}>
            <strong>{manuscript ? copy.resume : copy.fallback}</strong>
            <span>{manuscript ? copy.resumeBody : copy.fallbackBody}</span>
            <ArrowRight size={18} aria-hidden="true" />
          </Link>
          {manuscript ? (
            <Link className="cf-link inline-flex min-h-11 items-center gap-1.5" href="/studio">
              {copy.all}
              <ArrowRight size={15} aria-hidden="true" />
            </Link>
          ) : null}
        </div>
      </aside>
    </section>
  );
}
