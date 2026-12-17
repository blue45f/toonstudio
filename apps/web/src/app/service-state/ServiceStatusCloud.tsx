import { Cloud, CloudOff, RefreshCw } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";
import Link from "@/shared/navigation/router-link";

export interface ServiceStatusCloudProps {
  readonly anchor: HTMLElement;
  readonly tone: "degraded" | "warming" | "recovered";
  /** 접힌 상태에서 이름 풍선·화면 읽기로 알리는 한 줄. */
  readonly label: string;
  readonly title: string;
  readonly description: string;
  readonly checking?: boolean;
  readonly onRefresh?: () => void;
}

/**
 * 온라인 기능 제한 알림을 머리의 작은 구름 하나로 줄였다. 누르면 원인과 '다시 확인'·상태 자세히가 펼쳐진다.
 * 본문 위에 떠서 내용을 가리지 않는다.
 */
export function ServiceStatusCloud({ anchor, tone, label, title, description, checking = false, onRefresh }: ServiceStatusCloudProps) {
  const bt = useBilingual("ServiceDegradedBanner");
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const rootRef = useRef<HTMLSpanElement>(null);
  const Icon = tone === "recovered" ? Cloud : CloudOff;

  useEffect(() => {
    if (!open) return undefined;
    const onPointerDown = (event: PointerEvent) => {
      if (event.target instanceof Node && !rootRef.current?.contains(event.target)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setOpen(false);
      rootRef.current?.querySelector("button")?.focus();
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  return createPortal(
    <span ref={rootRef} className="service-cloud" data-service-degraded-banner={tone === "recovered" ? "recovered" : "degraded"} data-service-status-placement="header" data-tone={tone}>
      <button
        type="button"
        className="service-cloud__trigger"
        aria-label={label}
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        data-tooltip={label}
        onClick={() => setOpen((value) => !value)}
      >
        <Icon size={20} strokeWidth={1.8} aria-hidden="true" />
        <span className="service-cloud__dot" aria-hidden="true" />
      </button>
      <span role="status" aria-live="polite" className="sr-only">{label}</span>
      {open ? (
        <span id={panelId} role="dialog" aria-label={title} className="service-cloud__panel">
          <strong className="service-cloud__title">{title}</strong>
          <span className="service-cloud__body">{description}</span>
          {onRefresh ? (
            <span className="service-cloud__actions">
              <button type="button" onClick={onRefresh} disabled={checking} className="service-cloud__action">
                <RefreshCw size={14} aria-hidden="true" className={cn(checking && "animate-spin motion-reduce:animate-none")} />
                {checking ? bt("확인 중", "Checking") : bt("다시 확인", "Check again")}
              </button>
              <Link href="/status" className="service-cloud__action">{bt("상태 자세히", "Status details")}</Link>
            </span>
          ) : null}
        </span>
      ) : null}
    </span>,
    anchor,
  );
}
