import type { ParticipationQuestion } from "./participation-questions";

/** 직접 답한 팀 상황이며 계정 수나 실측 성과로 취급하지 않는다. */
export const TEAM_COLLABORATION_QUESTIONS: readonly ParticipationQuestion[] = [
  {
    id: "teamSize", kind: "single", ko: "지금 함께 제작하는 인원은 몇 명인가요?", en: "How many people currently create together?",
    options: [
      { value: "solo", ko: "혼자 제작해요", en: "I create alone" },
      { value: "2-3", ko: "2–3명", en: "2–3 people" },
      { value: "4-6", ko: "4–6명", en: "4–6 people" },
      { value: "7-10", ko: "7–10명", en: "7–10 people" },
      { value: "11-plus", ko: "11명 이상", en: "11 or more people" },
      { value: "forming", ko: "아직 팀을 준비 중이에요", en: "Still forming a team" },
    ],
    hint: { ko: "실제로 함께 제작하는 사람을 기준으로 골라 주세요. 계정이나 초대 인원에서 자동으로 가져오지 않아요.", en: "Choose the people who actually create together. This is not filled from accounts or invitations." },
  },
  {
    id: "collaborationTools", kind: "multi", ko: "수정 의견과 승인본을 어떻게 주고받나요?", en: "How do you exchange feedback and approved work?",
    options: [
      { value: "chat", ko: "메신저·채팅", en: "Messaging or chat" },
      { value: "email", ko: "이메일", en: "Email" },
      { value: "shared-drive", ko: "공유 폴더·드라이브", en: "Shared folders or drives" },
      { value: "spreadsheet", ko: "표·문서", en: "Spreadsheets or documents" },
      { value: "project-tool", ko: "제작·프로젝트 관리 도구", en: "Production or project tools" },
      { value: "in-person", ko: "구두·대면", en: "Verbal or in person" },
      { value: "none", ko: "아직 주고받지 않아요", en: "Not exchanging work yet" },
    ],
  },
  {
    id: "collaborationPain", kind: "single", ko: "협업에서 가장 자주 막히는 부분은 어디인가요?", en: "What most often holds up collaboration?",
    options: [
      { value: "version-confusion", ko: "최신본·승인본 찾기", en: "Finding the latest or approved version" },
      { value: "unclear-feedback", ko: "수정 위치·내용 파악", en: "Understanding where and what to change" },
      { value: "approval-delay", ko: "검수·승인 기다리기", en: "Waiting for review or approval" },
      { value: "handoff-context", ko: "다음 담당자에게 다시 설명하기", en: "Explaining the work again at handoff" },
      { value: "role-ownership", ko: "담당·결정권 확인", en: "Knowing who owns the task or decision" },
      { value: "none", ko: "현재 큰 어려움은 없어요", en: "No major difficulty right now" },
      { value: "unsure", ko: "아직 잘 모르겠어요", en: "Not sure yet" },
    ],
  },
  {
    id: "handoffWait", kind: "single", ko: "평소 수정본 제출부터 다음 담당자의 인수까지 얼마나 걸리나요?", en: "How long does it usually take from revision submission to the next person's acceptance?",
    options: [
      { value: "under-hour", ko: "1시간 미만", en: "Less than an hour" },
      { value: "same-day", ko: "1시간 이상, 24시간 미만", en: "1 hour to less than 24 hours" },
      { value: "one-two-days", ko: "24시간 이상, 3일 미만", en: "24 hours to less than 3 days" },
      { value: "three-plus-days", ko: "3일 이상", en: "3 days or longer" },
      { value: "unknown", ko: "기록이 없어 모르겠어요", en: "No record to estimate from" },
      { value: "not-applicable", ko: "아직 인계한 적이 없어요", en: "No handoffs yet" },
    ],
    hint: { ko: "최근 회차를 떠올린 대략적인 답변이에요. 서비스에서 측정한 시간과 구분해 보관해요.", en: "This is your estimate for a recent episode. It is kept separately from times measured in the service." },
  },
  {
    id: "collaborationIntent", kind: "single", ko: "앞으로 2주 안에 실제 회차의 수정·승인·인계에 써 볼 계획이 있나요?", en: "Would you use this for a real episode's revisions, approval and handoff within two weeks?",
    options: [
      { value: "yes", ko: "실제 회차에 사용해 보고 싶어요", en: "I would like to use it for a real episode" },
      { value: "maybe", ko: "팀과 상의한 뒤 결정할게요", en: "I would decide after discussing it with the team" },
      { value: "no", ko: "지금은 계획이 없어요", en: "Not planning to right now" },
    ],
  },
];
