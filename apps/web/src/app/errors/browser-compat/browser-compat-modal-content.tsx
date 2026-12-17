import { restStatusText } from "../../../shared/rest-status-i18n";
import { AlertCircle, AlertTriangle, Monitor, RefreshCw, X } from "lucide-react";
import React, { useEffect, useRef, useState } from "react";

import { copyText } from "../../../shared/lib/copy-text";
import { translateBilingualValueForActiveLocale } from "../../../shared/lib/i18n-bilingual-copy";

const bi = <TKo, TEn>(ko: TKo, en: TEn): TKo =>
  translateBilingualValueForActiveLocale("browser-compat", ko, en);
import { allowStudioProgrammaticReload } from "../../../shared/lib/programmatic-reload";
import {
  checkBrowserCompatibility,
  formatMissingFeatureLabel,
  getBrowserInfo,
} from "../../../platform/browser/browser-check";


import type { BrowserCompatModalProps } from "./browser-compat-modal";

export const BrowserCompatModalContent: React.FC<BrowserCompatModalProps> = ({
  isOpen,
  onClose,
  reason,
  missingFeatures = [],
  isBlocking = false,
}) => {
  const [copyState, setCopyState] = useState<"copied" | "failed" | null>(null);
  // 언마운트 뒤 setState 를 막는다. 이 모달은 새로고침 버튼과 같은 화면에 있어 실제로 사라진다.
  const copyStateRef = useRef(true);
  const copyResetRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    copyStateRef.current = true;
    return () => {
      copyStateRef.current = false;
      if (copyResetRef.current !== null) clearTimeout(copyResetRef.current);
    };
  }, []);
  useEffect(() => {
    if (!isOpen) return;
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const initialTarget = dialogRef.current?.querySelector<HTMLElement>("button, a[href]");
    initialTarget?.focus();
    const onWindowKeyDown = (event: KeyboardEvent) => {
      if (!isBlocking && event.key === "Escape") {
        event.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", onWindowKeyDown);
    return () => {
      window.removeEventListener("keydown", onWindowKeyDown);
      if (previousFocus && document.contains(previousFocus)) {
        previousFocus.focus();
      }
    };
  }, [isBlocking, isOpen, onClose]);
  if (!isOpen) return null;

  const browser = getBrowserInfo();
  const compat = checkBrowserCompatibility();
  const actualMissing = missingFeatures.length > 0 ? missingFeatures : compat.missingFeatures;

  const handleRefresh = () => {
    allowStudioProgrammaticReload();
    window.location.reload();
  };

  // 이 버튼은 지원되지 않는 인앱 브라우저에서 사용자가 진짜 브라우저로 빠져나가는 유일한
  // 출구다. 그런데 인앱 WebView 는 clipboard 를 아예 안 주거나 사용자 제스처를 비동기
  // 클립보드까지 전달하지 않아 NotAllowedError 로 거절한다. 예전 코드는 결과를 기다리지 않고
  // "복사됨"을 띄웠으므로, 출구가 막힌 사용자에게 성공했다고 말하고 있었다.
  const handleCopyLink = () => {
    const href = window.location.href;
    void copyText(href).then((ok) => {
      if (!copyStateRef.current) return;
      setCopyState(ok ? "copied" : "failed");
      if (copyResetRef.current !== null) clearTimeout(copyResetRef.current);
      copyResetRef.current = setTimeout(() => {
        if (copyStateRef.current) setCopyState(null);
      }, 2000);
    });
  };

  return (
    <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4 sm:p-6 animate-fade-in duration-200">
      {/* 백드롭 레이어 (Glassmorphism & Backdrop Blur) */}
      <div
        role={isBlocking ? "presentation" : "button"}
        tabIndex={isBlocking ? undefined : 0}
        aria-label={isBlocking ? undefined : bi("모달 닫기", "Close dialog")}
        className="fixed inset-0 bg-canvas/80 backdrop-blur-md [-webkit-backdrop-filter:blur(12px)] transition-opacity motion-reduce:transition-none"
        onClick={isBlocking ? undefined : onClose}
        onKeyDown={(e) => {
          if (!isBlocking && (e.key === "Enter" || e.key === "Escape" || e.key === " ")) {
            onClose();
          }
        }}
      />

      {/* 모달 팝업 컨테이너 */}
      <div ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby="browser-compat-title" aria-describedby="browser-compat-description" data-stable-contrast="true" className="relative max-h-[calc(100dvh-2rem)] w-full max-w-lg overflow-y-auto overscroll-contain rounded-3xl border border-line-strong bg-panel/95 p-5 sm:p-8 text-fg shadow-xl backdrop-blur-xl [-webkit-backdrop-filter:blur(24px)]">
        {/* 닫기 버튼 (비블로킹 모드일 때만 표시) */}
        {!isBlocking && (
          <button
            type="button"
            onClick={onClose}
            aria-label={bi("닫기", "Close")}
            className="absolute top-4 right-4 inline-flex h-11 w-11 items-center justify-center rounded-full bg-raised/70 text-fg-2 hover:bg-raised hover:text-fg transition-colors"
          >
            <X size={18} />
          </button>
        )}

        {/* 메인 헤더 & 아이콘 */}
        <div className={`flex items-start gap-4 mb-6 ${!isBlocking ? "pr-12" : ""}`}>
          <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-warning-soft border border-warning/50 text-warning shadow-inner">
            <Monitor size={28} />
          </div>
          <div>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-warning-soft px-3 py-1 text-xs font-semibold text-warning border border-warning/50">
              <AlertCircle size={12} /> {bi("브라우저 호환성 안내", "Browser compatibility")}
            </span>
            <h3 id="browser-compat-title" className="mt-2 text-xl font-bold tracking-tight text-fg sm:text-2xl">
              {restStatusText("rest.status.browserCompat.title", "최신 브라우저 업데이트가 필요해요")}
            </h3>
          </div>
        </div>

        {/* 내용 가이드 */}
        <div id="browser-compat-description" className="space-y-4 text-sm text-fg-2 leading-relaxed">
          <p>
{bi(
              `지금 쓰는 브라우저(${browser.name} ${browser.version})는 툰스튜디오의 3D 스튜디오와 최신 웹 표준 기능을 제대로 지원하지 못할 수 있어요.`,
              `Your current browser (${browser.name} ${browser.version}) may not fully support ToonStudio's 3D studio and newer web features.`,
            )}
          </p>

          {reason && (
            <details className="rounded-xl border border-bad/30 bg-bad/10 p-3.5 text-xs text-bad">
              <summary className="cursor-pointer font-semibold select-none">{bi("기술 세부 정보", "Technical details")}</summary>
              <div className="mt-2 flex items-start gap-2 font-mono break-all">
                <AlertTriangle size={14} className="shrink-0 mt-0.5 text-bad" />
                <span>{reason}</span>
              </div>
            </details>
          )}

          {actualMissing.length > 0 && (
            <div className="rounded-xl border border-line bg-card p-3.5 text-xs">
              <span className="font-semibold text-fg block mb-1.5">{bi("지원하지 않는 기능:", "Unsupported features:")}</span>
              <ul className="list-disc list-inside space-y-1 text-fg-3">
                {actualMissing.map((feat, idx) => (
                  <li key={idx}>
                    {typeof formatMissingFeatureLabel === "function"
                      ? formatMissingFeatureLabel(feat)
                      : feat}
                  </li>
                ))}
              </ul>
            </div>
          )}

          <p className="text-xs text-fg-3">
            {bi("더 빠르고 안전하게 쓰려면 아래 추천 브라우저를 최신 버전으로 업데이트한 뒤 다시 접속해 주세요.", "For a faster, safer experience, update to the latest version of a recommended browser below and reconnect.")}
          </p>
        </div>

        {/* 추천 브라우저 다운로드 링크 그리드 */}
        <div className="mt-6 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          <a
            href="https://www.google.com/chrome/"
            target="_blank"
            rel="noopener noreferrer"
            className="flex min-h-11 flex-col items-center justify-center rounded-2xl border border-line bg-card p-3 text-center transition-colors duration-150 hover:border-line-strong hover:bg-raised"
          >
            <svg viewBox="0 0 24 24" className="mb-2 size-5 text-fg-2" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
              <circle cx="12" cy="12" r="9" />
              <circle cx="12" cy="12" r="3.5" fill="currentColor" fillOpacity="0.18" />
              <path d="M12 8.5h8.2M8.9 13.7 4.8 6.6M15.1 13.7 11 20.8" strokeLinecap="round" />
            </svg>
            <span className="text-xs font-semibold text-fg">Chrome</span>
            <span className="text-xs text-fg-3">{bi("권장", "Recommended")}</span>
          </a>

          <a
            href="https://www.microsoft.com/edge"
            target="_blank"
            rel="noopener noreferrer"
            className="flex min-h-11 flex-col items-center justify-center rounded-2xl border border-line bg-card p-3 text-center transition-colors duration-150 hover:border-line-strong hover:bg-raised"
          >
            <svg viewBox="0 0 24 24" className="mb-2 size-5 text-fg-2" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
              <path d="M20 12.5a8 8 0 1 0-4.2 7c2.4-1.3 4.2-3.4 4.2-7Z" />
              <path d="M5 13c1.8-4.2 6.8-5.2 10.5-3.2 2.1 1.2 2.8 3.6 1 5.2-2.2 1.9-5.8 1.4-7.2-.8" strokeLinecap="round" />
            </svg>
            <span className="text-xs font-semibold text-fg">Edge</span>
            <span className="text-xs text-fg-3">{bi("최신", "Latest")}</span>
          </a>

          <a
            href="https://www.apple.com/safari/"
            target="_blank"
            rel="noopener noreferrer"
            className="flex min-h-11 flex-col items-center justify-center rounded-2xl border border-line bg-card p-3 text-center transition-colors duration-150 hover:border-line-strong hover:bg-raised"
          >
            <svg viewBox="0 0 24 24" className="mb-2 size-5 text-fg-2" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
              <circle cx="12" cy="12" r="9" />
              <polygon points="15.5,8.5 13.4,13.4 8.5,15.5 10.6,10.6" fill="currentColor" fillOpacity="0.22" strokeLinejoin="round" />
            </svg>
            <span className="text-xs font-semibold text-fg">Safari</span>
            <span className="text-xs text-fg-3">macOS/iOS</span>
          </a>

          <a
            href="https://www.mozilla.org/firefox/"
            target="_blank"
            rel="noopener noreferrer"
            className="flex min-h-11 flex-col items-center justify-center rounded-2xl border border-line bg-card p-3 text-center transition-colors duration-150 hover:border-line-strong hover:bg-raised"
          >
            <svg viewBox="0 0 24 24" className="mb-2 size-5 text-fg-2" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
              <path d="M19.5 11.5a7.5 7.5 0 1 1-4.8-7c-1.8 1.6-2 3.8-.5 5.2 1.6 1.4 3.6.5 5.3 1.8Z" strokeLinejoin="round" />
              <circle cx="12" cy="13" r="3" fill="currentColor" fillOpacity="0.16" />
            </svg>
            <span className="text-xs font-semibold text-fg">Firefox</span>
            <span className="text-xs text-fg-3">{bi("최신", "Latest")}</span>
          </a>
        </div>

        {/* 푸터 하단 버튼 */}
        <div className="mt-7 flex flex-wrap items-center justify-end gap-2.5 pt-4 border-t border-line-strong">
          <button
            type="button"
            onClick={handleCopyLink}
            className="inline-flex min-h-11 max-w-full items-center justify-center rounded-xl border border-line-strong bg-card px-4 py-2.5 text-center text-xs font-medium leading-tight text-fg hover:bg-raised transition-colors"
          >
            {copyState === "copied"
              ? bi("주소를 복사했어요", "Address copied")
              : copyState === "failed"
                ? restStatusText("rest.status.browserCompat.copyFailed", "복사할 수 없어요. 주소창에서 직접 복사해 주세요")
                : bi("접속 주소 복사", "Copy address")}
          </button>

          <button
            type="button"
            onClick={handleRefresh}
            className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-accent bg-accent px-4 py-2.5 text-xs font-semibold text-on-accent hover:bg-accent-2 transition-colors"
          >
            <RefreshCw size={14} />
            {bi("새로고침", "Refresh")}
          </button>

          {!isBlocking && (
            <button
              type="button"
              onClick={onClose}
              className="inline-flex min-h-11 items-center justify-center rounded-xl bg-accent px-4 py-2.5 text-xs font-semibold text-on-accent hover:bg-accent-2 transition-colors shadow-lg"
            >
              {bi("호환 모드로 계속하기", "Continue in compatibility mode")}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
