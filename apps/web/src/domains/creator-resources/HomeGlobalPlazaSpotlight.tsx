import {
  ArrowRight,
  Compass,
  FileCheck2,
  Globe2,
  ShieldCheck,
  Workflow,
} from "lucide-react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import Link from "@/shared/navigation/router-link";

const SCOPE = "domains.creator-resources.HomeGlobalPlazaSpotlight";

const SPOTLIGHT_PILLARS = [
  {
    id: "spatial-plaza",
    icon: Compass,
    titleKo: "2D 아바타 광장 · 캠·마이크 직결",
    titleEn: "2D avatar plaza & opt-in cam/mic",
    bodyKo:
      "선화·채색·3D·식자·동남아 온보딩·PD 라운지 6개 구역을 이동하며 근접 반경 부스와 즉시 대화하고, WebRTC STUN 무료 직결(과금 0원 가드)로 안전하게 연결해요.",
    bodyEn:
      "Move across 6 stage zones with proximity detection and opt-in WebRTC STUN direct preview with zero relay fees.",
  },
  {
    id: "sea-global-bridge",
    icon: Globe2,
    titleKo: "동남아·글로벌 시차 1~2시간 브리지",
    titleEn: "SEA & global 1–2h timezone bridge",
    bodyKo:
      "하노이·자카르타·마닐라·도쿄·방콕 등 8개 언어(KO·EN·JA·ID·VI·TH·PH·ES) 웹툰 공정 용어를 0-할루시네이션 작업 지시서로 변환하고 서울(KST) 시차 겹침을 바로 확인해요.",
    bodyEn:
      "Translate webtoon stage terms across 8 languages deterministically and verify real-time KST working-hour overlap.",
  },
  {
    id: "trust-sha256-receipt",
    icon: FileCheck2,
    titleKo: "객관 신뢰도 · SHA-256 검수 영수증",
    titleEn: "Objective trust score & SHA-256 receipts",
    bodyKo:
      "정시 마감률·1회 승인률·3컷 샘플 검증으로 투명한 신뢰도 점수(0~100)와 권장 직접 보너스 가이드를 제공하고, 중개 수수료 0% 검수·인계 영수증을 발급해요.",
    bodyEn:
      "Score on-time delivery, clean pass rate, and 3-cut trials transparently with 0% broker fee SHA-256 handoff receipts.",
  },
] as const;

export interface HomeGlobalPlazaSpotlightProps {
  readonly className?: string;
}

/**
 * 홈 화면용 독립 스포트라이트 섹션.
 * 실시간 글로벌 MMORPG 인력 소싱 광장과 연재 병목·SHA-256 납품 검수 작업대로 바로 연결한다.
 */
export function HomeGlobalPlazaSpotlight({
  className = "",
}: HomeGlobalPlazaSpotlightProps = {}) {
  const bt = useBilingual(SCOPE);

  return (
    <section
      data-testid="home-global-plaza-spotlight"
      aria-labelledby="home-global-plaza-spotlight-title"
      className={`rounded-2xl border border-line bg-panel p-5 text-fg [word-break:keep-all] sm:p-7 ${className}`.trim()}
    >
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="max-w-2xl min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-md border border-good/35 bg-good/10 px-2.5 py-1 text-xs font-semibold text-good">
              <ShieldCheck className="size-3.5 shrink-0" aria-hidden="true" />
              {bt(
                "중개 수수료 0% · 시차 1~2시간 · WebRTC STUN 직결",
                "0% broker fee · 1–2h timezone overlap · WebRTC STUN direct",
              )}
            </span>
          </div>
          <h2
            id="home-global-plaza-spotlight-title"
            className="mt-3 font-display text-xl font-bold leading-snug tracking-tight text-fg [text-wrap:balance] sm:text-2xl"
          >
            {bt(
              "실시간 글로벌 인력 소싱 광장",
              "Real-time global talent sourcing plaza",
            )}
          </h2>
          <p className="mt-2 text-sm leading-7 text-fg-2">
            {bt(
              "MMORPG 2D 아바타 광장에서 국내·동남아·글로벌 웹툰 어시스턴트와 실시간으로 만나고, 공정 용어 자동 변환·3컷 샘플 검증·SHA-256 검수 인계까지 한 흐름으로 이어 보세요.",
              "Meet local and SEA/global webtoon assistants in a calm 2D avatar plaza with structured stage translation, 3-cut trial checks, and SHA-256 handoff receipts.",
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <Link
            href="/collaborate?view=plaza"
            data-testid="home-plaza-enter-link"
            className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-accent px-4 py-2.5 text-sm font-semibold text-on-accent transition-[opacity,transform] duration-150 hover:opacity-90 motion-safe:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            <Compass className="size-4 shrink-0" aria-hidden="true" />
            <span>{bt("가상 광장 입장하기", "Enter virtual plaza")}</span>
            <ArrowRight className="size-4 shrink-0" aria-hidden="true" />
          </Link>
          <Link
            href="/studio/toolchain"
            data-testid="home-plaza-ops-link"
            className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-line bg-card px-4 py-2.5 text-sm font-semibold text-fg-2 transition-[border-color,color,transform] duration-150 hover:border-accent/50 hover:text-fg motion-safe:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            <Workflow className="size-4 shrink-0" aria-hidden="true" />
            <span>{bt("연재 병목·납품 검수 보기", "Open serialization & delivery ops")}</span>
          </Link>
        </div>
      </div>

      <ul
        className="mt-5 grid gap-3 sm:grid-cols-3"
        aria-label={bt("글로벌 소싱 광장 핵심 기능", "Global sourcing plaza highlights")}
      >
        {SPOTLIGHT_PILLARS.map((pillar) => {
          const Icon = pillar.icon;
          return (
            <li
              key={pillar.id}
              className="flex flex-col gap-2 rounded-xl border border-line bg-card p-4"
            >
              <div className="flex items-center gap-2 text-fg">
                <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-lg border border-line bg-panel text-accent">
                  <Icon className="size-4" strokeWidth={1.5} aria-hidden="true" />
                </span>
                <h3 className="text-sm font-semibold leading-snug text-fg">
                  {bt(pillar.titleKo, pillar.titleEn)}
                </h3>
              </div>
              <p className="text-xs leading-6 text-fg-3">
                {bt(pillar.bodyKo, pillar.bodyEn)}
              </p>
            </li>
          );
        })}
      </ul>

      <p className="mt-4 text-xs leading-5 text-fg-3 tabular-nums">
        {bt(
          "외주 계약과 정산은 에스크로 예치·결제 대행 없이 당사자 간 직접 체결하며, 광장 시드 부스는 예시 프로필로 명확히 구분해 표시해요.",
          "Contracts and payouts happen directly between parties with zero escrow or brokering; seed showcase booths are clearly labeled.",
        )}
      </p>
    </section>
  );
}
