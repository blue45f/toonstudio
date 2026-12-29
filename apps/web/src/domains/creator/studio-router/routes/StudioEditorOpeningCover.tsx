import { useLayoutEffect, useState } from "react";
import { Link } from "react-router-dom";

import {
  STUDIO_EDITOR_OPENING_COVER_GIVE_UP_MS,
  STUDIO_EDITOR_OPENING_COVER_LIFT_EASING,
  STUDIO_EDITOR_OPENING_COVER_LIFT_MS,
  STUDIO_EDITOR_OPENING_PHONE_QUERY,
  STUDIO_EDITOR_OPENING_SLOW_NOTICE_MS,
  readStudioEditorEntryWasKeyboard,
  readStudioEditorOpeningState,
  studioEditorOpeningLiftMotionAllowed,
} from "./studio-editor-opening-state";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

type OpeningPhase = "cover" | "lift" | "dock-only" | "done";

const FOCUS_MODE_STORAGE_KEY = "toonstudio-studio-canvas-focus-mode";
const PRIMARY_CHROME_SELECTOR = '[data-studio-canvas-focus-bar="true"], [data-studio-cinematic-canvas-welcome="true"]';

function readSessionStorage(): Storage | null {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

function readInitialFocusChrome(): boolean {
  if (typeof document === "undefined" || typeof window === "undefined") return false;
  const attr = document.documentElement.getAttribute("data-studio-canvas-focus-mode");
  if (attr === "focus") return true;
  if (attr === "full-tools") return false;
  try {
    return window.localStorage.getItem(FOCUS_MODE_STORAGE_KEY) === "focus";
  } catch {
    return false;
  }
}

function hasVisiblePrimaryChrome(): boolean {
  if (typeof document === "undefined") return false;
  for (const element of document.querySelectorAll<HTMLElement>(PRIMARY_CHROME_SELECTOR)) {
    if (element.getClientRects().length > 0) return true;
  }
  return false;
}

/** 뼈대 한 칸. 조작처럼 보이지 않게 글자·테두리 없이 낮은 면 하나로만 그린다(단추 자리도 테두리 상자가 아니라 면으로). */
const SLOT = "block rounded-md bg-raised";

/** 실제 그리기 독과 같은 틀(아래에 붙은 56px, 일곱 칸: 아이콘 + 한 줄 이름). 독 칸 이름이 한 줄로 고정된 뒤의 높이다. */
function OpeningDockSkeleton() {
  return (
    <div
      aria-hidden="true"
      data-studio-editor-opening-dock="true"
      className="pointer-events-none fixed inset-x-2 bottom-0 z-[130] grid h-14 grid-cols-7 items-center rounded-2xl border border-line-strong bg-panel px-1.5 pb-[env(safe-area-inset-bottom)]"
    >
      {Array.from({ length: 7 }, (_, index) => (
        <span key={index} className="flex flex-col items-center gap-1.5">
          <span className={`${SLOT} size-5 opacity-60`} />
          <span className={`${SLOT} h-1.5 w-7 opacity-60`} />
        </span>
      ))}
    </div>
  );
}

/**
 * 원고를 여는 동안 최종 화면과 같은 자리·같은 모양의 뼈대로 덮는다(떠 있는 크롬의 가장 높은 층 119보다 위)(폰: 44px 머리줄 + 아래 독, 그 밖: 머리 두 줄 + 왼쪽 레일).
 * 덮개 아래에서 잠깐 붙었다 사라지는 임시 크롬(작업공간 띠·보기 설정·기기 안내)이 보이지 않고, 조작처럼 보이는 것은 두지 않는다.
 * 캔버스·머리줄·(폰 그리기면) 독이 붙으면 opacity 1→0으로 걷는다. 키보드 진입·움직임 줄이기는 바로 걷는다.
 * 한계 시간이 지나도 독이 없으면 독 자리 뼈대만 남겨(비활성 표시) 늦게 붙어도 자리가 튀지 않게 한다.
 * 편집기 상태는 읽기만 한다(문서·입력·저장 경로에 끼어들지 않는다).
 */
export function StudioEditorOpeningCover({ projectOverviewHref }: {
  readonly projectOverviewHref?: string;
} = {}) {
  const bt = useBilingual("studio.editorOpening");
  const [phone] = useState(() => (
    typeof window !== "undefined"
    && typeof window.matchMedia === "function"
    && window.matchMedia(STUDIO_EDITOR_OPENING_PHONE_QUERY).matches
  ));
  const [focusChrome] = useState(readInitialFocusChrome);
  const [phase, setPhase] = useState<OpeningPhase>("cover");
  const [slow, setSlow] = useState(false);
  const [primaryChromeVisible, setPrimaryChromeVisible] = useState(false);

  useLayoutEffect(() => {
    if (typeof window === "undefined") return undefined;
    let keyboard = readStudioEditorEntryWasKeyboard(readSessionStorage());
    const onKey = () => { keyboard = true; };
    window.addEventListener("keydown", onKey, { capture: true });
    let mountedAt = 0;
    let liftTimer = 0;
    let frame = 0;
    let settled = false;
    let poll = 0;
    const slowTimer = window.setTimeout(() => {
      setPrimaryChromeVisible(hasVisiblePrimaryChrome());
      setSlow(true);
    }, STUDIO_EDITOR_OPENING_SLOW_NOTICE_MS);
    const finish = (dockMissing: boolean) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(slowTimer);
      window.removeEventListener("keydown", onKey, { capture: true });
      if (!dockMissing) window.clearInterval(poll);
      const next: OpeningPhase = dockMissing ? "dock-only" : "done";
      if (keyboard || !studioEditorOpeningLiftMotionAllowed()) {
        setPhase(next);
        return;
      }
      setPhase("lift");
      liftTimer = window.setTimeout(() => setPhase(next), STUDIO_EDITOR_OPENING_COVER_LIFT_MS);
    };
    poll = window.setInterval(() => {
      const state = readStudioEditorOpeningState(document, phone);
      if (settled) {
        if (state.dock) {
          window.clearInterval(poll);
          window.clearTimeout(liftTimer);
          setPhase("done");
        }
        return;
      }
      if (state.mounted && !mountedAt) mountedAt = performance.now();
      if (state.ready) {
        // 최종 크롬이 한 번 칠해진 다음 프레임에 걷는다(같은 프레임이면 빈 화면이 한 번 비친다).
        if (!frame) frame = window.requestAnimationFrame(() => { frame = window.requestAnimationFrame(() => finish(false)); });
      } else if (mountedAt && performance.now() - mountedAt > STUDIO_EDITOR_OPENING_COVER_GIVE_UP_MS) {
        finish(phone && !state.dock);
      }
    }, 120);
    return () => {
      window.clearInterval(poll);
      window.clearTimeout(slowTimer);
      window.clearTimeout(liftTimer);
      window.cancelAnimationFrame(frame);
      window.removeEventListener("keydown", onKey, { capture: true });
    };
  }, [phone]);

  if (phase === "done") return null;
  if (phase === "dock-only") return phone ? <OpeningDockSkeleton /> : null;
  return (
    <div
      data-studio-editor-opening-cover={phase}
      data-route-pending="studio-opening"
      data-studio-editor-opening-focus={!phone && focusChrome ? "true" : "false"}
      className="fixed inset-0 z-[130] bg-canvas text-fg-2"
      style={{
        opacity: phase === "lift" ? 0 : 1,
        pointerEvents: phase === "lift" ? "none" : "auto",
        transition: `opacity ${STUDIO_EDITOR_OPENING_COVER_LIFT_MS}ms ${STUDIO_EDITOR_OPENING_COVER_LIFT_EASING}`,
      }}
    >
      {phone ? (
        <div aria-hidden="true" className="flex h-11 items-center gap-1 border-b border-line bg-panel px-1.5">
          <span className="grid size-11 place-items-center"><span className={`${SLOT} size-5`} /></span>
          <span className="flex min-w-0 flex-1 flex-col gap-1.5 px-1">
            <span className={`${SLOT} h-2.5 w-28`} />
            <span className={`${SLOT} h-2 w-16`} />
          </span>
          <span className="mr-1 grid h-11 w-[3.8rem] place-items-center"><span className={`${SLOT} h-6 w-12`} /></span>
        </div>
      ) : focusChrome ? (
        <div aria-hidden="true" data-studio-editor-opening-focus-bar="true" className="flex h-11 items-center gap-2 border-b border-line bg-panel px-2.5">
          <span className={`${SLOT} h-6 w-14`} />
          <span className="mx-auto flex items-center gap-2">
            {Array.from({ length: 6 }, (_, index) => (
              <span key={index} className={`${SLOT} size-7`} />
            ))}
          </span>
          <span className={`${SLOT} h-7 w-24`} />
        </div>
      ) : (
        <div aria-hidden="true">
          <div className="flex h-11 items-center gap-2 border-b border-line bg-panel px-2.5">
            <span className={`${SLOT} h-2.5 w-12`} />
            <span className="flex flex-col gap-1.5 pl-3">
              <span className={`${SLOT} h-2.5 w-24`} />
              <span className={`${SLOT} h-2 w-14`} />
            </span>
            <span className="ml-auto flex items-center gap-2">
              <span className={`${SLOT} size-7`} />
              <span className={`${SLOT} size-7`} />
              <span className="hidden h-8 w-52 rounded-md bg-raised md:block" />
              <span className={`${SLOT} h-7 w-24`} />
            </span>
          </div>
          <div className="flex h-11 items-center gap-2 border-b border-line bg-panel px-2.5">
            <span className={`${SLOT} h-7 w-24`} />
            <span className={`${SLOT} h-2.5 w-20`} />
            <span className={`${SLOT} ml-auto h-7 w-24`} />
          </div>
          <div data-studio-editor-opening-rail="true" className="fixed bottom-0 left-0 top-[88px] flex w-12 flex-col items-center gap-0.5 bg-panel pt-1.5">
            {Array.from({ length: 7 }, (_, index) => (
              <span key={index} className="grid size-11 place-items-center"><span className={`${SLOT} size-5`} /></span>
            ))}
          </div>
        </div>
      )}
      <div aria-hidden="true" data-studio-editor-opening-paper="true"
        className={`pointer-events-none absolute inset-x-0 bottom-16 top-11 grid place-items-center px-10 md:bottom-8 ${focusChrome ? "md:inset-x-4 md:top-[52px]" : "md:inset-x-12 md:top-[88px]"}`}>
        <div className="aspect-[4/5] max-h-[75%] w-full max-w-sm rounded-2xl border border-line-strong bg-panel shadow-sm" />
      </div>
      {/* 안내는 선명한 동안만 표시하고, 원고가 준비되면 빈 틀만 걷는다. */}
      {phase === "cover" ? (
        <div className="absolute inset-x-0 top-1/2 px-6 text-center text-[0.9375rem] leading-normal text-fg [word-break:keep-all]">
          <p role="status" className="m-0">
            {slow
              ? bt("원고를 여는 데 시간이 걸리고 있어요.", "Opening your draft is taking longer than expected.")
              : bt("원고를 여는 중", "Opening your draft")}
          </p>
          {slow && !primaryChromeVisible ? (
            <Link
              to={projectOverviewHref ?? "/studio"}
              className="mt-3 inline-flex min-h-11 items-center rounded-md border border-line-strong px-4 focus-visible:outline-2"
            >
              {projectOverviewHref
                ? bt("프로젝트로 돌아가기", "Back to project")
                : bt("내 작업으로 돌아가기", "Back to my work")}
            </Link>
          ) : null}
        </div>
      ) : null}
      {phone ? <OpeningDockSkeleton /> : null}
    </div>
  );
}
