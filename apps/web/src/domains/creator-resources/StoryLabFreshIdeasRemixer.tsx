/**
 * 스토리 연구실(/story-lab) 5대 직교 관점(Fresh Ideas 5-Lens) 서사 비틀기 리믹서.
 * 외부 AI 호출 없이 주인공·욕망·세계관 입력을 5가지 각도(01 통념 뒤집기 ~ 05 대가의 사각지대)로 비틀어
 * 장애물(obstacle), 실패 대가(stakes), 중반 반전(turn), 결말 클리프행어(ending) 초안을 제안한다.
 */
import { GitBranch, RefreshCw } from "lucide-react";
import { useMemo, useState } from "react";

import type { AiBlueprintLocale } from "@/domains/creator/public/ai-quick-blueprint";
import type { StoryField } from "@/shared/lib/creator-resources";
import { cn } from "@/shared/lib/utils";

import { RESOURCE_BUTTON } from "./navigation";

export type StoryLabRemixLensId =
  | "contrarian"
  | "vulnerability"
  | "rule-evidence"
  | "tactical-move"
  | "hidden-cost";

interface StoryLabRemixOption {
  readonly id: StoryLabRemixLensId;
  readonly indexTag: string;
  readonly labelKo: string;
  readonly labelEn: string;
  readonly obstacle: string;
  readonly stakes: string;
  readonly turn: string;
  readonly ending: string;
}

export interface StoryLabFreshIdeasRemixerProps {
  readonly story: Readonly<Partial<Record<StoryField, string>>>;
  readonly locale: AiBlueprintLocale;
  readonly disabled?: boolean;
  readonly onApplyFields: (
    updates: Readonly<Partial<Record<StoryField, string>>>,
    mode: "empty-only" | "overwrite",
  ) => void;
}

