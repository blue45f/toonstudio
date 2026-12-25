import type { ReactElement } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

const WRITER_STAIR_STEPS = [
  { key: "premise", label: "1 한 줄 기획" },
  { key: "synopsis", label: "2 전체 줄거리" },
  { key: "episode-outline", label: "3 이번 화 뼈대" },
  { key: "beats", label: "4 사건 흐름" },
  { key: "scenes-cuts", label: "5 장면·컷" },
  { key: "dialogue-sfx", label: "6 대사·효과음" },
] as const;

function resolveWriterStepIndex(stage: string): number {
  switch (stage) {
    case "premise":
      return 0;
    case "synopsis":
      return 1;
    case "episode-outline":
      return 2;
    case "beats":
      return 3;
    case "scenes":
    case "panel-plan":
      return 4;
    case "dialogue-sfx":
      return 5;
    default:
      return 0;
  }
}

/** 작가실 6단계 계단식 창작 흐름 SVG. */
export function WriterRoomWorkflowStaircaseSvg({
  activeStage,
  completedStages,
}: {
  readonly activeStage: string;
  readonly completedStages?: Readonly<Record<string, boolean>>;
}): ReactElement {
  const activeIdx = resolveWriterStepIndex(activeStage);
  const doneMap: readonly boolean[] = [
    Boolean(completedStages?.premise),
    Boolean(completedStages?.synopsis),
    Boolean(completedStages?.["episode-outline"]),
    Boolean(completedStages?.beats),
    Boolean(completedStages?.scenes && completedStages?.["panel-plan"]),
    Boolean(completedStages?.["dialogue-sfx"]),
  ];

  return (
    <div className="mt-2.5 rounded-lg border border-line bg-card/60 px-2.5 py-2">
      <div className="mb-1 flex items-center justify-between gap-2 text-[11px] text-fg-3 [word-break:keep-all]">
        <span className="font-semibold text-fg-2">이야기 완성 6단계 흐름</span>
        <span>왼쪽에서 오른쪽 계단 순서대로 채워 나가면 한 회차가 완성돼요</span>
      </div>
      <svg viewBox="0 0 600 66" className="h-14 w-full" fill="none" aria-hidden="true">
        {WRITER_STAIR_STEPS.map((step, idx) => {
          const x = 4 + idx * 99;
          const y = 34 - idx * 5;
          const isCurrent = idx === activeIdx;
          const isDone = doneMap[idx];
          const strokeColor = isCurrent
            ? "var(--color-accent)"
            : isDone
              ? "var(--color-good)"
              : "var(--color-line)";
          const fillColor = isCurrent
            ? "var(--color-accent)"
            : isDone
              ? "var(--color-good)"
              : "var(--color-panel)";
          return (
            <g key={step.key}>
              {idx < WRITER_STAIR_STEPS.length - 1 ? (
                <path
                  d={`M${x + 93} ${y + 13} L${x + 99} ${y + 8}`}
                  stroke="currentColor"
                  strokeOpacity="0.32"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                />
              ) : null}
              <rect
                x={x}
                y={y}
                width="93"
                height="26"
                rx="6"
                fill={fillColor}
                fillOpacity={isCurrent ? 0.16 : isDone ? 0.12 : 0.7}
                stroke={strokeColor}
                strokeWidth={isCurrent ? 1.8 : 1.2}
              />
              <text
                x={x + 46.5}
                y={y + 16.5}
                textAnchor="middle"
                fontSize="10.5"
                fontWeight={isCurrent ? "700" : "600"}
                fill={isCurrent ? "var(--color-accent)" : isDone ? "var(--color-good)" : "var(--color-fg-2)"}
              >
                {step.label}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

/** 인쇄 출고용 재단 여백 · 재단선 · 안전 영역 3중 안내 SVG. */
export function PrintBleedTrimSafeAreaSvg(): ReactElement {
  return (
    <div className="rounded-xl border border-line bg-panel p-2.5">
      <div className="mb-1.5 flex items-center justify-between text-xs font-semibold text-fg [word-break:keep-all]">
        <span>인쇄용 여백 안내 (잘리지 않는 그림 범위)</span>
        <span className="text-[11px] font-normal text-fg-3">여백 · 재단선 · 안전 영역</span>
      </div>
      <svg viewBox="0 0 320 120" className="h-28 w-full" fill="none" aria-hidden="true">
        <rect
          x="12"
          y="8"
          width="296"
          height="104"
          rx="6"
          fill="var(--color-warn)"
          fillOpacity="0.08"
          stroke="var(--color-warn)"
          strokeWidth="1.5"
          strokeDasharray="5 3"
        />
        <rect
          x="28"
          y="20"
          width="264"
          height="80"
          rx="4"
          fill="var(--color-panel)"
          stroke="var(--color-fg)"
          strokeWidth="1.6"
        />
        <rect
          x="44"
          y="32"
          width="232"
          height="56"
          rx="3"
          fill="var(--color-good)"
          fillOpacity="0.1"
          stroke="var(--color-good)"
          strokeWidth="1.4"
          strokeDasharray="3 2"
        />
        <text x="160" y="17" textAnchor="middle" fontSize="9.5" fontWeight="600" fill="var(--color-warn)">
          바깥 점선: 재단 여백 (+3mm · 배경만 꽉 채우기)
        </text>
        <text x="160" y="54" textAnchor="middle" fontSize="10.5" fontWeight="700" fill="var(--color-fg)">
          안쪽 초록 영역: 안전 영역
        </text>
        <text x="160" y="70" textAnchor="middle" fontSize="9.5" fill="var(--color-good)">
          중요한 얼굴·말풍선·대사는 꼭 이 안에 두세요
        </text>
        <text x="160" y="109" textAnchor="middle" fontSize="9.5" fontWeight="600" fill="var(--color-fg-2)">
          검은 실선: 실제 종이 재단선
        </text>
      </svg>
    </div>
  );
}

/** 게시 전 3대 점검(작은 화면 가독성 · 소재 저작권 · 독자 해설) 배지 SVG. */
export function PublishReadinessThreePillarSvg({
  layoutOk,
  rightsOk,
  altTextOk,
}: {
  readonly layoutOk: boolean;
  readonly rightsOk: boolean;
  readonly altTextOk: boolean;
}): ReactElement {
  const pillars = [
    { label: "모바일 가독성", ok: layoutOk, x: 6 },
    { label: "소재 상업 권리", ok: rightsOk, x: 112 },
    { label: "독자용 컷 해설", ok: altTextOk, x: 218 },
  ] as const;

  return (
    <svg viewBox="0 0 326 42" className="h-10 w-full max-w-md" fill="none" aria-hidden="true">
      {pillars.map((pillar) => {
        const tone = pillar.ok ? "var(--color-good)" : "var(--color-warn)";
        return (
          <g key={pillar.label}>
            <rect
              x={pillar.x}
              y="4"
              width="100"
              height="34"
              rx="8"
              fill={tone}
              fillOpacity="0.1"
              stroke={tone}
              strokeWidth="1.4"
            />
            <circle cx={pillar.x + 15} cy="21" r="5" fill={tone} fillOpacity="0.22" stroke={tone} strokeWidth="1.4" />
            {pillar.ok ? (
              <path
                d={`M${pillar.x + 12.5} 21 L${pillar.x + 14.5} 23 L${pillar.x + 18} 19`}
                stroke={tone}
                strokeWidth="1.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            ) : (
              <line x1={pillar.x + 15} y1="18" x2={pillar.x + 15} y2="23" stroke={tone} strokeWidth="1.5" strokeLinecap="round" />
            )}
            <text x={pillar.x + 26} y="24.5" fontSize="10.5" fontWeight="700" fill={tone}>
              {pillar.label}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

/** 스타일러스 필압 3구간(약한 터치 무시 · 부드러운 필압 · 최대 굵기) 안내 SVG. */
export function StylusPressureZonesSvg(): ReactElement {
  const bt = useBilingual("studio.pressureSettings");
  return (
    <div className="rounded-xl border border-line bg-panel p-2.5">
      <p className="mb-1.5 text-[11px] font-semibold text-fg-2 [word-break:keep-all]">
        {bt("펜 압력 3단계 구간 안내", "Three pressure zones")}
      </p>
      <svg viewBox="0 0 300 72" className="h-16 w-full" fill="none" aria-hidden="true">
        <rect x="8" y="8" width="76" height="44" rx="4" fill="currentColor" fillOpacity="0.05" />
        <rect x="88" y="8" width="136" height="44" rx="4" fill="var(--color-accent)" fillOpacity="0.08" />
        <rect x="228" y="8" width="64" height="44" rx="4" fill="var(--color-good)" fillOpacity="0.1" />
        <path
          d="M12 50 L62 50 C105 50 138 28 228 14 L288 14"
          stroke="var(--color-accent)"
          strokeWidth="2.4"
          strokeLinecap="round"
        />
        <text x="46" y="65" textAnchor="middle" fontSize="9.5" fill="currentColor" fillOpacity="0.72">
          {bt("약한 터치 무시", "Ignored")}
        </text>
        <text x="156" y="65" textAnchor="middle" fontSize="9.5" fontWeight="700" fill="var(--color-accent)">
          {bt("부드러운 필압 변화", "Changes smoothly")}
        </text>
        <text x="260" y="65" textAnchor="middle" fontSize="9.5" fontWeight="600" fill="var(--color-good)">
          {bt("최대 굵기", "Full width")}
        </text>
      </svg>
    </div>
  );
}

/** 파트별 필수 승인 · 최종 합본 잠금 3단계 흐름 SVG. */
export function LockGatePipelineSvg({ allCleared }: { readonly allCleared: boolean }): ReactElement {
  const gateTone = allCleared ? "var(--color-good)" : "var(--color-warn)";
  return (
    <svg viewBox="0 0 360 44" className="h-11 w-full max-w-md" fill="none" aria-hidden="true">
      <rect x="4" y="6" width="102" height="32" rx="7" fill="var(--color-panel)" stroke="var(--color-line)" strokeWidth="1.3" />
      <text x="55" y="25.5" textAnchor="middle" fontSize="10.5" fontWeight="600" fill="var(--color-fg)">1 파트 작업 제출</text>
      <path d="M108 22 H125 M121 18 L125 22 L121 26" stroke="currentColor" strokeOpacity="0.45" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      <rect x="128" y="6" width="104" height="32" rx="7" fill={gateTone} fillOpacity="0.12" stroke={gateTone} strokeWidth="1.5" />
      <text x="180" y="25.5" textAnchor="middle" fontSize="10.5" fontWeight="700" fill={gateTone}>2 담당자 승인 확인</text>
      <path d="M234 22 H251 M247 18 L251 22 L247 26" stroke="currentColor" strokeOpacity="0.45" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      <rect x="254" y="6" width="102" height="32" rx="7" fill={allCleared ? "var(--color-good)" : "var(--color-panel)"} fillOpacity={allCleared ? 0.16 : 0.7} stroke={allCleared ? "var(--color-good)" : "var(--color-line)"} strokeWidth="1.4" />
      <text x="305" y="25.5" textAnchor="middle" fontSize="10.5" fontWeight="700" fill={allCleared ? "var(--color-good)" : "var(--color-fg-2)"}>3 합본 잠금 확정</text>
    </svg>
  );
}

/** 4단계 원고 작업 → 검수 제출 고정 → 검수·승인 → 최종 납품 흐름 SVG. */
export function ManuscriptFlowPipelineSvg({ activeStepIndex }: { readonly activeStepIndex: number }): ReactElement {
  const steps = ["1 작업 중", "2 검수 제출 고정", "3 검수·승인", "4 최종 납품"] as const;
  return (
    <svg viewBox="0 0 440 42" className="h-10 w-full" fill="none" aria-hidden="true">
      {steps.map((label, idx) => {
        const x = 4 + idx * 110;
        const active = idx === activeStepIndex;
        const passed = idx < activeStepIndex;
        const tone = active ? "var(--color-accent)" : passed ? "var(--color-good)" : "var(--color-line)";
        return (
          <g key={label}>
            {idx < steps.length - 1 ? (
              <path d={`M${x + 98} 21 H${x + 108} M${x + 104} 17 L${x + 108} 21 L${x + 104} 25`} stroke="currentColor" strokeOpacity="0.4" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
            ) : null}
            <rect
              x={x}
              y="6"
              width="96"
              height="30"
              rx="7"
              fill={tone}
              fillOpacity={active ? 0.16 : passed ? 0.1 : 0.04}
              stroke={tone}
              strokeWidth={active ? 1.8 : 1.2}
            />
            <text
              x={x + 48}
              y="24.5"
              textAnchor="middle"
              fontSize="10.5"
              fontWeight={active ? "700" : "600"}
              fill={active ? "var(--color-accent)" : passed ? "var(--color-good)" : "var(--color-fg-2)"}
            >
              {label}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

/** 대사 등장 시 배경음 음량을 부드럽게 낮추는 자동 볼륨 조절(덕킹) 곡선 SVG. */
export function AudioDuckingWaveformSvg(): ReactElement {
  return (
    <div className="rounded-xl border border-line bg-panel p-2.5">
      <div className="mb-1 flex items-center justify-between text-[11px] font-semibold text-fg-2 [word-break:keep-all]">
        <span>대사 나올 때 배경음 자동 낮춤 (볼륨 곡선)</span>
        <span className="text-accent">말풍선 구간 자동 배려</span>
      </div>
      <svg viewBox="0 0 320 68" className="h-16 w-full" fill="none" aria-hidden="true">
        <rect x="108" y="6" width="98" height="20" rx="10" fill="var(--color-accent)" fillOpacity="0.16" stroke="var(--color-accent)" strokeWidth="1.2" />
        <text x="157" y="19" textAnchor="middle" fontSize="9.5" fontWeight="700" fill="var(--color-accent)">말풍선 대사 구간</text>
        <path
          d="M8 34 H92 C104 34 108 52 122 52 H192 C206 52 210 34 222 34 H312"
          stroke="var(--color-cool)"
          strokeWidth="2.4"
          strokeLinecap="round"
        />
        <text x="50" y="54" textAnchor="middle" fontSize="9" fill="currentColor" fillOpacity="0.65">기본 배경음</text>
        <text x="157" y="64" textAnchor="middle" fontSize="9" fontWeight="600" fill="var(--color-cool)">배경음 자동 낮춤</text>
        <text x="266" y="54" textAnchor="middle" fontSize="9" fill="currentColor" fillOpacity="0.65">원래 음량 복귀</text>
      </svg>
    </div>
  );
}

/** 개별 붓질·작업 기록이 회차 도장으로 묶이는 변조 방지 검증 트리 SVG. */
export function ProvenanceHashTreeSvg(): ReactElement {
  return (
    <div className="rounded-xl border border-line bg-panel p-2.5">
      <p className="mb-1 text-[11px] font-semibold text-fg-2 [word-break:keep-all]">
        작품 진본 확인 구조 (개별 기록 → 회차 도장)
      </p>
      <svg viewBox="0 0 320 74" className="h-18 w-full" fill="none" aria-hidden="true">
        <rect x="96" y="4" width="128" height="22" rx="6" fill="var(--color-good)" fillOpacity="0.14" stroke="var(--color-good)" strokeWidth="1.4" />
        <text x="160" y="18.5" textAnchor="middle" fontSize="10" fontWeight="700" fill="var(--color-good)">최종 회차 진본 확인 도장</text>
        <line x1="160" y1="26" x2="64" y2="44" stroke="currentColor" strokeOpacity="0.35" strokeWidth="1.3" />
        <line x1="160" y1="26" x2="160" y2="44" stroke="currentColor" strokeOpacity="0.35" strokeWidth="1.3" />
        <line x1="160" y1="26" x2="256" y2="44" stroke="currentColor" strokeOpacity="0.35" strokeWidth="1.3" />
        {[
          { x: 14, label: "1컷 선화 기록" },
          { x: 112, label: "채색·레이어 기록" },
          { x: 210, label: "최종 내보내기 기록" },
        ].map((leaf) => (
          <g key={leaf.label}>
            <rect x={leaf.x} y="44" width="96" height="24" rx="5" fill="var(--color-card)" stroke="var(--color-line)" strokeWidth="1.2" />
            <text x={leaf.x + 48} y="59.5" textAnchor="middle" fontSize="9.5" fontWeight="600" fill="var(--color-fg-2)">{leaf.label}</text>
          </g>
        ))}
      </svg>
    </div>
  );
}
