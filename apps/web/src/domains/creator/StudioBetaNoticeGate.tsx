import { Suspense, useEffect, useState } from "react";

import { useServiceCapabilityState } from "@/platform/service-capability-state";
import { offerFirstVisitSiteBetaNotice } from "@/shared/components/site-header-beta-notice-store";
import { lazyRetry } from "@/shared/lib/lazy-retry";

import {
  acknowledgeStudioBetaNotice,
  hasAcknowledgedStudioBetaNotice,
} from "./workspace/beta-notice-storage";
import { isStudioRoutePathname } from "./project/workspace-route";

/** 몰입 에디터처럼 머리가 없는 화면에서도 말풍선을 그릴 자리. 머리·작업공간 탐색에 자리가 있으면 그쪽이 그린다. */
const SiteBetaNoticeHost = lazyRetry(
  () =>
    import("@/shared/components/site-header-beta-notice").then((mod) => ({
      default: mod.SiteBetaNoticeHost,
    })),
  "StudioBetaNoticeGateHost",
);

interface StudioBetaNoticeGateProps {
  readonly pathname: string;
}

/**
 * 베타 안내를 스스로 여는 곳은 만드는 화면뿐이다: 만들기 시작(/create), 작업공간(/studio)과 그 아래 에디터.
 * 저장한 작업이 지워질 수 있다는 말은 작업을 시작하는 순간에 필요하다.
 * 홈·소개·작품 찾기 같은 공개 화면에서는 머리의 BETA 칩을 눌렀을 때만 열린다.
 */
function isBetaNoticeAutoOpenPathname(pathname: string): boolean {
  return pathname === "/create" || isStudioRoutePathname(pathname);
}

/**
 * 안내 자체는 머리의 BETA 칩 아래 말풍선 하나다(shared/components/site-header-beta-notice.tsx).
 * 이 게이트는 만드는 화면에 처음 들어왔을 때 그 말풍선을 띄우고, '알겠어요'를 이 판의 저장 키에 적는 일만 한다.
 * 한 번 '알겠어요'를 누르면 어느 화면에서도 스스로 열리지 않는다.
 * 바닥에 고정된 띠는 없으므로 하단 알림 열의 높이(--first-run-notice-height)를 게시하지 않는다.
 */
export function StudioBetaNoticeGate({ pathname }: StudioBetaNoticeGateProps) {
  const eligible = isBetaNoticeAutoOpenPathname(pathname);
  // 첫 실행 안내들은 겹쳐 쌓이지 않고 순서대로 보인다: 서비스 연결 준비(웜업) 칩이 떠 있는 동안에는
  // 베타 안내를 열지 않고, 웜업이 끝난 뒤에 연다. 웜업은 길어야 수십 초인 일시 상태라
  // 안내가 사라지는 것이 아니라 늦춰질 뿐이다.
  const serviceState = useServiceCapabilityState();
  const serviceWarmingUp = serviceState.status === "degraded" && serviceState.warmingUp === true;
  const [acknowledged, setAcknowledged] = useState(() => hasAcknowledgedStudioBetaNotice());
  const shouldOffer = eligible && !acknowledged && !serviceWarmingUp;

  useEffect(() => {
    if (!shouldOffer) return undefined;
    return offerFirstVisitSiteBetaNotice(() => {
      acknowledgeStudioBetaNotice();
      setAcknowledged(true);
    });
  }, [shouldOffer]);

  if (!shouldOffer) return null;
  return (
    <Suspense fallback={null}>
      <SiteBetaNoticeHost />
    </Suspense>
  );
}

export default StudioBetaNoticeGate;
