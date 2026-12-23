import { useState } from "react";

import { MARKET_COMPARE_MAX_ITEMS } from "../hooks/use-market-compare";


import { SiteDisclosure } from "@/domains/legal/public/site-disclosure";
import { StatePicture } from "@/domains/auth/public/StatePicture";
import { PageExtra } from "@/shared/components/scene/PageExtras";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

const COMPARED_FIELDS = [
  {
    labelKo: "내 작업 프로필 적합성",
    labelEn: "Production profile fit",
    descKo: "Studio 버전 · 렌더러 · 상업 이용 · AI 공개 일치 비율",
    descEn: "Studio version, engine, commercial & AI disclosure pass rate",
  },
  {
    labelKo: "사용권 · 저작자 표기 조건",
    labelEn: "License & attribution",
    descKo: "CC0 · CC BY · 표준 사용권 및 재배포 제한 대조",
    descEn: "CC0, CC BY, standard license & redistribution rules",
  },
  {
    labelKo: "호환 엔진 · 패키지 구성",
    labelEn: "Compatible engines & entries",
    descKo: "Canvas2D · WebGL2 · WebGPU · Three.js 지원 범위",
    descEn: "Canvas2D, WebGL2, WebGPU & Three.js engine support",
  },
] as const;

export function MarketCompareEmptyState() {
  const t = useBilingual("MarketComparePage");

  return (
    <>
      <StatePicture className="mt-8" art="basket" title={t(`비교할 소재를 ${MARKET_COMPARE_MAX_ITEMS}개까지 담아 주세요`, `Add up to ${MARKET_COMPARE_MAX_ITEMS} assets to compare`)} />
      <PageExtra>
        <dl className="m-0 grid gap-2 text-sm leading-6">
          {COMPARED_FIELDS.map((field) => (
            <div key={field.labelKo}>
              <dt className="font-semibold text-fg">{t(field.labelKo, field.labelEn)}</dt>
              <dd className="m-0 text-fg-2">{t(field.descKo, field.descEn)}</dd>
            </div>
          ))}
        </dl>
      </PageExtra>
    </>
  );
}

