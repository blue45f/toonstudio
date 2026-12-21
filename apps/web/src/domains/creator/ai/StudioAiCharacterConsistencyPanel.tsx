import {
  translateCurrentStaticSourceText,
} from "@/shared/lib/i18n-bilingual-copy";
// AI 캐릭터 일관성 생성 패널 — 캔버스에서 선택한 "기준 캐릭터" 이미지를 참고 이미지로 함께 전송해,
// 같은 캐릭터가 새로운 상황에 있는 모습을 생성한다(젠툰·망가플로우·다쉬툰 벤치마크 —
// docs/studio-competitor-features.md §2 "캐릭터 일관성 유지 생성" 참고).
// 여기에 웹툰 일관성 프롬프트 가드 7가지(안면 골격·가르마 방향·비대칭 복식/흉터 좌우·손 대비 무기 비례·
// 180도 시선 축/키 차이·고유색·부상 누적)와 5종 다각도 앵글 프리셋을 두어, 고른 항목의 문구를 생성 프롬프트에
// 덧붙인다. 가드는 모델에 요청하는 문구일 뿐 결과가 그대로 유지된다고 보장하거나 측정하지 않으므로 점수를 내지 않는다.
import { Check, ListChecks, Loader2, MousePointer2, Plus, UserRoundCheck, Wand2 } from "lucide-react";
import { useState, type Ref } from "react";

import { AiRecoveryNotice } from "@/shared/ai/AiRecoveryNotice";
import { GoogleWhiskIngredientsDrawer } from "./GoogleWhiskIngredientsDrawer";
import { StudioAiConnectionBadge } from "./StudioAiConnectionBadge";
import { useStudioServerFreeImageStatus } from "../workspace/server-ai-client";
import { aiStatusText, freeImageDataTermsSuffix } from "./studio-ai-status-i18n";

export type WebtoonConsistencyGuardId =
  | "face-cranial-ratio"
  | "hair-parting-topology"
  | "asymmetric-chirality"
  | "weapon-hand-scale"
  | "camera-axis-height"
  | "albedo-kelvin-lock"
  | "cumulative-wound-state";

/** 프롬프트에 덧붙일 요청 문구 하나. 모델이 따르는지는 결과마다 달라 정확도나 점수를 붙이지 않는다. */
export interface WebtoonConsistencyGuardSpec {
  readonly id: WebtoonConsistencyGuardId;
  readonly labelKo: string;
  readonly promptGuardKo: string;
}

const WEBTOON_CONSISTENCY_PROMPT_GUARDS: readonly WebtoonConsistencyGuardSpec[] = [
  { id: "face-cranial-ratio", labelKo: "안면 골격 · 눈매 · 홍채 비율", promptGuardKo: "[안면 골격·눈매·미간 비율 및 홍채 채도 고정]" },
  { id: "hair-parting-topology", labelKo: "가르마 방향 · 앞머리 실루엣", promptGuardKo: "[가르마 분기점 및 시그니처 잔머리 실루엣 유지]" },
  {
    id: "asymmetric-chirality",
    labelKo: "비대칭 흉터 · 견장 · 검집의 좌우 방향",
    promptGuardKo: "[신체 좌우(Anatomical L/R) 기준 비대칭 흉터·장신구·검집 미러링 절대 금지]",
  },
  { id: "weapon-hand-scale", labelKo: "손 크기 대비 무기 · 소품 비례", promptGuardKo: "[손 크기 대비 무기 자루·소품 두께 비례 고정]" },
  { id: "camera-axis-height", labelKo: "180° 시선 축 · 인물 사이 키 차이", promptGuardKo: "[180도 시선 축 준수 및 상대 인물 대비 신장 차이 원근 유지]" },
  {
    id: "albedo-kelvin-lock",
    labelKo: "피부 · 머리 · 의상 고유색",
    promptGuardKo: "[역광/야간 조명에서도 피부·머리·의상 고유색(Albedo HEX) 탁화 방지]",
  },
  { id: "cumulative-wound-state", labelKo: "부상 · 혈흔 · 의상 파손 이어 가기", promptGuardKo: "[이전 컷에서 발생한 의상 찢김·혈흔·땀방울 상태 초기화 금지]" },
];

const SCOPE = "domains.creator.ai.StudioAiCharacterConsistencyPanel";
const tx = (source: string): string => translateCurrentStaticSourceText(SCOPE, "ko", source);

