import type { FortuneGroup } from "@toonstudio/contracts/fortune";
import { useI18n } from "@/shared/lib/i18n";
import { FORTUNE_CAMPUS_ROOMS } from "./fortune-campus-map";

/** 캠퍼스에서는 운세 분류를 관측소의 방 이름으로 고른다. */
export function FortuneCampusDirectory({ group, onSelect }: {
  readonly group: FortuneGroup;
  readonly onSelect: (group: FortuneGroup) => void;
}) {
  const locale = useI18n((state) => state.lang.startsWith("ko") ? "ko" : "en");
  return <nav className="fo-filters" aria-label={locale === "ko" ? "관측소의 방" : "Observatory rooms"}>
    <button type="button" aria-pressed={group === "전체"} onClick={() => onSelect("전체")}>
      {locale === "ko" ? "전체 관측소" : "All rooms"}
    </button>
    {FORTUNE_CAMPUS_ROOMS.map((room) => <button type="button" key={room.id}
      aria-pressed={group === room.group} onClick={() => onSelect(room.group)}>
      {locale === "ko" ? room.title : room.en}
    </button>)}
  </nav>;
}
