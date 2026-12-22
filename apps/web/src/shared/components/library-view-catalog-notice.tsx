import { RefreshCw } from "lucide-react";
import { useEffect, useRef, type RefObject } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import { LoadErrorLine } from "./feedback/load-error-line";
import { buttonClass } from "./ui/button-utils";

export function LibraryCatalogNotice({ missing, status, onRetry, resolvedFocus }: {
  missing: number;
  status: "loading" | "error" | "ready";
  onRetry: () => void;
  resolvedFocus: RefObject<HTMLElement | null>;
}) {
  const bt = useBilingual("LibraryCatalogNotice");
  const retryHadFocus = useRef(false);
  useEffect(() => {
    if (missing > 0 || !retryHadFocus.current) return;
    retryHadFocus.current = false;
    if (document.activeElement === document.body) resolvedFocus.current?.focus({ preventScroll: true });
  }, [missing, resolvedFocus]);

  if (missing <= 0) return null;
  const loading = status === "loading";
  const title = loading ? bt("작품 정보를 불러오는 중이에요", "Loading story information")
    : status === "error" ? bt("작품 정보를 불러오지 못했어요", "We couldn't load story information")
    : bt("일부 작품 정보를 찾을 수 없어요", "Some story information is unavailable");

  const kept = bt("저장한 내 기록은 그대로예요.", "Your records are still saved.");

  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
      {status === "error" ? (
        <LoadErrorLine title={title} detail={kept} className="flex-1 basis-60" />
      ) : (
        <p role="status" className="m-0 min-w-0 flex-1 basis-40 text-sm font-semibold text-fg [word-break:keep-all]">
          {title}
          {loading ? null : <span className="sr-only"> {kept}</span>}
        </p>
      )}
      <button
        type="button"
        aria-disabled={loading}
        onClick={(event) => {
          if (loading) return;
          retryHadFocus.current = event.currentTarget === document.activeElement;
          onRetry();
        }}
        onBlur={() => { retryHadFocus.current = false; }}
        className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11 gap-1.5 aria-disabled:opacity-60" })}
      >
        <RefreshCw size={15} aria-hidden="true" /> {bt("작품 정보 다시 확인", "Check story information again")}
      </button>
    </div>
  );
}
