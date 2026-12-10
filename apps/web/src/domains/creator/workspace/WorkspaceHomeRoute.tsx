import { ArrowRight, LogIn } from "lucide-react";
import { useEffect, useState } from "react";
import { useLocation } from "react-router-dom";

import type { ReactNode } from "react";

import { STUDIO_QUICK_START_UNSAVED_HREF, useStudioQuickStartLink } from "@/domains/creator/public/studio-quick-start";
import { useI18n } from "@/shared/lib/i18n";
import { translateBilingualPair } from "@/shared/lib/i18n-bilingual-copy";
import Link from "@/shared/navigation/router-link";

import { AuthModalRequestHost } from "@/domains/auth/public/auth-menu-shell";
import { GuestEntryButton } from "@/domains/auth/public/guest-entry-button";
import { requestAuthModalOpen } from "@/domains/auth/public/session/auth-modal-intent";
import { useSession } from "@/domains/auth/public/session/auth-session-store";
import { useGuestSession } from "@/domains/auth/public/session/guest-session";

const SCOPE = "domains.creator.workspace.home.route";

const GUEST_BANNER_DISMISS_KEY = "toonstudio-guest-banner-dismissed-v1";

function isGuestBannerDismissed(): boolean {
  try {
    return window.sessionStorage.getItem(GUEST_BANNER_DISMISS_KEY) === "1";
  } catch {
    return false;
  }
}

/**
 * Slim, dismissible banner shown to guests inside the workspace. It explains
 * the one real limitation of guest mode (local-only work) and offers the
 * upgrade path without nagging on every visit.
 */
function GuestModeBanner() {
  const [dismissed, setDismissed] = useState(isGuestBannerDismissed);

  if (dismissed) return null;

  const dismiss = () => {
    try {
      window.sessionStorage.setItem(GUEST_BANNER_DISMISS_KEY, "1");
    } catch {
      // Best effort only.
    }
    setDismissed(true);
  };

  return (
    <div
      role="status"
      className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-line bg-panel px-4 py-1 text-xs text-fg-2"
    >
      <span className="min-w-0 flex-1">
        {translateBilingualPair(
          SCOPE,
          "게스트로 둘러보는 중이에요. 작업물은 이 브라우저에만 저장돼요.",
          "You're exploring as a guest. Work is saved in this browser only.",
        )}
      </span>
      <button
        type="button"
        onClick={() => requestAuthModalOpen({ reason: "protected-action", mode: "signup" })}
        className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line px-3 font-semibold text-fg outline-none transition-colors hover:border-line-strong hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
      >
        <LogIn size={14} aria-hidden="true" />
        {translateBilingualPair(SCOPE, "로그인하고 저장하기", "Sign in to save")}
      </button>
      <button
        type="button"
        onClick={dismiss}
        aria-label={translateBilingualPair(SCOPE, "안내 닫기", "Dismiss notice")}
        className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg px-2 text-fg-3 outline-none transition-colors hover:bg-raised hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
      >
        {translateBilingualPair(SCOPE, "닫기", "Dismiss")}
      </button>
    </div>
  );
}

/** 이 기기에서 이어 그릴 작품. 관문을 보는 방문자에게만, 누를 때까지 미루지 않고 바로 찾는다. */
interface LocalResume {
  readonly href: string;
  readonly title: string;
}

/** 작품 목록 코드는 관문이 보일 때만 받는다(내 홈을 여는 로그인 사용자의 첫 번들에 넣지 않는다). */
async function readLocalResume(locale: "ko" | "en"): Promise<LocalResume | null> {
  const [{ readStudioProjectLibrary }, { studioLibraryRecentWork }, { resolveStudioProjectResumeTarget }] = await Promise.all([
    import("../studio-project-library-store"),
    import("../studio-shell/studio-library-recent-work"),
    import("../studio-project-resume-target"),
  ]);
  const storage = window.localStorage;
  const resumeTarget = (project: Parameters<typeof resolveStudioProjectResumeTarget>[1]) =>
    resolveStudioProjectResumeTarget(storage, project, locale);
  const [recent] = studioLibraryRecentWork(readStudioProjectLibrary(storage).projects, resumeTarget, 1);
  return recent ? { href: resumeTarget(recent).href, title: recent.title } : null;
}

/**
 * Auth gate for the personal workspace surfaces (/home, /team, /hub).
 *
 * The workspace is "my home", but since 2026-09-30 it also welcomes guests:
 * - Signed-in creators go straight in.
 * - Guests (one-click anonymous session) go straight in with a slim banner
 *   explaining that their work stays in this browser until they sign in.
 * - Everyone else meets a friendly gate — sign in or continue as a guest —
 *   instead of being silently bounced to the front door.
 * 관문은 사이트 머리줄·하단 탭이 없는 화면이라, 카드 안에 '홈으로'·'내 작업 열기' 출구를 둔다.
 * 그림·장식 머리말·빛 번짐 없이 제목·설명·단추만 둔다. 주 행동은 로그인이 아니라 그리기다 —
 * 이 기기에 그리던 작품이 있으면 '이어서 그리기', 없으면 '바로 그리기'. 로그인은 테두리 단추로 둔다.
 */
