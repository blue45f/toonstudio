import { LogIn } from "lucide-react";
import { useState } from "react";
import { useLocation } from "react-router-dom";

import type { ReactNode } from "react";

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
 * 그림·장식 머리말·빛 번짐 없이 제목·설명·단추만 둔다.
 */
export function WorkspaceHomeRoute({ children }: { readonly children: ReactNode }) {
  const { ready, status } = useSession();
  const { isGuest } = useGuestSession();
  const { pathname, search, hash } = useLocation();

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
  return (
    <section
      aria-labelledby="workspace-gate-title"
      className="grid min-h-[70dvh] place-items-center bg-canvas px-5 py-16"
    >
      <AuthModalRequestHost />
      <div className="w-full max-w-md rounded-2xl border border-line bg-panel p-6 sm:p-8">
        <h1
          id="workspace-gate-title"
          className="font-display text-2xl font-bold text-fg [word-break:keep-all]"
        >
          {translateBilingualPair(
            SCOPE,
            "창작 공간에 오신 것을 환영해요",
            "Welcome to your creative space",
          )}
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-fg-2">
          {translateBilingualPair(
            SCOPE,
            "로그인하면 모든 기기에서 작업이 이어지고, 게스트로는 지금 바로 둘러볼 수 있어요.",
            "Sign in to continue everywhere, or jump in as a guest right now.",
          )}
        </p>
        <div className="mt-6 grid gap-2.5">
          <button
            type="button"
            onClick={() => requestAuthModalOpen({ mode: "login" })}
            className="inline-flex min-h-12 items-center justify-center gap-2 rounded-lg border border-accent bg-accent px-5 text-sm font-bold text-on-accent outline-none transition-colors hover:bg-accent-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            <LogIn size={17} aria-hidden="true" />
            {translateBilingualPair(SCOPE, "로그인하기", "Sign in")}
          </button>
          <GuestEntryButton next={next} />
        </div>
        <p className="mt-4 text-xs leading-relaxed text-fg-3">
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
