/**
 * 확장 도구 서랍 엔진 예시 실행 위에 놓는 "실제 도구" 안내 카드(REA 14회차).
 *
 * 엔진 예시 실행은 예시 데이터로만 돌고 문서에는 반영하지 않는다. 같은 일을 실제 원고에 하는 도구가 이미 있으면 그리로
 * 잇는다. 없는 경로를 만들지 않는다.
 * - PatchMatch(내용 인식 채우기): 그림 레이어의 'AI로 지우기·채우기·넓히기'를 지우기 모드로 열어 달라는 요청을 보낸다
 *   (ai/studio-free-image-layer-edit-request.ts, 모드 패널·AI 도구 팝오버와 같은 경로). 열리면 서랍을 닫고, 못 열면
 *   그 사유를 단추 바로 아래에 알린다. 그 대화 상자의 '기기에서 지우기'가 주변 무늬로 메우는 실제 도구다.
 * - 음성·립싱크: 예시 시간표는 소리를 내지 않는다고 밝히고, 대사를 브라우저 음성으로 읽어 주는 모션 웹툰 플레이어
 *   ('음성 켜기')를 새 탭으로 연다. 편집기 안에는 그 플레이어를 여는 요청 경로가 없어 등록된 화면 주소로만 잇는다.
 */
import { ExternalLink, Wand2 } from "lucide-react";
import type { ReactElement } from "react";

import { requestStudioFreeLayerEdit, studioFreeLayerEditRouteNoticeKey } from "../ai/studio-free-image-layer-edit-request";
import { studioRoutePath } from "../workspace/route-registry";
import type { StudioEcosystemLoaderId } from "./studio-ecosystem-lazy-registry";
import { useStudioExpandedToolLiveNotice } from "./use-studio-expanded-tool-live-notice";

import { useT } from "@/shared/lib/i18n";

import "../ai/studio-free-image-layer-edit-i18n";
import "./studio-expanded-tool-sample-i18n";

export interface StudioExpandedEngineRealToolCardProps {
  readonly loaderId: StudioEcosystemLoaderId;
  readonly onCloseDrawer?: () => void;
}

const CARD = "space-y-2 rounded-xl border border-accent/40 bg-card p-3.5 text-xs";
const ACTION = "inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-accent bg-accent/10 px-3 text-xs font-semibold text-accent transition-colors hover:bg-raised focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent";

/** 실제 도구로 이을 수 있는 엔진이면 카드를, 아니면 아무것도 그리지 않는다. */
export function StudioExpandedEngineRealToolCard({ loaderId, onCloseDrawer }: StudioExpandedEngineRealToolCardProps): ReactElement | null {
  const t = useT();
  // 알림 영역은 늘 그려 두고 글자만 바꾼다. 같은 결과를 다시 누르면 비웠다가 다시 넣어 다시 읽힌다.
  const { notice, announce } = useStudioExpandedToolLiveNotice();

  if (loaderId === "patchmatch-inpaint-engine") {
    const openEraseDialog = () => {
      const routed = requestStudioFreeLayerEdit("remove");
      const [noticeKey, noticeKo] = studioFreeLayerEditRouteNoticeKey(routed.outcome);
      announce(t(noticeKey, { reason: routed.reason ?? "" }, noticeKo));
      if (routed.outcome === "opened") onCloseDrawer?.();
    };
    return (
      <section data-testid="expanded-tool-real-tool-card" data-real-tool="free-layer-erase" className={CARD}>
        <p className="leading-relaxed text-fg-2">
          {t("studio.expandedToolSample.patchmatch.realTool", "실제 그림에서 물체를 지우려면 그림 레이어의 'AI로 지우기·채우기·넓히기'를 여세요. '기기에서 지우기'는 주변 무늬로 메우고 그림이 기기를 떠나지 않아요.")}
        </p>
        <button type="button" data-testid="expanded-tool-real-tool-open" onClick={openEraseDialog} className={ACTION}>
          <Wand2 className="h-3.5 w-3.5 shrink-0" aria-hidden />
          {t("studio.expandedToolSample.patchmatch.open", "선택한 그림 레이어에서 AI 지우기·채우기 열기")}
        </button>
        <p
          role="status"
          aria-live="polite"
          data-testid="expanded-tool-real-tool-notice"
          className={notice ? "leading-relaxed text-fg-2" : "sr-only"}
        >
          {notice}
        </p>
      </section>
    );
  }

  if (loaderId === "neural-voice-lipsync-engine") {
    return (
      <section data-testid="expanded-tool-real-tool-card" data-real-tool="motion-webtoon-voice" className={CARD}>
        <p className="leading-relaxed text-fg-2">
          {t("studio.expandedToolSample.voice.body", "이 예시 시간표는 소리를 내지 않아요. 대사를 소리로 들으려면 모션 웹툰 플레이어에서 '음성 켜기'를 누르고 재생하세요. 브라우저에 있는 음성으로 읽어요.")}
        </p>
        <a
          href={studioRoutePath("motion-webtoon")}
          target="_blank"
          rel="noopener noreferrer"
          data-testid="expanded-tool-real-tool-open"
          className={ACTION}
        >
          <ExternalLink className="h-3.5 w-3.5 shrink-0" aria-hidden />
          {t("studio.expandedToolSample.voice.open", "모션 웹툰 열기(새 탭)")}
        </a>
      </section>
    );
  }

  return null;
}