export function buildStoryLabFreshIdeasAngles(
  story: Readonly<Partial<Record<StoryField, string>>>,
  locale: AiBlueprintLocale,
): readonly StoryLabRemixOption[] {
  const isKo = locale === "ko";
  const hero =
    story.protagonist?.trim() || (isKo ? "주인공" : "the protagonist");
  const goal =
    story.desire?.trim() || (isKo ? "절실한 목표" : "their urgent goal");
  const world =
    story.world?.trim() || (isKo ? "이 세계의 규칙" : "the rules of this world");

  if (isKo) {
    return Object.freeze([
      {
        id: "contrarian",
        indexTag: "01",
        labelKo: "통념 뒤집기",
        labelEn: "Contrarian Flip",
        obstacle: `${hero}를 막아서는 진짜 장벽은 외부 적이 아니라, "${goal}" 자체가 ${world}의 균형을 무너뜨린다는 역설이다.`,
        stakes: `목표를 달성하는 순간 가장 지키려 했던 동료의 신뢰를 영구히 잃는다.`,
        turn: `1화 중반, 조력자로 믿었던 인물이 사실 "${goal}"의 최대 피해자였다는 단서가 드러난다.`,
        ending: `${hero}가 기존의 정공법을 버리고 금기된 역방향 거래를 먼저 제안하며 1화가 끝난다.`,
      },
      {
        id: "vulnerability",
        indexTag: "02",
        labelKo: "균열·약점 오프닝",
        labelEn: "Wound & Crack",
        obstacle: `과거의 실패 트라우마 때문에 결정적 순간마다 ${hero} 스스로 판단을 0.5초 망설인다.`,
        stakes: `이번 기회를 놓치면 ${world}에서 마지막 남은 거처와 이름을 동시에 박탈당한다.`,
        turn: `약점을 숨기려던 거짓말이 현장에서 탄로 나지만, 오히려 그 솔직한 균열이 예상 밖의 동맹을 움직인다.`,
        ending: `완벽한 영웅의 가면을 벗어 던진 직후, 정체불명의 초대장이 발밑에 도착한다.`,
      },
      {
        id: "rule-evidence",
        indexTag: "03",
        labelKo: "세계관 규칙 검증",
        labelEn: "Rule & Proof",
        obstacle: `${world}의 공식 기록과 현장 수치가 서로 어긋나며 누군가 규칙을 조작하고 있음이 밝혀진다.`,
        stakes: `조작 증거를 24시간 안에 입증하지 못하면 ${hero}가 모든 사건의 주범으로 지목된다.`,
        turn: `사소한 영수증·출입 기록 한 줄에서 절대 불가능해 보였던 알리바이의 허점을 찾아낸다.`,
        ending: `조작된 규칙의 진짜 설계자 이름이 적힌 마지막 장부 페이지를 펼치며 화면이 암전된다.`,
      },
      {
        id: "tactical-move",
        indexTag: "04",
        labelKo: "실전 우회 반격",
        labelEn: "Tactical Bypass",
        obstacle: `정면 돌파에 필요한 자원과 권한이 모두 봉쇄된 채 제한 시간만 카운트다운된다.`,
        stakes: `정오 전까지 첫 성과를 증명하지 못하면 "${goal}"으로 가는 유일한 통로가 영구 폐쇄된다.`,
        turn: `모두가 버린 폐기 도구와 ${world}의 사소한 예외 조항을 결합해 30분 만에 우회로를 뚫는다.`,
        ending: `통과는 성공했지만, 우회로를 눈치챈 상위 감시자의 시선이 ${hero}에게 고정된다.`,
      },
      {
        id: "hidden-cost",
        indexTag: "05",
        labelKo: "대가의 사각지대",
        labelEn: "Hidden Cost",
        obstacle: `"${goal}"에 가까워질수록 ${hero}의 기억이나 감각 일부가 조용히 마모되는 숨은 비용이 작동한다.`,
        stakes: `끝까지 멈추지 않으면 목표를 손에 쥐는 날 왜 시작했는지조차 잊게 된다.`,
        turn: `이미 같은 길을 걸었던 선행자의 남겨진 노트를 통해 이 거래의 숨겨진 유지 비용을 목격한다.`,
        ending: `대가를 알면서도 첫 번째 지불에 서명하는 ${hero}의 손끝 클로즈업으로 1화를 닫는다.`,
      },
    ]);
  }

  return Object.freeze([
    {
      id: "contrarian",
      indexTag: "01",
      labelKo: "통념 뒤집기",
      labelEn: "Contrarian Flip",
      obstacle: `The true barrier facing ${hero} is not an outside villain, because achieving "${goal}" directly destabilizes ${world}.`,
      stakes: `Winning the prize means permanently forfeiting the trust of the one ally worth protecting.`,
      turn: `Midway through Episode 1, evidence reveals that their closest mentor was the primary victim of "${goal}".`,
      ending: `${hero} abandons the orthodox plan and proposes a forbidden reverse bargain before cutting to black.`,
    },
    {
      id: "vulnerability",
      indexTag: "02",
      labelKo: "균열·약점 오프닝",
      labelEn: "Wound & Crack",
      obstacle: `An unhealed failure causes ${hero} to hesitate for half a second whenever pressure peaks.`,
      stakes: `Missing this window strips away their last refuge and standing inside ${world}.`,
      turn: `The cover story hiding their flaw collapses in public, yet that raw honesty recruits an unlikely ally.`,
      ending: `Right after dropping the mask, an unsigned summons slides across the floor.`,
    },
    {
      id: "rule-evidence",
      indexTag: "03",
      labelKo: "세계관 규칙 검증",
      labelEn: "Rule & Proof",
      obstacle: `Official ledgers inside ${world} contradict physical traces on site, exposing deliberate tampering.`,
      stakes: `Without hard proof within twenty-four hours, ${hero} takes the blame for the entire breach.`,
      turn: `A single overlooked timestamp cracks an alibi everyone else treated as ironclad.`,
      ending: `The final ledger page turns to reveal the real architect's name right on the cliffhanger.`,
    },
    {
      id: "tactical-move",
      indexTag: "04",
      labelKo: "실전 우회 반격",
      labelEn: "Tactical Bypass",
      obstacle: `Every standard resource and clearance is locked out while the countdown clock keeps running.`,
      stakes: `Failing to prove viable progress by noon seals the only route toward "${goal}".`,
      turn: `${hero} pairs discarded gear with an obscure clause in ${world} to pry open a side path in thirty minutes.`,
      ending: `The bypass works, but a high-tier watcher locks onto ${hero}'s signature.`,
    },
    {
      id: "hidden-cost",
      indexTag: "05",
      labelKo: "대가의 사각지대",
      labelEn: "Hidden Cost",
      obstacle: `Each step toward "${goal}" quietly erodes a piece of ${hero}'s memory or perception.`,
      stakes: `Pushing all the way through risks forgetting why the quest mattered in the first place.`,
      turn: `A predecessor's margin notes expose the compounding toll hidden beneath the reward.`,
      ending: `Fully aware of the price, ${hero} signs the first installment in extreme close-up.`,
    },
  ]);
}

