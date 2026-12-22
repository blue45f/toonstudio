import { Compass } from "lucide-react";
import { motion } from "motion/react";

import { TitleCard } from "@/shared/components/title-card";
import { cn } from "@/shared/lib/utils";

import { CountUp } from "./fortune-fx";
import {
  FORTUNE_TAB_META,
  type Character,
  type FortuneResult,
  type FortuneTab,
} from "./fortune-page-data";
import { FortuneFold } from "./FortuneFold";
import { FortuneGlobalHoroscope } from "./FortuneGlobalHoroscope";
import { FortuneLuckyFacts } from "./FortuneLuckyFacts";
import { FortunePlaybackBar } from "./FortunePlaybackBar";
import { FortuneResultActions } from "./FortuneResultActions";
import { FortuneSajuResult } from "./FortuneSajuResult";
import { FortuneTodayResult } from "./FortuneTodayResult";
import { FortuneVoiceNarration } from "./FortuneVoiceNarration";
import { TarotCardFace } from "./TarotCardFace";
import { WebtoonStrip } from "./WebtoonStrip";

import type { useFortunePlayback } from "./useFortunePlayback";

/**
 * 운세 결과 출력 패널 — 오늘의 운세, 별자리, 독서 처방전, 궁합, 사주, 타로 결과 뷰와
 * 운세 웹툰 스트립(재생 컨트롤바 포함) 및 행운의 타이틀 추천 영역.
 * FortunePage에서 표현 계층을 분리한 순수 프레젠테이션 컴포넌트.
 */
export interface FortuneResultPanelProps {
  activeTab: FortuneTab;
  fortuneResult: FortuneResult;
  selectedChar: Character;
  characters: Character[];
  playback: ReturnType<typeof useFortunePlayback>;
  onTogglePlay: () => void;
  onOpenShare: () => void;
  onReset: () => void;
  resultHeadingRef: React.RefObject<HTMLHeadingElement | null>;
  shareTriggerRef: React.RefObject<HTMLButtonElement | null>;
  tx: (source: string) => string;
}

function todayHeadline(score: number): string {
  if (score >= 90) return "최고의 하루";
  if (score >= 80) return "맑고 평온한 하루";
  return "무난하고 조심스러운 하루";
}

