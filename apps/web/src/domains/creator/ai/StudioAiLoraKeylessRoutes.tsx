/**
 * LoRA 학습 패널의 키 없는 안내. fal.ai 키가 없으면 학습을 흉내 내지 않고, 키 등록 링크와 함께 학습 없이 실제로
 * 동작하는 도구로 잇는다.
 * - 같은 캐릭터 → 바로 위 캐릭터 일관성 도구(onShowCharacterConsistency로 그 자리로 스크롤)
 * - 내 그림체로 컷 → 시나리오 AI 코믹 디렉터의 'AI 이미지 참조 팩' '화풍' 역할(onOpenScenario로 연다)
 * 콜백이 없으면 그 단추만 숨기고 설명은 남긴다. 두 도구 모두 개인 이미지 키가 없으면 서버 무료 참조 생성으로
 * 그리므로, 캐릭터 일관성 패널과 같은 상태 훅으로 무료 경로·참조 지원이 켜져 있는지 보고 로그인·하루 장수·
 * 참조 장수 제한과 서버 전송을 밝히거나, 쓸 수 없다고 알린다. 프리셋은 모델 학습이 아니라는 패널의 안내
 * (presetsNote)도 이 상자 안에 그대로 둔다.
 *
 * 학습 원장은 읽지도 쓰지도 않는다. 예전 '기본 화풍 엔진'이 남긴 이전 프리셋 기록을 세거나 지우는 화면은 여기에
 * 두지 않는다. 그 기록은 fal 키가 있을 때 현재 계정 원장에 든 것만 기록 목록(StudioLoraJobList)이 읽기 전용
 * '이전 프리셋 기록' 카드로 보여 준다.
 */
import { ArrowRight, TriangleAlert } from "lucide-react";
import type { ReactElement } from "react";
import { Link } from "react-router-dom";

import { useStudioServerFreeImageStatus } from "../workspace/server-ai-client";

import { freeImageDataTermsSuffix } from "./studio-ai-status-i18n";

import { useT } from "@/shared/lib/i18n";

import "./studio-lora-style-i18n";

type Copy = readonly [key: string, ko: string];

const ROUTES: ReadonlyArray<{ readonly id: "character" | "scenario"; readonly label: Copy; readonly hint: Copy; readonly open: Copy }> = [
  {
    id: "character",
    label: ["studio.loraStyle.keyless.character.label", "같은 캐릭터를 다시 그리기"],
    hint: ["studio.loraStyle.keyless.character.hint", "바로 위 'AI 캐릭터 일관성 생성'에서 기준 캐릭터 이미지를 고르면 그 모습을 참고해 새 장면을 그려요."],
    open: ["studio.loraStyle.keyless.character.open", "캐릭터 일관성으로 가기"],
  },
  {
    id: "scenario",
    label: ["studio.loraStyle.keyless.scenario.label", "내 그림체로 컷 그리기"],
    hint: ["studio.loraStyle.keyless.scenario.hint", "시나리오의 AI 코믹 디렉터에서 'AI 이미지 참조 팩'에 내 그림을 '화풍' 역할로 넣으면 선·색·질감을 참고해 컷을 그려요."],
    open: ["studio.loraStyle.keyless.scenario.open", "AI 코믹 디렉터 열기"],
  },
];

export function StudioAiLoraKeylessRoutes({
  presetsNote,
  onShowCharacterConsistency,
  onOpenScenario,
}: {
  /** 프리셋은 모델 학습이 아니라는 패널의 안내 문구(패널이 자기 문구 표에서 고른 언어로 넘긴다). */
  readonly presetsNote: string;
  readonly onShowCharacterConsistency?: (() => void) | undefined;
  readonly onOpenScenario?: (() => void) | undefined;
}): ReactElement {
  const t = useT();
  const status = useStudioServerFreeImageStatus();
  const references = status?.configured ? status.references : undefined;
  const callbacks = { character: onShowCharacterConsistency, scenario: onOpenScenario };
  return (
    <div className="mt-3 rounded-xl border border-dashed border-line bg-panel px-3 py-3" data-testid="studio-lora-keyless-routes">
      <p className="flex items-start gap-1.5 text-xs leading-5 text-fg-2" role="status">
        <TriangleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-warning" aria-hidden />
        {t("studio.loraStyle.keyless.status", "fal.ai 키가 없어 학습 기능이 꺼져 있어요. 키를 등록하거나, 학습 대신 참조 이미지를 쓰는 아래 도구로 가세요.")}
      </p>
      <p className="mt-2 text-xs leading-5 text-fg-2">{presetsNote}</p>
      <Link
        to="/settings/api-keys"
        className="mt-2 inline-flex min-h-11 items-center rounded-lg bg-accent px-3 text-[12px] font-bold text-on-accent transition hover:bg-accent-2"
      >
        {t("studio.loraStyle.keyless.registerKey", "통합 API 키 설정에서 fal.ai 키 등록하기")}
      </Link>
      <h5 className="mt-3 text-xs font-bold text-fg">{t("studio.loraStyle.keyless.routesTitle", "학습 없이 쓰는 도구")}</h5>
      <ul className="mt-1 flex flex-col divide-y divide-line/60">
        {ROUTES.map((route) => {
          const onOpen = callbacks[route.id];
          return (
            <li key={route.id} data-studio-lora-keyless-route={route.id} className="flex flex-wrap items-center justify-between gap-2 py-2 last:pb-0">
              <span className="min-w-0 flex-1 text-xs leading-5 text-fg-3 [word-break:keep-all]">
                <strong className="block text-[12px] font-bold text-fg">{t(...route.label)}</strong>
                {t(...route.hint)}
              </span>
              {onOpen ? (
                <button
                  type="button"
                  onClick={onOpen}
                  className="inline-flex min-h-11 shrink-0 items-center gap-1 rounded-lg border border-accent bg-accent-soft px-3 text-[12px] font-bold text-accent transition hover:bg-panel"
                >
                  {t(...route.open)}
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden />
                </button>
              ) : null}
            </li>
          );
        })}
      </ul>
      {status && references?.configured ? (
        <p className="mt-2 text-xs leading-5 text-fg-2 [word-break:keep-all]" data-testid="studio-lora-keyless-free-notice">
          {t("studio.loraStyle.keyless.free.available", { count: status.userDailyLimit, max: references.maxReferences }, "개인 이미지 키가 없으면 위 도구는 학습 없이 참조 이미지를 그때그때 보내는 무료 AI로 그려요. 로그인이 필요하고, 참조 이미지는 ToonStudio 서버를 거쳐 무료 이미지 AI 제공자로 전송돼요. 한국어 장면 설명은 먼저 AI 설정의 텍스트 경로(ToonStudio AI 또는 내 텍스트 키)로 영어로 옮기며, 그 번역에는 해당 텍스트 AI의 데이터 약관이 적용돼요. 하루 {count}장까지 무료이고, 한 번에 참조는 최대 {max}장(캐릭터 참조 먼저)까지 보내요.")}
          {freeImageDataTermsSuffix(status)}
        </p>
      ) : (
        <p className="mt-2 text-xs leading-5 text-fg-3 [word-break:keep-all]" data-testid="studio-lora-keyless-free-unavailable">
          {t("studio.loraStyle.keyless.free.unavailable", "지금은 무료 참조 이미지 경로를 쓸 수 없어요. 위 도구는 통합 AI 설정에서 개인 이미지 키를 연결하면 그 키로 그려요.")}
        </p>
      )}
    </div>
  );
}
