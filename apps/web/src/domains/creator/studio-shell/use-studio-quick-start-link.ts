import { useEffect, useRef, useState, type MouseEvent } from "react";
import { useNavigate } from "react-router-dom";

import { STUDIO_EDITOR_ENTRY_MODALITY_KEY } from "../studio-router/routes/studio-editor-opening-state";
import { STUDIO_ENTRY_GIVE_UP_MS, beginStudioEntryInk, type StudioEntryInk } from "./studio-quick-start-entry-ink";
import type { StudioQuickStartId } from "./studio-quick-start-launch";

/** idle: 누르기 전 · starting: 여는 중 · blocked: 이 브라우저에 새 작품을 저장하지 못함 */
export type StudioQuickStartLinkState = "idle" | "starting" | "blocked";

/** 저장하지 못했을 때 안내와 함께 권하는, 저장 없이 그리는 캔버스. */
export const STUDIO_QUICK_START_UNSAVED_HREF = "/studio/canvas";

// 작품을 만드는 코드는 누를 때(또는 누르려는 순간)에만 받는다. 첫 화면 번들에 저장소 모듈을 넣지 않는다.
function loadQuickStartLauncher() {
  return import("./studio-quick-start-launch");
}

/**
 * "바로 그리기" 링크를 탭 한 번에 캔버스로 잇는다. 링크의 href는 그대로 두어
 * 새 탭으로 열기·스크립트가 꺼진 경우에는 평소 주소로 간다.
 */
export function useStudioQuickStartLink(id: StudioQuickStartId) {
  const navigate = useNavigate();
  const inFlight = useRef(false);
  const ink = useRef<StudioEntryInk | null>(null);
  const giveUpTimer = useRef(0);
  const [state, setState] = useState<StudioQuickStartLinkState>("idle");

  useEffect(() => {
    if (state !== "starting") return;
    // 뒤로 가기로 돌아오면(되살린 화면 포함) 다시 누를 수 있어야 한다.
    const reset = () => {
      window.clearTimeout(giveUpTimer.current);
      inFlight.current = false;
      ink.current?.cancel();
      ink.current = null;
      setState("idle");
    };
    window.addEventListener("pageshow", reset);
    window.addEventListener("popstate", reset);
    return () => {
      window.removeEventListener("pageshow", reset);
      window.removeEventListener("popstate", reset);
    };
  }, [state]);

  // 같은 문서 안에서 화면이 바뀌어 이 링크가 사라지면(스튜디오 안에서의 이동) 번지던 잉크는 다 덮은 뒤에 걷는다.
  // 공개 화면에서 스튜디오로 넘어갈 때는 문서가 바뀔 때까지 이 링크가 남아 있어 잉크가 화면을 덮은 채 이어진다.
  useEffect(() => () => {
    window.clearTimeout(giveUpTimer.current);
    ink.current?.settle();
    ink.current = null;
  }, []);

  const onClick = (event: MouseEvent<HTMLAnchorElement>) => {
    // 새 탭·새 창으로 여는 클릭은 링크 기본 동작에 맡긴다.
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    if (inFlight.current) return;
    inFlight.current = true;
    setState("starting");
    const fallbackHref = event.currentTarget.getAttribute("href");
    // 편집기가 여는 덮개를 어떻게 걷을지 알 수 있게 진입 방식을 남긴다(키보드면 움직임 없이 바로 걷는다).
    try {
      window.sessionStorage.setItem(STUDIO_EDITOR_ENTRY_MODALITY_KEY, event.detail > 0 ? "pointer" : "keyboard");
    } catch {
      // 저장소를 못 쓰면 편집기는 포인터 진입으로 본다.
    }
    // 손가락·마우스로 눌렀을 때만 누른 자리에서 잉크가 번진다. 키보드(detail 0)는 바로 넘어간다.
    const entryInk = event.detail > 0 ? beginStudioEntryInk({ x: event.clientX, y: event.clientY }) : null;
    ink.current = entryInk;
    const release = () => {
      entryInk?.cancel();
      ink.current = null;
      inFlight.current = false;
    };
    void loadQuickStartLauncher().then(
      (launcher) => {
        let href: string;
        try {
          href = launcher.startStudioQuickStartInBrowser(id);
        } catch {
          release();
          setState("blocked");
          return;
        }
        // 잉크가 다 덮기를 기다리지 않고 바로 이동한다. 번짐은 이동 준비와 함께 진행되어 기다림을 더하지 않는다.
        // 공개 화면에서 스튜디오로 넘어갈 때의 문서 이동은 앱 라우터 경계가 맡는다.
        navigate(href);
        // 이동이 취소되면(중지·뒤로 쓸기) 이 화면에 그대로 남는다. 그때도 다시 누를 수 있게 돌려놓는다.
        giveUpTimer.current = window.setTimeout(() => {
          release();
          setState("idle");
        }, STUDIO_ENTRY_GIVE_UP_MS);
      },
      () => {
        // 코드를 받지 못했으면(연결 끊김 등) 링크가 원래 가던 곳으로 보낸다.
        release();
        setState("idle");
        if (fallbackHref) navigate(fallbackHref);
      },
    );
  };

  /** 누르기 직전(호버·포커스·터치 시작)에 코드를 미리 받는다. 작품은 만들지 않는다. */
  const warm = () => {
    void loadQuickStartLauncher().catch(() => undefined);
  };

  return { state, onClick, warm };
}