export function FortuneResultPanel({
  activeTab,
  fortuneResult,
  selectedChar,
  characters,
  playback,
  onTogglePlay,
  onOpenShare,
  onReset,
  resultHeadingRef,
  shareTriggerRef,
  tx,
}: FortuneResultPanelProps) {
  const today = activeTab === "today" ? fortuneResult.today : undefined;
  const headline = today ? todayHeadline(today.score) : "";
  const actionProps = { onOpenShare, onReset, shareTriggerRef, tx };

  return (
    <div className="relative space-y-8 animate-reveal motion-reduce:animate-none">

      {/* 보이는 제목은 화면 머리의 h1 하나 — 여기 제목은 결과 도착 때 초점을 받는 읽기 도구용이다. */}
      <h3 ref={resultHeadingRef} tabIndex={-1} className="sr-only">
        {tx(FORTUNE_TAB_META[activeTab].labelKo)}
      </h3>

      {today ? (
        <FortuneTodayResult
          result={fortuneResult}
          headline={headline}
          tx={tx}
          actions={(
            <FortuneResultActions {...actionProps}>
              <FortuneVoiceNarration
                iconOnly
                text={`오늘의 운세 ${today.score}점. ${headline}예요. 행운의 컬러는 ${today.color}, 행운의 방향은 ${today.direction}, 행운의 시간대는 ${today.time}, 행운의 숫자는 ${today.luckyNumber}번이에요.`}
                characterId={selectedChar.id}
                className="h-11 w-11 rounded-full text-fg-2 transition-colors hover:bg-card hover:text-fg"
              />
            </FortuneResultActions>
          )}
        />
      ) : (
        <FortuneResultActions {...actionProps} className="justify-end" />
      )}

      {/* 별자리 전용 결과 디스플레이 */}
      {activeTab === "zodiac" && fortuneResult.zodiac && (
        <div className="grid grid-cols-1 md:grid-cols-12 gap-6 items-center">
          {/* 별자리 글리프 카드 */}
          <div className="md:col-span-4 flex flex-col items-center justify-center rounded-2xl border border-line/45 bg-card/30 p-5 text-center">
            <motion.span
              className="text-6xl"
              initial={{ scale: 0, rotate: -30, opacity: 0 }}
              animate={{ scale: 1, rotate: 0, opacity: 1 }}
              transition={{ type: "spring", stiffness: 140, damping: 12 }}
              style={{ filter: "drop-shadow(0 3px 14px var(--color-accent))" }}
            >
              {fortuneResult.zodiac.glyph}
            </motion.span>
            <span className="mt-2 text-lg font-bold text-fg">{fortuneResult.zodiac.ko}</span>
            <span className="text-xs text-fg-3">{fortuneResult.zodiac.en} · {fortuneResult.zodiac.dateRange}</span>
            <span className="mt-2 rounded-full border border-accent/25 bg-accent-soft px-2.5 py-0.5 text-xs font-bold text-accent">
              {fortuneResult.zodiac.element}의 별자리 · {fortuneResult.zodiac.ruling}
            </span>
          </div>

          {/* 별자리 운세 지수 + 성향 + 행운 */}
          <div className="md:col-span-8 space-y-4">
            <div className="flex items-baseline gap-2">
              <CountUp value={fortuneResult.zodiac.score} className="font-display text-4xl font-extrabold" style={{ color: "var(--char-accent)" }} />
              <span className="text-sm font-bold text-fg-2">점 · 오늘의 별자리 운세</span>
            </div>
            <div className="flex flex-wrap gap-2">
              {fortuneResult.zodiac.traits.map((tr) => (
                <span key={tr} className="rounded-full border border-line/50 bg-card/40 px-3 py-1 text-xs font-semibold text-fg-2">
                  #{tr}
                </span>
              ))}
            </div>
            <FortuneLuckyFacts
              color={fortuneResult.zodiac.luckyColor}
              luckyNumber={fortuneResult.zodiac.luckyNumber}
              tx={tx}
              className="max-w-xs"
            />
            {/* 무료 글로벌 별자리 API 운세 (실패 시 자동 숨김) */}
            <FortuneGlobalHoroscope signId={fortuneResult.zodiac.id} signKo={fortuneResult.zodiac.ko} />
          </div>
        </div>
      )}

      {/* 독서 처방전 전용 결과 디스플레이 */}
      {activeTab === "prescription" && fortuneResult.query && (
        <div className="p-5 border border-warn/15 bg-gradient-to-br from-warn/5 to-card rounded-2xl relative overflow-hidden space-y-4 text-left">
          {/* 고풍스러운 문양 장식 */}
          <div className="absolute top-2 right-4 text-xs font-bold text-warn/70">{selectedChar.name} · {tx("처방")}</div>

          <div className="space-y-1">
            <span className="text-xs font-bold text-warn/70 ">처방전</span>
            <h4 className="text-sm font-semibold text-fg-2">분석된 고민: "{fortuneResult.query}"</h4>
          </div>

          <div className="h-px bg-warn/10" />

          {/* 독서 가이드 / 연출 문구 */}
          <FortuneFold title={tx("독서 처방 가이드")}>
            <p className="text-xs leading-relaxed text-fg-3 italic">
              * 아래 추천한 책(웹툰)을 하루 한 번, 3화 이상 읽으며 마음에 평온을 채우세요. 너무 몰입하면 잠이 모자랄 수 있으니 조심하세요.
            </p>
          </FortuneFold>
        </div>
      )}

      {/* 궁합 전용 결과 디스플레이 */}
      {activeTab === "compatibility" && fortuneResult.score && fortuneResult.mySaju && fortuneResult.partnerSaju && (
        <div className="space-y-6">

          {/* 궁합 요약 매칭 바 */}
          <div className="p-5 border border-line/45 bg-card/30 rounded-2xl flex flex-col md:flex-row items-center justify-between gap-6">
            <div className="flex flex-col gap-1 text-center md:text-left">
              <span className="text-xs font-bold text-accent ">궁합</span>
              <h4 className="text-lg font-bold text-fg">웹툰 주인공 같은 두 사람의 만남</h4>
              <p className="text-xs text-fg-3">오행 상생 규칙으로 계산한 재미용 지수예요. 실제 궁합의 확률은 아니에요.</p>
            </div>
            <div className="flex items-center gap-3.5 bg-card px-5 py-3.5 rounded-xl border border-line/40">
              <div className="text-right">
                <span className="text-xs font-bold text-fg-3 block">{tx("궁합 지수")}</span>
                <span className="text-2xl font-extrabold text-accent font-display">
                  <CountUp value={fortuneResult.score} />점
                </span>
              </div>
              <div className="h-8 w-px bg-line" />
              <span className="text-xs font-semibold text-fg-2">
                {fortuneResult.score >= 90 ? "아주 잘 맞는 조합" : fortuneResult.score >= 80 ? "든든하고 편안한 연인" : fortuneResult.score >= 70 ? "서로 맞춰가는 든든한 동반자" : "유연한 소통이 필요한 인연"}
              </span>
            </div>
          </div>

          {/* 두 사람의 사주 대조 뷰 */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* 본인 사주 */}
            <div className="p-4 border border-line/40 rounded-xl bg-card/15 space-y-2">
              <span className="text-xs font-bold text-accent uppercase tracking-wider">나의 사주 기운</span>
              <div className="flex justify-between items-center">
                <span className="text-sm font-bold text-fg">일주: {fortuneResult.mySaju.dayPillar.kanKorean}{fortuneResult.mySaju.dayPillar.jiKorean}</span>
                <span className="text-xs text-fg-3">
                  목({fortuneResult.mySaju.elementsRatio.wood}%) 화({fortuneResult.mySaju.elementsRatio.fire}%) 토({fortuneResult.mySaju.elementsRatio.earth}%) 금({fortuneResult.mySaju.elementsRatio.metal}%) 수({fortuneResult.mySaju.elementsRatio.water}%)
                </span>
              </div>
            </div>
            {/* 상대방 사주 */}
            <div className="p-4 border border-line/40 rounded-xl bg-card/15 space-y-2">
              <span className="text-xs font-bold text-accent uppercase tracking-wider">상대방의 사주 기운</span>
              <div className="flex justify-between items-center">
                <span className="text-sm font-bold text-fg">일주: {fortuneResult.partnerSaju.dayPillar.kanKorean}{fortuneResult.partnerSaju.dayPillar.jiKorean}</span>
                <span className="text-xs text-fg-3">
                  목({fortuneResult.partnerSaju.elementsRatio.wood}%) 화({fortuneResult.partnerSaju.elementsRatio.fire}%) 토({fortuneResult.partnerSaju.elementsRatio.earth}%) 금({fortuneResult.partnerSaju.elementsRatio.metal}%) 수({fortuneResult.partnerSaju.elementsRatio.water}%)
                </span>
              </div>
            </div>
          </div>

          {/* 명리 근거 — 잘 맞는 점 / 조율이 필요한 점 + 오행 보완 */}
          {fortuneResult.compat && (fortuneResult.compat.positives?.length || fortuneResult.compat.cautions?.length) && (
            <div className="space-y-3">
              {fortuneResult.compat.elementComplement != null && (
                <div className="rounded-xl border border-line/45 bg-card/20 p-3">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-fg-2">{tx("오행 보완도")}</span>
                    <span className="font-display font-bold text-accent">{fortuneResult.compat.elementComplement}</span>
                  </div>
                  <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-card">
                    <motion.div className="h-full rounded-full bg-accent" initial={{ width: 0 }} animate={{ width: `${fortuneResult.compat.elementComplement}%` }} transition={{ duration: 0.9, ease: "easeOut" }} />
                  </div>
                </div>
              )}
              {fortuneResult.compat.positives && fortuneResult.compat.positives.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {fortuneResult.compat.positives.map((p, i) => (
                    <span key={i} className="rounded-full border border-good/25 bg-good/10 px-2.5 py-1 text-xs font-semibold text-good">✓ {p}</span>
                  ))}
                </div>
              )}
              {fortuneResult.compat.cautions && fortuneResult.compat.cautions.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {fortuneResult.compat.cautions.map((c, i) => (
                    <span key={i} className="rounded-full border border-warn/25 bg-warn/10 px-2.5 py-1 text-xs font-semibold text-warn">⚠ {c}</span>
                  ))}
                </div>
              )}
            </div>
          )}

        </div>
      )}

      {/* 사주 전용 결과 디스플레이 */}
      {activeTab === "saju" && fortuneResult.saju && (
        <FortuneSajuResult saju={fortuneResult.saju} yearLuck={fortuneResult.yearLuck} tx={tx} />
      )}

      {/* 타로 전용 결과 디스플레이 — 3카드 스프레드 / 단일 카드 */}
      {activeTab === "tarot" && fortuneResult.cards && fortuneResult.cards.length > 1 && (
        <div className="space-y-4">
          <div className={cn(
            "grid gap-3 sm:gap-5",
            fortuneResult.cards.length <= 3 && "grid-cols-3",
            fortuneResult.cards.length > 3 && fortuneResult.cards.length <= 6 && "grid-cols-2 sm:grid-cols-3",
            fortuneResult.cards.length > 6 && "grid-cols-2 sm:grid-cols-3 lg:grid-cols-5"
          )}>
            {fortuneResult.cards.map((c, i) => (
              <div key={i} className="flex flex-col items-center gap-2">
                <span className="rounded-full bg-accent-soft px-2.5 py-0.5 text-xs font-bold text-accent">{c.position}</span>
                <motion.div
                  className="w-full max-w-[160px]"
                  style={{ perspective: 1000 }}
                  initial={{ rotateY: 180, scale: 0.7, opacity: 0 }}
                  animate={{ rotateY: 0, scale: 1, opacity: 1 }}
                  transition={{ duration: 0.7, ease: "easeOut", type: "spring", stiffness: 120, damping: 14, delay: i * 0.18 }}
                >
                  <TarotCardFace card={c} />
                </motion.div>
                {c.positionMeaningKo && (
                  <span className="text-center text-xs leading-snug text-fg-3">{c.positionMeaningKo}</span>
                )}
              </div>
            ))}
          </div>
          <p className="text-center text-xs text-fg-3">
            {fortuneResult.spread === "celtic-cross"
              ? "켈틱 크로스 10장으로 현재 상황과 흐름을 깊이 있게 풀어드려요."
              : fortuneResult.spread === "relationship"
                ? "관계 스프레드 6장으로 두 사람의 기운을 풀어드려요."
                : `과거 · 현재 · 미래의 흐름을 ${selectedChar.name}가 웹툰으로 풀어드려요.`}
          </p>
          {/* 심층 스프레드 상세 해석 (위치별 의미 + 음성 낭독) */}
          {(fortuneResult.spread === "celtic-cross" || fortuneResult.spread === "relationship") && fortuneResult.interpretation && (
            <div className="rounded-xl border border-line/45 bg-card/20 p-4 text-left">
              <div className="flex items-center justify-between gap-2">
                <h4 className="text-xs font-bold text-fg">{tx("위치별 상세 해석")}</h4>
                <FortuneVoiceNarration
                  text={fortuneResult.interpretation}
                  characterId={selectedChar?.id}
                  className="rounded-lg border border-line px-2.5 py-1.5 text-xs font-bold text-fg-2 hover:text-fg"
                />
              </div>
              <FortuneFold title={tx("풀이 읽기")}>
                {fortuneResult.interpretation.split("\n").map((line, i) => (
                  <p key={i} className="text-xs leading-relaxed text-fg-2">{line}</p>
                ))}
              </FortuneFold>
            </div>
          )}
        </div>
      )}
      {activeTab === "tarot" && fortuneResult.card && (!fortuneResult.cards || fortuneResult.cards.length <= 1) && (
        <div className="flex flex-col md:flex-row gap-6 items-center">
          {/* 카드별 고유 디자인의 타로 카드 페이스 — 3D 플립 리빌 */}
          <motion.div
            className="w-52 shrink-0"
            style={{ perspective: 1000 }}
            initial={{ rotateY: 180, scale: 0.7, opacity: 0 }}
            animate={{ rotateY: 0, scale: 1, opacity: 1 }}
            transition={{ duration: 0.8, ease: "easeOut", type: "spring", stiffness: 120, damping: 14 }}
          >
            <TarotCardFace card={fortuneResult.card} />
          </motion.div>

          {/* 타로 카드 풀이 */}
          <div className="flex-1 space-y-4 text-left">
            <h4 className="text-lg font-bold text-fg">{fortuneResult.card.name}</h4>
            <FortuneFold title={tx("카드 풀이")}>
            <p className="text-sm leading-relaxed text-fg-3">
              오늘 뽑은 <strong>{fortuneResult.card.name}</strong> 카드는 {fortuneResult.card.type === "upright" ? "순리적인 출발과 원활한 조화" : "통제하기 어려운 과잉 혹은 억압 상태"}를 상징해요.
              이 기운에 맞는 캐릭터의 조언을 떠올리며 오늘 하루 균형을 잘 잡아 보세요.
            </p>
            </FortuneFold>
          </div>
        </div>
      )}

      {/* 운세 웹툰 — 캐릭터가 컷·말풍선으로 풀어주는 해석 (음성+애니메이션 재생) */}
      {fortuneResult.panels && fortuneResult.panels.length > 0 && (
        <div className="border-t border-line/80 pt-6">
          <FortunePlaybackBar playback={playback} selectedChar={selectedChar} onTogglePlay={onTogglePlay} tx={tx} />

          <WebtoonStrip
            panels={fortuneResult.panels}
            characters={characters}
            selectedCharacterId={selectedChar.id}
            playback={{
              active: playback.status !== "idle",
              steps: playback.steps,
              activeStep: playback.activeStep,
              activePanel: playback.activePanel,
              typed: playback.typed,
            }}
          />
        </div>
      )}

      {/* 행운의 웹툰/웹소설 추천 영역 — 추천이 있을 때만 표시한다.
          로컬 계산에서 카탈로그 스토어가 아직 비어 있으면 추천이 없을 수 있다. */}
      {fortuneResult.recommendations.length > 0 && (
        <div className="border-t border-line/80 pt-6">
          <h4 className="text-xs font-bold text-fg-3 uppercase tracking-wider mb-4 flex items-center gap-2">
            <Compass className="h-3.5 w-3.5 text-accent" />
            <span>{tx("행운의 타이틀")} · {selectedChar.name}</span>
          </h4>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            {fortuneResult.recommendations.map((title) => (
              <TitleCard key={title.id} title={title} size="sm" />
            ))}
          </div>
        </div>
      )}

    </div>
  );
}
