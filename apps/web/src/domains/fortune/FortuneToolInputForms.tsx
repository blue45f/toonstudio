import { ArrowRight } from "lucide-react";
import { motion } from "motion/react";

import { TUCKED_FOLD } from "@/shared/components/scene/tucked-fold";
import { resolveAssetUrl } from "@/shared/catalog/catalog-static";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { getCurrentUiLocale } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

import { FortuneBirthProfileFields } from "./FortuneBirthProfileFields";
import { FortuneFold } from "./FortuneFold";
import { TarotSpreadPicker } from "./TarotSpreadPicker";

import { TAROT_SPREADS } from "@toonstudio/contracts/fortune";
import type { TarotSpreadId } from "@toonstudio/contracts/fortune";
import type { FortuneTab } from "./fortune-page-data";
import { TAROT_BACK_ART_PATH } from "./tarot-art";

/**
 * 운세 도구별 입력 폼 및 타로 셔플·드로우 인터랙션 뷰 —
 * 오늘의 운세, 별자리, 독서 처방전, 인연 궁합, 사주팔자(성별 토글 group/aria-pressed 포함), 타로.
 * 꼭 필요한 입력 하나와 단추 하나만 먼저 보이고, 나머지 입력은 접어 둔다.
 */
export interface FortuneToolInputFormsProps {
  activeTab: FortuneTab;
  birthDate: string;
  birthTime: string;
  gender: string;
  onBirthDateChange: (value: string) => void;
  onBirthTimeChange: (value: string) => void;
  onGenderChange: (value: string) => void;
  hasSavedBirthProfile: boolean;
  onClearBirthProfile: () => void;
  partnerBirthDate: string;
  partnerBirthTime: string;
  onPartnerBirthDateChange: (value: string) => void;
  onPartnerBirthTimeChange: (value: string) => void;
  prescriptionQuery: string;
  onPrescriptionQueryChange: (value: string) => void;
  tarotStep: "idle" | "shuffling" | "spread" | "revealed";
  tarotSpread: TarotSpreadId;
  onTarotSpreadChange: (spread: TarotSpreadId) => void;
  onStartTarotShuffle: () => void;
  onSelectTarotCard: (cardIdx: number) => void;
  onAnalyzeToday: () => void;
  onAnalyzeZodiac: () => void;
  onAnalyzePrescription: (e: React.FormEvent) => void;
  onAnalyzeCompatibility: (e: React.FormEvent) => void;
  onAnalyzeSaju: (e: React.FormEvent) => void;
  onNavigateObservatorySaju: () => void;
  tx: (source: string) => string;
}

const FIELD = "min-h-12 w-full rounded-lg border border-line bg-card px-3 text-base text-fg focus:border-accent focus:outline-none";
const LABEL = "text-sm font-semibold text-fg-2";
const SUBMIT = buttonClass({ className: "min-h-12 w-full gap-2" });
const FORM = "mx-auto w-full max-w-md space-y-4 text-left";

function BirthInput({ id, label, type = "date", value, required, onChange }: {
  id: string; label: string; type?: "date" | "time"; value: string; required?: boolean; onChange: (value: string) => void;
}) {
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className={LABEL}>{label}</label>
      <input id={id} type={type} required={required} value={value} onChange={(e) => onChange(e.target.value)} className={FIELD} />
    </div>
  );
}