export function WorkspaceHomeRoute({ children }: { readonly children: ReactNode }) {
  const { ready, status } = useSession();
  const { isGuest } = useGuestSession();
  const { pathname, search, hash } = useLocation();
  const locale = useI18n((state) => state.lang) === "ko" ? "ko" : "en";
  const quickDraw = useStudioQuickStartLink("webtoon");
  const showsGate = ready && status !== "authenticated" && !isGuest;
  const [resume, setResume] = useState<LocalResume | null>(null);

  useEffect(() => {
    if (!showsGate) return undefined;
    let alive = true;
    readLocalResume(locale).then(
      (found) => { if (alive) setResume(found); },
      // 저장소가 막혀 있으면 이어 그릴 작품이 없는 것으로 보고 '바로 그리기'를 둔다.
      () => { if (alive) setResume(null); },
    );
    return () => { alive = false; };
  }, [showsGate, locale]);

  if (!ready) {
    return (
      <section
        aria-label="ToonStudio"
        aria-busy="true"
        className="grid min-h-[70dvh] place-items-center bg-canvas px-5"
      >
        <p className="text-sm text-fg-3">
          {translateBilingualPair(SCOPE, "작업 공간을 여는 중이에요.", "Opening your workspace.")}
        </p>
      </section>
    );
  }

  if (status === "authenticated" || isGuest) {
    return (
      <>
        <AuthModalRequestHost />
        {isGuest && status !== "authenticated" && <GuestModeBanner />}
        {children}
      </>
    );
  }

  const next = `${pathname}${search}${hash}`;
  const primaryClass = "inline-flex min-h-12 items-center justify-center gap-2 rounded-lg border border-accent bg-accent px-5 text-sm font-bold text-on-accent outline-none transition-colors hover:bg-accent-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent [word-break:keep-all]";
  return (
    <section
      aria-labelledby="workspace-gate-title"
      // 폰에서는 카드를 화면 아래에 붙여 주 행동이 엄지 닿는 곳(화면 아래 절반)에 오게 하고, 넓은 화면에서는 가운데에 둔다.
      className="grid min-h-dvh items-end justify-items-center bg-canvas px-4 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-16 sm:items-center sm:px-5 sm:py-16"
    >
      <AuthModalRequestHost />
      <div className="w-full max-w-md rounded-2xl border border-line bg-panel p-6 sm:p-8">
        <h1
          id="workspace-gate-title"
          className="font-display text-2xl font-bold text-fg [word-break:keep-all]"
        >
          {resume
            ? translateBilingualPair(SCOPE, "이 기기에 그리던 작품이 있어요", "You have work in progress on this device")
            : translateBilingualPair(SCOPE, "지금 바로 그릴 수 있어요", "You can start drawing right now")}
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-fg-2 [word-break:keep-all]">
          {resume ? <><span className="font-semibold text-fg">{resume.title}</span>{" · "}</> : null}
          {translateBilingualPair(
            SCOPE,
            "로그인하면 다른 기기에서도 작업이 이어져요.",
            "Sign in to pick up your work on other devices.",
          )}
        </p>
        {quickDraw.state === "blocked" && !resume ? (
          <p role="alert" className="mt-3 text-sm leading-relaxed text-fg [word-break:keep-all]">
            {translateBilingualPair(SCOPE, "이 브라우저에 새 작품을 저장하지 못했어요.", "This browser could not save a new work.")}{" "}
            <Link href={STUDIO_QUICK_START_UNSAVED_HREF} className="font-semibold text-fg underline underline-offset-4">
              {translateBilingualPair(SCOPE, "저장 없이 그리기", "Draw without saving")}
            </Link>
          </p>
        ) : null}
        <div className="mt-6 grid gap-2.5">
          {resume ? (
            <Link href={resume.href} data-workspace-gate-primary="resume" className={primaryClass}>
              {translateBilingualPair(SCOPE, "이어서 그리기", "Continue drawing")}
              <ArrowRight size={17} aria-hidden="true" />
            </Link>
          ) : (
            <Link
              href="/create"
              data-workspace-gate-primary="quick-draw"
              onClick={quickDraw.onClick}
              onMouseEnter={quickDraw.warm}
              onFocus={quickDraw.warm}
              onTouchStart={quickDraw.warm}
              aria-busy={quickDraw.state === "starting" ? true : undefined}
              className={primaryClass}
            >
              {translateBilingualPair(SCOPE, "바로 그리기", "Start drawing")}
              <ArrowRight size={17} aria-hidden="true" />
            </Link>
          )}
          <button
            type="button"
            onClick={() => requestAuthModalOpen({ mode: "login" })}
            className="inline-flex min-h-12 items-center justify-center gap-2 rounded-lg border border-line-strong bg-transparent px-5 text-sm font-semibold text-fg outline-none transition-colors hover:border-accent hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            <LogIn size={17} aria-hidden="true" />
            {translateBilingualPair(SCOPE, "로그인하기", "Sign in")}
          </button>
          <GuestEntryButton next={next} />
        </div>
        <p className="mt-4 text-xs leading-relaxed text-fg-3 [word-break:keep-all]">
          {translateBilingualPair(
            SCOPE,
            "게스트 작업물은 이 브라우저에만 저장돼요. 나중에 가입하면 그대로 가져올 수 있어요.",
            "Guest work stays in this browser. Sign up later to bring it along.",
          )}
        </p>
        <nav
          aria-label={translateBilingualPair(SCOPE, "다른 곳으로 가기", "Go elsewhere")}
          className="mt-5 flex flex-wrap gap-x-5 border-t border-line pt-3"
        >
          <Link href="/" className="inline-flex min-h-11 min-w-11 items-center text-sm font-semibold text-fg-2 underline underline-offset-4 hover:text-fg">
            {translateBilingualPair(SCOPE, "홈으로", "Go to home")}
          </Link>
          <Link href="/studio" className="inline-flex min-h-11 min-w-11 items-center text-sm font-semibold text-fg-2 underline underline-offset-4 hover:text-fg">
            {translateBilingualPair(SCOPE, "내 작업 열기", "Open My work")}
          </Link>
        </nav>
      </div>
    </section>
  );
}
