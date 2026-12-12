import { translateCurrentStaticSourceText } from "@/shared/lib/i18n-bilingual-copy";
import { useModalBackgroundInert } from "@/shared/lib/use-modal-background-inert";
import { useEffect, useId, useLayoutEffect, useRef, type RefObject } from "react";
import { createPortal } from "react-dom";

import { AuthForm } from "./auth-form";

export interface AuthModalProps {
  onClose: () => void;
  returnFocusRef?: RefObject<HTMLElement | null>;
  fallbackFocusRef?: RefObject<HTMLElement | null>;
  initialMode?: "login" | "signup";
}

function modalTargets(panel: HTMLElement) {
  const candidates = panel.querySelectorAll<HTMLElement>(
    "a[href], button, input, select, textarea, summary, iframe, [tabindex]"
  );
  return Array.from(candidates).filter((item) => {
    if (item.tabIndex < 0 || item.matches(":disabled, input[type=hidden]")) return false;
    if (item.closest("[hidden], [inert], [aria-hidden=true], details:not([open]) > :not(summary)")) return false;
    const style = getComputedStyle(item);
    return style.visibility !== "hidden" && style.display !== "none";
  });
}

/**
 * AuthModal — 인증 다이얼로그 셸.
 *
 * 폼 본체는 AuthForm이 맡고, 이 셸은 다이얼로그 전용 책임만 진다.
 * 오버레이·포털, Escape 닫기, 배경 스크롤 잠금과 inert 처리, 탭 순환 포커스 트랩,
 * 닫힐 때 호출 트리거로 포커스 복원이 여기 있다.
 * 인증 페이지(/auth/login·signup)는 같은 AuthForm을 셸 없이 페이지 본문에 직접 그린다.
 */
export function AuthModal({
  onClose,
  returnFocusRef,
  fallbackFocusRef,
  initialMode = "login",
}: AuthModalProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  const openerRef = useRef<HTMLElement | null>(null);
  const titleId = useId();
  const descriptionId = useId();

  // Escape 로 닫기 (키보드 접근성)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  // inert를 설정하기 전 원래 포커스 요소를 먼저 기록한 뒤, 배경 가지를 inert 처리하고 스크롤을 잠근다.
  useLayoutEffect(() => {
    const ownerDocument = panelRef.current?.ownerDocument ?? document;
    const active = ownerDocument.activeElement;
    openerRef.current = active instanceof HTMLElement && active !== ownerDocument.body && active !== ownerDocument.documentElement
      ? active
      : null;
  }, []);

  useModalBackgroundInert(panelRef, true, { lockScroll: true });

  // 포커스 트랩(Tab 순환을 다이얼로그 내부로 가둠) + 닫힐 때 호출 트리거로 포커스 복원.
  // prevActive 캡처는 포커스 이동보다 먼저여야 트리거(예: '로그인' 버튼)가 잡힌다.
  // (autoFocus는 commit 단계라 effect보다 먼저 실행돼 트리거 대신 입력을 캡처하므로 사용하지 않음)
  useEffect(() => {
    const prevActive = openerRef.current;
    const explicitReturnTarget = returnFocusRef?.current;
    const fallback = fallbackFocusRef?.current;
    // 터치 환경에서는 화면 키보드가 가입 탭과 소셜 로그인을 가리지 않도록 한다.
    const byTouch = window.matchMedia?.("(pointer: coarse)")?.matches;
    const firstField = byTouch
      ? '[role="tab"][aria-selected="true"]'
      : 'input[name="name"], input[name="email"], input[type="email"]';
    panelRef.current?.querySelector<HTMLElement>(firstField)?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Tab" || !panelRef.current) return;
      const f = modalTargets(panelRef.current);
      if (f.length === 0) return;
      const first = f[0];
      const last = f[f.length - 1];
      // 포커스가 패널 밖이면 무조건 첫 요소로 회수 (배경으로 탭 이탈 방지)
      if (!panelRef.current.contains(document.activeElement)) {
        e.preventDefault();
        first.focus();
        return;
      }
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      if (explicitReturnTarget?.isConnected) {
        explicitReturnTarget.focus({ preventScroll: true });
        return;
      }
      if (prevActive?.isConnected) prevActive.focus({ preventScroll: true });
      else if (fallback?.isConnected) fallback.focus({ preventScroll: true });
    };
  }, [returnFocusRef, fallbackFocusRef]);

  if (typeof document === "undefined") return null;
  return createPortal(
    <div
      data-auth-overlay="true"
      className="fixed inset-0 z-[200] flex h-[100dvh] items-center justify-center overscroll-contain p-3 sm:p-6"
    >
      <button
        type="button"
        aria-label={translateCurrentStaticSourceText(
          "domains.auth.components.auth.modal",
          "ko",
          "닫기"
        )}
        tabIndex={-1}
        data-app-tooltip-exclude="true"
        onClick={onClose}
        className="absolute inset-0 bg-[var(--color-overlay)]"
      />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
        data-auth-modal="true"
        className="relative max-h-[calc(100dvh-1.5rem)] w-full max-w-lg overflow-y-auto overscroll-contain rounded-2xl border border-line-strong bg-panel shadow-[var(--elevation-3)] motion-safe:animate-[fade-up_0.22s_var(--ease-out-expo)_both] sm:max-h-[calc(100dvh-3rem)] [@media(min-height:24rem)]:scroll-pt-24"
      >
        <AuthForm
          variant="dialog"
          initialMode={initialMode}
          titleId={titleId}
          descriptionId={descriptionId}
          onSignedIn={onClose}
          onDismiss={onClose}
        />
      </div>
    </div>,
    document.body
  );
}