export function FortuneToolInputForms({
  activeTab,
  birthDate,
  birthTime,
  gender,
  onBirthDateChange,
  onBirthTimeChange,
  onGenderChange,
  hasSavedBirthProfile,
  onClearBirthProfile,
  partnerBirthDate,
  partnerBirthTime,
  onPartnerBirthDateChange,
  onPartnerBirthTimeChange,
  prescriptionQuery,
  onPrescriptionQueryChange,
  tarotStep,
  tarotSpread,
  onTarotSpreadChange,
  onStartTarotShuffle,
  onSelectTarotCard,
  onAnalyzeToday,
  onAnalyzeZodiac,
  onAnalyzePrescription,
  onAnalyzeCompatibility,
  onAnalyzeSaju,
  onNavigateObservatorySaju,
  tx,
}: FortuneToolInputFormsProps) {
  return (
    <>
      {activeTab === "today" && (
        <div className={FORM}>
          <FortuneBirthProfileFields
            birthDate={birthDate}
            birthTime={birthTime}
            gender={gender}
            onBirthDateChange={onBirthDateChange}
            onBirthTimeChange={onBirthTimeChange}
            onGenderChange={onGenderChange}
            hasSavedBirthProfile={hasSavedBirthProfile}
            onClearBirthProfile={onClearBirthProfile}
            action={(
              <button type="button" onClick={onAnalyzeToday} className={SUBMIT}>
                {birthDate ? tx("내 사주로 오늘의 운세 보기") : tx("오늘의 운세 확인하기")}
                <ArrowRight size={18} aria-hidden="true" />
              </button>
            )}
            tx={tx}
          />
        </div>
      )}

      {activeTab === "zodiac" && (
        <div className={FORM}>
          <BirthInput id="zodiac-birth-date" label={tx("생년월일")} value={birthDate} onChange={onBirthDateChange} />
          <button type="button" onClick={onAnalyzeZodiac} disabled={!birthDate} className={SUBMIT}>
            {tx("내 별자리 보기")}
            <ArrowRight size={18} aria-hidden="true" />
          </button>
        </div>
      )}

      {activeTab === "prescription" && (
        <form onSubmit={onAnalyzePrescription} className={FORM}>
          <div className="space-y-1.5">
            <label htmlFor="prescription-query" className={LABEL}>{tx("지금 기분은 어때요?")}</label>
            <textarea
              id="prescription-query"
              required
              rows={3}
              value={prescriptionQuery}
              onChange={(e) => onPrescriptionQueryChange(e.target.value)}
              placeholder={tx("예: 지쳤어요. 시원하게 웃고 싶어요.")}
              className={cn(FIELD, "resize-none py-3 leading-relaxed placeholder:text-fg-3")}
            />
          </div>
          <button type="submit" className={SUBMIT}>
            {tx("책 추천받기")}
            <ArrowRight size={18} aria-hidden="true" />
          </button>
        </form>
      )}

      {activeTab === "compatibility" && (
        <form onSubmit={onAnalyzeCompatibility} className={FORM}>
          <div className="grid grid-cols-2 gap-3">
            <BirthInput id="my-birth-date" label={tx("내 생일")} required value={birthDate} onChange={onBirthDateChange} />
            <BirthInput id="partner-birth-date" label={tx("상대 생일")} required value={partnerBirthDate} onChange={onPartnerBirthDateChange} />
          </div>
          <button type="submit" className={SUBMIT}>
            {tx("궁합 보기")}
            <ArrowRight size={18} aria-hidden="true" />
          </button>
          {/* 생일을 적기 전에는 머리의 더보기에서 연다. */}
          <FortuneFold id="fortune-pair-time" title={tx("태어난 시간")} className={birthDate || partnerBirthDate || birthTime || partnerBirthTime ? undefined : TUCKED_FOLD}>
            <div className="grid grid-cols-2 gap-3">
              <BirthInput id="my-birth-time" type="time" label={tx("나")} value={birthTime} onChange={onBirthTimeChange} />
              <BirthInput id="partner-birth-time" type="time" label={tx("상대")} value={partnerBirthTime} onChange={onPartnerBirthTimeChange} />
            </div>
          </FortuneFold>
        </form>
      )}

      {activeTab === "saju" && (
        <form onSubmit={onAnalyzeSaju} className={FORM}>
          <BirthInput id="birth-date" label={tx("생년월일 (양력)")} required value={birthDate} onChange={onBirthDateChange} />
          <button type="submit" className={SUBMIT}>
            {tx("사주 보기")}
            <ArrowRight size={18} aria-hidden="true" />
          </button>
          <FortuneFold id="fortune-birth-detail" title={tx("시간·성별·음력")} className={birthDate || birthTime || gender !== "none" ? undefined : TUCKED_FOLD}>
            <BirthInput id="birth-time" type="time" label={tx("태어난 시간")} value={birthTime} onChange={onBirthTimeChange} />
            <div id="fortune-saju-gender-label" className={LABEL}>{tx("성별")}</div>
            <div role="group" aria-labelledby="fortune-saju-gender-label" aria-label={tx("성별 선택")} className="flex gap-2">
              {["none", "male", "female"].map((g) => (
                <button
                  key={g}
                  type="button"
                  aria-pressed={gender === g}
                  onClick={() => onGenderChange(g)}
                  className={cn(
                    "min-h-11 flex-1 rounded-lg border py-2 text-xs font-semibold transition-[background-color,border-color,color,transform,opacity]",
                    gender === g ? "border-accent bg-accent-soft text-accent" : "border-line bg-card text-fg-3 hover:text-fg"
                  )}
                >
                  {g === "none" ? "선택 안 함" : g === "male" ? "남성" : "여성"}
                </button>
              ))}
            </div>
            <p className="text-sm leading-relaxed text-fg-3">
              {tx("음력 생일이거나 윤달·자시(23:00) 경계라면 ")}
              <button type="button" onClick={onNavigateObservatorySaju} className="font-semibold text-accent underline underline-offset-2 hover:text-accent-2">
                {tx("관측소 사주")}
              </button>
              {tx("에서 계산해 주세요.")}
            </p>
          </FortuneFold>
        </form>
      )}

      {/* 인터랙션: 타로 */}
      {activeTab === "tarot" && (
        <div className="mx-auto w-full max-w-md space-y-4 text-center">
          {tarotStep === "idle" && (
            <>
              <div className="flex justify-center pb-4 pt-2" aria-hidden="true">
                {[-1, 0, 1].map((turn) => (
                  <span
                    key={turn}
                    className="-mx-3 aspect-[2/3] w-24 rounded-xl border border-warn/20 bg-cover bg-center shadow-md"
                    style={{ backgroundImage: `url('${resolveAssetUrl(TAROT_BACK_ART_PATH)}')`, transform: `translateY(${Math.abs(turn) * 6}px) rotate(${turn * 9}deg)` }}
                  />
                ))}
              </div>
              <button type="button" onClick={onStartTarotShuffle} className={SUBMIT}>{tx("카드 섞기")}</button>
              <FortuneFold title={`${tx("펼치는 방법")} · ${getCurrentUiLocale().startsWith("ko") ? TAROT_SPREADS[tarotSpread].ko : TAROT_SPREADS[tarotSpread].en}`}>
                <TarotSpreadPicker value={tarotSpread} onChange={onTarotSpreadChange} />
              </FortuneFold>
            </>
          )}

          {/* 셔플링 애니메이션 */}
          {tarotStep === "shuffling" && (
            <div className="py-6 space-y-4">
              <div className="flex justify-center items-center gap-3">
                {[0, 1, 2].map((i) => (
                  <motion.div
                    key={i}
                    animate={{
                      x: [0, (i - 1) * 60, 0],
                      y: [0, -10, 0],
                      scale: [1, 1.05, 1],
                      rotate: [0, (i - 1) * 15, 0]
                    }}
                    transition={{
                      duration: 1.2,
                      repeat: Infinity,
                      ease: "easeInOut"
                    }}
                    className="w-24 aspect-[2/3] rounded-xl border border-warn/20 bg-cover bg-center shadow-md"
                    style={{ backgroundImage: `url('${resolveAssetUrl(TAROT_BACK_ART_PATH)}')` }}
                  />
                ))}
              </div>
              <p className="text-xs text-fg-3">카드를 섞는 중</p>
            </div>
          )}

          {/* 카드 드로우 선택 단계 */}
          {tarotStep === "spread" && (
            <div className="grid gap-4">
              <h3 className="text-sm font-bold text-fg-2">한 장 고르세요</h3>
              <div className="flex justify-center gap-4">
                {[0, 1, 2].map((idx) => (
                  <motion.button
                    key={idx}
                    type="button"
                    aria-label={`${idx + 1}번 카드 뒤집기`}
                    whileHover={{ y: -10, scale: 1.03 }}
                    onClick={() => onSelectTarotCard(idx)}
                    className="w-28 cursor-pointer aspect-[2/3] rounded-xl border border-warn/20 bg-cover bg-center flex items-center justify-center relative overflow-hidden shadow-lg transition-[background-color,border-color,color,transform,opacity] hover:border-warn focus-visible:border-warn focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-warn"
                    style={{ backgroundImage: `url('${resolveAssetUrl(TAROT_BACK_ART_PATH)}')` }}
                  >
                    {/* 카드 뒷면에 호버 시 미세한 골드 이펙트 오버레이 */}
                    <div className="absolute inset-0 bg-scrim/10 hover:bg-transparent transition-colors" />
                  </motion.button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </>
  );
}
