import { StudioSpaceScrollRegion } from "./StudioSpaceScrollRegion";
import { useId, useMemo, useState, type KeyboardEvent } from "react";
import { navigateStudioSpaceTab } from "./studio-space-tab-navigation";
import { DeskOccupancyGridSvg, VirtualOfficeStudioBanner } from "./VirtualOfficeVisualDiagrams";
import {
  KnockAndShoulderTapCard,
  PersistentRoomTableCard,
  ScreenShareGridCard,
  VoiceConeAndFloorChatCard,
  WeeklyPulseInsightCard,
} from "./VirtualOfficeEnterpriseCards";
import { SUITE_TABS, type EnterpriseSuiteTabId } from "./virtual-office-enterprise-tabs";
import { StudioVirtualOfficeHolisticMasterPanel } from "./StudioVirtualOfficeHolisticMasterPanel";
import { StudioVirtualOfficePairingXrPanel } from "./StudioVirtualOfficePairingXrPanel";
import { StudioVirtualOfficeSpatialCanvasHud } from "./StudioVirtualOfficeSpatialCanvasHud";
import { StudioVirtualOfficeStageSprintHoloPanel } from "./StudioVirtualOfficeStageSprintHoloPanel";
import { StudioVirtualOfficeWarroomAsyncStagePanel } from "./StudioVirtualOfficeWarroomAsyncStagePanel";
import {
  acknowledgeAsyncDeskNote, completeAiAgentDeskTask, computeWeeklyOfficePulseInsights,
  createDefaultVirtualOfficeEnterpriseState, dispatchTaskToAiAgentDesk, executeHostModerationCommand,
  executeVirtualOfficeMcpQuery, formatCreatorDccTrueStatusBadge, leaveAsyncDeskNote,
  MAX_SIMULTANEOUS_SCREEN_SHARE_SLOTS, moveScreenShareLaserPointer, pinCanvasReferenceMedia,
  searchVirtualOfficeMeetingMemories, spinVirtualOfficeRoulette, startSimultaneousScreenShareSlot,
  stopSimultaneousScreenShareSlot, toggleMeetingActionItemDone, togglePinCanvasReferenceMediaLock,
  updateCreatorDccTrueStatus, type StudioCreatorDccAppId, type StudioHostModerationCommand,
  type StudioMcpQueryIntent, type StudioVirtualOfficeEnterpriseState,
} from "./studio-virtual-office-ai-agents-memory-model";
import {
  computeDirectionalVoiceConeGain, createDefaultVirtualOfficeBuildingState, filterVisibleFloorChatMessages,
  getRoomPersistentTableSnapshot, moveParticipantToFloor, pinRoomTableApp, postFloorScopedChatMessage,
  requestRoomKnock, resolveRoomKnock, sendShoulderTap, toggleVirtualOfficeRoomLock, unpinRoomTableApp,
  type StudioFloorChatScope, type StudioShoulderTapReasonCategory, type StudioVirtualOfficeBuildingState,
  type StudioVirtualOfficeFloorId,
} from "./studio-virtual-office-spatial-floors-model";

export interface StudioVirtualOfficeEnterpriseSuiteProps {
  readonly className?: string;
}

