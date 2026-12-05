import { ArrowRight, Check, CheckCircle2, Compass, FileSpreadsheet, Footprints, FolderOpen, LifeBuoy, Link2, Palette } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { useLocation, useSearchParams } from "react-router-dom";

import { AuthForm } from "@/domains/auth/public/account-auth-form";
import {
  STUDIO_QUICK_START_UNSAVED_HREF,
  useStudioQuickStartLink,
} from "@/domains/creator/public/studio-quick-start";
import { useSession } from "@/domains/auth/public/session/auth-session-store";
import { startGuestSession } from "@/domains/auth/public/session/guest-session";
import { SiteLinkCard } from "@/domains/legal/public/site-link-card";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import Link from "@/shared/navigation/router-link";
import { useDocumentTitle } from "@/shared/seo/use-document-title";

import { STUDIO_PROJECT_LIBRARY_STORAGE_KEY_FOR_PORTABILITY } from "./account-data-portability";
import { AuthSplitLayout } from "./AuthSplitLayout";

export type AuthEntryMode = "login" | "signup";

interface EntryDestination {
  readonly href: string;
  readonly icon: LucideIcon;
  readonly title: readonly [string, string];
  readonly description: readonly [string, string];
}

interface LocalStoredProjectSummary {
  readonly id?: string;
  readonly title?: string;
  readonly kind?: string;
  readonly templateId?: string;
  readonly updatedAt?: string | number;
}

/** 오픈 리다이렉트 방지를 위해 내부 단일 슬래시 경로만 허용하고 인증 루프 경로는 제외한다. */
export function sanitizeAuthReturnPath(raw: string | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed.startsWith("/") || trimmed.startsWith("//") || trimmed.startsWith("/\\")) return null;
  if (trimmed.startsWith("/auth/")) return null;
  return trimmed;
}

