/**
 * `/devices` 독립 안내 카드 — 내 집 PC 남는 GPU · 로컬 AI(Ollama/LLaMA) + 무료 STUN/TURN 0원 방어 구조.
 *
 * - Calm Atelier 순수 시맨틱 토큰과 명시적 전환 속성만 사용한다(하드코딩 색상·Web Storage·광범위 전환 금지).
 * - 모바일(1열)부터 데스크톱(3열)까지 한눈에 읽히는 구조로 분산 오프로드와 0원 방어 기준을 안내한다.
 */

import { useId, type ReactElement } from "react";
import { useInRouterContext } from "react-router-dom";

import Link from "@/shared/navigation/router-link";

const FOCUS_RING = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent";
const ACTION_LINK_CLASS = `inline-flex min-h-11 cursor-pointer items-center justify-center rounded-lg border border-line bg-card px-3.5 py-2 text-xs font-semibold text-fg [word-break:keep-all] transition-[background-color,border-color,color,transform] duration-150 hover:border-line-strong hover:bg-raised enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none ${FOCUS_RING}`;

const OFFLOAD_PILLARS = Object.freeze([
  Object.freeze({
    id: "home-idle-gpu",
    stepKo: "01 · 남는 집 PC GPU",
    badgeKo: "E2EE 직결 · 원고 미유출",
    titleKo: "내 집 PC 남는 GPU로 4K 타일·3D 렌더 분산",
    descriptionKo:
      "외출 중 노트북·태블릿에서 10초 QR 또는 동일 계정 인증으로 집 데스크톱의 GPU(WebGPU · Blender Cycles)에 암호화 WebRTC 직결로 작업을 넘깁니다. 미공개 원고는 외부 클라우드에 올리지 않습니다.",
  }),
  Object.freeze({
    id: "local-ollama-llama",
    stepKo: "02 · 로컬 AI (Ollama / LLaMA)",
    badgeKo: "API 요금 ₩0 · 오프라인 우선",
    titleKo: "로컬 AI(Ollama · LLaMA) + 브라우저 WebGPU 우선",
    descriptionKo:
      "내 PC에서 실행 중인 Ollama · LLaMA 로컬 모델과 브라우저 WebGPU를 클라우드 API보다 먼저 사용해 대사 다듬기·콘티 보조를 API 요금 ₩0으로 처리합니다.",
  }),
  Object.freeze({
    id: "zero-overage-stun-turn",
    stepKo: "03 · 무료 STUN/TURN 0원 방어",
    badgeKo: "800GB 컷오프 · 900초 TTL",
    titleKo: "무제한 무료 STUN 우선 · TURN 초과 과금 ₩0 차단",
    descriptionKo:
      "무제한 무료 Cloudflare STUN 직결을 우선하고, 대칭 NAT 릴레이도 월 1,000GB 무료 구간 중 800GB(80%) 안전 상한·15분(900초) 단기 자격·4K 바이너리 차단으로 초과 시 자동 STUN 강등합니다.",
  }),
]);

export function HomeGpuLocalAiOffloadCard(): ReactElement {
  const uid = useId();
  const inRouter = useInRouterContext();

  return (
    <section
      aria-labelledby={`${uid}-home-gpu-offload-title`}
      data-home-gpu-offload-card="true"
      className="rounded-2xl border border-line bg-card p-5 shadow-sm sm:p-6"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="max-w-3xl space-y-1.5">
          <p className="text-xs font-bold tracking-wide text-accent">
            ZERO-OVERAGE HOME GPU · LOCAL AI · STUN/TURN GUARD
          </p>
          <h2
            id={`${uid}-home-gpu-offload-title`}
            className="text-lg font-bold tracking-tight text-fg sm:text-xl [text-wrap:balance] [word-break:keep-all]"
          >
            내 집 PC 남는 GPU · 로컬 AI(Ollama/LLaMA) + 무료 STUN/TURN 0원 방어 구조
          </h2>
          <p className="text-xs leading-relaxed text-fg-2 sm:text-sm [word-break:keep-all]">
            보조 기기뿐 아니라 집에 켜 둔 데스크톱 GPU와 로컬 AI(Ollama/LLaMA)까지 한 흐름으로 묶어
            클라우드 서버 부담을 줄이고, TURN 릴레이는 무료 한도 안에서만 동작하도록 자동 강등 가드를 적용합니다.
          </p>
        </div>

        <span className="inline-flex shrink-0 items-center rounded-md border border-good bg-good-soft px-2.5 py-1 text-xs font-semibold tabular-nums text-good">
          초과 과금 ₩0 · STUN 우선
        </span>
      </div>

      <div className="mt-4 grid gap-3 md:grid-cols-3">
        {OFFLOAD_PILLARS.map((pillar) => (
          <article
            key={pillar.id}
            className="flex flex-col gap-2 rounded-xl border border-line bg-panel p-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] font-bold tabular-nums text-fg-3">
                {pillar.stepKo}
              </span>
              <span className="rounded-md border border-accent bg-accent-soft px-2 py-0.5 text-[11px] font-semibold text-accent">
                {pillar.badgeKo}
              </span>
            </div>
            <h3 className="text-sm font-bold text-fg [word-break:keep-all]">
              {pillar.titleKo}
            </h3>
            <p className="text-xs leading-relaxed text-fg-2 [word-break:keep-all]">
              {pillar.descriptionKo}
            </p>
          </article>
        ))}
      </div>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-panel px-4 py-3">
        <p className="text-xs leading-relaxed text-fg-2 tabular-nums [word-break:keep-all]">
          4K 영상·렌더 타일 바이너리는 TURN 릴레이를 통과하지 못하며, 직결이 어려우면 로컬 기기 WebGPU로 즉시 폴백합니다.
        </p>
        {inRouter ? (
          <Link
            href="/about/technology/infrastructure"
            className={ACTION_LINK_CLASS}
            data-devices-infra-guide-link="true"
          >
            분산 인프라 · 0원 방어 구성도 보기
          </Link>
        ) : (
          <a
            href="/about/technology/infrastructure"
            className={ACTION_LINK_CLASS}
            data-devices-infra-guide-link="true"
          >
            분산 인프라 · 0원 방어 구성도 보기
          </a>
        )}
      </div>
    </section>
  );
}
