export interface Office2dMeetingAgendaItem {
  readonly id: string;
  readonly textKo: string;
  readonly done: boolean;
  readonly ownerNameKo: string;
}

export interface Office2dMeetingParticipantStatus {
  readonly memberId: string;
  readonly handRaised: boolean;
  readonly speaking: boolean;
}

export interface Office2dMeetingDecisionNote {
  readonly id: string;
  readonly summaryKo: string;
  readonly spotlightCut: string;
  readonly pinnedAtLabel: string;
}

export interface Office2dMeetingSessionState {
  readonly agenda: readonly Office2dMeetingAgendaItem[];
  readonly selfSpeaking: boolean;
  readonly selfHandRaised: boolean;
  readonly participants: readonly Office2dMeetingParticipantStatus[];
  readonly spotlightSharing: boolean;
  readonly spotlightCutLabel: string;
  readonly pinnedDecisions: readonly Office2dMeetingDecisionNote[];
}

export const OFFICE2D_SPOTLIGHT_CUT_OPTIONS: readonly string[] = Object.freeze([
  "42화 14컷 선화",
  "42화 19컷 배경 3D 조명",
  "42화 08컷 식자 말풍선",
  "42화 03컷 콘티 동선",
]);

export function createInitialOffice2dMeetingSession(): Office2dMeetingSessionState {
  return {
    agenda: [
      { id: "ag-conti", textKo: "42화 3컷 콘티 동선 점검", done: true, ownerNameKo: "서연 작가" },
      { id: "ag-tone", textKo: "주인공 표정·눈빛 톤 통일", done: false, ownerNameKo: "도윤 작가" },
      { id: "ag-bg3d", textKo: "배경 3D 조명 기준선 확정", done: false, ownerNameKo: "민지 PD" },
    ],
    selfSpeaking: false,
    selfHandRaised: false,
    participants: [
      { memberId: "mate-pd", handRaised: false, speaking: true },
      { memberId: "mate-conti", handRaised: true, speaking: false },
      { memberId: "mate-lineart", handRaised: false, speaking: false },
    ],
    spotlightSharing: false,
    spotlightCutLabel: OFFICE2D_SPOTLIGHT_CUT_OPTIONS[0]!,
    pinnedDecisions: [],
  };
}

export function toggleMeetingAgendaItem(
  state: Office2dMeetingSessionState,
  agendaId: string,
): Office2dMeetingSessionState {
  return {
    ...state,
    agenda: state.agenda.map((item) => (item.id === agendaId ? { ...item, done: !item.done } : item)),
  };
}

export function addMeetingAgendaItem(
  state: Office2dMeetingSessionState,
  textKo: string,
  ownerNameKo = "나",
): Office2dMeetingSessionState {
  const clean = textKo.trim();
  if (!clean) return state;
  return {
    ...state,
    agenda: [
      ...state.agenda,
      { id: `ag-${state.agenda.length + 1}-${clean.length}`, textKo: clean, done: false, ownerNameKo },
    ],
  };
}

export function toggleSelfHandRaise(state: Office2dMeetingSessionState): Office2dMeetingSessionState {
  return { ...state, selfHandRaised: !state.selfHandRaised };
}

export function toggleSelfSpeaking(state: Office2dMeetingSessionState): Office2dMeetingSessionState {
  const nextSpeaking = !state.selfSpeaking;
  return {
    ...state,
    selfSpeaking: nextSpeaking,
    selfHandRaised: nextSpeaking ? false : state.selfHandRaised,
  };
}

export function setMeetingSpotlightCut(
  state: Office2dMeetingSessionState,
  cutLabel: string,
  sharing = state.spotlightSharing,
): Office2dMeetingSessionState {
  return {
    ...state,
    spotlightCutLabel: cutLabel,
    spotlightSharing: sharing,
  };
}

export function toggleMeetingSpotlightShare(state: Office2dMeetingSessionState): Office2dMeetingSessionState {
  return {
    ...state,
    spotlightSharing: !state.spotlightSharing,
  };
}

export function pinMeetingDecisionRecap(
  state: Office2dMeetingSessionState,
  remainingTimerClock: string,
): Office2dMeetingSessionState {
  const completed = state.agenda.filter((a) => a.done).map((a) => a.textKo);
  const open = state.agenda.filter((a) => !a.done).map((a) => a.textKo);
  const completedPart = completed.length ? `완료 ${completed.length}건(${completed.slice(0, 2).join(", ")})` : "안건 확인 중";
  const openPart = open.length ? ` · 후속: ${open[0]}` : " · 모든 안건 완료";
  const summaryKo = `[${state.spotlightCutLabel}] ${completedPart}${openPart}`;
  const note: Office2dMeetingDecisionNote = {
    id: `decision-${state.pinnedDecisions.length + 1}`,
    summaryKo,
    spotlightCut: state.spotlightCutLabel,
    pinnedAtLabel: `타이머 ${remainingTimerClock}`,
  };
  return {
    ...state,
    pinnedDecisions: [note, ...state.pinnedDecisions].slice(0, 5),
  };
}
