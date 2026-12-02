import { cx } from "@/shared/lib/cx";

type MotifKind = "fantasy" | "romance" | "action" | "mystery" | "martial" | "slice" | "editorial";

function resolveMotifKind(genres: readonly string[] | undefined): MotifKind {
  if (!Array.isArray(genres) || genres.length === 0) return "editorial";
  const joined = genres.join(" ").toLowerCase();
  if (/무협|사극|동양|역사|martial|historical/u.test(joined)) return "martial";
  if (/로맨스|순정|멜로|bl|gl|romance/u.test(joined)) return "romance";
  if (/액션|헌터|히어로|스포츠|소년|배틀|action|sports/u.test(joined)) return "action";
  if (/스릴러|미스터리|공포|추리|느와르|범죄|thriller|mystery|horror/u.test(joined)) return "mystery";
  if (/판타지|sf|이세계|모험|게임|fantasy|sci-fi|adventure/u.test(joined)) return "fantasy";
  if (/일상|드라마|개그|코미디|학원|치유|감성|slice|drama|comedy|school/u.test(joined)) return "slice";
  return "editorial";
}

/**
 * 표지가 없거나 외부 원본이 만료됐을 때 포스터 바탕에 얹는 에디토리얼 장르 라인아트.
 * 전경 색은 항상 currentColor를 상속해 호출 표면의 테마 토큰 계약을 그대로 지킨다.
 */
export function EditorialCoverMotif({
  genres,
  className,
}: {
  readonly genres?: readonly string[];
  readonly className?: string;
}) {
  const kind = resolveMotifKind(genres);
  return (
    <svg
      viewBox="0 0 180 240"
      fill="none"
      aria-hidden="true"
      focusable="false"
      preserveAspectRatio="xMidYMid slice"
      className={cx("pointer-events-none select-none", className)}
    >
      <rect x="10" y="10" width="160" height="220" rx="6" stroke="currentColor" strokeWidth="0.8" strokeOpacity="0.45" />
      <line x1="22" y1="26" x2="158" y2="26" stroke="currentColor" strokeWidth="0.7" strokeOpacity="0.35" />
      <line x1="22" y1="214" x2="158" y2="214" stroke="currentColor" strokeWidth="0.7" strokeOpacity="0.35" />
      {kind === "fantasy" && (
        <g stroke="currentColor" strokeWidth="1" strokeOpacity="0.55">
          <circle cx="90" cy="108" r="50" />
          <circle cx="90" cy="108" r="32" strokeDasharray="3 4" />
          <path d="M90 44 L98 100 L154 108 L98 116 L90 172 L82 116 L26 108 L82 100 Z" strokeOpacity="0.6" />
        </g>
      )}
      {kind === "romance" && (
        <g stroke="currentColor" strokeWidth="1" strokeOpacity="0.55">
          <circle cx="90" cy="106" r="44" />
          <path d="M90 54 C116 74 116 138 90 158 C64 138 64 74 90 54 Z" />
          <path d="M38 106 C58 80 122 80 142 106 C122 132 58 132 38 106 Z" strokeOpacity="0.45" />
        </g>
      )}
      {kind === "action" && (
        <g stroke="currentColor" strokeWidth="1.1" strokeOpacity="0.55">
          <path d="M18 178 L162 56" />
          <path d="M18 152 L140 48" strokeOpacity="0.42" />
          <path d="M44 188 L162 88" strokeOpacity="0.42" />
          <polygon points="90,62 128,118 90,156 52,118" strokeOpacity="0.5" />
        </g>
      )}
      {kind === "mystery" && (
        <g stroke="currentColor" strokeWidth="0.95" strokeOpacity="0.55">
          <circle cx="90" cy="110" r="54" />
          <circle cx="90" cy="110" r="38" />
          <circle cx="90" cy="110" r="22" />
          <line x1="90" y1="42" x2="90" y2="178" strokeOpacity="0.38" />
          <line x1="24" y1="110" x2="156" y2="110" strokeOpacity="0.38" />
        </g>
      )}
      {kind === "martial" && (
        <g stroke="currentColor" strokeWidth="1.1" strokeOpacity="0.55">
          <path d="M24 148 Q64 96 102 124 T158 82" />
          <path d="M24 168 Q70 120 112 142 T158 106" strokeOpacity="0.4" />
          <circle cx="122" cy="72" r="20" strokeOpacity="0.48" />
        </g>
      )}
      {kind === "slice" && (
        <g stroke="currentColor" strokeWidth="0.95" strokeOpacity="0.5">
          <rect x="38" y="54" width="104" height="114" rx="52" />
          <line x1="90" y1="54" x2="90" y2="168" strokeOpacity="0.4" />
          <line x1="38" y1="114" x2="142" y2="114" strokeOpacity="0.4" />
        </g>
      )}
      {kind === "editorial" && (
        <g stroke="currentColor" strokeWidth="0.9" strokeOpacity="0.5">
          <rect x="34" y="52" width="112" height="120" rx="2" />
          <line x1="34" y1="92" x2="146" y2="92" strokeOpacity="0.4" />
          <line x1="34" y1="132" x2="146" y2="132" strokeOpacity="0.4" />
          <circle cx="90" cy="112" r="18" strokeOpacity="0.55" />
        </g>
      )}
    </svg>
  );
}
