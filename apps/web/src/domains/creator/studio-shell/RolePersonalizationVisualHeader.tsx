import { Layers, UsersRound } from "lucide-react";
import type { CreatorRoleId, CreatorRoleLocale } from "@/shared/lib/creator-role-contract";
import type { CreatorRoleWorkspacePreference } from "@/shared/lib/creator-role-workspace-contract";
import { cn } from "@/shared/lib/utils";

interface RolePersonaCardSpec {
  readonly id: string;
  readonly avatar: string;
  readonly nameKo: string;
  readonly nameEn: string;
  readonly focusKo: string;
  readonly focusEn: string;
  readonly roles: readonly CreatorRoleId[];
}

const ROLE_PERSONAS: readonly RolePersonaCardSpec[] = [
  {
    id: "ara",
    avatar: "/images/characters/ara.jpg",
    nameKo: "아라 · 스토리·콘티",
    nameEn: "Ara · Story & Board",
    focusKo: "대본, 컷 분할, 연출 흐름",
    focusEn: "Scripts, panel flow, pacing",
    roles: ["story", "adaptation", "associate-writer", "planner"],
  },
  {
    id: "danwoo",
    avatar: "/images/characters/danwoo.jpg",
    nameKo: "단우 · 선화·작화",
    nameEn: "Danwoo · Line Art",
    focusKo: "펜선, 캐릭터 조형, 컷 완성",
    focusEn: "Inking, character framing",
    roles: ["line-art", "associate-artist", "line-assistant"],
  },
  {
    id: "gaon",
    avatar: "/images/characters/gaon.jpg",
    nameKo: "가온 · 채색·배경",
    nameEn: "Gaon · Color & 3D",
    focusKo: "밑색, 명암, 3D 배경 배치",
    focusEn: "Flats, shading, 3D sets",
    roles: ["flat-color-assistant", "assistant", "three-d"],
  },
  {
    id: "leona",
    avatar: "/images/characters/leona.jpg",
    nameKo: "레오나 · 연출·프로듀서",
    nameEn: "Leona · Lead & PD",
    focusKo: "일정, 검수, 팀 인계 조율",
    focusEn: "Schedule, review, handoff",
    roles: ["producer", "educator", "creator"],
  },
];

function zoneRatios(mode: CreatorRoleWorkspacePreference["workspaceMode"]) {
  if (mode === "guided") return { rail: 68, canvas: 184, inspector: 80, bottom: 24, label: "Guided" };
  if (mode === "production") return { rail: 50, canvas: 168, inspector: 114, bottom: 26, label: "Production" };
  return { rail: 52, canvas: 196, inspector: 84, bottom: 20, label: "Creator" };
}

