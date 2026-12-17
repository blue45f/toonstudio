import { Star } from "lucide-react";

import { cx } from "@/shared/lib/cx";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

const SIZES = { xs: 11, sm: 13, md: 16, lg: 22 } as const;

// 별점 표시 (0~5, 0.5 지원). 회색 별 위에 악센트 별을 너비%로 클립.
export function Stars({
  value,
  size = "md",
  className,
}: {
  value: number;
  size?: keyof typeof SIZES;
  className?: string;
}) {
  const bt = useBilingual("shared-stars");
  const px = SIZES[size];
  const pct = Math.max(0, Math.min(100, (value / 5) * 100));
  return (
    <span
      role="img"
      className={cx("relative inline-flex shrink-0", className)}
      style={{ gap: px * 0.12 }}
      aria-label={bt(`별점 ${value.toFixed(1)} / 5`, `Rated ${value.toFixed(1)} out of 5`)}
    >
      <span className="inline-flex" style={{ gap: px * 0.12 }}>
        {Array.from({ length: 5 }).map((_, i) => (
          <Star
            key={i}
            size={px}
            className="text-[oklch(0.48_0.018_68)]"
            strokeWidth={1.55}
          />
        ))}
      </span>
      <span
        className="absolute inset-0 inline-flex overflow-hidden"
        style={{ width: `${pct}%`, gap: px * 0.12 }}
      >
        {Array.from({ length: 5 }).map((_, i) => (
          <Star
            key={i}
            size={px}
            className="shrink-0 fill-accent text-accent drop-shadow-[0_0_5px_oklch(0.72_0.185_42/0.34)]"
            strokeWidth={1.55}
          />
        ))}
      </span>
    </span>
  );
}

// 평점 + 숫자 묶음. estimated=합성 지표(카카오웹툰·웹소설)면 별점을 보여주지 않고
// "별점 정보가 없어요"로 표기한다 — 합성값을 별점인 것처럼 내보내지 않는다.
export function RatingInline({
  value,
  count,
  size = "sm",
  estimated,
  className,
}: {
  value: number;
  count?: number;
  size?: keyof typeof SIZES;
  estimated?: boolean;
  className?: string;
}) {
  const bt = useBilingual("shared-stars");
  if (estimated) {
    return (
      <span className={cx("inline-flex items-center gap-1.5", className)}>
        <span className="text-sm text-fg-3">{bt("별점 정보가 없어요", "No rating yet")}</span>
      </span>
    );
  }
  return (
    <span className={cx("inline-flex items-center gap-1.5", className)}>
      <Stars value={value} size={size} />
      <span className="numeral text-sm text-fg">{value.toFixed(1)}</span>
      {count != null && (
        <span className="text-xs text-fg-3 tnum">({count.toLocaleString(bt("ko-KR", "en-US"))})</span>
      )}
    </span>
  );
}
