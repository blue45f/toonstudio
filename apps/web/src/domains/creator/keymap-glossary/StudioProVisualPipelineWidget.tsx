import type { ReactElement } from "react";

import type { KeymapSkinId } from "./studio-keymap-presets";

const PIPELINE_VISUAL_NODES = [
  { id: "plan", labelKo: "구상·콘티", hintKo: "컷 호흡" },
  { id: "bg3d", labelKo: "3D 배경", hintKo: "구도·은선" },
  { id: "line", labelKo: "펜·선화", hintKo: "보정·필압" },
  { id: "color", labelKo: "밑색·명암", hintKo: "혼색·음영" },
  { id: "letter", labelKo: "식자 (말풍선·대사)", hintKo: "효과음" },
  { id: "fx", labelKo: "후반 효과", hintKo: "글로우·톤" },
  { id: "export", labelKo: "9:16 출력", hintKo: "분할 저장" },
] as const;

const SKIN_SHORTCUT_SAMPLES: Readonly<
  Record<KeymapSkinId, readonly { readonly key: string; readonly label: string }[]>
> = {
  "studio-default": [
    { key: "B", label: "펜" },
    { key: "E", label: "지우개" },
    { key: "G", label: "채우기" },
    { key: "Space", label: "손 이동" },
  ],
  "comic-paint-compat": [
    { key: "P", label: "G펜" },
    { key: "E", label: "지우개" },
    { key: "G", label: "채우기" },
    { key: "R", label: "캔버스 회전" },
  ],
  "raster-photo-compat": [
    { key: "B", label: "브러시" },
    { key: "E", label: "지우개" },
    { key: "L", label: "올가미" },
    { key: "V", label: "이동" },
  ],
};

export function StudioProVisualPipelineWidget({
  activeSkinId,
  activeRoleTitleKo,
}: {
  readonly activeSkinId: KeymapSkinId;
  readonly activeRoleTitleKo: string;
}): ReactElement {
  const keycaps = SKIN_SHORTCUT_SAMPLES[activeSkinId];
  return (
    <div
      data-testid="pro-onboarding-visual-pipeline"
      className="space-y-2.5 rounded-xl border border-line bg-card p-3 [word-break:keep-all]"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-bold text-fg">7단계 웹툰 실무 공정 · 한눈에 보기</span>
        <span className="rounded-md border border-line bg-panel px-2 py-0.5 text-[11px] font-medium text-accent">
          추천 직군: {activeRoleTitleKo}
        </span>
      </div>
      <div className="overflow-x-auto pb-1">
        <svg
          viewBox="0 0 700 66"
          className="h-auto w-full min-w-[560px]"
          role="img"
          aria-label="구상 콘티, 3D 배경, 펜 선화, 밑색 명암, 식자(말풍선 대사), 후반 효과, 9:16 출력 7단계 흐름"
        >
          {PIPELINE_VISUAL_NODES.map((node, index) => {
            const x = 6 + index * 99;
            const highlight = index === 4 || index === 6;
            return (
              <g key={node.id}>
                {index < PIPELINE_VISUAL_NODES.length - 1 ? (
                  <path
                    d={`M ${x + 92} 32 H ${x + 99}`}
                    stroke="var(--color-line-strong)"
                    strokeWidth="1.6"
                    strokeLinecap="round"
                  />
                ) : null}
                <rect
                  x={x}
                  y="6"
                  width="92"
                  height="52"
                  rx="8"
                  fill={highlight ? "var(--color-accent-soft)" : "var(--color-panel)"}
                  stroke={highlight ? "var(--color-accent)" : "var(--color-line-strong)"}
                  strokeWidth="1.2"
                />
                <text
                  x={x + 46}
                  y="24"
                  textAnchor="middle"
                  fontSize="9.5"
                  fontWeight="700"
                  fill="var(--color-fg)"
                >
                  {node.id === "letter" ? "식자·대사" : node.labelKo}
                </text>
                <text
                  x={x + 46}
                  y="42"
                  textAnchor="middle"
                  fontSize="8.5"
                  fill="var(--color-fg-2)"
                >
                  {node.hintKo}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
      <div className="flex flex-wrap items-center gap-2 border-t border-line/60 pt-2">
        <span className="text-[11px] font-semibold text-fg-2">핵심 단축키:</span>
        {keycaps.map((cap) => (
          <span
            key={`${cap.key}-${cap.label}`}
            className="inline-flex items-center gap-1 rounded-md border border-line bg-panel px-2 py-0.5 text-[11px] text-fg"
          >
            <kbd className="rounded bg-raised px-1 font-mono text-[10px] font-bold text-accent">{cap.key}</kbd>
            <span>{cap.label}</span>
          </span>
        ))}
        <span className="ml-auto text-[11px] text-fg-3">
          현업 팁: &lsquo;식자&rsquo;는 말풍선 대사·효과음을 배치하는 공정을 뜻해요.
        </span>
      </div>
    </div>
  );
}
