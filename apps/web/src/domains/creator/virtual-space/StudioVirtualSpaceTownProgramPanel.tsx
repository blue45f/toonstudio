import { useMemo, useState } from "react";
import { Compass, MapPin, MessageCircle, Smartphone, UsersRound, Wrench } from "lucide-react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import {
  STUDIO_TOWN_BLUEPRINTS,
  STUDIO_TOWN_DESK_PODS,
  applyStudioTownBlueprint,
  studioTownCompanionSnapshot,
  studioTownQuests,
  type StudioSpotlightAudienceMember,
  type StudioTownEvent,
  type StudioTownDeskPod,
} from "./studio-virtual-space-town-program";
import type { StudioVirtualDecorationState } from "./studio-virtual-space-customization";
import type {
  StudioVirtualRewardId,
  StudioVirtualRewardInventory,
} from "./studio-virtual-space-rewards";
import type { StudioVirtualSpaceWorldManifest } from "./studio-virtual-space-world-manifest";
import type { StudioVirtualOperationsSnapshot } from "./use-studio-virtual-space-operations";
import type { StudioVirtualSpacePoint } from "./studio-virtual-space-model";

const TABS = ["desks", "routes", "blueprints", "companion"] as const;
type Tab = typeof TABS[number];

const DESK_POD_ROLE_LABELS: Readonly<Record<string, readonly [string, string]>> = {
  writer: ["스토리 작가", "Writer"],
  editor: ["편집 담당", "Editor"],
  producer: ["프로듀서", "Producer"],
  artist: ["작화 작가", "Artist"],
  background: ["배경·3D", "Background"],
  color: ["채색·보정", "Colorist"],
  reviewer: ["검수 담당", "Reviewer"],
  qc: ["품질 검수", "QC"],
  publisher: ["출고·연재", "Publisher"],
};

