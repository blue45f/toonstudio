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

// 평점 + 숫자 묶음. estimated=합성 지표(카카오웹툰·웹소설)면 아무것도 그리지 않는다 —
// 합성값을 별점인 것처럼 내보내지 않고, 없다는 말을 카드마다 되풀이하지도 않는다.
// xs 는 목록·카드용이라 별 하나와 숫자만 쓴다.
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
  if (estimated) return null;
  const compact = size === "xs";
  return (
    <span className={cx("inline-flex shrink-0 items-center", compact ? "gap-1" : "gap-1.5", className)}>
      {compact ? (
        <>
          <Star size={SIZES.xs} strokeWidth={1.55} aria-hidden className="shrink-0 fill-accent text-accent" />
          <span className="sr-only">{bt("별점", "Rating")} </span>
        </>
      ) : (
        <Stars value={value} size={size} />
      )}
      <span className={cx("numeral text-fg", compact ? "text-xs" : "text-sm")}>{value.toFixed(1)}</span>
      {count != null && (
        <span className="text-xs text-fg-3 tnum">({count.toLocaleString(bt("ko-KR", "en-US"))})</span>
      )}
    </span>
  );
}