export function RolePersonalizationVisualHeader({
  locale,
  activeRole,
  activeRoleLabel,
  workspaceMode,
  collaborationMode,
}: {
  readonly locale: CreatorRoleLocale;
  readonly activeRole: CreatorRoleId | null;
  readonly activeRoleLabel: string | null;
  readonly workspaceMode: CreatorRoleWorkspacePreference["workspaceMode"];
  readonly collaborationMode: CreatorRoleWorkspacePreference["collaborationMode"];
}) {
  const ko = locale === "ko";
  const zones = zoneRatios(workspaceMode);
  const railX = 12;
  const canvasX = railX + zones.rail + 6;
  const inspectorX = canvasX + zones.canvas + 6;
  const topHeight = 76 - zones.bottom;

  return (
    <div className="grid gap-3 lg:grid-cols-[minmax(0,1.35fr)_minmax(18rem,1fr)]" data-role-visual-header="true">
      <div className="rounded-2xl border border-line bg-card/80 p-3">
        <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
          <p className="inline-flex items-center gap-1.5 text-xs font-bold text-fg">
            <UsersRound size={14} className="text-accent" aria-hidden="true" />
            {ko ? "역할별 스튜디오 페르소나 카드" : "Studio role persona cards"}
          </p>
          {activeRoleLabel ? (
            <span className="rounded-full border border-accent/35 bg-accent-soft px-2.5 py-0.5 text-xs font-bold text-accent">
              {activeRoleLabel}
            </span>
          ) : null}
        </div>
        <div className="grid gap-2 sm:grid-cols-2">
          {ROLE_PERSONAS.map((persona) => {
            const active = activeRole !== null && persona.roles.includes(activeRole);
            return (
              <div
                key={persona.id}
                className={cn(
                  "flex items-center gap-2.5 rounded-xl border px-2.5 py-2 transition-colors",
                  active ? "border-accent/55 bg-accent-soft/55" : "border-line bg-panel/70",
                )}
              >
                <img
                  src={persona.avatar}
                  alt={ko ? persona.nameKo : persona.nameEn}
                  loading="lazy"
                  decoding="async"
                  className="size-10 shrink-0 rounded-full border border-line object-cover"
                />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-bold text-fg">{ko ? persona.nameKo : persona.nameEn}</p>
                  <p className="mt-0.5 truncate text-xs text-fg-3">{ko ? persona.focusKo : persona.focusEn}</p>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <div className="flex flex-col justify-between gap-2.5 rounded-2xl border border-line bg-card/80 p-3">
        <div className="flex items-center gap-3">
          <img
            src="/brand/workflow-20260928/collaborate-640.webp"
            alt={ko ? "팀 협업 작업공간 구성" : "Team collaboration workspace"}
            loading="lazy"
            decoding="async"
            className="h-12 w-20 shrink-0 rounded-xl border border-line object-cover"
          />
          <div className="min-w-0 flex-1">
            <p className="inline-flex items-center gap-1.5 text-xs font-bold text-fg">
              <Layers size={13} className="text-accent" aria-hidden="true" />
              {ko ? "작업공간 영역 배분" : "Workspace zone allocation"}
            </p>
            <p className="mt-0.5 text-xs text-fg-3">
              {zones.label} · {collaborationMode === "team" ? (ko ? "팀 협업 우선" : "Team-first") : (ko ? "혼자 작업 우선" : "Solo-first")}
            </p>
          </div>
        </div>
        <svg
          role="img"
          aria-label={ko ? `${zones.label} 작업공간 영역 배분 도식` : `${zones.label} workspace zone allocation`}
          viewBox="0 0 368 92"
          className="h-24 w-full rounded-xl border border-line bg-panel/60 p-1"
        >
          <rect x={railX} y={8} width={zones.rail} height={topHeight} rx={5} fill="var(--color-cool)" fillOpacity={0.22} stroke="var(--color-cool)" strokeWidth={1.1} />
          <text x={railX + zones.rail / 2} y={8 + topHeight / 2 + 3} textAnchor="middle" fontSize={9.5} fontWeight={700} fill="var(--color-fg)">{ko ? "툴레일" : "Rail"}</text>
          <rect x={canvasX} y={8} width={zones.canvas} height={topHeight} rx={6} fill="var(--color-accent)" fillOpacity={0.18} stroke="var(--color-accent)" strokeWidth={1.3} />
          <text x={canvasX + zones.canvas / 2} y={8 + topHeight / 2 + 3} textAnchor="middle" fontSize={10.5} fontWeight={700} fill="var(--color-fg)">{ko ? "캔버스" : "Canvas"}</text>
          <rect x={inspectorX} y={8} width={zones.inspector} height={topHeight} rx={5} fill="var(--color-good)" fillOpacity={0.2} stroke="var(--color-good)" strokeWidth={1.1} />
          <text x={inspectorX + zones.inspector / 2} y={8 + topHeight / 2 + 3} textAnchor="middle" fontSize={9.5} fontWeight={700} fill="var(--color-fg)">{ko ? "인스펙터" : "Inspector"}</text>
          <rect x={railX} y={86 - zones.bottom} width={344} height={zones.bottom - 4} rx={5} fill="var(--color-warn)" fillOpacity={0.2} stroke="var(--color-warn)" strokeWidth={1.1} />
          <text x={184} y={86 - zones.bottom / 2 + 1} textAnchor="middle" fontSize={9} fontWeight={600} fill="var(--color-fg-2)">
            {ko ? "하단 컨트롤 · 타임라인 / 내보내기" : "Bottom controls · Timeline / Export"}
          </text>
        </svg>
      </div>
    </div>
  );
}