export function StudioVirtualSpaceTownProgramPanel({
  personal = false,
  operations,
  manifest,
  selfPoint,
  decorations,
  onDecorations,
  onMoveToRoom,
  onMoveToDesk,
  onOpenPeople,
  onOpenAnnotation,
  onOpenSessions,
}: {
  readonly personal?: boolean;
  readonly operations: StudioVirtualOperationsSnapshot;
  readonly manifest: StudioVirtualSpaceWorldManifest;
  readonly selfPoint?: StudioVirtualSpacePoint;
  readonly decorations: StudioVirtualDecorationState;
  readonly rewards?: StudioVirtualRewardInventory;
  readonly spotlightActive?: boolean;
  readonly onDecorations: (next: StudioVirtualDecorationState) => void;
  readonly onClaimReward?: (id: StudioVirtualRewardId) => void;
  readonly onEquipReward?: (id: StudioVirtualRewardId) => void;
  readonly onMoveToRoom: (roomId: string) => void;
  readonly onMoveToDesk?: (pod: StudioTownDeskPod) => void;
  readonly onOpenPeople: () => void;
  readonly onOpenAnnotation: () => void;
  readonly onOpenSessions: () => void;
  readonly onStartSpotlight?: (event: StudioTownEvent) => void;
  readonly onStopSpotlight?: () => void;
  readonly spotlightRoster?: readonly StudioSpotlightAudienceMember[];
}) {
  const bt = useBilingual("StudioVirtualSpaceTownProgramPanel");
  const tabs: readonly Tab[] = personal ? ["routes", "blueprints"] : TABS;
  const [requestedTab, setTab] = useState<Tab>(personal ? "routes" : "desks");
  const tab = tabs.includes(requestedTab) ? requestedTab : tabs[0]!;
  const [blueprintNotice, setBlueprintNotice] = useState("");
  const routes = useMemo(() => studioTownQuests(operations, manifest, decorations.placements.length)
    .filter((quest) => !personal || quest.kind === "exploration" || quest.kind === "customization"), [decorations.placements.length, manifest, operations, personal]);
  const companion = useMemo(() => studioTownCompanionSnapshot(operations), [operations]);

  return <section className="vs2-panel studio-vspace-town-program [word-break:keep-all]" data-space-interactive="true">
    <header>
      <div><Compass size={17} aria-hidden /><h2>{bt("제작 구역 · 좌석 배치", "Production zones & desk layout")}</h2></div>
      <p>{personal
        ? bt("주요 작업 구역으로 바로 걸어가고 작업실 가구 배치 프리셋을 적용해요.", "Walk directly to key work zones and apply clean studio furniture layouts.")
        : bt("파트별 팀 자리 이동, 제작 동선 안내, 공간 가구 배치와 협업 세션을 한곳에서 관리해요.", "Jump to team desk pods, follow production routes, apply studio layouts, and launch sessions.")}</p>
    </header>
    <div className="studio-vspace-town-tabs" role="tablist" aria-label={bt("제작 구역 기능", "Production zone tabs")}>
      {tabs.map((item) => (
        <button key={item} type="button" role="tab" className="min-h-11" aria-selected={tab === item} onClick={() => setTab(item)}>
          {bt(
            { desks: "팀 자리", routes: "작업 동선", blueprints: "공간 배치", companion: "모바일" }[item],
            { desks: "Desk pods", routes: "Work routes", blueprints: "Layouts", companion: "Mobile" }[item],
          )}
        </button>
      ))}
    </div>

    {tab === "desks" ? <div className="studio-vspace-town-cards">
      {STUDIO_TOWN_DESK_PODS.map((pod) => <article key={pod.id}>
        <div><UsersRound size={15} aria-hidden /><strong>{bt(pod.labelKo, pod.labelEn)}</strong></div>
        <p>{pod.roles.map((role) => {
          const label = DESK_POD_ROLE_LABELS[role];
          return label ? bt(label[0], label[1]) : role;
        }).join(" · ")}</p>
        <p>{bt("이 파트의 작업 위치로 이동해요. 도착 후 빈 책상에 바로 착석할 수 있어요.", "Walk to this team's workspace and take any open desk on arrival.")}</p>
        <button type="button" className="min-h-11" aria-label={bt(`${pod.labelKo} 팀 자리로 이동`, `Walk to ${pod.labelEn} desk pod`)} onClick={() => onMoveToDesk ? onMoveToDesk(pod) : onMoveToRoom(pod.roomId)}>{bt("팀 자리로 이동", "Walk to desk pod")}</button>
      </article>)}
      <article className="studio-vspace-town-feature-card">
        <strong>{bt("작업 세션 · 화면 주석", "Work sessions & annotation")}</strong>
        <p>{bt("자리에서 대본 리딩, 콘티 합평, 공유 화면 주석을 바로 시작해요.", "Start reading, storyboard review, or live screen annotation directly from your desk.")}</p>
        <div className="studio-vspace-town-actions">
          <button type="button" className="min-h-11" onClick={onOpenSessions}>{bt("세션 열기", "Open sessions")}</button>
          <button type="button" className="min-h-11" onClick={onOpenAnnotation}><MessageCircle size={14} aria-hidden />{bt("주석 보드 열기", "Open annotation board")}</button>
          <button type="button" className="min-h-11" onClick={onOpenPeople}><UsersRound size={14} aria-hidden />{bt("팀원 목록", "Teammates")}</button>
        </div>
      </article>
    </div> : null}

    {tab === "routes" ? <div className="studio-vspace-town-cards">
      {routes.map((route) => <article key={route.id}>
        <div><MapPin size={15} aria-hidden /><strong>{bt(route.labelKo, route.labelEn)}</strong><span>{route.progress}/{route.target}</span></div>
        <p>{bt(route.descriptionKo, route.descriptionEn)}</p>
        <div className="studio-vspace-town-actions">
          <button type="button" className="min-h-11" onClick={() => onMoveToRoom(route.roomId)}>{bt("목적지까지 안내", "Guide me there")}</button>
        </div>
      </article>)}
    </div> : null}

    {tab === "blueprints" ? <div className="studio-vspace-town-cards">
      {blueprintNotice ? <p role="status">{blueprintNotice}</p> : null}
      {STUDIO_TOWN_BLUEPRINTS.map((blueprint) => <article key={blueprint.id}>
        <div><Wrench size={15} aria-hidden /><strong>{bt(blueprint.labelKo, blueprint.labelEn)}</strong><span>{blueprint.decor.length}</span></div>
        <p>{bt("현재 장소에 업무 테마 가구와 조명을 배치해요. 출입구와 이동 동선을 보호하며 꾸미기에서 개별 편집할 수 있어요.", "Arrange work-themed furniture and lighting in this place while keeping walkways clear.")}</p>
        <button type="button" className="min-h-11" disabled={decorations.placements.length >= 36} onClick={() => {
          const placement = applyStudioTownBlueprint(decorations, manifest, blueprint, selfPoint);
          if (placement.ok) {
            onDecorations(placement.state);
            setBlueprintNotice(bt(`${blueprint.labelKo} 가구 ${blueprint.decor.length}개를 배치했어요. 꾸미기에서 이동, 회전, 삭제할 수 있어요.`, `Placed ${blueprint.decor.length} objects for ${blueprint.labelEn}. Move, rotate or remove them in customization.`));
          } else setBlueprintNotice(placement.reason === "limit"
            ? bt(`이 배치에는 빈 자리 ${blueprint.decor.length}개가 필요해요. 최대 36개까지 배치할 수 있어요.`, `This layout needs ${blueprint.decor.length} free object slots. The limit is 36.`)
            : bt("이 장소에서는 안전한 배치 공간을 찾지 못했어요. 다른 장소로 이동하거나 기존 가구를 옮겨 주세요. 기존 배치는 유지했어요.", "No safe layout space was found here. Try another place or move existing furniture. Your layout was preserved."));
        }}>{bt("공간 배치 적용", "Apply layout")}</button>
      </article>)}
    </div> : null}

    {tab === "companion" ? <div className="studio-vspace-town-companion">
      <Smartphone size={28} aria-hidden />
      <h3>{bt("모바일 연계 안내", "Mobile companion")}</h3>
      <p>{bt(companion.summaryKo, companion.summaryEn)}</p>
      <p>{bt("모바일에서는 회의 참가, 채팅, 오늘 작업과 검수 승인을 우선하고 전체 공간 편집은 데스크톱에서 이어가요.", "Mobile prioritizes meetings, chat, Today Board and review approvals; continue full layout editing on desktop.")}</p>
      <button type="button" className="min-h-11" onClick={() => onMoveToRoom(companion.suggestedRoomId)}>{bt("추천 장소로 안내", "Guide to suggested room")}</button>
      <button type="button" className="min-h-11" onClick={onOpenPeople}>{bt("팀 상태·채팅", "Team status & chat")}</button>
    </div> : null}
  </section>;
}
