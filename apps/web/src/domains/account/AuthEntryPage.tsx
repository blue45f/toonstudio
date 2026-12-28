import { ArrowRight, Check, CheckCircle2, ChevronDown, Compass, FileSpreadsheet, FolderOpen, Home, LifeBuoy, Link2, Palette } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";

import { AuthForm } from "@/domains/auth/public/account-auth-form";
import {
  STUDIO_QUICK_START_UNSAVED_HREF,
  useStudioQuickStartLink,
} from "@/domains/creator/public/studio-quick-start";
import { useSession } from "@/domains/auth/public/session/auth-session-store";
import { startGuestSession } from "@/domains/auth/public/session/guest-session";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import Link from "@/shared/navigation/router-link";
import { useDocumentTitle } from "@/shared/seo/use-document-title";

import { STUDIO_PROJECT_LIBRARY_STORAGE_KEY_FOR_PORTABILITY } from "./account-data-portability";
import { AuthSplitLayout } from "./AuthSplitLayout";
import "./auth-entry.css";
import { type AuthEntryMode, type LocalStoredProjectSummary, buildGuestStorageAuditCsv, sanitizeAuthReturnPath } from "./auth-entry-audit";

export const AUTH_RETURN_NEXT_STORAGE_KEY = "toonstudio:auth-return-next";

function writePendingAuthReturnPath(path: string | null): void {
  if (typeof window === "undefined") return;
  try {
    if (path) window.sessionStorage.setItem(AUTH_RETURN_NEXT_STORAGE_KEY, path);
    else window.sessionStorage.removeItem(AUTH_RETURN_NEXT_STORAGE_KEY);
  } catch {
    // 스토리지 접근이 막힌 환경에서도 로그인 흐름을 막지 않는다.
  }
}

/** 오픈 리다이렉트 방지를 위해 내부 단일 슬래시 경로만 허용하고 인증 루프 경로는 제외한다. */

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

/** 새 탭·스크립트 실패 때 "로그인 없이 그리기"가 대신 가는 곳. 홈 히어로와 같이 시작 화면으로 보낸다. */
const QUICK_DRAW_FALLBACK_HREF = "/create";

