import type { KeyboardEvent } from "react";
import { SpatialSoundIsolationConeSvg } from "./VirtualOfficeVisualDiagrams";
import type {
  StudioFloorChatScope,
  StudioShoulderTapReasonCategory,
  StudioVirtualOfficeBuildingState,
  StudioVirtualOfficeFloorId,
} from "./studio-virtual-office-spatial-floors-model";
import type { StudioVirtualOfficeEnterpriseState } from "./studio-virtual-office-ai-agents-memory-model";

export interface KnockAndShoulderTapCardProps {
  readonly buildingState: StudioVirtualOfficeBuildingState;
  readonly knockMessageDraft: string;
  readonly onKnockMessageChange: (value: string) => void;
  readonly onKnockKeyDown: (event: KeyboardEvent<HTMLInputElement>) => void;
  readonly onSubmitKnock: () => void;
  readonly onResolveKnock: (knockId: string, resolution: "approved" | "wait-5m", requesterName: string) => void;
  readonly shoulderTapReason: StudioShoulderTapReasonCategory;
  readonly onShoulderTapReasonChange: (value: StudioShoulderTapReasonCategory) => void;
  readonly shoulderTapMessage: string;
  readonly onShoulderTapMessageChange: (value: string) => void;
  readonly onSendShoulderTap: () => void;
}

