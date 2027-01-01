import { useEffect, type RefObject } from "react";

import {
  buildStudioPresetFontsCss2Url,
  collectStudioPresetFontsInUse,
  ensureStudioDocumentFontStylesheet,
} from "../../workspace/preset-font-loading";
import { advanceStudioFontEpoch } from "../../workspace/studio-font-epoch";
import { studioUnlistedFonts, type StudioFontUser } from "../../workspace/studio-font-uses";

import { registerPretendardFamily } from "@/shared/lib/pretendard-family";

interface StudioDocumentFontLoadingOptions {
  elements: readonly StudioFontUser[];
  stageRef: RefObject<{ batchDraw: () => unknown } | null>;
}

/** Load only document fonts and repaint Konva when their asynchronous browser load completes. */
export function useStudioDocumentFontLoading({
  elements,
  stageRef,
}: StudioDocumentFontLoadingOptions): void {
  useEffect(() => {
    // 글꼴이 도착하면 폭부터 다시 잰 뒤에 칠한다.
    const redrawStage = () => {
      advanceStudioFontEpoch();
      stageRef.current?.batchDraw();
    };
    document.fonts.addEventListener("loadingdone", redrawStage);
    // 등록만으로는 받지 않는다. 한 번 더 칠해 지금 보이는 글자가 쓰는 조각을 부르게 한다.
    if (registerPretendardFamily()) stageRef.current?.batchDraw();
    return () => document.fonts.removeEventListener("loadingdone", redrawStage);
  }, [stageRef]);

  // A hydrated document, page switch or snapshot restore may introduce fonts after mount.
  // A stable family URL avoids repeating the effect when unrelated elements change.
  const href = buildStudioPresetFontsCss2Url(collectStudioPresetFontsInUse(elements));
  useEffect(() => {
    if (!href) return;
    ensureStudioDocumentFontStylesheet(href);
    let current = true;
    // Repaint even if the existing link changed href, or StrictMode retained it from its first
    // effect pass. The link's insertion flag alone cannot identify either of those font loads.
    void document.fonts.ready.then(() => {
      if (current) stageRef.current?.batchDraw();
    });
    return () => {
      current = false;
    };
  }, [href, stageRef]);

  // 업로드한 글꼴은 보관함에서 꺼내 등록해야 캔버스에 나온다. 보관함은 그런 글꼴을 쓰는 원고에서만 연다.
  const unlisted = studioUnlistedFonts(elements).join("\n");
  useEffect(() => {
    if (!unlisted) return;
    let current = true;
    void import("../../workspace/studio-document-fonts")
      .then(({ registerStudioUploadedFonts }) => current && registerStudioUploadedFonts(unlisted.split("\n")))
      .then((added) => {
        if (!current || !added) return;
        advanceStudioFontEpoch();
        stageRef.current?.batchDraw();
      })
      .catch((cause: unknown) => {
        // 원고가 닫혔으면 이미 폐기된 작업이다. 열린 원고는 기기 글꼴을 유지하고 실패를 알린다.
        if (current) console.warn("업로드 글꼴을 불러오지 못했어요.", cause);
      });
    return () => { current = false; };
  }, [stageRef, unlisted]);
}
