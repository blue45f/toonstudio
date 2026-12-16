import { ArrowRight, FileUp, FolderOpen, RotateCcw } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";

import Link from "@/shared/navigation/router-link";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { StudioSurfaceCard } from "../studio-cuttoon-editor/StudioSurfaceCard";
import {
  createFirstActionRequestId,
  markFirstActionTelemetry,
  settleFirstActionRequest,
  useFirstActionStartPort,
  type RecentWorkResumeState,
  type StudioStarterFormatId,
} from "./studio-first-action-port";

export interface StudioFirstActionStartSurfaceProps {
  readonly locale: string;
  readonly recent: RecentWorkResumeState;
  readonly onRetryRecent?: () => void;
  readonly onNavigateHref?: (href: string) => void;
}

/**
 * 첫 3초 시작 표면: 모달/스크롤 장벽 없이 최근 작업 1클릭 복귀 + 4대 포맷 즉시 시작 + 로컬 불러오기 제공.
 */
export function StudioFirstActionStartSurface({
  locale,
  recent,
  onRetryRecent,
  onNavigateHref,
}: StudioFirstActionStartSurfaceProps) {
  const isKo = locale.startsWith("ko");
  const headingId = useId();
  const errorId = useId();
  const navigate = useNavigate();
  const port = useFirstActionStartPort(locale);
  const requestLockRef = useRef<string | null>(null);
  const settleTimerRef = useRef<number | null>(null);
  const [busyFormat, setBusyFormat] = useState<StudioStarterFormatId | null>(null);
  const [startError, setStartError] = useState<string | null>(null);

  useEffect(() => {
    markFirstActionTelemetry();
    return () => {
      if (settleTimerRef.current !== null && typeof window !== "undefined") {
        window.clearTimeout(settleTimerRef.current);
      }
      if (requestLockRef.current !== null) {
        settleFirstActionRequest(requestLockRef.current);
        requestLockRef.current = null;
      }
    };
  }, []);

  const handleStart = (formatId: StudioStarterFormatId) => {
    if (requestLockRef.current !== null) return;
    const reqId = createFirstActionRequestId(formatId);
    requestLockRef.current = reqId;
    setBusyFormat(formatId);
    setStartError(null);
    try {
      const href = port.startFormat(formatId, reqId);
      if (onNavigateHref) {
        onNavigateHref(href);
      } else {
        navigate(href);
      }
      if (typeof window !== "undefined") {
        settleTimerRef.current = window.setTimeout(() => {
          settleFirstActionRequest(reqId);
          settleTimerRef.current = null;
        }, 0);
      }
    } catch {
      settleFirstActionRequest(reqId);
      requestLockRef.current = null;
      setBusyFormat(null);
      setStartError(
        isKo
          ? "이 브라우저 저장소에 새 작업을 열지 못했어요. 기존 작업은 안전하며 저장 공간을 확인한 뒤 다시 시도해 주세요."
          : "Could not save a new work in browser storage. Existing works are safe; check storage and retry.",
      );
    }
  };

  return (
    <section
      aria-labelledby={headingId}
      data-studio-first-action-surface="true"
      className="rounded-2xl border border-line bg-panel p-4"
    >
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="min-w-0">
          <h2 id={headingId} className="text-base font-semibold text-fg [word-break:keep-all]">
            {isKo ? "바로 작업 시작하기" : "Jump right into your canvas"}
          </h2>
          {recent.status === "loading" ? (
            <p role="status" className="mt-1 text-xs text-fg-2 [word-break:keep-all]">
              {isKo ? "최근 작업을 불러오고 있어요…" : "Checking your recent work…"}
            </p>
          ) : null}
          {recent.status === "empty" ? (
            <p className="mt-1 text-xs text-fg-2 [word-break:keep-all]">
              {isKo ? "원하는 포맷을 고르면 설정 없이 바로 캔버스가 열려요." : "Pick a format to open the canvas without setup."}
            </p>
          ) : null}
          {recent.status === "failed" ? (
            <div role="alert" className="mt-1 flex flex-wrap items-center gap-2 text-xs text-warn [word-break:keep-all]">
              <span>{recent.message}</span>
              {onRetryRecent ? (
                <button
                  type="button"
                  onClick={onRetryRecent}
                  className="inline-flex min-h-11 items-center gap-1 rounded-lg border border-line px-3 font-semibold text-fg hover:bg-raised"
                >
                  <RotateCcw size={14} aria-hidden="true" />
                  {isKo ? "다시 불러오기" : "Retry"}
                </button>
              ) : null}
            </div>
          ) : null}
          {recent.status === "ready" ? (
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <Link
                href={recent.href}
                onMouseEnter={() => { void port.warmEditor(); }}
                data-studio-resume-recent-cta="true"
                className={buttonClass({ variant: "solid", size: "md", className: "min-h-11 gap-2 rounded-lg [word-break:keep-all]" })}
              >
                <FolderOpen size={16} aria-hidden="true" />
                <span>{isKo ? `이어서 그리기: ${recent.title}` : `Resume: ${recent.title}`}</span>
                <span className="text-xs opacity-85 tabular-nums">{recent.updatedLabel}</span>
                <ArrowRight size={15} aria-hidden="true" />
              </Link>
            </div>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/studio/import"
            data-studio-first-action-import="true"
            className={buttonClass({ variant: "outline", size: "md", className: "min-h-11 gap-2 rounded-lg [word-break:keep-all]" })}
          >
            <FileUp size={15} aria-hidden="true" />
            <span>{isKo ? "로컬 파일 열기" : "Open local file"}</span>
          </Link>
        </div>
      </div>

      <StudioSurfaceCard
        role="group"
        aria-label={isKo ? "포맷별 새 작업 바로 시작" : "Start by format"}
        className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4"
      >
        {port.formats.map((item) => {
          const busy = busyFormat === item.id;
          return (
            <button
              key={item.id}
              type="button"
              disabled={busyFormat !== null}
              aria-busy={busy || undefined}
              aria-describedby={startError ? errorId : undefined}
              data-studio-starter-format={item.id}
              onMouseEnter={() => { void port.warmEditor(); }}
              onFocus={() => { void port.warmEditor(); }}
              onClick={() => handleStart(item.id)}
              className="flex min-h-11 flex-col items-start justify-center rounded-xl border border-line bg-card px-3 py-2 text-left transition-colors hover:border-accent hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-60 [word-break:keep-all]"
            >
              <span className="text-sm font-semibold text-fg">
                {busy ? (isKo ? "여는 중…" : "Opening…") : (isKo ? item.labelKo : item.labelEn)}
              </span>
              <span className="text-xs text-fg-2">
                {isKo ? item.subtitleKo : item.subtitleEn}
              </span>
            </button>
          );
        })}
      </StudioSurfaceCard>

      {startError ? (
        <p id={errorId} role="alert" className="mt-2 text-xs text-bad [word-break:keep-all]">
          {startError}
        </p>
      ) : null}
    </section>
  );
}