export function StoryLabFreshIdeasRemixer({
  story,
  locale,
  disabled = false,
  onApplyFields,
}: StoryLabFreshIdeasRemixerProps) {
  const isKo = locale === "ko";
  const [selectedLensId, setSelectedLensId] = useState<StoryLabRemixLensId>("contrarian");

  const angles = useMemo(() => buildStoryLabFreshIdeasAngles(story, locale), [story, locale]);
  const active = angles.find((item) => item.id === selectedLensId) ?? angles[0]!;

  const payload: Readonly<Partial<Record<StoryField, string>>> = {
    obstacle: active.obstacle,
    stakes: active.stakes,
    turn: active.turn,
    ending: active.ending,
  };

  return (
    <section
      data-testid="story-lab-fresh-ideas-remixer"
      className="space-y-3 rounded-xl border border-line bg-canvas p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="inline-flex items-center gap-1.5 text-sm font-bold text-fg [word-break:keep-all]">
          <GitBranch size={15} aria-hidden="true" className="shrink-0 text-accent" />
          <span>
            {isKo
              ? "5대 관점 갈등·반전 비틀기 (Fresh Ideas)"
              : "5-Lens Conflict & Turn Remixer"}
          </span>
        </h3>
        <span className="rounded border border-line bg-panel px-2 py-0.5 font-mono text-[11px] tabular-nums text-fg-2">
          {active.indexTag} · {isKo ? active.labelKo : active.labelEn}
        </span>
      </div>

      <div
        role="group"
        aria-label={isKo ? "서사 리믹스 관점 선택" : "Choose narrative remix lens"}
        className="flex flex-wrap gap-1.5"
      >
        {angles.map((item) => {
          const isSelected = item.id === active.id;
          return (
            <button
              key={item.id}
              type="button"
              disabled={disabled}
              aria-pressed={isSelected}
              data-testid={`story-lab-remix-lens-${item.indexTag}`}
              onClick={() => setSelectedLensId(item.id)}
              className={cn(
                "inline-flex min-h-11 items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors",
                isSelected
                  ? "border-accent bg-accent-soft font-semibold text-fg"
                  : "border-line bg-panel text-fg-2 hover:bg-raised",
              )}
            >
              <span className="font-mono text-[11px] tabular-nums text-accent">
                {item.indexTag}
              </span>
              <span>{isKo ? item.labelKo : item.labelEn}</span>
            </button>
          );
        })}
      </div>

      <div className="space-y-1.5 rounded-lg border border-line bg-panel p-3 text-xs leading-5 text-fg-2 [word-break:keep-all]">
        <p>
          <strong className="text-fg">{isKo ? "장애물:" : "Obstacle:"}</strong> {active.obstacle}
        </p>
        <p>
          <strong className="text-fg">{isKo ? "실패 대가:" : "Stakes:"}</strong> {active.stakes}
        </p>
        <p>
          <strong className="text-fg">{isKo ? "중반 반전:" : "Midpoint turn:"}</strong> {active.turn}
        </p>
        <p>
          <strong className="text-fg">{isKo ? "1화 엔딩:" : "Episode 1 ending:"}</strong> {active.ending}
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={disabled}
          data-testid="story-lab-fresh-ideas-apply-btn"
          onClick={() => onApplyFields(payload, "empty-only")}
          className={cn(RESOURCE_BUTTON, "text-xs font-semibold")}
        >
          {isKo ? "빈 갈등·전환 칸에 채우기" : "Fill empty conflict & turn fields"}
        </button>
        <button
          type="button"
          disabled={disabled}
          data-testid="story-lab-fresh-ideas-overwrite-btn"
          onClick={() => onApplyFields(payload, "overwrite")}
          className={cn(RESOURCE_BUTTON, "text-xs")}
        >
          <RefreshCw size={13} aria-hidden="true" />
          {isKo ? "선택 관점으로 덮어쓰기" : "Overwrite with this lens"}
        </button>
      </div>
    </section>
  );
}
