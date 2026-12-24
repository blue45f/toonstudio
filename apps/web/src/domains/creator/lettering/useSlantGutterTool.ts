import { useEffect, useEffectEvent, useRef, useState } from "react";

import { translateBilingualPair } from "@/shared/lib/i18n-bilingual-copy";

import { measureCutSheetInk } from "./cut-sheet-ink";
import { formatAutoSlantGutterStatusKo } from "./studio-canvas-script-reverse-sync";
import { autoApplyPanelSlantAndGutterInPages } from "./studio-cut-panel-slant-gutter-seed";

import type { CutSheet, CutSheetInk } from "./cut-row-moves";
import type { DialoguePageLike, DialogueReplaceScope } from "./studio-dialogue-batch";

export interface SlantGutterToolInput {
  /** 누른 순간의 원고. 그림을 재는 동안 바뀌었을 수 있어 적용하기 전에 다시 읽는다. */
  readonly readPages: () => readonly DialoguePageLike[];
  readonly scope: DialogueReplaceScope;
  readonly currentPageId: string;
  readonly disabled: boolean;
  readonly onApply: (pages: readonly DialoguePageLike[], changedCount: number) => void;
  readonly onStatus: (message: string) => void;
}

/** 같은 그림도 마스크가 다르면 보이는 자리가 다르다. */
const keyOf = ({ src, maskSrc = "" }: CutSheet): string => `${maskSrc.length}:${maskSrc}${src}`;

/** 컷을 기울이고 여백을 맞춘다. 페이지만 한 색 그림이 있으면 어느 컷의 색인지 먼저 재고, 그사이 바뀐 원고에 적용한다. */
export function useSlantGutterTool({ readPages, scope, currentPageId, disabled, onApply, onStatus }: SlantGutterToolInput): () => void {
  const inks = useRef(new Map<string, CutSheetInk | null>());
  const [asked, setAsked] = useState<readonly CutSheet[]>([]);
  const run = (): void => {
    if (disabled) return;
    const pages = readPages();
    const result = autoApplyPanelSlantAndGutterInPages(pages, { scope, currentPageId, inkOf: (sheet) => inks.current.get(keyOf(sheet)) });
    if (result.unreadSheets.length > 0) {
      onStatus(translateBilingualPair("studio.storyEditor", "페이지 크기의 그림이 어느 컷의 것인지 확인하고 있어요…", "Checking which cut each page-sized picture belongs to…"));
      setAsked(result.unreadSheets);
      return;
    }
    const changedCount = result.slantedFrameCount + result.gutterAdjustedCount + result.insetClampedCount;
    if (result.pages !== pages && changedCount > 0) onApply(result.pages, changedCount);
    onStatus(formatAutoSlantGutterStatusKo(result));
  };
  const resume = useEffectEvent(run);
  useEffect(() => {
    if (asked.length === 0) return;
    let isCurrent = true;
    const readAll = async (): Promise<void> => {
      // 페이지만 한 그림 여러 장을 한꺼번에 풀면 메모리가 모자라므로 한 장씩 잰다.
      for (const sheet of asked) {
        const key = keyOf(sheet);
        if (!inks.current.has(key)) inks.current.set(key, await measureCutSheetInk(sheet.src, sheet.maskSrc));
        if (!isCurrent) return;
      }
      setAsked([]);
      resume();
    };
    void readAll();
    return () => { isCurrent = false; };
  }, [asked]);
  return () => {
    // 읽지 못했던 그림은 다시 읽어 본다.
    for (const [key, ink] of inks.current) if (!ink) inks.current.delete(key);
    run();
  };
}
