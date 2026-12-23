export type ResultStatus = "ready" | "review" | "blocked" | "pass" | "warning";

export const FIELD_CLASS =
  "min-h-10 w-full rounded-xl border border-line bg-panel px-3 text-sm text-fg outline-none transition-colors focus:border-accent focus:ring-2 focus:ring-accent/20";

export function safeResult<T>(factory: () => T): T | null {
  try {
    return factory();
  } catch {
    return null;
  }
}

const STATUS_LABELS: Readonly<Record<ResultStatus, { readonly ko: string; readonly en: string }>> = {
  ready: { ko: "준비됨", en: "Ready" },
  review: { ko: "확인 필요", en: "Review" },
  blocked: { ko: "수정 필요", en: "Blocked" },
  pass: { ko: "문제 없음", en: "Pass" },
  warning: { ko: "확인 필요", en: "Warning" },
};

export function statusLabel(status: ResultStatus, bt: (ko: string, en: string) => string): string {
  const label = STATUS_LABELS[status];
  return bt(label.ko, label.en);
}
