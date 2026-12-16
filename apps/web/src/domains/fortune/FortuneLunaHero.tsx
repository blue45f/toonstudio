import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowRight, BookmarkPlus, Share2 } from "lucide-react";
import { fortuneKstDate } from "@toonstudio/contracts/fortune";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { cn } from "@/shared/lib/utils";
import { useFortuneStore } from "./fortune-store";
import { fortuneStatusText } from "./fortune-status-i18n";
import { drawFortuneTodayCards, fortuneTodayCardsText, type FortuneTodayCard } from "./fortune-today-cards";
import { getTarotVisual, tarotAccent, tarotFaceGradient } from "./tarot-visuals";
import { getTarotArtPath } from "./tarot-art";
import { TarotMotif } from "./TarotMotif";
import { resolveAssetUrl } from "@/shared/catalog/catalog-static";
import { FortuneSceneArt } from "./FortuneSceneArt";
import type { FortuneTab } from "./fortune-page-data";

// 시안(s4/fortune.png)의 착지 구도 — 좌 루나 입력 카드 + 우 오늘의 카드.
// 칩은 캐릭터 운세의 도구 탭으로, 카드와 CTA는 기존 라우트·스토어로만 연결한다.
const LUNA_MODES: readonly { tab: FortuneTab; label: string }[] = [
  { tab: "saju", label: "사주" },
  { tab: "zodiac", label: "별자리" },
  { tab: "tarot", label: "타로" },
  { tab: "compatibility", label: "궁합" },
];


function TodayCardArt({ card, onOpen }: { card: FortuneTodayCard; onOpen: () => void }) {
  const visual = getTarotVisual(card.id);
  const accent = tarotAccent(visual.hue);
  // 사진풍 아트가 있으면 배너로 깔고, 없거나 로드 실패 시 그라디언트+글리프.
  const artPath = getTarotArtPath(card.id);
  const [artFailed, setArtFailed] = useState(false);
  const showArt = artPath !== null && !artFailed;
  return (
    <article className="overflow-hidden rounded-2xl border border-line bg-panel">
      <button
        type="button"
        onClick={onOpen}
        aria-label={`${card.name} 타로 리딩 열기`}
        className="block w-full text-left"
      >
        <div className="relative h-40 overflow-hidden bg-scrim sm:h-44" style={{ backgroundImage: tarotFaceGradient(visual.hue) }}>
          {showArt && (
            <img
              src={resolveAssetUrl(artPath)}
              alt=""
              aria-hidden
              onError={() => setArtFailed(true)}
              className="absolute inset-0 h-full w-full object-cover object-top"
            />
          )}
          {!showArt && (
            <div
              aria-hidden
              className="absolute right-5 top-1/2 -translate-y-1/2"
              style={{ color: accent, filter: `drop-shadow(0 4px 18px ${accent})` }}
            >
              <TarotMotif id={visual.motif} size={88} strokeWidth={1.25} />
            </div>
          )}
          <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-scrim/90 via-scrim/45 to-transparent p-4 pt-12">
            <span className="block text-xs font-bold uppercase tracking-[0.22em]" style={{ color: accent }}>
              {card.nameEn}
            </span>
            <span className="mt-0.5 block font-serif text-lg font-extrabold text-on-scrim">
              {card.name} — {card.keywords[0]}의 컷
            </span>
          </div>
        </div>
        <p className="px-4 py-3.5 text-sm leading-relaxed text-fg-2 line-clamp-2">{card.line}</p>
      </button>
    </article>
  );
}

