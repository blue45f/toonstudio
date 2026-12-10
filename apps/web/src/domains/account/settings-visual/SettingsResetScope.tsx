import { Lock } from "lucide-react";
import type { CSSProperties } from "react";

import type { Bi } from "@/shared/components/manuscript/core/print-types";
import { plateVar } from "@/shared/components/manuscript/core/print-plates";
import { usePrintCopy } from "@/shared/components/manuscript/core/use-print-copy";
import { BeforeAfterPanels } from "@/shared/components/manuscript/structure/BeforeAfterPanels";
import { useI18n } from "@/shared/lib/i18n";
import { useApp } from "@/shared/lib/store";
import { formatCount } from "@/shared/lib/utils";

import "./settings-visual.css";

interface ClearedItem {
  readonly key: string;
  readonly name: Bi;
  readonly count: number;
}

/** 초기화가 지우는 서재 활동 여섯 갈래(store.resetAll 과 같은 범위). */
function useClearedItems(): readonly ClearedItem[] {
  const ratings = useApp((s) => Object.keys(s.ratings).length);
  const reviews = useApp((s) => Object.keys(s.reviews).length);
  const reads = useApp((s) => Object.keys(s.reads).length);
  const subscriptions = useApp((s) => Object.values(s.subscriptions).filter(Boolean).length);
  const collections = useApp((s) => s.collections.length);
  const recent = useApp((s) => s.recentlyViewed.length + s.recentSearches.length);
  return [
    { key: "ratings", name: { ko: "별점", en: "Ratings" }, count: ratings },
    { key: "reviews", name: { ko: "리뷰", en: "Reviews" }, count: reviews },
    { key: "reads", name: { ko: "읽음 상태", en: "Read state" }, count: reads },
    { key: "subscriptions", name: { ko: "구독", en: "Subscriptions" }, count: subscriptions },
    { key: "collections", name: { ko: "컬렉션", en: "Collections" }, count: collections },
    { key: "recent", name: { ko: "최근 기록", en: "Recent history" }, count: recent },
  ];
}

/** 초기화해도 남는 것. */
const KEPT: readonly Bi[] = [
  { ko: "테마·언어·알림", en: "Preferences" },
  { ko: "연령 확인", en: "Age check" },
  { ko: "계정 정보", en: "Account" },
];

const PLATE = "blue";

function Cells({ items, cleared }: { readonly items: readonly ClearedItem[]; readonly cleared: boolean }) {
  const { text } = usePrintCopy();
  const lang = useI18n((s) => s.lang);
  return (
    <ul className="sv-reset__cells">
      {items.map((item) => {
        const count = cleared ? 0 : item.count;
        return (
          <li key={item.key} className="sv-reset__cell" data-filled={count > 0 ? "" : undefined} style={{ "--sv-plate": plateVar(PLATE) } as CSSProperties}>
            <span className="sv-reset__count">{formatCount(count, lang)}</span>
            <span className="sv-reset__name">{text(item.name)}</span>
          </li>
        );
      })}
    </ul>
  );
}

function Kept() {
  const { text } = usePrintCopy();
  return (
    <p className="sv-reset__kept">
      <Lock size={14} strokeWidth={2} aria-hidden="true" />
      <span>{KEPT.map((item) => text(item)).join(" · ")}</span>
    </p>
  );
}

/**
 * 초기화 범위 — 지금(실제 개수)과 초기화 뒤(0)를 두 컷으로 나란히 둔다. 자물쇠 줄은 두 컷 모두에 그대로 남는다.
 * "되돌릴 수 없어요" 문장과 확인 단계는 위 줄(Row)이 그대로 갖는다.
 */
export function SettingsResetScope() {
  const items = useClearedItems();
  return (
    <BeforeAfterPanels
      plate={PLATE}
      labels={{ before: { ko: "지금", en: "Now" }, after: { ko: "초기화 뒤", en: "After reset" } }}
      before={<><Cells items={items} cleared={false} /><Kept /></>}
      after={<><Cells items={items} cleared /><Kept /></>}
    />
  );
}
