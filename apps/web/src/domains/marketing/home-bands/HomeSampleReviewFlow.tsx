import { ArrowRight } from "lucide-react";
import type { ReactElement } from "react";

import { useBilingualLocalizer } from "@/shared/lib/i18n-bilingual-copy";
import Link from "@/shared/navigation/router-link";

import { HOME_SAMPLE_REVIEW_STEPS } from "./home-bands-content";
import "./home-sample-review-flow.css";

/**
 * 시작 밴드 아래 고정되는 샘플 회차 3단계 체험 동선.
 * 샘플 열기 → 컷에 수정 의견 → 버전·공유 링크 확인 순서로, 각 단계가
 * 샘플 프로젝트의 기존 화면으로 바로 이어진다.
 */
export function HomeSampleReviewFlow(): ReactElement {
  const bi = useBilingualLocalizer("domains.marketing.HomeBands");

  return (
    <div className="hb-sample-flow" data-home-sample-flow>
      <p className="hb-sample-flow-head">
        <strong>{bi("협업·승인 흐름, 샘플로 먼저 해 보기", "Try the review flow on a sample first")}</strong>
        <span>
          {bi(
            "빈 캔버스 대신 검수 중인 샘플 회차에서 시작해요.",
            "Start from an episode already in review instead of a blank canvas.",
          )}
        </span>
      </p>
      <ol className="hb-sample-flow-steps">
        {HOME_SAMPLE_REVIEW_STEPS.map((step, index) => (
          <li key={step.id}>
            <Link href={step.href} prefetch={false} className="hb-sample-flow-step min-h-11">
              <span className="hb-sample-flow-num" aria-hidden="true">
                {index + 1}
              </span>
              <span className="hb-sample-flow-copy">
                <strong>{bi(step.title.ko, step.title.en)}</strong>
                <span>{bi(step.line.ko, step.line.en)}</span>
              </span>
              <ArrowRight size={18} strokeWidth={2.2} aria-hidden="true" />
            </Link>
          </li>
        ))}
      </ol>
    </div>
  );
}
