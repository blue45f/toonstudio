import { useState } from "react";
import { BookmarkPlus, Share2 } from "lucide-react";
import { fortuneKstDate } from "@toonstudio/contracts/fortune";

import type { MoreItem } from "@/shared/components/scene/MoreMenu";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { toast } from "@/shared/lib/toast-store";

import { fortuneStatusText } from "./fortune-status-i18n";
import { drawFortuneTodayCards, fortuneTodayCardsText } from "./fortune-today-cards";
import type { FortuneTodayCard } from "./fortune-today-cards";

async function shareTodayCards(text: string) {
  try {
    if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
      await navigator.share({ title: "오늘의 카드", text });
      toast("오늘의 카드를 공유했어요.");
      return;
    }
    await navigator.clipboard.writeText(text);
    toast("오늘의 카드를 클립보드에 복사했어요.");
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") return;
    toast(fortuneStatusText("fortune.status.lunaHero.shareOpenFailed", "공유를 열지 못했어요. 잠시 후 다시 시도해 주세요."));
  }
}

/** 오늘의 카드 네 장과, 머리 더보기에 넣을 보관·공유 항목. */
export function useFortuneTodayCards(onSave: (text: string) => void): {
  readonly cards: readonly FortuneTodayCard[];
  readonly actions: readonly MoreItem[];
} {
  const bt = useBilingual("useFortuneTodayCards");
  const [today] = useState(fortuneKstDate);
  const [cards] = useState<readonly FortuneTodayCard[]>(() => drawFortuneTodayCards(today));
  const text = () => fortuneTodayCardsText(today, cards);
  return {
    cards,
    actions: [
      { id: "cards-save", label: bt("카드 저장", "Save cards"), icon: BookmarkPlus, onSelect: () => onSave(text()) },
      { id: "cards-share", label: bt("카드 공유", "Share cards"), icon: Share2, onSelect: () => { void shareTodayCards(text()); } },
    ],
  };
}
