import { Expand, Minimize } from "lucide-react";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import { DirectionCameraLab } from "./DirectionCameraLab";
import { DirectionExpressionLab } from "./DirectionExpressionLab";
import { DirectionSequenceLab } from "./DirectionSequenceLab";
import { directionMode } from "./direction-lab-registry";
import "./direction-learning.css";

export function DirectionLab({ lessonId, active = true }: { lessonId: string; active?: boolean }) {
  const t = useBilingual("learn.direction.lab");
  const titleId = useId();
  const root = useRef<HTMLDivElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const [expanded, setExpanded] = useState(false);
  const mode = directionMode(lessonId);
  const isExpanded = expanded && active;

  useEffect(() => { if (!active) setExpanded(false); }, [active]);

  useLayoutEffect(() => {
    const panel = root.current;
    if (!isExpanded || !panel) return;
    const overflow = document.body.style.overflow;
    const previousFocus = toggle.current ?? document.activeElement;
    let topLayer = false;
    if (typeof panel.showPopover === "function" && typeof panel.hidePopover === "function") {
      panel.setAttribute("popover", "manual");
      try { panel.showPopover(); topLayer = true; }
      catch { panel.removeAttribute("popover"); }
    }
    const background: { element: HTMLElement; wasInert: boolean; visibility: string; priority: string }[] = [];
    let branch: HTMLElement | null = panel;
    while (branch?.parentElement) {
      for (const sibling of Array.from(branch.parentElement.children)) {
        if (sibling === branch || !(sibling instanceof HTMLElement)) continue;
        background.push({ element: sibling, wasInert: sibling.hasAttribute("inert"), visibility: sibling.style.getPropertyValue("visibility"), priority: sibling.style.getPropertyPriority("visibility") });
        sibling.setAttribute("inert", "");
        // Top layer 미지원 환경에서도 전역 알림·하단 탐색이 실습을 가리지 않게 한다.
        if (!topLayer) sibling.style.setProperty("visibility", "hidden", "important");
      }
      if (branch.parentElement === document.body) break;
      branch = branch.parentElement;
    }
    document.body.style.overflow = "hidden";
    root.current?.focus();
    const focusin = (event: FocusEvent) => {
      if (event.target instanceof Node && !root.current?.contains(event.target)) root.current?.focus();
    };
    const keydown = (event: KeyboardEvent) => {
      if (event.key === "Escape") { event.preventDefault(); setExpanded(false); return; }
      if (event.key !== "Tab") return;
      const items = Array.from(root.current?.querySelectorAll<HTMLElement>("button:not(:disabled),a[href],input:not(:disabled),select:not(:disabled),textarea:not(:disabled),summary,[tabindex='0'],[contenteditable='true']") ?? [])
        .filter((element) => {
          const closedDetails = element.closest("details:not([open])");
          return !element.closest('[hidden],[aria-hidden="true"],[inert]') && element.tabIndex >= 0
            && (!closedDetails || closedDetails.querySelector("summary") === element);
        });
      const first = items[0];
      const last = items[items.length - 1];
      if (!first || !last) { event.preventDefault(); root.current?.focus(); return; }
      if (event.shiftKey && (document.activeElement === first || document.activeElement === root.current)) { event.preventDefault(); last.focus(); }
      if (!event.shiftKey && (document.activeElement === last || document.activeElement === root.current)) { event.preventDefault(); first.focus(); }
    };
    document.addEventListener("keydown", keydown);
    document.addEventListener("focusin", focusin);
    return () => {
      document.body.style.overflow = overflow;
      document.removeEventListener("keydown", keydown);
      document.removeEventListener("focusin", focusin);
      for (const { element, wasInert, visibility, priority } of background) {
        if (!wasInert) element.removeAttribute("inert");
        if (!topLayer) {
          if (visibility) element.style.setProperty("visibility", visibility, priority);
          else element.style.removeProperty("visibility");
        }
      }
      if (topLayer) {
        if (panel.matches(":popover-open")) panel.hidePopover();
        panel.removeAttribute("popover");
      }
      // React의 DOM 갱신 중 초점 보존이 끝난 뒤 원래 확대 버튼으로 돌아간다.
      queueMicrotask(() => {
        if (panel.getAttribute("aria-modal") === "true") return;
        if (previousFocus instanceof HTMLElement && previousFocus.isConnected && !previousFocus.closest("[hidden],[inert]")) previousFocus.focus({ preventScroll: true });
      });
    };
  }, [isExpanded]);

  if (!mode) return null;
  const content = mode === "shots" || mode === "angles" || mode === "framing" || mode === "space"
    ? <DirectionCameraLab key={mode} mode={mode} active={active} />
    : mode === "emotion" || mode === "lettering" || mode === "expression" || mode === "color"
      ? <DirectionExpressionLab key={mode} mode={mode} active={active} />
      : <DirectionSequenceLab key={mode} mode={mode} active={active} />;

  return <div ref={root} className={`direction-lab${isExpanded ? " direction-lab--expanded" : ""}`} role={isExpanded ? "dialog" : "region"} aria-modal={isExpanded || undefined} aria-labelledby={titleId} tabIndex={-1}>
    <div className="direction-lab-toolbar"><h2 id={titleId}>{t("연출 실험실", "Direction lab")}</h2><button ref={toggle} type="button" className="direction-icon-button" onClick={() => setExpanded(!isExpanded)} aria-label={isExpanded ? t("확대 닫기", "Close expanded view") : t("실습 크게 보기", "Expand practice")}>
      {isExpanded ? <Minimize size={18} aria-hidden="true" /> : <Expand size={18} aria-hidden="true" />}
    </button></div>
    {content}
    <p className="direction-lab-caption">{t("직접 만든 학습 도식 · 작품 원본과 별도로 실험해요.", "Original learning diagrams · Experiment separately from your artwork.")}</p>
  </div>;
}

export default DirectionLab;