export function StudioVirtualOfficeEnterpriseSuite({ className }: StudioVirtualOfficeEnterpriseSuiteProps) {
  const [activeTab, setActiveTab] = useState<EnterpriseSuiteTabId>("spatial-floors-knock-audio");
  const [buildingState, setBuildingState] = useState<StudioVirtualOfficeBuildingState>(() => createDefaultVirtualOfficeBuildingState());
  const [enterpriseState, setEnterpriseState] = useState<StudioVirtualOfficeEnterpriseState>(() => createDefaultVirtualOfficeEnterpriseState());
  const [statusNotice, setStatusNotice] = useState<string>("");

  const [selectedRoomId, setSelectedRoomId] = useState<string>("room-2f-color-booth");
  const [knockMessageDraft, setKnockMessageDraft] = useState<string>("15화 피날레 배경 톤앤매너 조율차 입장 요청해요.");
  const [shoulderTapReason, setShoulderTapReason] = useState<StudioShoulderTapReasonCategory>("conte-confirm");
  const [shoulderTapMessage, setShoulderTapMessage] = useState<string>("14화 34컷 역광 레이어 확인 부탁드려요!");
  const [tableAppTitleDraft, setTableAppTitleDraft] = useState<string>("14화 컷 45~52 배경 컬러 교정 시트");
  const [chatScope, setChatScope] = useState<StudioFloorChatScope>("floor");
  const [chatInputDraft, setChatInputDraft] = useState<string>("");
  const [speakerHeadingDeg, setSpeakerHeadingDeg] = useState<number>(0);
  const [listenerX, setListenerX] = useState<number>(290);
  const [megaphoneActive, setMegaphoneActive] = useState<boolean>(false);

  const [selectedAgentId, setSelectedAgentId] = useState<string>("agent-sophia-scribe");
  const [agentTaskDraft, setAgentTaskDraft] = useState<string>("14화 최종 편집본 말풍선 세로 여백 및 식자 폰트 일관성 전수 검사");
  const [memorySearchQuery, setMemorySearchQuery] = useState<string>("");
  const [mcpIntent, setMcpIntent] = useState<StudioMcpQueryIntent>("who-is-around");

  const [selfDccApp, setSelfDccApp] = useState<StudioCreatorDccAppId>("blender-3d");
  const [selfDocTitle, setSelfDocTitle] = useState<string>("EP14_Rooftop_Night_v4.blend");
  const [selfPrivacyMasked, setSelfPrivacyMasked] = useState<boolean>(false);
  const [deskNoteSummaryDraft, setDeskNoteSummaryDraft] = useState<string>("14화 40컷 캐릭터 시선 방향 수정 가이드를 45초 음성 메모로 남겨요.");
  const [newShareTitleDraft, setNewShareTitleDraft] = useState<string>("Photoshop 14화 후보정 LUT 비교 뷰");

  const [newPinTitleDraft, setNewPinTitleDraft] = useState<string>("15화 지하철역 공간 레퍼런스 무드보드");
  const [rouletteSeed, setRouletteSeed] = useState<number>(1);

  const navigationId = useId();
  const floorTableRegionLabelId = useId();
  const agentTableRegionLabelId = useId();

  const currentSelfFloorId = buildingState.participantFloorMap["creator-self"] ?? buildingState.activeFloorId;
  const currentSelfRoomId = buildingState.participantRoomMap["creator-self"] ?? "room-2f-main-atelier";

  const selectedRoomTableSnapshot = useMemo(
    () => getRoomPersistentTableSnapshot(buildingState, selectedRoomId),
    [buildingState, selectedRoomId],
  );
  const visibleFloorChatMessages = useMemo(
    () => filterVisibleFloorChatMessages(buildingState, currentSelfFloorId, currentSelfRoomId),
    [buildingState, currentSelfFloorId, currentSelfRoomId],
  );
  const voiceConeResult = useMemo(
    () =>
      computeDirectionalVoiceConeGain({
        speakerPoint: { x: 200, y: 200 },
        speakerHeadingDeg,
        listenerPoint: { x: listenerX, y: 200 },
        maxRadius: 320,
        coneHalfAngleDeg: 60,
        rearGainFloor: 0.28,
        megaphoneActive,
        differentSoundproofRoom: false,
      }),
    [speakerHeadingDeg, listenerX, megaphoneActive],
  );
  const filteredMeetingMemories = useMemo(
    () => searchVirtualOfficeMeetingMemories(enterpriseState, memorySearchQuery),
    [enterpriseState, memorySearchQuery],
  );
  const mcpQueryResult = useMemo(() => executeVirtualOfficeMcpQuery(enterpriseState, mcpIntent), [enterpriseState, mcpIntent]);
  const weeklyPulse = useMemo(() => computeWeeklyOfficePulseInsights(enterpriseState), [enterpriseState]);

  const handleElevatorFloorMove = (floorId: StudioVirtualOfficeFloorId, roomId?: string) => {
    const res = moveParticipantToFloor(buildingState, "creator-self", floorId, roomId);
    setBuildingState(res.state);
    if (res.ok) setStatusNotice(`엘리베이터 이동 완료: ${floorId.toUpperCase()} (${res.state.participantRoomMap["creator-self"]})`);
    else if (res.reason === "room-locked") setStatusNotice("잠긴 방음 회의실이에요. Knock-to-Enter(노크 요청)로 입장을 요청해 주세요.");
    else setStatusNotice(`이동 제한: ${res.reason}`);
  };

  const handleSubmitKnock = () => {
    const trimmed = knockMessageDraft.trim();
    if (!trimmed) return;
    setBuildingState((prev) =>
      requestRoomKnock(prev, {
        id: `knock-${Date.now()}`,
        roomId: "room-3f-conte-vault",
        requesterId: "creator-self",
        requesterName: "수석 배경 아티스트",
        messageKo: trimmed,
        urgency: "urgent-deadline",
        nowMs: Date.now(),
      }),
    );
    setStatusNotice("3F 스포일러 보안 콘티 회의실에 노크(Knock-to-Enter) 요청을 전송했어요.");
  };

  const handleKnockInputKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter" && !e.nativeEvent.isComposing) {
      e.preventDefault();
      handleSubmitKnock();
    }
  };

  const handleSendFloorChat = () => {
    const trimmed = chatInputDraft.trim();
    if (!trimmed) return;
    setBuildingState((prev) =>
      postFloorScopedChatMessage(prev, {
        id: `fchat-${Date.now()}`,
        scope: chatScope,
        floorId: currentSelfFloorId,
        roomId: currentSelfRoomId,
        authorId: "creator-self",
        authorName: "수석 배경 아티스트",
        text: trimmed,
        nowMs: Date.now(),
      }),
    );
    setChatInputDraft("");
    setStatusNotice(`${chatScope} 범위로 채팅 메시지를 발송했어요.`);
  };

  const handleFloorChatKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter" && !e.nativeEvent.isComposing) {
      e.preventDefault();
      handleSendFloorChat();
    }
  };

  const handleDispatchAgentTask = () => {
    const trimmed = agentTaskDraft.trim();
    if (!trimmed) return;
    setEnterpriseState((prev) => dispatchTaskToAiAgentDesk(prev, selectedAgentId, trimmed, "EP.14", Date.now()));
    setStatusNotice(`AI 에이전트(${selectedAgentId}) 데스크에 신규 자동 검수 태스크를 배정했어요.`);
  };

  const handleAgentTaskKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter" && !e.nativeEvent.isComposing) {
      e.preventDefault();
      handleDispatchAgentTask();
    }
  };

  const handleAddScreenShareSlot = () => {
    const slotNum = enterpriseState.screenShareSlots.length + 1;
    const res = startSimultaneousScreenShareSlot(enterpriseState, {
      slotId: `share-slot-${Date.now()}`,
      presenterId: `creator-peer-${slotNum}`,
      presenterName: `파트 리드 #${slotNum}`,
      streamTitleKo: newShareTitleDraft.trim() || `동시 비교 화면 #${slotNum}`,
      dccApp: "photoshop",
      resolutionLabel: "1440p-color-calibrated",
      laserPointer: { active: true, xNorm: 0.5, yNorm: 0.5, pointerOwnerName: "수석 배경 아티스트" },
    });
    setEnterpriseState(res.state);
    if (res.ok) setStatusNotice(`다중 화면 공유 슬롯 추가 완료 (현재 ${res.state.screenShareSlots.length}/${MAX_SIMULTANEOUS_SCREEN_SHARE_SLOTS} 화면)`);
    else setStatusNotice(`동시 화면 공유는 최대 ${MAX_SIMULTANEOUS_SCREEN_SHARE_SLOTS}개까지 지원해요.`);
  };

  const handleHostModeration = (command: StudioHostModerationCommand) => {
    setEnterpriseState((prev) => executeHostModerationCommand(prev, command, "room-1f-townhall", Date.now()));
    setStatusNotice(`호스트 관제 명령 실행: ${command}`);
  };

  return (
    <section
      className={`space-y-4 rounded-xl border border-line bg-card p-4 text-fg ${className ?? ""}`}
      data-testid="studio-virtual-office-enterprise-suite"
      aria-label="사무실 운영 연습"
    >
      <header className="space-y-2 border-b border-line pb-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold">사무실 운영 연습</h3>
            <p className="text-xs text-fg-2">
              예시 사무실에서 회의실 입장, 작업 배정, 자료 공유를 연습해요. 이 패널을 닫으면 연습 기록이 초기화돼요.
            </p>
          </div>
          {statusNotice && <span role="status" aria-live="polite" className="rounded-md border border-accent bg-accent-soft px-2.5 py-1 text-xs font-medium text-accent">
            {statusNotice}
          </span>}
        </div>
        <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="사무실 운영 도구">
          {SUITE_TABS.map((tab) => {
            const TabIcon = tab.icon;
            return (
              <button
                key={tab.id} type="button" role="tab" id={`${navigationId}-${tab.id}`} aria-selected={activeTab === tab.id} aria-controls={`${navigationId}-panel`}
                tabIndex={activeTab === tab.id ? 0 : -1} onKeyDown={navigateStudioSpaceTab}
                onClick={() => setActiveTab(tab.id)}
                className={`inline-flex min-h-11 items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-left text-xs transition ${activeTab === tab.id ? "border-accent bg-accent-soft font-semibold text-accent shadow-xs" : "border-line bg-panel text-fg-2 hover:text-fg"}`}
              >
                <TabIcon className="size-3.5 shrink-0" aria-hidden="true" />{tab.labelKo}
              </button>
            );
          })}
        </div>
        <VirtualOfficeStudioBanner
          activeFloorBadge={currentSelfFloorId}
          roomCount={buildingState.rooms.length}
          lockedRoomCount={buildingState.rooms.filter((r) => r.locked).length}
          voiceGainPct={Math.round(voiceConeResult.gain * 100)}
          megaphoneActive={megaphoneActive}
          screenShareCount={enterpriseState.screenShareSlots.length}
          maxScreenShares={MAX_SIMULTANEOUS_SCREEN_SHARE_SLOTS}
        />
      </header>
      <StudioVirtualOfficeSpatialCanvasHud onNavigateToTab={(tabId, msg) => { setActiveTab(tabId); setStatusNotice(msg); }} />

      <div role="tabpanel" id={`${navigationId}-panel`} aria-labelledby={`${navigationId}-${activeTab}`}>
      {activeTab === "spatial-floors-knock-audio" ? (
        <div className="space-y-4">
          <div className="grid gap-3 md:grid-cols-2">
            <div className="space-y-3 rounded-lg border border-line bg-panel p-3">
              <div className="flex items-center justify-between">
                <h4 id={floorTableRegionLabelId} className="text-xs font-semibold">다층 오피스 엘리베이터 (1F~3F) 및 방음 룸 잠금 현황</h4>
                <span className="rounded border border-line bg-card px-2 py-0.5 text-xs tabular-nums">
                  내 위치: {currentSelfFloorId.toUpperCase()} · {currentSelfRoomId}
                </span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {buildingState.floors.map((floor) => (
                  <button
                    key={floor.id}
                    type="button"
                    onClick={() => handleElevatorFloorMove(floor.id)}
                    className={`rounded border px-2.5 py-1 text-xs font-medium ${currentSelfFloorId === floor.id ? "border-accent bg-accent-soft text-accent" : "border-line bg-card text-fg"}`}
                  >
                    {floor.badgeText} 이동 ({floor.nameKo})
                  </button>
                ))}
              </div>
              <DeskOccupancyGridSvg
                rooms={buildingState.rooms.map((room) => ({
                  id: room.id, label: room.nameKo, occupied: room.occupantIds.length, capacity: room.capacity, locked: room.locked,
                }))}
              />
              <StudioSpaceScrollRegion aria-labelledby={floorTableRegionLabelId} className="overflow-x-auto rounded border border-line bg-card">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-line bg-panel">
                      <th scope="col" className="sticky left-0 bg-panel px-2.5 py-1.5 font-semibold">방 이름 (층)</th>
                      <th scope="col" className="px-2.5 py-1.5 font-semibold">보안·방음 상태</th>
                      <th scope="col" className="px-2.5 py-1.5 text-right font-semibold tabular-nums">재실/정원</th>
                      <th scope="col" className="px-2.5 py-1.5 font-semibold">동작</th>
                    </tr>
                  </thead>
                  <tbody>
                    {buildingState.rooms.map((room) => (
                      <tr key={room.id} className="border-b border-line last:border-b-0">
                        <th scope="row" className="sticky left-0 bg-card px-2.5 py-1.5 font-medium">{room.nameKo}</th>
                        <td className="px-2.5 py-1.5">
                          <span className="inline-flex items-center gap-1 rounded border border-line px-1.5 py-0.5 text-xs">
                            {room.locked ? "잠김 (노크 필요)" : room.soundproof ? "방음 열림" : "오픈 존"}
                          </span>
                        </td>
                        <td className="px-2.5 py-1.5 text-right tabular-nums">{room.occupantIds.length}/{room.capacity}명</td>
                        <td className="space-x-1 px-2.5 py-1.5">
                          <button type="button" onClick={() => handleElevatorFloorMove(room.floorId, room.id)} className="rounded border border-line bg-panel px-2 py-0.5 text-xs">입장</button>
                          <button
                            type="button"
                            onClick={() => setBuildingState((prev) => toggleVirtualOfficeRoomLock(prev, room.id, !room.locked, "집중 검수 잠금"))}
                            className="rounded border border-line bg-panel px-2 py-0.5 text-xs"
                          >
                            {room.locked ? "잠금 해제" : "방 잠그기"}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </StudioSpaceScrollRegion>
            </div>

            <KnockAndShoulderTapCard
              buildingState={buildingState}
              knockMessageDraft={knockMessageDraft}
              onKnockMessageChange={setKnockMessageDraft}
              onKnockKeyDown={handleKnockInputKeyDown}
              onSubmitKnock={handleSubmitKnock}
              onResolveKnock={(knockId, resolution, requesterName) => {
                setBuildingState((prev) => resolveRoomKnock(prev, knockId, resolution, "creator-edit-sora", Date.now()));
                if (resolution === "approved") setStatusNotice(`${requesterName}님의 노크 입장을 승인했어요.`);
              }}
              shoulderTapReason={shoulderTapReason}
              onShoulderTapReasonChange={setShoulderTapReason}
              shoulderTapMessage={shoulderTapMessage}
              onShoulderTapMessageChange={setShoulderTapMessage}
              onSendShoulderTap={() => {
                setBuildingState((prev) => sendShoulderTap(prev, { id: `tap-${Date.now()}`, fromId: "creator-self", fromName: "수석 배경 아티스트", toId: "creator-art-jun", toName: "준 작가", targetStatus: "focusing", reasonCategory: shoulderTapReason, messageKo: shoulderTapMessage, nowMs: Date.now() }));
                setStatusNotice("준 작가에게 어깨 톡(Shoulder Tap)을 보냈어요.");
              }}
            />
          </div>

          <div className="grid gap-3 md:grid-cols-2">
            <PersistentRoomTableCard
              buildingState={buildingState}
              selectedRoomId={selectedRoomId}
              onSelectedRoomChange={setSelectedRoomId}
              selectedRoomTableSnapshot={selectedRoomTableSnapshot}
              tableAppTitleDraft={tableAppTitleDraft}
              onTableAppTitleChange={setTableAppTitleDraft}
              onPinTableApp={() => {
                const title = tableAppTitleDraft.trim();
                if (!title) return;
                setBuildingState((prev) =>
                  pinRoomTableApp(prev, selectedRoomId, {
                    id: `table-app-${Date.now()}`,
                    kind: "manuscript-viewer",
                    titleKo: title,
                    titleEn: title,
                    episodeLabel: "EP.14",
                    pinnedByName: "수석 배경 아티스트",
                    updatedAtMs: Date.now(),
                    stateSummaryKo: "방 테이블에 영구 고정됨 (퇴실 후 자동 유지)",
                  }),
                );
                if (selectedRoomTableSnapshot) setStatusNotice(`${selectedRoomTableSnapshot.roomNameKo} 테이블에 문서를 고정했어요.`);
              }}
              onUnpinTableApp={(appId) => setBuildingState((prev) => unpinRoomTableApp(prev, selectedRoomId, appId))}
            />

            <VoiceConeAndFloorChatCard
              currentSelfFloorId={currentSelfFloorId}
              speakerHeadingDeg={speakerHeadingDeg}
              listenerX={listenerX}
              megaphoneActive={megaphoneActive}
              voiceConeResult={voiceConeResult}
              onSetSpeakerHeadingDeg={setSpeakerHeadingDeg}
              onAdvanceListenerX={() => setListenerX((x) => (x > 360 ? 250 : x + 40))}
              onToggleMegaphone={() => setMegaphoneActive((m) => !m)}
              chatScope={chatScope}
              onChatScopeChange={setChatScope}
              chatInputDraft={chatInputDraft}
              onChatInputChange={setChatInputDraft}
              onChatKeyDown={handleFloorChatKeyDown}
              onSendFloorChat={handleSendFloorChat}
              visibleFloorChatMessages={visibleFloorChatMessages}
            />
          </div>
        </div>
      ) : null}

      {activeTab === "ai-agents-memory-mcp" ? (
        <div className="space-y-4">
          <div className="grid gap-3 md:grid-cols-2">
            <div className="space-y-3 rounded-lg border border-line bg-panel p-3">
              <h4 id={agentTableRegionLabelId} className="text-xs font-semibold">AI 에이전트 상주 데스크 (Spot Virtual `/ai-agents` · SoWork `06 Agents`)</h4>
              <StudioSpaceScrollRegion aria-labelledby={agentTableRegionLabelId} className="overflow-x-auto rounded border border-line bg-card">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-line bg-panel">
                      <th scope="col" className="sticky left-0 bg-panel px-2.5 py-1.5 font-semibold">에이전트 데스크</th>
                      <th scope="col" className="px-2.5 py-1.5 font-semibold">가동 상태</th>
                      <th scope="col" className="px-2.5 py-1.5 font-semibold">최근 산출물</th>
                      <th scope="col" className="px-2.5 py-1.5 text-right font-semibold tabular-nums">누적 완료</th>
                    </tr>
                  </thead>
                  <tbody>
                    {enterpriseState.aiAgentDesks.map((agent) => (
                      <tr key={agent.id} className="border-b border-line last:border-b-0">
                        <th scope="row" className="sticky left-0 bg-card px-2.5 py-1.5 font-medium">[{agent.deskCode}] {agent.nameKo}</th>
                        <td className="px-2.5 py-1.5">
                          <span className="rounded border border-line px-1.5 py-0.5 text-xs">
                            {agent.status === "working" ? "작업 수행 중" : agent.status === "completed" ? "검수 완료" : "대기 중"}
                          </span>
                        </td>
                        <td className="px-2.5 py-1.5 text-fg-2">{agent.lastOutputKo}</td>
                        <td className="px-2.5 py-1.5 text-right tabular-nums">{agent.completedCount}건</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </StudioSpaceScrollRegion>

              <div className="space-y-2 rounded border border-line bg-card p-2.5 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label htmlFor="select-ai-agent" className="font-medium">태스크 배정 대상 에이전트</label>
                  <select
                    id="select-ai-agent"
                    value={selectedAgentId}
                    onChange={(e) => setSelectedAgentId(e.target.value)}
                    className="rounded border border-line bg-panel px-2 py-0.5 text-xs"
                  >
                    {enterpriseState.aiAgentDesks.map((a) => (
                      <option key={a.id} value={a.id}>[{a.deskCode}] {a.nameKo}</option>
                    ))}
                  </select>
                </div>
                <div className="flex gap-1.5">
                  <input
                    type="text"
                    aria-label="AI 에이전트 지시 태스크"
                    value={agentTaskDraft}
                    onChange={(e) => setAgentTaskDraft(e.target.value)}
                    onKeyDown={handleAgentTaskKeyDown}
                    className="flex-1 rounded border border-line bg-panel px-2 py-1 text-xs"
                  />
                  <button type="button" onClick={handleDispatchAgentTask} className="rounded border border-accent bg-accent-soft px-2.5 py-1 text-xs font-medium text-accent">태스크 지시</button>
                  <button
                    type="button"
                    onClick={() => {
                      setEnterpriseState((prev) => completeAiAgentDeskTask(prev, selectedAgentId, `${agentTaskDraft} — 결함 0건 자동 승인`, Date.now()));
                      setStatusNotice("선택한 AI 에이전트 태스크가 완료 처리됐어요.");
                    }}
                    className="rounded border border-line bg-panel px-2 py-1 text-xs"
                  >
                    즉시 완료 산출
                  </button>
                </div>
              </div>
            </div>

            <div className="space-y-3 rounded-lg border border-line bg-panel p-3">
              <h4 className="text-xs font-semibold">AI 회의 메모리(Cosmos AI Replay · SoWork Memory) & MCP/API 브리지</h4>
              <div className="space-y-2 rounded border border-line bg-card p-2.5 text-xs">
                <label htmlFor="memory-search-input" className="block font-medium">회의록, 결정사항, 액션아이템 시맨틱 검색</label>
                <input
                  id="memory-search-input"
                  type="search"
                  placeholder="예: 림라이트, EP.14, 콘티"
                  value={memorySearchQuery}
                  onChange={(e) => setMemorySearchQuery(e.target.value)}
                  className="w-full rounded border border-line bg-panel px-2 py-1 text-xs"
                />
                <div className="space-y-2">
                  {filteredMeetingMemories.map((mem) => (
                    <article key={mem.id} className="space-y-1.5 rounded border border-line bg-panel p-2">
                      <div className="flex items-center justify-between">
                        <strong>[{mem.episodeCode}] {mem.titleKo}</strong>
                        <span className="text-xs text-fg-2">{mem.roomNameKo}</span>
                      </div>
                      <p className="text-fg-2">{mem.summaryKo}</p>
                      <ul className="space-y-1">
                        {mem.actionItems.map((act) => (
                          <li key={act.id} className="flex items-center justify-between gap-2">
                            <span>[{act.done ? "완료" : "진행중"}] <strong>{act.assigneeName}</strong>: {act.taskKo}</span>
                            <button
                              type="button"
                              onClick={() => setEnterpriseState((prev) => toggleMeetingActionItemDone(prev, mem.id, act.id))}
                              className="rounded border border-line bg-card px-2 py-0.5 text-xs"
                            >
                              {act.done ? "미완료 전환" : "완료 체크"}
                            </button>
                          </li>
                        ))}
                      </ul>
                    </article>
                  ))}
                </div>
              </div>

              <div className="space-y-2 rounded border border-line bg-card p-2.5 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold">MCP / OpenClaw 오피스 컨텍스트 쿼리 (`{mcpQueryResult.protocolVersion}`)</span>
                  <select
                    aria-label="MCP 오피스 쿼리 인텐트"
                    value={mcpIntent}
                    onChange={(e) => setMcpIntent(e.target.value as StudioMcpQueryIntent)}
                    className="rounded border border-line bg-panel px-2 py-0.5 text-xs"
                  >
                    <option value="who-is-around">who-is-around (접속자·DCC 작업 현황)</option>
                    <option value="last-meeting-decisions">last-meeting-decisions (최근 결정사항)</option>
                    <option value="active-bottlenecks">active-bottlenecks (대기 중 병목)</option>
                    <option value="agent-desk-status">agent-desk-status (AI 데스크 현황)</option>
                  </select>
                </div>
                <p className="font-medium text-accent">{mcpQueryResult.headlineKo}</p>
                <ul className="list-inside list-disc space-y-0.5 text-xs text-fg-2">
                  {mcpQueryResult.bulletsKo.map((bullet, idx) => (
                    <li key={idx}>{bullet}</li>
                  ))}
                </ul>
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {activeTab === "dcc-presence-aikido-multishare" ? (
        <div className="space-y-4">
          <div className="grid gap-3 md:grid-cols-2">
            <div className="space-y-3 rounded-lg border border-line bg-panel p-3">
              <h4 className="text-xs font-semibold">실시간 창작 앱 프레즌스 (Tandem · Cosmos True Status) & 비동기 데스크 노트</h4>
              <div className="space-y-2 rounded border border-line bg-card p-2.5 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <label htmlFor="self-dcc-select" className="font-medium">내 활성 DCC 창작 툴</label>
                  <select
                    id="self-dcc-select"
                    value={selfDccApp}
                    onChange={(e) => setSelfDccApp(e.target.value as StudioCreatorDccAppId)}
                    className="rounded border border-line bg-panel px-2 py-0.5 text-xs"
                  >
                    <option value="blender-3d">Blender 4.2 LTS</option>
                    <option value="clip-studio-paint">Clip Studio Paint EX</option>
                    <option value="photoshop">Adobe Photoshop</option>
                    <option value="sketchup-pro">SketchUp Pro</option>
                    <option value="toonstudio-storyboarder">ToonStudio 콘티 보드</option>
                  </select>
                  <label className="inline-flex items-center gap-1">
                    <input type="checkbox" checked={selfPrivacyMasked} onChange={(e) => setSelfPrivacyMasked(e.target.checked)} />
                    파일명 보안 마스킹
                  </label>
                </div>
                <div className="flex gap-1.5">
                  <input
                    type="text"
                    aria-label="내 작업 문서 파일명"
                    value={selfDocTitle}
                    onChange={(e) => setSelfDocTitle(e.target.value)}
                    className="flex-1 rounded border border-line bg-panel px-2 py-1 text-xs"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      setEnterpriseState((prev) => updateCreatorDccTrueStatus(prev, "creator-self", selfDccApp, selfDocTitle, selfPrivacyMasked, Date.now()));
                      setStatusNotice("내 실시간 DCC 작업 앱 상태(True Status)를 갱신했어요.");
                    }}
                    className="rounded border border-accent bg-accent-soft px-2.5 py-1 text-xs font-medium text-accent"
                  >
                    상태 반영
                  </button>
                </div>
                <ul className="space-y-1.5">
                  {enterpriseState.creatorTrueStatuses.map((entry) => (
                    <li key={entry.participantId} className="flex flex-wrap items-center justify-between gap-2 rounded border border-line bg-panel p-2">
                      <div>
                        <strong>{entry.participantName}</strong> ({entry.roleKo} · {entry.deskLabelKo})
                        <div className="text-xs text-fg-2">{formatCreatorDccTrueStatusBadge(entry)}</div>
                      </div>
                      <span className="rounded border border-line px-1.5 py-0.5 text-xs">{entry.availability}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="space-y-2 rounded border border-line bg-card p-2.5 text-xs">
                <h5 className="font-semibold">비동기 데스크 비디오·보이스 드롭 (Roam Aikido Desk Note)</h5>
                <div className="flex gap-1.5">
                  <input
                    type="text"
                    aria-label="데스크 비동기 노트 요약"
                    value={deskNoteSummaryDraft}
                    onChange={(e) => setDeskNoteSummaryDraft(e.target.value)}
                    className="flex-1 rounded border border-line bg-panel px-2 py-1 text-xs"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      setEnterpriseState((prev) =>
                        leaveAsyncDeskNote(prev, {
                          id: `dnote-${Date.now()}`,
                          fromName: "수석 배경 아티스트",
                          targetDeskOwnerId: "creator-art-jun",
                          targetDeskOwnerName: "준 작가",
                          mediaKind: "voice-memo",
                          durationSec: 45,
                          summaryKo: deskNoteSummaryDraft,
                          episodeCutRef: "EP.14 · Cut 40",
                          nowMs: Date.now(),
                        }),
                      );
                      setStatusNotice("준 작가 책상에 비동기 보이스 노트를 남겼어요.");
                    }}
                    className="rounded border border-line bg-panel px-2.5 py-1 text-xs font-medium"
                  >
                    책상에 노트 드롭
                  </button>
                </div>
                <ul className="space-y-1.5">
                  {enterpriseState.asyncDeskNotes.map((note) => (
                    <li key={note.id} className="flex items-center justify-between gap-2 rounded border border-line bg-panel p-2">
                      <div>
                        <strong>[{note.episodeCutRef}] {note.fromName} → {note.targetDeskOwnerName}</strong> ({note.durationSec}초 {note.mediaKind})
                        <div className="text-xs text-fg-2">{note.summaryKo}</div>
                      </div>
                      {note.acknowledged ? (
                        <span className="rounded border border-line px-1.5 py-0.5 text-xs">확인 완료</span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setEnterpriseState((prev) => acknowledgeAsyncDeskNote(prev, note.id, Date.now()))}
                          className="rounded border border-accent bg-accent-soft px-2 py-0.5 text-xs text-accent"
                        >
                          수신 확인
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            </div>

            <ScreenShareGridCard
              screenShareSlots={enterpriseState.screenShareSlots}
              maxSlots={MAX_SIMULTANEOUS_SCREEN_SHARE_SLOTS}
              newShareTitleDraft={newShareTitleDraft}
              onNewShareTitleChange={setNewShareTitleDraft}
              onAddScreenShareSlot={handleAddScreenShareSlot}
              onMoveLaserPointer={(slotId, nextX, nextY) =>
                setEnterpriseState((prev) =>
                  moveScreenShareLaserPointer(prev, slotId, nextX, nextY, "수석 배경 아티스트"),
                )
              }
              onStopScreenShareSlot={(slotId) =>
                setEnterpriseState((prev) => stopSimultaneousScreenShareSlot(prev, slotId))
              }
            />
          </div>
        </div>
      ) : null}

      {activeTab === "host-canvas-pulse-matrix" ? (
        <div className="space-y-4">
          <div className="grid gap-3 md:grid-cols-2">
            <div className="space-y-3 rounded-lg border border-line bg-panel p-3">
              <h4 className="text-xs font-semibold">호스트 진행 관제 (ZEP Host Controls) & 공간 레퍼런스 미디어 핀 (SpatialChat)</h4>
              <div className="space-y-2 rounded border border-line bg-card p-2.5 text-xs">
                <p className="text-fg-2">
                  현재 관제 상태: <strong>{enterpriseState.hostModeration.lastCommandLabelKo}</strong> · 전체 음소거:{" "}
                  {enterpriseState.hostModeration.allMuted ? "켜짐" : "꺼짐"} · 이동 잠금: {enterpriseState.hostModeration.movementFrozen ? "켜짐" : "꺼짐"}
                </p>
                <div className="flex flex-wrap gap-1.5">
                  <button type="button" onClick={() => handleHostModeration("summon-all")} className="rounded border border-accent bg-accent-soft px-2.5 py-1 text-xs font-medium text-accent">
                    1F 타운홀로 전원 소환
                  </button>
                  <button
                    type="button"
                    onClick={() => handleHostModeration(enterpriseState.hostModeration.allMuted ? "unmute-all" : "mute-all")}
                    className="rounded border border-line bg-panel px-2.5 py-1 text-xs"
                  >
                    {enterpriseState.hostModeration.allMuted ? "전체 음소거 해제" : "전체 일괄 음소거"}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleHostModeration(enterpriseState.hostModeration.movementFrozen ? "unfreeze-movement" : "freeze-movement")}
                    className="rounded border border-line bg-panel px-2.5 py-1 text-xs"
                  >
                    {enterpriseState.hostModeration.movementFrozen ? "이동 잠금 해제" : "아바타 이동 잠금"}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const res = spinVirtualOfficeRoulette(enterpriseState, ["수석 배경 아티스트", "민 프로듀서", "준 작가", "소라 편집자"], rouletteSeed);
                      setRouletteSeed((s) => s + 1);
                      setEnterpriseState(res.state);
                      setStatusNotice(`데일리 스탠드업 발표자 룰렛 추첨 결과: ${res.winner}`);
                    }}
                    className="rounded border border-line bg-panel px-2.5 py-1 text-xs"
                  >
                    발표 순서 룰렛 돌리기 (최근: {enterpriseState.hostModeration.rouletteHistory[0]})
                  </button>
                </div>
              </div>

              <div className="space-y-2 rounded border border-line bg-card p-2.5 text-xs">
                <h5 className="font-semibold">공간 캔버스 레퍼런스 보드 다중 핀 고정</h5>
                <div className="flex gap-1.5">
                  <input type="text" aria-label="공간 캔버스에 고정할 레퍼런스 제목" value={newPinTitleDraft} onChange={(e) => setNewPinTitleDraft(e.target.value)} className="flex-1 rounded border border-line bg-panel px-2 py-1 text-xs" />
                  <button
                    type="button"
                    onClick={() => {
                      setEnterpriseState((prev) =>
                        pinCanvasReferenceMedia(prev, { id: `pin-media-${Date.now()}`, titleKo: newPinTitleDraft, mediaType: "reference-sheet", x: 240, y: 160, scale: 1, lockedOnCanvas: true, pinnedByName: "수석 배경 아티스트" }),
                      );
                      setStatusNotice("공간 캔버스에 신규 레퍼런스 미디어를 핀 고정했어요.");
                    }}
                    className="rounded border border-line bg-panel px-2.5 py-1 text-xs font-medium"
                  >
                    캔버스 핀 추가
                  </button>
                </div>
                <ul className="space-y-1">
                  {enterpriseState.pinnedCanvasMedia.map((media) => (
                    <li key={media.id} className="flex items-center justify-between gap-2 rounded border border-line bg-panel p-2">
                      <span><strong>{media.titleKo}</strong> ({media.mediaType}) — {media.lockedOnCanvas ? "위치 잠김" : "이동 가능"}</span>
                      <button type="button" onClick={() => setEnterpriseState((prev) => togglePinCanvasReferenceMediaLock(prev, media.id))} className="rounded border border-line bg-card px-2 py-0.5 text-xs">
                        {media.lockedOnCanvas ? "잠금 해제" : "위치 잠금"}
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            </div>

            <WeeklyPulseInsightCard weeklyPulse={weeklyPulse} />
          </div>
        </div>
      ) : null}
      {activeTab === "pairing-xr-floor-coaching" ? <StudioVirtualOfficePairingXrPanel /> : null}
      {activeTab === "stage-sprint-holo-lounge" ? <StudioVirtualOfficeStageSprintHoloPanel /> : null}
      {activeTab === "warroom-async-stage" ? <StudioVirtualOfficeWarroomAsyncStagePanel /> : null}
      {activeTab === "holistic-master-command" ? <StudioVirtualOfficeHolisticMasterPanel onBannerChange={setStatusNotice} /> : null}
      </div>
    </section>
  );
}