const MULTI_ANGLE_CAMERA_PRESETS: readonly {
  readonly id: string;
  readonly labelKo: string;
  readonly directiveKo: string;
}[] = [
  { id: "front-eye", labelKo: "정면 아이레벨", directiveKo: "정면 아이레벨(50mm 표준 렌즈) 구도" },
  { id: "three-quarter-left", labelKo: "좌측 3/4 얼짱각", directiveKo: "좌측 45도 3/4 측면 입체 구도" },
  { id: "low-angle-hero", labelKo: "로우앵글 위압감", directiveKo: "지면 로우앵글(24mm 광각) 각성 구도" },
  { id: "high-angle-vulnerable", labelKo: "하이앵글 부감", directiveKo: "상단 하이앵글 부감 구도" },
  { id: "over-shoulder-duel", labelKo: "오버더숄더 대치", directiveKo: "전경 어깨 너머 시선 교환 투샷 구도" },
];

export function StudioAiCharacterConsistencyPanel({
  configured,
  hasReference,
  referenceThumbnail,
  prompt,
  onPromptChange,
  busy,
  error,
  onGenerate,
  onCancel,
  onRequestSelectReference,
  headingRef,
  characterName,
}: {
  configured: boolean;
  /** 캔버스에서 선택된 요소가 이미지 타입이라 기준 캐릭터로 쓸 수 있는 상태인지. */
  hasReference: boolean;
  /** hasReference일 때 미리보기로 보여줄 선택된 이미지의 src(data URL 등). */
  referenceThumbnail: string | null;
  prompt: string;
  onPromptChange: (value: string) => void;
  busy: boolean;
  error: string | null;
  onGenerate: () => void;
  onCancel?: () => void;
  /** 캔버스 선택 모드로 전환해 기준 캐릭터 이미지를 고르게 한다. */
  onRequestSelectReference: () => void;
  /** 패널 제목(tabIndex=-1). 다른 패널이 이 도구로 안내할 때 키보드 포커스를 옮길 자리다. */
  headingRef?: Ref<HTMLHeadingElement>;
  /** 활성 캐릭터 이름이 있으면 Whisk·Flow 3슬롯 재료 서랍의 기본값으로 전달한다. */
  characterName?: string;
}) {
  const [activeGuards, setActiveGuards] = useState<readonly WebtoonConsistencyGuardId[]>([
    "face-cranial-ratio",
    "hair-parting-topology",
    "asymmetric-chirality",
    "albedo-kelvin-lock",
  ]);
  const [selectedAngleId, setSelectedAngleId] = useState<string>("three-quarter-left");

  // 개인 키가 없으면 서버 무료 참조 생성(FLUX.2 klein)으로 같은 캐릭터를 그린다.
  const serverFreeImage = useStudioServerFreeImageStatus();
  const freeImage = !configured && serverFreeImage?.configured && serverFreeImage.references?.configured ? serverFreeImage : null;
  const ready = configured || freeImage !== null;
  const canGenerate = ready && hasReference && !busy && prompt.trim().length > 0;

  function toggleGuard(id: WebtoonConsistencyGuardId) {
    setActiveGuards((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  }

  function handleInjectGuardPrompt() {
    const selectedAngle =
      MULTI_ANGLE_CAMERA_PRESETS.find((a) => a.id === selectedAngleId) ??
      MULTI_ANGLE_CAMERA_PRESETS[0]!;
    const guardText = WEBTOON_CONSISTENCY_PROMPT_GUARDS.filter((guard) => activeGuards.includes(guard.id))
      .map((guard) => guard.promptGuardKo)
      .join(" ");
    const base = prompt.trim();
    const injected = [base, `(${selectedAngle.directiveKo})`, guardText]
      .filter((part) => part.length > 0)
      .join(" ")
      .slice(0, 500);
    onPromptChange(injected);
  }

  return (
    <div className="flex flex-col gap-2 rounded-xl border border-line bg-panel/50 p-3">
      <div className="flex items-center gap-1.5 text-sm font-bold text-fg">
        <UserRoundCheck size={14} className="text-accent" aria-hidden />
        <h4 ref={headingRef} tabIndex={-1} className="rounded text-sm font-bold text-fg outline-none focus-visible:ring-2 focus-visible:ring-accent/45">
          {translateCurrentStaticSourceText("domains.creator.ai.StudioAiCharacterConsistencyPanel", "ko", "AI 캐릭터 일관성 생성")}
        </h4>{" "}
        <StudioAiConnectionBadge configured={ready} /></div>

      {freeImage ? (
        <p data-testid="ai-character-free-notice" className="rounded-lg border border-accent/30 bg-accent/5 p-2 text-xs leading-relaxed text-fg-2">
          {aiStatusText("studio.aiStatus.freeImageCharacterNotice", { count: freeImage.userDailyLimit }, "개인 이미지 키 없이 무료 이미지 AI로 같은 캐릭터를 새 상황에 그려요. 로그인이 필요하고, 기준 캐릭터 이미지가 ToonStudio 서버를 거쳐 Cloudflare Workers AI로 전송돼요. 한국어 상황 설명은 먼저 AI 설정의 텍스트 경로(ToonStudio AI 또는 내 텍스트 키)로 영어로 옮기며, 그 번역에는 해당 텍스트 AI의 데이터 약관이 적용돼요. 결과는 1024×1024 정사각형이며, 한 번에 하루 무료 장수({count}장) 중 1장을 써요.")}
          {freeImageDataTermsSuffix(freeImage)}
        </p>
      ) : null}
      {!ready ? (
        <AiRecoveryNotice
          code="not_configured"
          message="기준 이미지와 상황 프롬프트는 먼저 준비할 수 있어요. 생성하려면 통합 AI 설정에서 개인 이미지 API 키와 모델을 연결하세요."
          compact
        />
      ) : null}

      {!hasReference && (
        <div
          className="rounded-md border border-line bg-card/70 p-2 text-xs leading-relaxed text-fg-3"
          role="status"
          aria-live="polite"
        >
          <p>
            {translateCurrentStaticSourceText("domains.creator.ai.StudioAiCharacterConsistencyPanel", "ko", "캔버스에서 기준으로 쓸 ")}<span className="font-semibold text-fg-2">{translateCurrentStaticSourceText("domains.creator.ai.StudioAiCharacterConsistencyPanel", "ko", "캐릭터 이미지")}</span>{translateCurrentStaticSourceText("domains.creator.ai.StudioAiCharacterConsistencyPanel", "ko", "를 먼저 선택하세요.")}</p>
          <button
            type="button"
            onClick={onRequestSelectReference}
            className="mt-2 inline-flex min-h-11 w-full items-center justify-center gap-1.5 rounded-lg border border-accent/45 bg-accent px-3 text-xs font-semibold text-on-accent transition-colors hover:bg-accent/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/45"
            aria-label={translateCurrentStaticSourceText("domains.creator.ai.StudioAiCharacterConsistencyPanel", "ko", "기준 이미지 선택하기")}
          >
            <MousePointer2 size={14} aria-hidden />
            {translateCurrentStaticSourceText("domains.creator.ai.StudioAiCharacterConsistencyPanel", "ko", "기준 이미지 선택하기")}</button>
          <p className="mt-1.5 text-xs text-fg-3">{translateCurrentStaticSourceText("domains.creator.ai.StudioAiCharacterConsistencyPanel", "ko", "Esc를 누르면 선택을 취소할 수 있어요.")}</p>
        </div>
      )}

      {hasReference && referenceThumbnail && (
        <div className="flex items-center gap-2 rounded-md border border-line bg-card/70 px-2 py-1.5">
          <img src={referenceThumbnail} alt={translateCurrentStaticSourceText("domains.creator.ai.StudioAiCharacterConsistencyPanel", "ko", "기준 캐릭터 미리보기")} className="h-9 w-9 shrink-0 rounded object-cover" />
          <p className="text-xs leading-relaxed text-fg-3">{translateCurrentStaticSourceText("domains.creator.ai.StudioAiCharacterConsistencyPanel", "ko", "이 이미지를 기준 캐릭터로 사용해요.")}</p>
        </div>
      )}

      {/* 웹툰 일관성 프롬프트 가드 & 다각도 앵글 프리셋: 고른 문구를 프롬프트에 덧붙이기만 하고 점수는 내지 않는다. */}
      <div
        data-testid="webtoon-consistency-7layer-guard"
        className="flex flex-col gap-1.5 rounded-lg border border-accent/25 bg-card/60 p-2"
      >
        <span className="inline-flex items-center gap-1 text-xs font-bold text-fg">
          <ListChecks size={12} className="text-accent" aria-hidden />
          {tx("웹툰 일관성 프롬프트 가드")} ({activeGuards.length}/{WEBTOON_CONSISTENCY_PROMPT_GUARDS.length})
        </span>
        <p data-testid="consistency-guard-note" className="text-xs leading-relaxed text-fg-3">
          {tx("고른 항목은 아래 단추를 누르면 상황 설명 끝에 요청 문구로 덧붙여져요. 모델에 부탁하는 문구일 뿐이라 얼굴·의상이 그대로 유지된다고 보장하지 않으니, 결과를 기준 이미지와 비교해 확인하세요.")}
        </p>

        <div className="grid grid-cols-1 gap-1">
          {WEBTOON_CONSISTENCY_PROMPT_GUARDS.map((guard) => {
            const isChecked = activeGuards.includes(guard.id);
            return (
              <button
                key={guard.id}
                type="button"
                aria-pressed={isChecked}
                onClick={() => toggleGuard(guard.id)}
                data-testid={`consistency-lock-toggle-${guard.id}`}
                className={`flex items-center rounded border px-1.5 py-1 text-left text-xs transition-colors ${
                  isChecked
                    ? "border-accent/50 bg-accent/12 text-fg"
                    : "border-line/70 bg-panel/60 text-fg-3 hover:text-fg-2"
                }`}
              >
                <span className="inline-flex items-center gap-1 font-medium">
                  {isChecked ? (
                    <Check size={10} className="text-accent" aria-hidden />
                  ) : (
                    <Plus size={10} className="text-fg-3" aria-hidden />
                  )}
                  {tx(guard.labelKo)}
                </span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap gap-1 pt-0.5">
          {MULTI_ANGLE_CAMERA_PRESETS.map((angle) => {
            const active = selectedAngleId === angle.id;
            return (
              <button
                key={angle.id}
                type="button"
                onClick={() => setSelectedAngleId(angle.id)}
                data-testid={`consistency-angle-${angle.id}`}
                className={`rounded border px-1.5 py-0.5 text-xs font-semibold transition-colors ${
                  active
                    ? "border-accent bg-accent text-on-accent"
                    : "border-line bg-panel text-fg-2 hover:bg-card"
                }`}
              >
                {angle.labelKo}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={handleInjectGuardPrompt}
          disabled={busy}
          data-testid="inject-consistency-dna-prompt-btn"
          className="inline-flex items-center justify-center gap-1 rounded-md border border-accent/40 bg-accent/15 px-2 py-1 text-xs font-bold text-accent transition-colors hover:bg-accent/25 disabled:opacity-50"
        >
          <Wand2 size={11} aria-hidden />
          {tx("고른 가드 문구를 프롬프트에 넣기")}
        </button>
      </div>

      <textarea
        value={prompt}
        onChange={(e) => onPromptChange(e.target.value.slice(0, 500))}
        onKeyDown={(e) => {
          if ((e.metaKey || e.ctrlKey) && e.key === "Enter" && canGenerate) onGenerate();
        }}
        placeholder={translateCurrentStaticSourceText("domains.creator.ai.StudioAiCharacterConsistencyPanel", "ko", "예: 이 캐릭터가 비 오는 골목에서 우산을 쓰고 서 있는 모습")}
        rows={2}
        disabled={busy}
        className="h-14 w-full resize-none rounded-md border border-line bg-panel px-2 py-1 text-xs leading-snug text-fg outline-none transition-colors placeholder:text-fg-3 focus:border-accent disabled:opacity-60"
      />

      <div className="flex items-center gap-1.5">
        <button
          type="button"
          onClick={onGenerate}
          disabled={!canGenerate}
          className="inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-lg bg-accent px-3 py-2 text-sm font-medium text-on-accent transition-colors hover:bg-accent/90 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {busy ? <Loader2 size={14} className="animate-spin motion-reduce:animate-none" aria-hidden /> : <UserRoundCheck size={14} aria-hidden />}
          {busy ? translateCurrentStaticSourceText("domains.creator.ai.StudioAiCharacterConsistencyPanel", "ko", "생성하는 중…") : translateCurrentStaticSourceText("domains.creator.ai.StudioAiCharacterConsistencyPanel", "ko", "같은 캐릭터로 생성")}
        </button>
        {busy && onCancel ? (
          <button
            type="button"
            data-testid="ai-character-cancel-btn"
            onClick={onCancel}
            className="inline-flex min-h-11 items-center justify-center rounded-lg border border-line bg-card px-3 py-2 text-xs font-bold text-fg-2 transition-colors hover:bg-raised"
          >
            취소
          </button>
        ) : null}
      </div>

      {error ? (
        <AiRecoveryNotice
          message={error}
          onRetry={canGenerate ? onGenerate : undefined}
          compact
        />
      ) : null}

      <p className="text-xs leading-relaxed text-fg-3">
        {translateCurrentStaticSourceText("domains.creator.ai.StudioAiCharacterConsistencyPanel", "ko", "참고 이미지 기반 근사치예요. 매번 완벽히 동일한 얼굴을 보장하진 않아요. 생성된 이미지는 캔버스에 새 이미지 요소로 추가돼요(기준 이미지는 그대로 남아요).")}</p>

      <GoogleWhiskIngredientsDrawer
        initialCharacterName={characterName}
        initialCharacterNotes={prompt.trim() || undefined}
      />
    </div>
  );
}