/** "로그인 없이 그리기": 새 웹툰 원고를 한 번에 연다. 저장하지 못하면 이유와 대안을 바로 아래에 알린다. */
function QuickDrawLink() {
  const bt = useBilingual("AuthEntryPage");
  const quickDraw = useStudioQuickStartLink("webtoon");
  const noticeId = useId();
  return (
    <>
      <Link
        href={QUICK_DRAW_FALLBACK_HREF}
        prefetch={false}
        data-testid="auth-guest-draw-link"
        className={buttonClass({
          variant: "outline",
          size: "md",
          className: "min-h-11 w-full justify-between border-line-strong bg-card font-bold text-fg [word-break:keep-all] hover:border-accent hover:text-accent motion-reduce:transition-none",
        })}
        aria-busy={quickDraw.state === "starting" ? true : undefined}
        aria-describedby={quickDraw.state === "blocked" ? noticeId : undefined}
        onClick={quickDraw.onClick}
        onMouseEnter={quickDraw.warm}
        onFocus={quickDraw.warm}
        onTouchStart={quickDraw.warm}
      >
        <span className="inline-flex items-center gap-2">
          <Palette size={17} aria-hidden="true" className="shrink-0 text-accent" />
          {quickDraw.state === "starting" ? bt("여는 중…", "Opening…") : bt("로그인 없이 그리기", "Draw without signing in")}
        </span>
        <ArrowRight size={16} aria-hidden="true" className="shrink-0 text-fg-3" />
      </Link>
      {quickDraw.state === "blocked" ? (
        <p id={noticeId} role="alert" className="auth-entry__alert">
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
    </>
  );
}

function AuthFormSkeleton({ label }: { readonly label: string }) {
  return (
    <div role="status" aria-label={label} aria-busy="true" className="motion-reduce:animate-none">
      <div className="skeleton size-11 rounded-xl" />
      <div className="skeleton mt-4 h-8 w-3/4 rounded-lg" />
      <div className="skeleton mt-3 h-4 w-full rounded" />
      <div className="skeleton mt-8 h-11 rounded-xl" />
      <div className="skeleton mt-4 h-12 rounded-xl" />
      <div className="skeleton mt-3 h-12 rounded-xl" />
      <div className="skeleton mt-5 h-12 rounded-xl" />
    </div>
  );
}

export function AuthEntryPage({ mode }: { readonly mode: AuthEntryMode }) {
  const bt = useBilingual("AuthEntryPage");
  const { ready, status } = useSession();
  const [searchParams] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const safeNextPath = sanitizeAuthReturnPath(searchParams.get("next") ?? searchParams.get("returnTo"));
  const [copiedLink, setCopiedLink] = useState(false);
  const copyTimerRef = useRef<number | undefined>(undefined);
  const signup = mode === "signup";

  useEffect(() => () => window.clearTimeout(copyTimerRef.current), []);
  useEffect(() => {
    if (status !== "authenticated") {
      writePendingAuthReturnPath(safeNextPath);
    }
  }, [safeNextPath, status]);
  useDocumentTitle(signup ? bt("회원가입", "Sign up") : bt("로그인", "Sign in"));

  const handleCopyEntryLink = async () => {
    const shareUrl = `${window.location.origin}${location.pathname}${location.search}`;
    const writeText = navigator.clipboard?.writeText;
    if (typeof writeText !== "function") {
      setCopiedLink(false);
      return;
    }
    try {
      await writeText.call(navigator.clipboard, shareUrl);
      setCopiedLink(true);
      window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => setCopiedLink(false), 2200);
    } catch {
      setCopiedLink(false);
    }
  };

  const handleSignedIn = () => {
    writePendingAuthReturnPath(null);
    if (safeNextPath) {
      navigate(safeNextPath, { replace: true });
    }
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
          <h1 className="mt-4 font-sans text-[1.65rem] font-semibold leading-snug tracking-[-0.025em] text-fg [word-break:keep-all]">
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
          <AuthForm variant="page" initialMode={mode} onSignedIn={handleSignedIn} />
          <div className="auth-entry__guest" role="group" aria-label={bt("로그인 없이", "Without signing in")}>
            <QuickDrawLink />
            <p className="auth-entry__local">
              <FolderOpen size={14} aria-hidden="true" className="shrink-0" />
              {bt("로그인 전 작업은 이 브라우저에만 저장돼요", "Work before signing in stays in this browser only")}
            </p>
            <details data-testid="auth-guest-options-disclosure" className="auth-entry__disclosure group">
              <summary className="auth-entry__summary">
                <span>{bt("둘러보기 · 기타 안내", "Browse & more options")}</span>
                <ChevronDown
                  size={16}
                  aria-hidden="true"
                  className="shrink-0 text-fg-3 transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none"
                />
              </summary>
              <div className="auth-entry__disclosure-body">
                <Link
                  href="/home"
                  prefetch={false}
                  className="auth-entry__disclosure-item"
                  onClick={() => { startGuestSession(); }}
                >
                  <Home size={15} aria-hidden="true" className="shrink-0 text-fg-3" />
                  {bt("둘러보기", "Look around")}
                </Link>
                <Link href="/discover" className="auth-entry__disclosure-item">
                  <Compass size={15} aria-hidden="true" className="shrink-0 text-fg-3" />
                  {bt("작품 탐색", "Discover stories")}
                </Link>
                <Link href="/help" className="auth-entry__disclosure-item">
                  <LifeBuoy size={15} aria-hidden="true" className="shrink-0 text-fg-3" />
                  {bt("도움말", "Help center")}
                </Link>
                <button type="button" className="auth-entry__disclosure-item" onClick={handleExportLocalAuditCsv}>
                  <FileSpreadsheet size={15} aria-hidden="true" className="shrink-0 text-fg-3" />
                  {bt("작업 목록 CSV", "Project list CSV")}
                </button>
                <button type="button" className="auth-entry__disclosure-item" onClick={() => { void handleCopyEntryLink(); }}>
                  {copiedLink
                    ? <Check size={15} aria-hidden="true" className="shrink-0 text-good" />
                    : <Link2 size={15} aria-hidden="true" className="shrink-0 text-fg-3" />}
                  {copiedLink ? bt("복사됨", "Copied") : bt("주소 복사", "Copy link")}
                </button>
              </div>
            </details>
          </div>
          <nav className="auth-entry__legal" aria-label={bt("약관", "Policies")}>
            <Link href="/terms" className="auth-entry__legal-link">{bt("이용약관", "Terms")}</Link>
            <Link href="/privacy" className="auth-entry__legal-link">{bt("개인정보처리방침", "Privacy")}</Link>
          </nav>
        </>
      )}
    </AuthSplitLayout>
  );
}