export function MarketCompareSpecMatrix({ compareCount }: { readonly compareCount: number }) {
  const t = useBilingual("MarketComparePage");
  const [seatScale, setSeatScale] = useState<"solo-1" | "team-5" | "enterprise-20">("solo-1");
  const [specAxis, setSpecAxis] = useState<
    "lt-6pass-speed" | "vram-footprint" | "rig-blendshape" | "commercial-clause"
  >("lt-6pass-speed");

  return (
    <SiteDisclosure
      title={t("시트·스펙 더 보기", "Seats and specs")}
      className="mt-6"
    >
      <section
        data-testid="market-compare-rea-spec-matrix-bar"
        aria-label={t(
          "3D·브러시 멀티시트 라이선스 및 6패스 스펙 비교 매트릭스",
          "3D/brush multi-seat license & 6-pass spec comparison matrix",
        )}
        className="mt-5 rounded-[14px] border border-line bg-card p-4 text-xs"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <strong className="font-semibold text-fg">
            {t(
              "멀티시트 라이선스 · 3D 선화·렌더 사양 비교 매트릭스",
              "Multi-seat license & 3D lineart/render spec comparison matrix",
            )}
          </strong>
          <span
            data-testid="market-compare-rea-seat-badge"
            className="rounded-[6px] border border-accent/35 bg-accent-soft px-2.5 py-0.5 text-xs font-medium text-accent tabular-nums"
          >
            {seatScale === "solo-1"
              ? t(`개인 1인 시트 · 비교 대상 ${compareCount}종`, `Solo 1-Seat · ${compareCount} compared`)
              : seatScale === "team-5"
                ? t(`5인 스튜디오 공동 라이선스 · 비교 대상 ${compareCount}종`, `5-Seat Studio Team · ${compareCount} compared`)
                : t(`20인 프로덕션 무제한 시트 · 비교 대상 ${compareCount}종`, `20-Seat Enterprise · ${compareCount} compared`)}
          </span>
        </div>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          <div
            className="flex flex-wrap gap-1.5"
            role="group"
            aria-label={t("기술 스펙 비교 축", "Technical spec comparison axis")}
          >
            {(
              [
                { id: "lt-6pass-speed", ko: "3D 선화(은선) 추출 속도", en: "3D Lineart Extraction Speed" },
                { id: "vram-footprint", ko: "폴리곤·텍스처 VRAM 점유율", en: "Polygon & Texture VRAM Footprint" },
                { id: "rig-blendshape", ko: "VRM 52 표정·의상 리깅 호환", en: "VRM 52 BlendShape & Rig Check" },
                { id: "commercial-clause", ko: "상업 연재·2차 저작물 특약", en: "Commercial & Secondary IP Clause" },
              ] as const
            ).map((axis) => (
              <button
                key={axis.id}
                type="button"
                aria-pressed={specAxis === axis.id}
                data-testid={`market-compare-rea-axis-${axis.id}`}
                onClick={() => setSpecAxis(axis.id)}
                className={
                  specAxis === axis.id
                    ? "inline-flex min-h-11 min-w-11 items-center justify-center rounded-[8px] border border-accent/60 bg-accent-soft px-3 py-2 font-medium text-fg"
                    : "inline-flex min-h-11 min-w-11 items-center justify-center rounded-[8px] border border-line bg-panel px-3 py-2 text-fg-2 transition-colors hover:border-line-strong hover:text-fg"
                }
              >
                {t(axis.ko, axis.en)}
              </button>
            ))}
          </div>
          <div
            className="flex flex-wrap gap-1"
            role="group"
            aria-label={t("스튜디오 좌석 규모", "Studio seat scale")}
          >
            {(
              [
                { id: "solo-1", ko: "1인 작가", en: "Solo (1)" },
                { id: "team-5", ko: "5인 어시 팀", en: "Team (5)" },
                { id: "enterprise-20", ko: "20인 스튜디오", en: "Studio (20)" },
              ] as const
            ).map((scale) => (
              <button
                key={scale.id}
                type="button"
                aria-pressed={seatScale === scale.id}
                data-testid={`market-compare-rea-seat-${scale.id}`}
                onClick={() => setSeatScale(scale.id)}
                className={
                  seatScale === scale.id
                    ? "inline-flex min-h-11 min-w-11 items-center justify-center rounded-[8px] border border-accent bg-accent px-3 py-2 text-xs font-medium text-on-accent"
                    : "inline-flex min-h-11 min-w-11 items-center justify-center rounded-[8px] border border-line bg-panel px-3 py-2 text-xs text-fg-2 transition-colors hover:border-line-strong hover:text-fg"
                }
              >
                {t(scale.ko, scale.en)}
              </button>
            ))}
          </div>
        </div>
        <p
          data-testid="market-compare-rea-spec-status"
          className="mt-2.5 rounded-[10px] border border-line bg-panel px-3 py-2 text-xs leading-relaxed text-fg-2 [word-break:keep-all]"
        >
          {specAxis === "lt-6pass-speed"
            ? t(
                "6패스(외곽선·깊이·AO·재질ID·그림자·조명) 추출 시 컷당 병합 속도와 레이어 분리 기준을 대조해요.",
                "Contrasts 6-pass LT (Line, Depth, AO, Material ID, Shadow, Light) merge speed and layer separation.",
              )
            : specAxis === "vram-footprint"
              ? t(
                  "LOD0~LOD2 기준 태블릿 환경에서 소재당 권장 VRAM 상한 이내 여부를 대조해요.",
                  "Verifies each asset stays within the recommended VRAM budget on tablet devices across LOD0–LOD2.",
                )
              : specAxis === "rig-blendshape"
                ? t(
                    "3D 의상·캐릭터 소재 간 관절 본(Bone) 규격과 52개 표정 모프 타깃 호환성을 나란히 검증해요.",
                    "Checks humanoid bone hierarchy and 52 facial morph compatibility across 3D character assets.",
                  )
                : t(
                    "개인 작가 1인 라이선스와 어시스턴트 공동작업(5인/20인) 시 추가 시트 필요 여부 및 2차 저작물 사용 범위를 대조해요.",
                    "Contrasts solo vs 5/20-seat assistant sharing rules and print/animation secondary IP clearance.",
                  )}
        </p>
      </section>
    </SiteDisclosure>
  );
}
