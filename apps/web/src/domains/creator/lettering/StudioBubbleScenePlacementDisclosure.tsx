/**
 * 말풍선 도구 팝오버의 "컷 안 말풍선 자리 추천" 펼침 상자.
 *
 * 선택한 컷의 경계와 그 컷에 이미 놓인 말풍선·글자·그림을 읽어(studio-bubble-scene-placement-input) 씬 배치 제안
 * 패널로 빈 자리 후보를 고르게 하고, 적용하면 고른 자리에 새 말풍선을 같은 크기로 넣는다. 인물은 알아보지 않으므로
 * 화자 위치를 지어내지 않고, 그 사실을 펼친 상자 첫 줄에 알린다. 컷을 고르지 않았으면 제안하지 않는다.
 *
 * 팝오버 본문(StudioBubbleToolPopoverBody)은 지연 로딩 경계 계약상 동적 import와 자체 상태를 둘 수 없어서, 제안
 * 패널의 지연 로딩과 펼침·알림 상태를 이 컴포넌트가 맡는다.
 */
import { Suspense, useMemo, useState } from "react";

import type { BubbleVariant } from "../studio-assets";
import type { El } from "../studio-element-model";

import { useT } from "@/shared/lib/i18n";
import { lazyRetry } from "@/shared/lib/lazy-retry";

import {
  bubbleScenePlacementCenter,
  buildBubbleScenePlacementRequest,
  buildBubbleScenePlacementScene,
  type BubbleScenePlacementFrame,
} from "./studio-bubble-scene-placement-input";
import { studioBubbleSpawnSize } from "./studio-bubble-spawn-size";

import "./studio-bubble-tool-i18n";

const LazyStudioScenePlacementSuggestionPanel = lazyRetry(
  () => import("./StudioScenePlacementSuggestionPanel").then((m) => ({ default: m.StudioScenePlacementSuggestionPanel })),
  "StudioScenePlacementSuggestionPanel",
);

function localizeText(t: (key: string, fallback?: string) => string, fallback: string, key: string): string {
  const translated = t(key, fallback);
  return translated === key ? fallback : translated;
}

export interface StudioBubbleScenePlacementDisclosureProps {
  /** 잠기지도 숨겨지지도 않은 선택 컷. 없으면 제안하지 않는다. */
  readonly frame: BubbleScenePlacementFrame | null;
  readonly elements: readonly El[];
  /** 넣을 말풍선 종류(대사 분위기 추천이 있으면 그 종류). 크기도 이 종류를 따른다. */
  readonly variant: BubbleVariant;
  readonly sampleText: string;
  /** 고른 자리의 중심 좌표로 말풍선을 넣는다. */
  readonly onInsertBubble: (variant: BubbleVariant, at: { readonly x: number; readonly y: number }) => void;
}

export function StudioBubbleScenePlacementDisclosure({
  frame,
  elements,
  variant,
  sampleText,
  onInsertBubble,
}: StudioBubbleScenePlacementDisclosureProps) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const { width, height } = studioBubbleSpawnSize(variant);
  // 펼쳤을 때만 요소를 훑는다. 접혀 있으면 문서가 바뀔 때마다 다시 계산할 이유가 없다.
  const scene = useMemo(
    () => (open && frame ? buildBubbleScenePlacementScene(frame, elements) : null),
    [open, frame, elements],
  );
  // 패널 머리와 미리보기에 보이는 요청 이름. 내부 id 대신 화면 언어로 보여 준다.
  const requestLabel = localizeText(t, "새 말풍선", "studio.bubble.scenePlacement.requestLabel");
  const requests = useMemo(
    () => [buildBubbleScenePlacementRequest({ width, height }, sampleText, requestLabel)],
    [width, height, sampleText, requestLabel],
  );

  return (
    <details
      onToggle={(event) => setOpen(event.currentTarget.open)}
      className="mx-2.5 my-2.5 rounded-xl border border-line bg-card"
    >
      <summary className="min-h-11 cursor-pointer px-3 py-2.5 text-xs font-semibold text-fg-2 hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent [word-break:keep-all]">
        {localizeText(t, "컷 안 말풍선 자리 추천", "studio.bubble.scenePlacement.summary")}
      </summary>
      {open ? (
        <div className="space-y-2 border-t border-line p-2.5">
          <p className="text-xs leading-relaxed text-fg-3 [word-break:keep-all]">
            {localizeText(
              t,
              "인물은 알아보지 않아요. 선택한 컷 안의 말풍선·글자·그림을 피해 빈 자리를 골라요.",
              "studio.bubble.scenePlacement.scope",
            )}
          </p>
          <p
            role="status"
            className={notice ? "rounded-lg border border-accent/30 bg-accent-soft/35 px-2.5 py-2 text-xs text-fg-2" : "sr-only"}
          >
            {notice ?? ""}
          </p>
          {scene ? (
            <Suspense
              fallback={
                <p className="text-xs text-fg-3">
                  {localizeText(t, "자리 추천을 불러오고 있어요.", "studio.bubble.scenePlacement.loading")}
                </p>
              }
            >
              <LazyStudioScenePlacementSuggestionPanel
                scene={scene}
                requests={requests}
                onApply={(patches) => {
                  const patch = patches[0];
                  if (!patch) return;
                  onInsertBubble(variant, bubbleScenePlacementCenter(patch, { width, height }));
                  setNotice(localizeText(t, "고른 자리에 말풍선을 넣었어요.", "studio.bubble.scenePlacement.applied"));
                }}
                onCancel={() => setNotice(null)}
              />
            </Suspense>
          ) : (
            <p className="text-xs text-fg-3 [word-break:keep-all]">
              {localizeText(
                t,
                "컷을 먼저 선택하면 그 컷 안에서 자리를 골라 드려요.",
                "studio.bubble.scenePlacement.selectFrame",
              )}
            </p>
          )}
        </div>
      ) : null}
    </details>
  );
}