export function FortuneLunaHero({ onSaveTodayCards }: { onSaveTodayCards: (text: string) => void }) {
  const navigate = useNavigate();
  const savedBirthDate = useFortuneStore((s) => s.birthDate);
  const setProfile = useFortuneStore((s) => s.setProfile);
  const [mode, setMode] = useState<FortuneTab>("saju");
  const [birthDate, setBirthDate] = useState(savedBirthDate);
  const [notice, setNotice] = useState("");
  const [today] = useState(fortuneKstDate);
  const [cards] = useState<readonly FortuneTodayCard[]>(() => drawFortuneTodayCards(today));

  // 입력한 생년월일은 기존 운세 프로필 스토어(이 기기 전용)에만 실어 보내고,
  // 캐릭터 운세 라우트가 초기값으로 읽는다. 서버 저장은 없다.
  const openReading = () => {
    if (birthDate) setProfile({ birthDate });
    navigate(`/fortune/${mode}`);
  };

  const shareTodayCards = async () => {
    const text = fortuneTodayCardsText(today, cards);
    try {
      if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
        await navigator.share({ title: "오늘의 카드", text });
        setNotice("오늘의 카드를 공유했어요.");
        return;
      }
      await navigator.clipboard.writeText(text);
      setNotice("오늘의 카드를 클립보드에 복사했어요.");
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      setNotice(fortuneStatusText("fortune.status.lunaHero.shareOpenFailed", "공유를 열지 못했어요. 잠시 후 다시 시도해 주세요."));
    }
  };

  return (
    <section aria-labelledby="fortune-luna-title" className="relative isolate mb-10 overflow-hidden bg-scrim text-on-scrim sm:-mx-6 sm:-mt-6">
      {/* 장면 레이어 — 관측소 밤 장면이 무대 전체를 채우고, 패널·카드는 그 위의 섬이다. */}
      <div aria-hidden="true" className="absolute inset-0">
        <FortuneSceneArt theme="violet" fill />
      </div>
      <div
        aria-hidden="true"
        className="absolute inset-0 bg-[linear-gradient(100deg,color-mix(in_oklch,var(--color-scrim)_72%,transparent)_0%,color-mix(in_oklch,var(--color-scrim)_38%,transparent)_48%,transparent_75%),linear-gradient(to_top,color-mix(in_oklch,var(--color-scrim)_62%,transparent)_0%,transparent_45%)]"
      />
      <div className="relative mx-auto grid w-full max-w-[1180px] grid-cols-1 gap-5 px-4 py-10 sm:px-6 lg:min-h-[460px] lg:grid-cols-[400px_minmax(0,1fr)] lg:py-12">
        {/* 왼쪽: 루나 패널 — 말풍선·종류 칩·생년월일 입력 카드 1장 (장면 위 유리 섬) */}
        <div className="flex flex-col gap-4 rounded-2xl border border-line bg-panel p-6 text-fg">
          <h2 id="fortune-luna-title" className="font-bold text-fg">루나 · 오늘의 운세</h2>
          <p className="rounded-xl bg-raised/70 px-4 py-3 leading-relaxed text-fg-2">
            오늘 하루는 어떨까요? 태어난 날을 알려주면, 사주와 별자리로 오늘의 컷을 읽어줄게요.
          </p>
          <div className="flex flex-wrap gap-2" role="group" aria-label="운세 종류">
            {LUNA_MODES.map((item) => (
              <button
                key={item.tab}
                type="button"
                aria-pressed={mode === item.tab}
                onClick={() => setMode(item.tab)}
                className={cn(
                  "min-h-11 rounded-lg border px-3.5 text-xs font-semibold transition-colors",
                  mode === item.tab
                    ? "border-fg-2 bg-raised text-fg"
                    : "border-line text-fg-2 hover:text-fg"
                )}
              >
                {item.label}
              </button>
            ))}
          </div>
          <div>
            <label htmlFor="fortune-luna-birth-date" className="mb-1.5 block text-xs font-semibold text-fg-2">
              생년월일
            </label>
            <input
              id="fortune-luna-birth-date"
              type="date"
              value={birthDate}
              onChange={(event) => setBirthDate(event.target.value)}
              className="w-full rounded-xl border border-line bg-card px-3.5 py-2.5 text-fg focus:border-accent focus:outline-none"
            />
            <p className="mt-1.5 text-xs leading-relaxed text-fg-3">
              생년월일은 이 기기에만 저장돼요. 계산도 이 기기에서만 이뤄져 서버로 보내지 않아요.
            </p>
          </div>
          <button
            type="button"
            onClick={openReading}
            className={buttonClass({ className: "mt-auto min-h-11 w-full gap-1.5" })}
          >
            오늘의 운세 보기 <ArrowRight size={16} />
          </button>
          <p className="text-xs leading-relaxed text-fg-3">
            운세는 재미와 참고용이에요. 계산 기준과 한계는 결과 아래에 밝혀요.
          </p>
        </div>

        {/* 오른쪽: 오늘의 카드 2×2 + 저장·공유 바 (장면 위 섬) */}
        <div className="flex flex-col gap-4">
          <h2 className="font-bold text-on-scrim">오늘의 카드</h2>
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
            {cards.map((card) => (
              <TodayCardArt key={card.id} card={card} onOpen={() => navigate("/fortune/tarot")} />
            ))}
          </div>
          <div className="mt-auto flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line bg-panel px-5 py-4 text-fg">
            <p className="text-fg-2">결과는 카드 단위로 저장·공유할 수 있어요</p>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => onSaveTodayCards(fortuneTodayCardsText(today, cards))}
                className={buttonClass({ variant: "outline", className: "min-h-11 gap-1.5" })}
              >
                <BookmarkPlus size={15} /> 결과 저장
              </button>
              <button
                type="button"
                onClick={shareTodayCards}
                className={buttonClass({ variant: "outline", className: "min-h-11 gap-1.5" })}
              >
                <Share2 size={15} /> 공유하기
              </button>
            </div>
          </div>
          {notice && (
            <p role="status" aria-live="polite" className="text-xs text-on-scrim/85">
              {notice}
            </p>
          )}
        </div>
      </div>
    </section>
  );
}
