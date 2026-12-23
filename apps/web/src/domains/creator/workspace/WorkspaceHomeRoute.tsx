import { FolderOpen, House, LogIn, Pencil } from "lucide-react";
import { useEffect, useState } from "react";
import { useLocation } from "react-router-dom";

import type { ReactNode } from "react";

import type { LocalResume } from "./workspace-local-resume";

import { STUDIO_QUICK_START_UNSAVED_HREF, useStudioQuickStartLink } from "@/domains/creator/public/studio-quick-start";
import { useI18n } from "@/shared/lib/i18n";
import { translateBilingualPair } from "@/shared/lib/i18n-bilingual-copy";
import Link from "@/shared/navigation/router-link";
import { ScenePanel } from "@/shared/components/scene/ScenePanel";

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
 * 관문은 사이트 머리줄·하단 탭이 없는 화면이라, 아래 줄에 '홈'·'내 작업' 출구를 둔다.
 * 장면 한 장과 짧은 제목, 그리기 하나만 크게 둔다. 이 기기에 그리던 작품이 있으면 '이어서 그리기',
 * 없으면 '그리기'. 로그인은 테두리 단추로 작게 둔다. 안내 문장은 두지 않는다.
 * 팀 주소(gate="team")는 로그인해야 쓸 수 있으므로 왜 멈췄는지 제목으로 알리고, 로그인과 그리기의 크기를 맞바꾼다.
 */
export function WorkspaceHomeRoute({ children, gate = "draw" }: { readonly children: ReactNode; readonly gate?: "draw" | "team" }) {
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
    // 관문을 보는 사람에게만 작품 목록 코드를 보내고, 읽는 동안 관문이 닫히면 저장소에 접근하지 않는다.
    import("./workspace-local-resume").then(({ readLocalResume }) =>
      alive ? readLocalResume(window.localStorage, locale) : null,
    ).then(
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
  const primaryClass = "inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl border border-accent bg-accent px-5 text-base font-bold text-on-accent outline-none transition-[background-color,transform] duration-150 ease-out hover:bg-accent-2 active:scale-[0.98] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent [word-break:keep-all]";
  const quietClass = "inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-lg px-2 text-sm font-semibold text-fg-2 outline-none hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent [word-break:keep-all]";
  const outlineClass = "inline-flex min-h-11 min-w-0 items-center justify-center gap-1.5 rounded-lg border border-line-strong bg-transparent px-3 text-sm font-semibold text-fg outline-none transition-colors hover:border-accent hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";
  const team = gate === "team";
  const drawClass = team ? outlineClass : primaryClass;
  const drawAction = resume ? (
    <Link href={resume.href} data-workspace-gate-primary={team ? undefined : "resume"} className={drawClass}>
      <Pencil size={team ? 16 : 18} aria-hidden="true" />
      {translateBilingualPair(SCOPE, "이어서 그리기", "Continue drawing")}
      <span className="sr-only">: </span>
      <span className={team ? "sr-only" : "min-w-0 truncate font-semibold opacity-90"}>{resume.title}</span>
    </Link>
  ) : (
    <Link
      href="/create"
      data-workspace-gate-primary={team ? undefined : "quick-draw"}
      onClick={quickDraw.onClick}
      onMouseEnter={quickDraw.warm}
      onFocus={quickDraw.warm}
      onTouchStart={quickDraw.warm}
      aria-busy={quickDraw.state === "starting" ? true : undefined}
      className={drawClass}
    >
      <Pencil size={team ? 16 : 18} aria-hidden="true" />
      {translateBilingualPair(SCOPE, "그리기", "Draw")}
    </Link>
  );
  const signInAction = (
    <button
      type="button"
      data-workspace-gate-primary={team ? "sign-in" : undefined}
      onClick={() => requestAuthModalOpen({ mode: "login" })}
      className={team ? primaryClass : outlineClass}
    >
      <LogIn size={team ? 18 : 16} aria-hidden="true" />
      {translateBilingualPair(SCOPE, "로그인", "Sign in")}
    </button>
  );
  // 관문: 장면 한 장, 짧은 제목, 그리기 하나. 로그인·게스트·출구는 아래 한 줄에 작게 둔다.
  return (
    <section
      aria-labelledby="workspace-gate-title"
      data-route-ready="workspace-gate"
      // 폰에서는 단추가 엄지 닿는 화면 아래에 오고, 넓은 화면에서는 장면을 왼쪽에 크게, 할 일을 오른쪽 아래에 둔다.
      className="grid min-h-dvh items-end justify-items-center bg-canvas px-4 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-6 sm:items-center sm:px-5 sm:py-12 lg:px-10"
    >
      <AuthModalRequestHost />
      <div className="grid w-full max-w-xl content-end gap-4 lg:max-w-7xl lg:grid-cols-[minmax(0,1.6fr)_minmax(19rem,1fr)] lg:gap-x-10">
        <ScenePanel scene={team ? "roundtable" : resume ? "desk" : "draw"} ratio="tall" priority decorative className="overflow-hidden rounded-2xl sm:[&>div]:aspect-[3/2]! lg:row-span-4 lg:self-center" />
        <h1
          id="workspace-gate-title"
          className="font-display text-3xl font-bold text-fg [word-break:keep-all] lg:self-end lg:text-5xl"
        >
          {team
            ? translateBilingualPair(SCOPE, "팀은 로그인 후", "Sign in for your team")
            : resume
            ? translateBilingualPair(SCOPE, "그리던 작품", "Your work")
            : translateBilingualPair(SCOPE, "지금 그려요", "Draw now")}
        </h1>
        {quickDraw.state === "blocked" && !resume ? (
          <p role="alert" className="text-sm text-fg [word-break:keep-all]">
            {translateBilingualPair(SCOPE, "이 브라우저에 새 작품을 저장하지 못했어요.", "This browser could not save a new work.")}{" "}
            <Link href={STUDIO_QUICK_START_UNSAVED_HREF} className="inline-flex min-h-11 items-center font-semibold text-fg underline underline-offset-4">
              {translateBilingualPair(SCOPE, "저장 없이 그리기", "Draw without saving")}
            </Link>
          </p>
        ) : null}
        {team ? signInAction : drawAction}
        <nav
          aria-label={translateBilingualPair(SCOPE, "다른 곳으로 가기", "Go elsewhere")}
          className="flex flex-wrap items-center gap-2 lg:self-start"
        >
          {team ? drawAction : signInAction}
          <GuestEntryButton next={next} className="min-h-11 w-auto px-3 text-sm" />
          <span className="ms-auto flex items-center">
            <Link href="/" className={quietClass}>
              <House size={16} aria-hidden="true" />{translateBilingualPair(SCOPE, "홈", "Home")}
            </Link>
            <Link href="/studio" className={quietClass}>
              <FolderOpen size={16} aria-hidden="true" />{translateBilingualPair(SCOPE, "내 작업", "My work")}
            </Link>
          </span>
        </nav>
      </div>
    </section>
  );
}
