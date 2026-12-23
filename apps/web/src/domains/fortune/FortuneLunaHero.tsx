import { Fragment, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowRight } from "lucide-react";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { useFortuneStore } from "./fortune-store";
import type { FortuneTodayCard } from "./fortune-today-cards";
import { getTarotVisual, tarotAccent, tarotFaceGradient } from "./tarot-visuals";
import { getTarotArtPath } from "./tarot-art";
import { TarotMotif } from "./TarotMotif";
import { resolveAssetUrl } from "@/shared/catalog/catalog-static";
import type { FortuneTab } from "./fortune-page-data";

// 시안(s4/fortune.png)의 착지 구도 — 좌 루나 입력 카드 + 우 오늘의 카드.
// 종류는 고르개 하나, 카드 네 장은 타로로 가는 단추 하나다. 생년월일은 이 기기에만 둔다.
const LUNA_MODES: readonly { tab: FortuneTab; label: string; en: string }[] = [
  { tab: "saju", label: "사주", en: "Four pillars" },
  { tab: "zodiac", label: "별자리", en: "Zodiac" },
  { tab: "tarot", label: "타로", en: "Tarot" },
  { tab: "compatibility", label: "궁합", en: "Compatibility" },
];

function TodayCardArt({ card }: { card: FortuneTodayCard }) {
  const visual = getTarotVisual(card.id);
  const accent = tarotAccent(visual.hue);
  // 카드 그림을 깔고, 받지 못하면 그라디언트와 문양으로 대신한다.
  const artPath = getTarotArtPath(card.id);
  const [artFailed, setArtFailed] = useState(false);
  return (
    <span className="relative block aspect-[3/4] overflow-hidden rounded-xl bg-scrim" style={{ backgroundImage: tarotFaceGradient(visual.hue) }}>
      {artPath !== null && !artFailed ? (
        <img
          src={resolveAssetUrl(artPath)}
          alt=""
          aria-hidden
          onError={() => setArtFailed(true)}
          className="absolute inset-0 h-full w-full object-cover object-top"
        />
      ) : (
        <span aria-hidden className="absolute inset-0 grid place-items-center" style={{ color: accent }}>
          <TarotMotif id={visual.motif} size={56} strokeWidth={1.25} />
        </span>
      )}
      <span className="absolute inset-x-0 bottom-0 truncate bg-gradient-to-t from-scrim/90 to-transparent px-1 pb-2 pt-8 text-center text-xs font-bold text-on-scrim sm:text-sm">
        {card.name}
      </span>
    </span>
  );
}

export function FortuneLunaHero({ cards }: { readonly cards: readonly FortuneTodayCard[] }) {
  const bt = useBilingual("FortuneLunaHero");
  const navigate = useNavigate();
  const savedBirthDate = useFortuneStore((s) => s.birthDate);
  const setProfile = useFortuneStore((s) => s.setProfile);
  const [mode, setMode] = useState<FortuneTab>("saju");
  const [birthDate, setBirthDate] = useState(savedBirthDate);

  // 입력한 생년월일은 기존 운세 프로필 스토어(이 기기 전용)에만 실어 보내고,
  // 캐릭터 운세 라우트가 초기값으로 읽는다. 서버 저장은 없다.
  const openReading = () => {
    if (birthDate) setProfile({ birthDate });
    navigate(`/fortune/${mode}`);
  };

  return (
    <section aria-labelledby="fortune-luna-title" className="mt-5 grid grid-cols-1 gap-6 lg:grid-cols-[22rem_minmax(0,1fr)]">
        <div className="flex flex-col gap-4">
          <h2 id="fortune-luna-title" className="sr-only">{bt("루나 · 오늘의 운세", "Luna · Today’s fortune")}</h2>
          <div className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-3">
            <div>
              <label htmlFor="fortune-luna-mode" className="block text-xs font-semibold text-fg-2">{bt("운세 종류", "Reading")}</label>
              <select id="fortune-luna-mode" value={mode} onChange={(event) => setMode(event.target.value as FortuneTab)}>
                {LUNA_MODES.map((item) => <option key={item.tab} value={item.tab}>{bt(item.label, item.en)}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="fortune-luna-birth-date" className="block text-xs font-semibold text-fg-2">{bt("생년월일", "Birth date")}</label>
              <input id="fortune-luna-birth-date" type="date" value={birthDate} onChange={(event) => setBirthDate(event.target.value)} />
            </div>
          </div>
          <button
            type="button"
            onClick={openReading}
            className={buttonClass({ className: "min-h-12 w-full gap-1.5" })}
          >
            {bt("오늘의 운세 보기", "See today’s fortune")} <ArrowRight size={16} />
          </button>
          <p className="text-xs text-fg-3">{bt("이 기기에만 저장돼요.", "Saved on this device only.")}</p>
        </div>

        {/* 오른쪽: 오늘의 카드 네 장. 보관·공유는 머리의 더보기에 있다 */}
        <div className="flex flex-col gap-4">
          <h2 className="font-bold text-fg">{bt("오늘의 카드", "Today’s cards")}</h2>
          <button
            type="button"
            onClick={() => navigate("/fortune/tarot")}
            aria-label={bt(`오늘의 카드 ${cards.map((card) => card.name).join(", ")}. 타로 열기`, `Today’s cards ${cards.map((card) => card.nameEn).join(", ")}. Open tarot`)}
            className="grid w-full grid-cols-2 gap-2 sm:grid-cols-4 rounded-xl sm:gap-3"
          >
            {cards.map((card) => <Fragment key={card.id}>{" "}<TodayCardArt card={card} /></Fragment>)}
          </button>
        </div>
    </section>
  );
}
