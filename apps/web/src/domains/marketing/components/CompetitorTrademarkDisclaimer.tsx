import type { ReactElement } from "react";
import { Scale } from "lucide-react";

export interface CompetitorTrademarkDisclaimerProps {
  readonly locale?: "ko" | "en";
  readonly snapshotDate?: string;
  readonly className?: string;
}

/**
 * 비교·벤치마크 페이지 공용 상표권·비제휴·자체 평가 고지 배너.
 * 비교표시·광고 심사지침 및 부정경쟁방지법 준수를 위해
 * 타사 상표권 귀속, 비제휴/비보증, 공개 자료 기반 자체 평가 기준을 명시한다.
 */
export function CompetitorTrademarkDisclaimer({
  locale = "ko",
  snapshotDate = "2026-12-02",
  className = "",
}: CompetitorTrademarkDisclaimerProps): ReactElement {
  const isKo = locale === "ko";
  return (
    <aside
      data-testid="competitor-trademark-disclaimer"
      aria-label={isKo ? "상표권 및 비교 평가 기준 고지" : "Trademark and comparison basis notice"}
      className={`rounded-2xl border border-line bg-panel/70 px-4 py-3.5 text-xs leading-6 text-fg-2 [word-break:keep-all] ${className}`.trim()}
    >
      <div className="flex items-start gap-2.5">
        <Scale size={15} className="mt-1 shrink-0 text-accent" aria-hidden="true" />
        <div className="space-y-1">
          <p className="font-semibold text-fg">
            {isKo
              ? "상표권·비제휴 및 비교 기준 고지"
              : "Trademark, Non-Affiliation & Evaluation Basis Notice"}
          </p>
          <p>
            {isKo
              ? `이 페이지에 언급된 모든 제3자 제품명·서비스명·로고·상표는 각 권리자(해당 법인)의 자산이며, ToonStudio는 이들 기업과 공식 제휴·후원·보증 관계가 없습니다. 비교 표와 점수는 ${snapshotDate} 기준 각 서비스의 공개 문서·요금표·기능 설명을 바탕으로 작성한 자체 내부 평가이며, 공인 제3자 벤치마크 인증 결과가 아닙니다.`
              : `All third-party product names, service names, logos, and trademarks mentioned on this page are the property of their respective owners. ToonStudio is not affiliated with, sponsored by, or endorsed by any listed vendor. Comparison matrices and scores reflect internal self-evaluations based on public documentation as of ${snapshotDate} and are not third-party certified benchmarks.`}
          </p>
          <p className="text-[11px] text-fg-3">
            {isKo
              ? "타사 가격·기능·약관은 예고 없이 변경될 수 있으므로 도입 전 공식 안내를 확인해 주세요. 오류 정정 요청은 legal@toonstudio.cloud로 접수할 수 있습니다."
              : "Third-party pricing, features, and terms may change without notice; please verify on official vendor sites. Send factual correction requests to legal@toonstudio.cloud."}
          </p>
        </div>
      </div>
    </aside>
  );
}
