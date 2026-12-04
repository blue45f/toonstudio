import { ChevronDown, ChevronUp, Layers, LayoutGrid, Map as MapIcon, Pin, Volume2, VolumeX } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import { spaceKoParticle } from "../hud/space-korean";
import type { StudioVirtualSpaceEngineBridge } from "../studio-virtual-space-engine-bridge";
import { toonHqPipelineRooms, type ToonHqRoom } from "./hq/toon-hq-blueprint";

export function StudioOffice2dPipelineRail({
  currentRoomId,
  bridge,
  roomPeerCounts,
  schematicMode = false,
  soundMuted = false,
  proHudOpen = false,
  onToggleSchematic,
  onOpenWorkstation,
  onMyDeskAction,
  onToggleSound,
  onToggleProHud,
}: {
  readonly currentRoomId: string | null;
  readonly bridge: StudioVirtualSpaceEngineBridge;
  readonly roomPeerCounts?: Readonly<Record<string, number>> | undefined;
  readonly schematicMode?: boolean;
  readonly soundMuted?: boolean;
  readonly proHudOpen?: boolean;
  readonly onToggleSchematic?: () => void;
  readonly onOpenWorkstation?: () => void;
  readonly onMyDeskAction?: () => void;
  readonly onToggleSound?: () => void;
  readonly onToggleProHud?: () => void;
}) {
  const bt = useBilingual("StudioOffice2dPipelineRail");
  const listRef = useRef<HTMLOListElement | null>(null);
  const [expanded, setExpanded] = useState(false);
  const railId = useId();
  const pipeline = toonHqPipelineRooms();
  const currentStep = pipeline.find((room) => room.id === currentRoomId)?.pipelineStep ?? null;
  const currentRoom = pipeline.find((room) => room.id === currentRoomId) ?? null;
  const isEnglish =
    typeof document !== "undefined" &&
    document.documentElement.lang?.toLowerCase().startsWith("en") === true;
  const totalPipelinePeers = pipeline.reduce((sum, room) => {
    const rawCount = roomPeerCounts?.[room.id] ?? 0;
    const count = Number.isFinite(rawCount) && rawCount > 0 ? Math.floor(rawCount) : 0;
    return sum + count;
  }, 0);
  const go = (room: ToonHqRoom) => {
    bridge.requestMove(room.spawn);
    bridge.focusWorld();
  };

  useEffect(() => {
    if (!expanded) return;
    const list = listRef.current;
    if (!list || list.scrollWidth <= list.clientWidth + 1) return;
    const current = list.querySelector<HTMLElement>("[aria-current='location']");
    if (!current) return;
    const target = current.offsetLeft - (list.clientWidth - current.offsetWidth) / 2;
    const reduced = typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (typeof list.scrollTo === "function") list.scrollTo({ left: Math.max(0, target), behavior: reduced ? "auto" : "smooth" });
  }, [currentStep, expanded]);

  const myDeskButton = onMyDeskAction ? (
    <button
      type="button"
      data-testid="office2d-my-desk-btn"
      className="studio-office2d-pipeline__step studio-office2d-pipeline__step--desk"
      aria-keyshortcuts="H"
      aria-label={bt("내 자리 · 내 지정석으로 이동, 다른 좌석에 앉아 있으면 그 좌석을 지정석으로 저장 (H)", "My Desk · Go to my desk, or save the current seat as my desk while seated (H)")}
      title={bt("내 자리로 이동 · 앉은 좌석을 내 자리로 저장 (단축키 H)", "Go to my desk · save current seat as my desk (H)")}
      onClick={onMyDeskAction}
    >
      <Pin size={14} aria-hidden="true" />
      <span className="studio-office2d-pipeline__label">{bt("내 자리", "My Desk")}</span>
    </button>
  ) : null;

  const renderWorkstationButton = (extraClassName?: string) =>
    onOpenWorkstation ? (
      <button
        type="button"
        data-testid="office2d-open-workstation-modal-btn"
        className={
          extraClassName
            ? `studio-office2d-pipeline__step studio-office2d-pipeline__step--action ${extraClassName}`
            : "studio-office2d-pipeline__step studio-office2d-pipeline__step--action"
        }
        aria-label={bt("협업창 · 현재 구역 워크스테이션 라이브 열기", "Studio · Open live workstation collaboration")}
        title={bt("워크스테이션 라이브 협업창 (레드라인 · 컷 칸반 · 3D 턴테이블/SFX)", "Workstation Live Studio (Redline · Cut Kanban · 3D Turntable/SFX)")}
        onClick={onOpenWorkstation}
      >
        <Layers size={14} aria-hidden="true" />
        <span className="studio-office2d-pipeline__label">{bt("협업창", "Studio")}</span>
      </button>
    ) : null;

  if (!expanded) {
    return (
      <nav className="studio-office2d-pipeline" aria-label={bt("웹툰 제작 공정 바로 가기", "Webtoon production pipeline shortcuts")} data-space-interactive="true" data-app-tooltip-exclude="true">
        <div className="studio-office2d-pipeline__collapsed">
          <span className="studio-office2d-pipeline__current" aria-current={currentRoom ? "location" : undefined}>
            {currentRoom && currentStep !== null
              ? bt(`지금 ${currentStep + 1} ${currentRoom.pipelineShortKo ?? currentRoom.labelKo}`, `Now step ${currentStep + 1} · ${currentRoom.pipelineShortEn ?? currentRoom.labelEn}`)
              : bt("제작 공정", "Production pipeline")}
          </span>
          {totalPipelinePeers > 0 ? (
            <span
              className="studio-office2d-pipeline__peer-badge"
              data-testid="pipeline-collapsed-peer-total"
            >
              {isEnglish ? `${totalPipelinePeers} active` : `${totalPipelinePeers}명 작업 중`}
            </span>
          ) : null}
          {myDeskButton}
          {renderWorkstationButton("studio-office2d-pipeline__quick-studio")}
          <button
            type="button"
            className="studio-office2d-pipeline__step"
            aria-expanded={false}
            aria-controls={railId}
            onClick={() => setExpanded(true)}
          >
            <ChevronDown size={14} aria-hidden="true" />
            <span className="studio-office2d-pipeline__label">{bt("공정 보기", "Show pipeline")}</span>
          </button>
        </div>
      </nav>
    );
  }

  return (
    <nav className="studio-office2d-pipeline" aria-label={bt("웹툰 제작 공정 바로 가기", "Webtoon production pipeline shortcuts")} data-space-interactive="true" data-app-tooltip-exclude="true">
      <ol ref={listRef} id={railId} className="studio-office2d-pipeline__steps">
        {pipeline.map((room) => {
          const step = room.pipelineStep ?? 0;
          const state = currentStep === null ? "idle" : step < currentStep ? "done" : step === currentStep ? "current" : "next";
          const shortKo = room.pipelineShortKo ?? room.labelKo;
          const shortEn = room.pipelineShortEn ?? room.labelEn;
          const rawPeerCount = roomPeerCounts?.[room.id] ?? 0;
          const peerCount = Number.isFinite(rawPeerCount) && rawPeerCount > 0 ? Math.floor(rawPeerCount) : 0;
          return (
            <li key={room.id} className="studio-office2d-pipeline__item" data-state={state}>
              <button
                type="button"
                className="studio-office2d-pipeline__step"
                aria-current={state === "current" ? "location" : undefined}
                aria-label={bt(
                  `${step + 1} ${shortKo} · ${step + 1}단계 ${room.pipelineKo ?? room.labelKo} · ${spaceKoParticle(room.labelKo, "으로")} 이동`,
                  `${step + 1} ${shortEn} · Step ${step + 1} ${room.pipelineEn ?? room.labelEn} · go to ${room.labelEn}`,
                )}
                title={bt(room.labelKo, room.labelEn)}
                onClick={() => go(room)}
              >
                <span className="studio-office2d-pipeline__index" aria-hidden="true">{step + 1}</span>{" "}
                <span className="studio-office2d-pipeline__label" aria-hidden="true">{bt(shortKo, shortEn)}</span>
                {peerCount > 0 ? (
                  <>
                    <span
                      className="studio-office2d-pipeline__peer-badge"
                      data-testid={`pipeline-peer-count-${room.id}`}
                      aria-hidden="true"
                    >
                      {peerCount}
                    </span>
                    <span className="sr-only">
                      {isEnglish ? `${peerCount} active` : `동료 ${peerCount}명 작업 중`}
                    </span>
                  </>
                ) : null}
              </button>
            </li>
          );
        })}
        {onOpenWorkstation ? (
          <li className="studio-office2d-pipeline__item studio-office2d-pipeline__item--tool">
            {renderWorkstationButton()}
          </li>
        ) : null}
        {onMyDeskAction ? (
          <li className="studio-office2d-pipeline__item studio-office2d-pipeline__item--tool">
            {myDeskButton}
          </li>
        ) : null}
        {onToggleSchematic ? (
          <li className="studio-office2d-pipeline__item studio-office2d-pipeline__item--tool">
            <button
              type="button"
              data-testid="office2d-toggle-schematic-btn"
              className="studio-office2d-pipeline__step studio-office2d-pipeline__step--schematic"
              aria-pressed={schematicMode}
              aria-label={bt("평면도 · 스튜디오 평면도 오버뷰 전환", "Plan · Toggle studio schematic overview")}
              title={bt("스튜디오 전체 평면도 보기 · 방이나 좌석을 클릭하여 이동", "Toggle schematic overview · click any room or seat to move there")}
              onClick={onToggleSchematic}
            >
              <MapIcon size={14} aria-hidden="true" />
              <span className="studio-office2d-pipeline__label">{bt("평면도", "Plan")}</span>
            </button>
          </li>
        ) : null}
        {onToggleSound ? (
          <li className="studio-office2d-pipeline__item studio-office2d-pipeline__item--tool">
            <button
              type="button"
              data-testid="office2d-toggle-sound-btn"
              className="studio-office2d-pipeline__step studio-office2d-pipeline__step--sound"
              aria-pressed={!soundMuted}
              aria-label={bt(soundMuted ? "음소거 · 스튜디오 공간 음향 켜기" : "공간음 · 스튜디오 공간 음향 끄기", soundMuted ? "Muted · Unmute studio spatial audio" : "Audio · Mute studio spatial audio")}
              title={bt("방 이동과 이모트·지정석 동작의 효과음 켜기/끄기", "Toggle sound cues for room changes, emotes and desk actions")}
              onClick={onToggleSound}
            >
              {soundMuted ? <VolumeX size={14} aria-hidden="true" /> : <Volume2 size={14} aria-hidden="true" />}
              <span className="studio-office2d-pipeline__label">{bt(soundMuted ? "음소거" : "공간음", soundMuted ? "Muted" : "Audio")}</span>
            </button>
          </li>
        ) : null}
        {onToggleProHud ? (
          <li className="studio-office2d-pipeline__item studio-office2d-pipeline__item--tool">
            <button
              type="button"
              data-testid="office2d-toggle-pro-hud-btn"
              className="studio-office2d-pipeline__step studio-office2d-pipeline__step--action"
              aria-pressed={proHudOpen}
              aria-label={bt("실무 2D · 2D 실무 협업·아바타·음향 허브 열기", "2D Hub · Toggle 2D collaboration, avatar and audio hub")}
              title={bt("2D 실무 협업 보드 · 방음 회의실 · 아바타 꾸미기", "2D Collaboration Hub · Soundproof Room · Avatar Studio")}
              onClick={onToggleProHud}
            >
              <LayoutGrid size={14} aria-hidden="true" />
              <span className="studio-office2d-pipeline__label">{bt("실무 2D", "2D Hub")}</span>
            </button>
          </li>
        ) : null}
        <li className="studio-office2d-pipeline__item studio-office2d-pipeline__item--tool">
          <button
            type="button"
            data-testid="office2d-collapse-pipeline-btn"
            className="studio-office2d-pipeline__step"
            aria-expanded={true}
            aria-controls={railId}
            onClick={() => setExpanded(false)}
          >
            <ChevronUp size={14} aria-hidden="true" />
            <span className="studio-office2d-pipeline__label">{bt("접기", "Collapse")}</span>
          </button>
        </li>
      </ol>
    </nav>
  );
}