export function KnockAndShoulderTapCard({
  buildingState,
  knockMessageDraft,
  onKnockMessageChange,
  onKnockKeyDown,
  onSubmitKnock,
  onResolveKnock,
  shoulderTapReason,
  onShoulderTapReasonChange,
  shoulderTapMessage,
  onShoulderTapMessageChange,
  onSendShoulderTap,
}: KnockAndShoulderTapCardProps) {
  return (
    <div className="space-y-3 rounded-lg border border-line bg-panel p-3">
      <h4 className="text-xs font-semibold">Knock-to-Enter(잠긴 방 노크 큐) & Shoulder Tap(어깨 톡)</h4>
      <div className="space-y-2 rounded border border-line bg-card p-2.5">
        <label className="block text-xs font-medium" htmlFor="knock-message-input">잠긴 회의실(3F 스포일러 보안 콘티실) 노크 메시지</label>
        <div className="flex gap-1.5">
          <input id="knock-message-input" type="text" value={knockMessageDraft} onChange={(e) => onKnockMessageChange(e.target.value)} onKeyDown={onKnockKeyDown} className="flex-1 rounded border border-line bg-panel px-2 py-1 text-xs" />
          <button type="button" onClick={onSubmitKnock} className="rounded border border-accent bg-accent-soft px-2.5 py-1 text-xs font-medium text-accent">노크하기</button>
        </div>
        <ul className="space-y-1.5 text-xs">
          {buildingState.knockQueue.map((knock) => (
            <li key={knock.id} className="flex flex-wrap items-center justify-between gap-2 rounded border border-line bg-panel p-2">
              <div><strong>{knock.requesterName}</strong> · <span className="text-fg-2">{knock.messageKo}</span> <span className="rounded border border-line px-1.5 py-0.5 text-xs">상태: {knock.status}</span></div>
              {knock.status === "pending" ? (
                <div className="flex gap-1">
                  <button type="button" onClick={() => onResolveKnock(knock.id, "approved", knock.requesterName)} className="rounded border border-accent bg-accent-soft px-2 py-0.5 text-xs text-accent">입장 승인</button>
                  <button type="button" onClick={() => onResolveKnock(knock.id, "wait-5m", knock.requesterName)} className="rounded border border-line bg-card px-2 py-0.5 text-xs">5분 대기 안내</button>
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      </div>
      <div className="space-y-2 rounded border border-line bg-card p-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label className="text-xs font-medium" htmlFor="shoulder-tap-reason">동료 어깨 톡(Shoulder Tap) 사유</label>
          <select id="shoulder-tap-reason" value={shoulderTapReason} onChange={(e) => onShoulderTapReasonChange(e.target.value as StudioShoulderTapReasonCategory)} className="rounded border border-line bg-panel px-2 py-1 text-xs">
            <option value="conte-confirm">콘티 연출 확인</option>
            <option value="layer-missing">PSD 레이어 누락 문의</option>
            <option value="color-guide">채색 LUT 가이드</option>
            <option value="urgent-publish">마감 긴급 출고 (DND 관통)</option>
          </select>
        </div>
        <div className="flex gap-1.5">
          <input type="text" aria-label="어깨 톡 메시지" value={shoulderTapMessage} onChange={(e) => onShoulderTapMessageChange(e.target.value)} className="flex-1 rounded border border-line bg-panel px-2 py-1 text-xs" />
          <button type="button" onClick={onSendShoulderTap} className="rounded border border-line bg-panel px-2.5 py-1 text-xs font-medium">
            어깨 톡 전송
          </button>
        </div>
        {buildingState.shoulderTaps.length > 0 ? <p className="text-xs text-fg-2">최근 전송: <strong>{buildingState.shoulderTaps[0]?.toName}</strong> — 전달 방식: <span>{buildingState.shoulderTaps[0]?.deliveryMode}</span></p> : null}
      </div>
    </div>
  );
}

export interface PersistentRoomTableCardProps {
  readonly buildingState: StudioVirtualOfficeBuildingState;
  readonly selectedRoomId: string;
  readonly onSelectedRoomChange: (roomId: string) => void;
  readonly selectedRoomTableSnapshot: {
    readonly roomNameKo: string;
    readonly occupantCount: number;
    readonly isPersistedWhileEmpty: boolean;
    readonly tableApps: readonly {
      readonly id: string;
      readonly episodeLabel: string;
      readonly titleKo: string;
      readonly pinnedByName: string;
      readonly stateSummaryKo: string;
    }[];
  } | null;
  readonly tableAppTitleDraft: string;
  readonly onTableAppTitleChange: (value: string) => void;
  readonly onPinTableApp: () => void;
  readonly onUnpinTableApp: (appId: string) => void;
}

export function PersistentRoomTableCard({
  buildingState,
  selectedRoomId,
  onSelectedRoomChange,
  selectedRoomTableSnapshot,
  tableAppTitleDraft,
  onTableAppTitleChange,
  onPinTableApp,
  onUnpinTableApp,
}: PersistentRoomTableCardProps) {
  return (
    <div className="space-y-3 rounded-lg border border-line bg-panel p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="text-xs font-semibold">영구 회의실 테이블 상태 (Teamflow Persistent Table Apps)</h4>
        <label className="text-xs">
          대상 룸{" "}
          <select
            aria-label="영구 테이블 조회 대상 룸"
            value={selectedRoomId}
            onChange={(e) => onSelectedRoomChange(e.target.value)}
            className="rounded border border-line bg-card px-2 py-0.5 text-xs"
          >
            {buildingState.rooms.map((r) => (
              <option key={r.id} value={r.id}>{r.nameKo}</option>
            ))}
          </select>
        </label>
      </div>
      {selectedRoomTableSnapshot ? (
        <div className="space-y-2 text-xs">
          <p className="text-fg-2">
            현재 재실 <strong>{selectedRoomTableSnapshot.occupantCount}명</strong> ·{" "}
            {selectedRoomTableSnapshot.isPersistedWhileEmpty
              ? "전원 퇴실 상태에서도 테이블 위 원고·검수표가 영구 보존 중이에요"
              : "참석자가 테이블 문서를 실시간 공유 중이에요"}
          </p>
          <div className="flex gap-1.5">
            <input
              type="text"
              aria-label="테이블에 새로 고정할 원고·문서 제목"
              value={tableAppTitleDraft}
              onChange={(e) => onTableAppTitleChange(e.target.value)}
              className="flex-1 rounded border border-line bg-card px-2 py-1 text-xs"
            />
            <button
              type="button"
              onClick={onPinTableApp}
              className="rounded border border-accent bg-accent-soft px-2.5 py-1 text-xs font-medium text-accent"
            >
              테이블에 문서 고정
            </button>
          </div>
          <ul className="space-y-1.5">
            {selectedRoomTableSnapshot.tableApps.map((app) => (
              <li key={app.id} className="flex items-center justify-between gap-2 rounded border border-line bg-card p-2">
                <div>
                  <strong>[{app.episodeLabel}] {app.titleKo}</strong>
                  <div className="text-xs text-fg-2">고정자: {app.pinnedByName} · {app.stateSummaryKo}</div>
                </div>
                <button
                  type="button"
                  onClick={() => onUnpinTableApp(app.id)}
                  className="rounded border border-line bg-panel px-2 py-0.5 text-xs"
                >
                  고정 해제
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}

export interface VoiceConeAndFloorChatCardProps {
  readonly currentSelfFloorId: StudioVirtualOfficeFloorId;
  readonly speakerHeadingDeg: number;
  readonly listenerX: number;
  readonly megaphoneActive: boolean;
  readonly voiceConeResult: {
    readonly distancePx: number;
    readonly gain: number;
    readonly inFrontCone: boolean;
  };
  readonly onSetSpeakerHeadingDeg: (deg: number) => void;
  readonly onAdvanceListenerX: () => void;
  readonly onToggleMegaphone: () => void;
  readonly chatScope: StudioFloorChatScope;
  readonly onChatScopeChange: (scope: StudioFloorChatScope) => void;
  readonly chatInputDraft: string;
  readonly onChatInputChange: (value: string) => void;
  readonly onChatKeyDown: (event: KeyboardEvent<HTMLInputElement>) => void;
  readonly onSendFloorChat: () => void;
  readonly visibleFloorChatMessages: readonly {
    readonly id: string;
    readonly scope: string;
    readonly authorName: string;
    readonly text: string;
  }[];
}

export function VoiceConeAndFloorChatCard({
  currentSelfFloorId,
  speakerHeadingDeg,
  listenerX,
  megaphoneActive,
  voiceConeResult,
  onSetSpeakerHeadingDeg,
  onAdvanceListenerX,
  onToggleMegaphone,
  chatScope,
  onChatScopeChange,
  chatInputDraft,
  onChatInputChange,
  onChatKeyDown,
  onSendFloorChat,
  visibleFloorChatMessages,
}: VoiceConeAndFloorChatCardProps) {
  return (
    <div className="space-y-3 rounded-lg border border-line bg-panel p-3">
      <h4 className="text-xs font-semibold">지향성 음성 콘(Directional Voice Cone) & 다층 분리 채팅</h4>
      <div className="space-y-2 rounded border border-line bg-card p-2.5 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span>화자 시선 각도: <strong className="tabular-nums">{speakerHeadingDeg}°</strong> · 청자 거리: <strong className="tabular-nums">{voiceConeResult.distancePx}px</strong></span>
          <span className="rounded border border-line bg-panel px-2 py-0.5 font-semibold tabular-nums">
            최종 음향 게인: {Math.round(voiceConeResult.gain * 100)}% ({voiceConeResult.inFrontCone ? "정면 콘 내부" : "후방 감쇠 적용"})
          </span>
        </div>
        <SpatialSoundIsolationConeSvg
          headingDeg={speakerHeadingDeg}
          distancePx={voiceConeResult.distancePx}
          gainPct={Math.round(voiceConeResult.gain * 100)}
          inFrontCone={voiceConeResult.inFrontCone}
          megaphoneActive={megaphoneActive}
        />
        <div className="flex flex-wrap gap-1.5">
          <button type="button" onClick={() => onSetSpeakerHeadingDeg(0)} className="rounded border border-line bg-panel px-2 py-1 text-xs">정면 응시 (0°)</button>
          <button type="button" onClick={() => onSetSpeakerHeadingDeg(180)} className="rounded border border-line bg-panel px-2 py-1 text-xs">뒤돌아보기 (180° 후방 감쇠)</button>
          <button type="button" onClick={onAdvanceListenerX} className="rounded border border-line bg-panel px-2 py-1 text-xs">청자 거리 이동 ({listenerX}px)</button>
          <button type="button" onClick={onToggleMegaphone} className="rounded border border-accent bg-accent-soft px-2 py-1 text-xs text-accent">
            {megaphoneActive ? "메가폰 방송 끄기" : "메가폰 전체 방송 켜기"}
          </button>
        </div>
      </div>

      <div className="space-y-2 rounded border border-line bg-card p-2.5 text-xs">
        <div className="flex items-center justify-between">
          <label htmlFor="floor-chat-scope" className="font-medium">층·룸 스코프 채팅 ({currentSelfFloorId.toUpperCase()})</label>
          <select
            id="floor-chat-scope"
            value={chatScope}
            onChange={(e) => onChatScopeChange(e.target.value as StudioFloorChatScope)}
            className="rounded border border-line bg-panel px-2 py-0.5 text-xs"
          >
            <option value="room">현재 방음 룸 전용</option>
            <option value="floor">현재 층(Floor) 전체</option>
            <option value="building-announcement">전 층 빌딩 공지</option>
          </select>
        </div>
        <div className="flex gap-1.5">
          <input
            type="text"
            aria-label="층별 스코프 채팅 입력"
            placeholder="메시지 입력 (한글 조합 중 Enter 안전 보호)"
            value={chatInputDraft}
            onChange={(e) => onChatInputChange(e.target.value)}
            onKeyDown={onChatKeyDown}
            className="flex-1 rounded border border-line bg-panel px-2 py-1 text-xs"
          />
          <button type="button" onClick={onSendFloorChat} className="rounded border border-line bg-panel px-2.5 py-1 text-xs font-medium">전송</button>
        </div>
        <ul className="space-y-1 text-xs">
          {visibleFloorChatMessages.slice(0, 3).map((msg) => (
            <li key={msg.id} className="rounded border border-line bg-panel px-2 py-1">
              <strong>[{msg.scope}] {msg.authorName}:</strong> {msg.text}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

export interface ScreenShareGridCardProps {
  readonly screenShareSlots: StudioVirtualOfficeEnterpriseState["screenShareSlots"];
  readonly maxSlots: number;
  readonly newShareTitleDraft: string;
  readonly onNewShareTitleChange: (value: string) => void;
  readonly onAddScreenShareSlot: () => void;
  readonly onMoveLaserPointer: (slotId: string, nextX: number, nextY: number) => void;
  readonly onStopScreenShareSlot: (slotId: string) => void;
}

export function ScreenShareGridCard({
  screenShareSlots,
  maxSlots,
  newShareTitleDraft,
  onNewShareTitleChange,
  onAddScreenShareSlot,
  onMoveLaserPointer,
  onStopScreenShareSlot,
}: ScreenShareGridCardProps) {
  return (
    <div className="space-y-3 rounded-lg border border-line bg-panel p-3">
      <div className="flex items-center justify-between">
        <h4 className="text-xs font-semibold">다중 화면 동시 비교 그리드 (최대 {maxSlots}화면 · 레이저 포인터 동기화)</h4>
        <span className="rounded border border-line bg-card px-2 py-0.5 text-xs tabular-nums">
          활성 스트림: {screenShareSlots.length}/{maxSlots}
        </span>
      </div>
      <div className="flex gap-1.5">
        <input
          type="text"
          aria-label="추가할 화면 공유 스트림 제목"
          value={newShareTitleDraft}
          onChange={(e) => onNewShareTitleChange(e.target.value)}
          className="flex-1 rounded border border-line bg-card px-2 py-1 text-xs"
        />
        <button type="button" onClick={onAddScreenShareSlot} className="rounded border border-accent bg-accent-soft px-2.5 py-1 text-xs font-medium text-accent">동시 화면 추가</button>
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        {screenShareSlots.map((slot) => (
          <article key={slot.slotId} className="space-y-1.5 rounded border border-line bg-card p-2.5 text-xs">
            <div className="flex items-center justify-between">
              <strong>{slot.streamTitleKo}</strong>
              <span className="rounded border border-line px-1.5 py-0.5 text-xs">{slot.resolutionLabel}</span>
            </div>
            <p className="text-xs text-fg-2">
              발표자: {slot.presenterName} · 레이저 포인터:{" "}
              <span className="tabular-nums">({slot.laserPointer.xNorm}, {slot.laserPointer.yNorm})</span> by {slot.laserPointer.pointerOwnerName}
            </p>
            <div className="flex gap-1">
              <button
                type="button"
                onClick={() => onMoveLaserPointer(slot.slotId, slot.laserPointer.xNorm + 0.12, slot.laserPointer.yNorm + 0.08)}
                className="rounded border border-line bg-panel px-2 py-0.5 text-xs"
              >
                레이저 포인터 지시
              </button>
              <button
                type="button"
                onClick={() => onStopScreenShareSlot(slot.slotId)}
                className="rounded border border-line bg-panel px-2 py-0.5 text-xs"
              >
                공유 종료
              </button>
            </div>
          </article>
        ))}
      </div>
    </div>
  );
}

export interface WeeklyPulseInsightCardProps {
  readonly weeklyPulse: {
    readonly deepFocusHours: number;
    readonly meetingHours: number;
    readonly focusToMeetingRatio: number;
    readonly aiMinutesSaved: number;
    readonly recommendationKo: string;
  };
}

export function WeeklyPulseInsightCard({ weeklyPulse }: WeeklyPulseInsightCardProps) {
  return (
    <div className="space-y-3 rounded-lg border border-line bg-panel p-3">
      <h4 className="text-xs font-semibold">주간 워크 인사이트 & 집중 작화 밸런스 (SoWork `04 Insights` · Kumospace Analytics)</h4>
      <dl className="grid grid-cols-2 gap-2 text-xs">
        <div className="rounded border border-line bg-card p-2.5"><dt className="text-fg-2">주간 딥 포커스(집중 작화) 시간</dt><dd className="text-sm font-semibold tabular-nums">{weeklyPulse.deepFocusHours}시간</dd></div>
        <div className="rounded border border-line bg-card p-2.5"><dt className="text-fg-2">주간 실시간 회의 시간</dt><dd className="text-sm font-semibold tabular-nums">{weeklyPulse.meetingHours}시간</dd></div>
        <div className="rounded border border-line bg-card p-2.5"><dt className="text-fg-2">집중 대 회의 비율 (Focus/Meeting)</dt><dd className="text-sm font-semibold tabular-nums">{weeklyPulse.focusToMeetingRatio}배</dd></div>
        <div className="rounded border border-line bg-card p-2.5"><dt className="text-fg-2">AI 에이전트 절감 시간</dt><dd className="text-sm font-semibold tabular-nums">{weeklyPulse.aiMinutesSaved}분 절감</dd></div>
      </dl>
      <p className="rounded border border-line bg-card p-2.5 text-xs text-fg-2">{weeklyPulse.recommendationKo}</p>
    </div>
  );
}