export function escapeAuthAuditCsvCell(raw: string): string {
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export function buildGuestStorageAuditCsv(
  exportedAt: string,
  entryMode: AuthEntryMode,
  returnPath: string | null,
  projects: readonly LocalStoredProjectSummary[],
): string {
  const rows: string[][] = [
    ["section", "id", "title", "kind", "templateId", "updatedAt"],
    ["meta", entryMode, returnPath ?? "", "local-browser-audit", "", exportedAt],
  ];
  for (const proj of projects) {
    rows.push([
      "localProject",
      String(proj.id ?? ""),
      String(proj.title ?? ""),
      String(proj.kind ?? ""),
      String(proj.templateId ?? ""),
      proj.updatedAt !== undefined ? String(proj.updatedAt) : "",
    ]);
  }
  return `\uFEFF${rows.map((cols) => cols.map(escapeAuthAuditCsvCell).join(",")).join("\r\n")}`;
}

function readLocalStoredProjects(): readonly LocalStoredProjectSummary[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(STUDIO_PROJECT_LIBRARY_STORAGE_KEY_FOR_PORTABILITY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as { readonly projects?: unknown };
    return Array.isArray(parsed.projects) ? (parsed.projects as readonly LocalStoredProjectSummary[]) : [];
  } catch {
    return [];
  }
}

/** 새 탭·스크립트 실패 때 "바로 그리기"가 대신 가는 곳. 홈 히어로와 같이 시작 화면으로 보낸다. */
const QUICK_DRAW_FALLBACK_HREF = "/create";

const WITHOUT_SIGN_IN: readonly EntryDestination[] = [
  {
    href: "/discover",
    icon: Compass,
    title: ["작품 탐색", "Discover stories"],
    description: ["요일 연재와 평점 높은 작품을 둘러봐요.", "Browse weekly serials and top-rated stories."],
  },
  {
    href: "/help",
    icon: LifeBuoy,
    title: ["도움말", "Help center"],
    description: ["계정과 저장, 복구 방법을 확인해요.", "Check how accounts, saving and recovery work."],
  },
];

function QuickDrawCard() {
  const bt = useBilingual("AuthEntryPage");
  const quickDraw = useStudioQuickStartLink("webtoon");
  const noticeId = useId();
  return (
    <div>
      <SiteLinkCard
        href={QUICK_DRAW_FALLBACK_HREF}
        prefetch={false}
        icon={Palette}
        layout="compact"
        title={bt("바로 그리기", "Start drawing")}
        description={quickDraw.state === "starting"
          ? bt("새 웹툰을 여는 중…", "Opening a new webtoon…")
          : bt("새 웹툰 원고를 바로 열고 이 기기에 저장하며 그려요.", "Opens a new webtoon right away and saves on this device.")}
        aria-busy={quickDraw.state === "starting" ? true : undefined}
        aria-describedby={quickDraw.state === "blocked" ? noticeId : undefined}
        onClick={quickDraw.onClick}
        onMouseEnter={quickDraw.warm}
        onFocus={quickDraw.warm}
        onTouchStart={quickDraw.warm}
      />
      {quickDraw.state === "blocked" ? (
        <p id={noticeId} role="alert" className="mt-2 rounded-xl border border-line bg-panel p-3 text-sm leading-6 text-fg break-keep">
          <span className="block">
            {bt(
              "이 브라우저에 새 작품을 저장하지 못했어요. 저장 공간과 브라우저 설정을 확인한 뒤 다시 눌러 주세요.",
              "This browser could not save a new project. Check storage and browser settings, then try again.",
            )}
          </span>
          <Link
            href={STUDIO_QUICK_START_UNSAVED_HREF}
            className="mt-1 inline-flex min-h-11 items-center gap-1 font-semibold text-accent underline underline-offset-4"
          >
            {bt("저장 없이 그려 보기", "Draw without saving")}
            <ArrowRight size={14} aria-hidden="true" />
          </Link>
        </p>
      ) : null}
    </div>
  );
}

function AuthFormSkeleton({ label }: { readonly label: string }) {
  return (
    <div role="status" aria-label={label} aria-busy="true" className="animate-pulse motion-reduce:animate-none">
      <div className="size-11 rounded-xl bg-raised" />
      <div className="mt-4 h-8 w-3/4 rounded-lg bg-raised" />
      <div className="mt-3 h-4 w-full rounded bg-raised" />
      <div className="mt-8 h-11 rounded-xl bg-raised" />
      <div className="mt-4 h-12 rounded-xl bg-raised" />
      <div className="mt-3 h-12 rounded-xl bg-raised" />
      <div className="mt-5 h-12 rounded-xl bg-raised" />
    </div>
  );
}

export function AuthEntryPage({ mode }: { readonly mode: AuthEntryMode }) {
  const bt = useBilingual("AuthEntryPage");
  const { ready, status } = useSession();
  const [searchParams] = useSearchParams();
  const location = useLocation();
  const safeNextPath = sanitizeAuthReturnPath(searchParams.get("next") ?? searchParams.get("returnTo"));
  const [copiedLink, setCopiedLink] = useState(false);
  const copyTimerRef = useRef<number | undefined>(undefined);
  const previewTitleId = useId();
  const signup = mode === "signup";

  useEffect(() => () => window.clearTimeout(copyTimerRef.current), []);
  useDocumentTitle(signup ? bt("회원가입", "Sign up") : bt("로그인", "Sign in"));

  const handleCopyEntryLink = () => {
    const shareUrl = `${window.location.origin}${location.pathname}${location.search}`;
    void navigator.clipboard?.writeText?.(shareUrl);
    setCopiedLink(true);
    window.clearTimeout(copyTimerRef.current);
    copyTimerRef.current = window.setTimeout(() => setCopiedLink(false), 2200);
  };

  const handleExportLocalAuditCsv = () => {
    const nowIso = new Date().toISOString();
    const projects = readLocalStoredProjects();
    const csv = buildGuestStorageAuditCsv(nowIso, mode, safeNextPath, projects);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `toonstudio-local-projects-audit-${nowIso.slice(0, 10)}.csv`;
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <AuthSplitLayout>
      {status === "authenticated" ? (
        <div>
          <span className="grid size-11 place-items-center rounded-xl bg-good/10 text-good">
            <CheckCircle2 size={22} aria-hidden="true" />
          </span>
          <h1 className="mt-4 font-display text-[1.65rem] font-semibold leading-snug tracking-[-0.025em] text-fg [word-break:keep-all]">
            {bt("이미 로그인되어 있어요", "You're already signed in")}
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-fg-2 [word-break:keep-all]">
            {bt("스튜디오에서 작업하던 작품을 다시 열거나 새로 시작할 수 있어요.", "Reopen a work in progress or start something new in Studio.")}
          </p>
          {safeNextPath ? (
            <div className="mt-4">
              <Link
                href={safeNextPath}
                data-testid="auth-continue-to-next"
                className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11 gap-1.5" })}
              >
                {bt("원래 보던 화면으로 돌아가기", "Return to previous page")}
                <ArrowRight size={15} aria-hidden="true" />
              </Link>
            </div>
          ) : null}
          <nav aria-label={bt("로그인 후 이동", "After signing in")} className="mt-6">
            <Link href="/studio" className={buttonClass({ size: "md", className: "min-h-11 w-full justify-between sm:w-auto sm:gap-6" })}>
              {bt("스튜디오 열기", "Open Studio")}
              <ArrowRight size={17} aria-hidden="true" />
            </Link>
            <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-line pt-2">
              <Link href="/studio/new" className="inline-flex min-h-11 items-center gap-2 rounded-sm text-sm font-semibold text-fg-2 outline-none hover:text-accent focus-visible:ring-2 focus-visible:ring-accent">
                <Palette size={16} aria-hidden="true" />
                {bt("새 작품 만들기", "Create a new work")}
              </Link>
              <Link href="/my" className="inline-flex min-h-11 items-center rounded-sm text-sm font-semibold text-fg-2 outline-none hover:text-accent focus-visible:ring-2 focus-visible:ring-accent">
                {bt("내 공간", "My Space")}
              </Link>
            </div>
          </nav>
        </div>
      ) : !ready ? (
        <AuthFormSkeleton label={bt("세션을 확인하고 있어요", "Checking your session")} />
      ) : (
        <>
          {safeNextPath ? (
            <p
              data-testid="auth-return-destination"
              className="mb-4 rounded-xl border border-line bg-panel px-3.5 py-2.5 text-xs leading-relaxed text-fg-2 [word-break:keep-all]"
            >
              {bt(
                `로그인 후 원래 요청한 화면(${safeNextPath})으로 이어서 이동할 수 있어요.`,
                `After signing in, you can continue directly to ${safeNextPath}.`,
              )}
            </p>
          ) : null}
          <AuthForm variant="page" initialMode={mode} />
          <section aria-labelledby={previewTitleId} className="mt-10 border-t border-line pt-7">
            <h2 id={previewTitleId} className="font-display text-base font-bold tracking-[-0.01em] text-fg [word-break:keep-all]">
              {bt("로그인 없이 바로 해 볼 수 있어요", "Things you can do right away")}
            </h2>
            <div className="mt-4 grid gap-2.5">
              <SiteLinkCard
                href="/home"
                prefetch={false}
                icon={Footprints}
                layout="compact"
                title={bt("게스트로 시작하기", "Continue as guest")}
                description={bt("계정 없이 작업 홈에서 둘러봐요.", "Look around the work home without an account.")}
                onClick={() => { startGuestSession(); }}
              />
              <QuickDrawCard />
              {WITHOUT_SIGN_IN.map((destination) => (
                <SiteLinkCard
                  key={destination.href}
                  href={destination.href}
                  icon={destination.icon}
                  layout="compact"
                  title={bt(...destination.title)}
                  description={bt(...destination.description)}
                />
              ))}
            </div>
            <p className="mt-4 flex items-center gap-2 text-xs leading-relaxed text-fg-3 [word-break:keep-all]">
              <FolderOpen size={14} aria-hidden="true" className="shrink-0" />
              {bt("로그인 전 작업은 이 브라우저에 저장돼요. 기기를 바꾸기 전에는 파일로 내보내 두세요.", "Work before signing in stays in this browser. Export it before switching devices.")}
            </p>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <button
                type="button"
                data-testid="auth-export-local-audit-csv"
                onClick={handleExportLocalAuditCsv}
                className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11 gap-1.5 text-xs" })}
              >
                <FileSpreadsheet size={14} aria-hidden="true" />
                {bt("브라우저 작업 목록 CSV", "Export browser project list CSV")}
              </button>
              <button
                type="button"
                data-testid="auth-copy-entry-link"
                onClick={handleCopyEntryLink}
                className={buttonClass({ variant: "ghost", size: "sm", className: "min-h-11 gap-1.5 text-xs" })}
              >
                {copiedLink ? <Check size={14} className="text-good" aria-hidden="true" /> : <Link2 size={14} aria-hidden="true" />}
                {copiedLink ? bt("주소 복사됨", "Link copied") : bt("진입 주소 복사", "Copy sign-in link")}
              </button>
            </div>
          </section>
        </>
      )}
    </AuthSplitLayout>
  );
}
