/**
 * 기존 AI 생성 도구·범용 협업 툴과 ToonStudio의 협업·승인 구조 비교 및
 * 30초 예시 원고 체험 시뮬레이션 정본 데이터.
 *
 * - 체험 시뮬레이션의 회차·인물·상태는 모두 예시 데이터이며 실제 운영 실적과 분리한다.
 * - 과장 수식이나 허위 수치를 넣지 않고 실제 구현된 제작·검수·인계 구조만 기술한다.
 */

export interface BilingualCopy {
  readonly ko: string;
  readonly en: string;
}

export type CollabCompareMode = "toonstudio" | "legacy";

export interface AiCollabMatrixRow {
  readonly id: string;
  readonly stage: BilingualCopy;
  readonly aiTools: BilingualCopy;
  readonly genericTools: BilingualCopy;
  readonly toonstudio: BilingualCopy;
  readonly proofTag: BilingualCopy;
}

export interface CollabWalkthroughStep {
  readonly id: "submit" | "pin-review" | "approve" | "handoff";
  readonly stepNumber: number;
  readonly shortLabel: BilingualCopy;
  readonly title: BilingualCopy;
  readonly toonstudio: {
    readonly headline: BilingualCopy;
    readonly detail: BilingualCopy;
    readonly previousApprovalStatus: BilingualCopy;
    readonly currentRevisionStatus: BilingualCopy;
    readonly blockingQuestions: number;
    readonly provenanceState: BilingualCopy;
    readonly handoffState: BilingualCopy;
    readonly statusTone: "info" | "warn" | "good";
  };
  readonly legacy: {
    readonly headline: BilingualCopy;
    readonly detail: BilingualCopy;
    readonly riskLabel: BilingualCopy;
    readonly fileLabel: BilingualCopy;
    readonly chatNote: BilingualCopy;
  };
}

export const AI_COLLAB_MATRIX_ROWS: readonly AiCollabMatrixRow[] = [
  {
    id: "intake-provenance",
    stage: { ko: "1. AI·3D 컷 반입과 출처 기록", en: "1. AI & 3D Cut Intake + Provenance" },
    aiTools: {
      ko: "프롬프트별 단발 PNG를 생성할 뿐 회차·컷 번호나 팀 원고 타임라인과 이어지지 않아요.",
      en: "Generates isolated single-cut PNGs detached from episode timelines and panel numbers.",
    },
    genericTools: {
      ko: "공유 폴더에 수동 업로드하고 AI 사용 여부·상업 권리를 채팅 메모로 따로 확인해요.",
      en: "Requires manual folder uploads while checking AI disclosure and rights in separate chats.",
    },
    toonstudio: {
      ko: "2D 작화·3D 배경·AI 보조 패스를 같은 회차 컷에 묶고 AI 개입·권리 기록을 원고에 함께 저장해요.",
      en: "Binds 2D ink, 3D sets, and AI-assisted passes to the episode cut with provenance and rights attached.",
    },
    proofTag: { ko: "출처·권리 메타 고정", en: "Provenance bound" },
  },
  {
    id: "pin-review",
    stage: { ko: "2. 컷 좌표 핀 수정 지시", en: "2. Pinned Cut Revision Requests" },
    aiTools: {
      ko: "다시 생성(리롤) 중심이라 특정 말풍선·명암·소품을 짚는 팀 수정 스레드가 없어요.",
      en: "Built around prompt re-rolls with no team thread pinned to balloons, lighting, or props.",
    },
    genericTools: {
      ko: "캡처 이미지를 메신저에 올려 구두로 설명하다 보니 수정 위치가 엇갈리거나 누락돼요.",
      en: "Screenshots pasted into chat threads lose panel coordinates and drop revision items.",
    },
    toonstudio: {
      ko: "원고 컷 좌표에 핀을 꽂아 수정 요청·차단 질문으로 나누고 미해결 건수를 작업 큐에 연동해요.",
      en: "Pins coordinates directly on the panel as revision requests or blocking questions tracked in the queue.",
    },
    proofTag: { ko: "차단 질문 미해결 추적", en: "Blocking pin tracking" },
  },
  {
    id: "version-approval",
    stage: { ko: "3. 수정본별 버전 고정 승인", en: "3. Revision-Bound Approval" },
    aiTools: {
      ko: "선화·채색·배경·PD 역할별 검수 단계나 승인 시점 스냅샷 개념이 없어요.",
      en: "Offers no role-based review stages or immutable approval snapshots per cut.",
    },
    genericTools: {
      ko: "파일을 덮어쓰고 나면 채팅방의 예전 'OK'가 새 수정본 승인처럼 오해되기 쉬워요.",
      en: "Overwriting files in shared drives blurs whether an older chat 'OK' covers the new upload.",
    },
    toonstudio: {
      ko: "승인은 특정 제출본에 고정돼요. 새 수정본이 올라오면 이전 승인은 보존 기록으로 분리되고 재승인이 필요해요.",
      en: "Approvals lock to a specific revision; a new upload separates prior approval as preserved history.",
    },
    proofTag: { ko: "이전 승인 자동 분리", en: "Preserved vs current" },
  },
  {
    id: "handoff-acceptance",
    stage: { ko: "4. 다음 공정 인계와 인수 수락", en: "4. Stage Handoff & Acceptance" },
    aiTools: {
      ko: "콘티→선화→채색→대사 넣기→출고 공정 상태와 다음 담당자 인수 확인 기능이 없어요.",
      en: "No pipeline stages or explicit handoff confirmation across storyboard, ink, color, and lettering.",
    },
    genericTools: {
      ko: "'드라이브에 올렸어요' 메시지만 남아 다음 담당자가 실제로 받았는지·최신본인지 알기 어려워요.",
      en: "Chat notices like 'uploaded' never confirm whether the next artist accepted the right file.",
    },
    toonstudio: {
      ko: "작업 → 제출 → 검수·승인 → 전달·출고 4단계 상태와 다음 담당자의 명시적 인수 수락을 남겨요.",
      en: "Tracks work → submit → review/approve → handoff with explicit next-owner acceptance records.",
    },
    proofTag: { ko: "명시적 인수 수락", en: "Explicit acceptance" },
  },
  {
    id: "release-gate",
    stage: { ko: "5. 출고 전 차단 조건·권리 검증", en: "5. Pre-Release Gate & Rights Check" },
    aiTools: {
      ko: "연재처 세로 스크롤 규격·팀 저작권·AI 표시 점검을 모두 외부 수작업에 맡겨요.",
      en: "Leaves vertical-scroll platform specs, rights clearance, and AI disclosure to manual checklists.",
    },
    genericTools: {
      ko: "마감 직전 취합 과정에서 미승인 컷이나 권리 미확인 소재가 섞여 재업로드가 생겨요.",
      en: "Deadline merges risk mixing unapproved cuts or uncleared assets into the final upload.",
    },
    toonstudio: {
      ko: "미해결 차단 질문 0건, 현재본 PD 승인 완료, 권리·AI 출처 확인 통과 시에만 출고 후보로 확정해요.",
      en: "Clears release candidates only when blocking questions are zero, current revision is approved, and rights pass.",
    },
    proofTag: { ko: "실수 출고 사전 차단", en: "Release safety gate" },
  },
];

export const COLLAB_WALKTHROUGH_STEPS: readonly CollabWalkthroughStep[] = [
  {
    id: "submit",
    stepNumber: 1,
    shortLabel: { ko: "수정본 제출", en: "Submit revision" },
    title: { ko: "1단계 · 채색 담당자가 2차 수정본을 제출해요", en: "Step 1 · Colorist submits Revision 2" },
    toonstudio: {
      headline: {
        ko: "이전 1차 승인은 '보존 기록'으로 자동 분리되고 2차 수정본은 새로 검수 대기해요",
        en: "Prior Revision 1 approval moves to preserved history; Revision 2 enters fresh review",
      },
      detail: {
        ko: "1차본의 승인 도장을 새 수정본에 몰래 끌어다 쓰지 않아요. 컷 #4에 반입한 3D·AI 보조 배경 패스의 출처 기록도 제출본에 함께 묶여요.",
        en: "An older approval stamp never carries over silently. The 3D and AI-assisted background metadata on Panel #4 stays attached to this revision.",
      },
      previousApprovalStatus: { ko: "1차 승인: 보존 기록으로 분리", en: "Rev 1 approval: preserved only" },
      currentRevisionStatus: { ko: "2차 수정본 · PD 검수 대기", en: "Rev 2 · Waiting for PD review" },
      blockingQuestions: 0,
      provenanceState: { ko: "AI 보조 패스 1건 출처 기록됨", en: "1 AI-assisted pass logged" },
      handoffState: { ko: "승인 전 인계 잠금", en: "Handoff locked until approved" },
      statusTone: "info",
    },
    legacy: {
      headline: {
        ko: "공유 드라이브에 새 파일을 올렸지만 채팅방에는 1차본 'OK'가 그대로 남아 있어요",
        en: "A new PNG lands in Drive while the old 'OK' from Revision 1 still sits in chat",
      },
      detail: {
        ko: "AI 생성 툴에서 다시 뽑은 배경과 채색본을 수동 합쳐 올리는 사이, 팀원마다 '12화_최종2.png'와 '12화_최종_수정.png' 중 무엇이 기준인지 헷갈려요.",
        en: "After re-rolling a background in an AI tool and exporting manually, teammates lose track of which 'final' PNG is authoritative.",
      },
      riskLabel: { ko: "위험: 구버전 승인 오인·파일명 혼선", en: "Risk: stale approval & filename drift" },
      fileLabel: { ko: "12화_채색_최종_수정2_진짜.png", en: "ep12_color_final_edit2_real.png" },
      chatNote: { ko: "채팅 기록: '어제 1차본 OK 했으니 이대로 넘겨도 되나요?'", en: "Chat: 'Yesterday's pass was OK—can we ship this file?'" },
    },
  },
  {
    id: "pin-review",
    stepNumber: 2,
    shortLabel: { ko: "컷 핀 검수", en: "Pin review" },
    title: { ko: "2단계 · PD가 컷 #4에 핀 수정 요청과 차단 질문을 남겨요", en: "Step 2 · PD pins a blocking revision on Panel #4" },
    toonstudio: {
      headline: {
        ko: "컷 #4 좌표에 차단 질문 1건이 걸려, 해결 전까지 승인·출고로 넘어갈 수 없어요",
        en: "A blocking pin on Panel #4 prevents accidental approval or release until resolved",
      },
      detail: {
        ko: "PD가 컷 #4 창문 역광과 말풍선 여백 위치를 좌표 핀으로 지정해요. 담당자는 원고 안에서 바로 수정 영역을 확인하고 답변·재업로드해요.",
        en: "The PD marks the backlight contrast and balloon margin right on Panel #4 so the artist sees the exact coordinate without guessing.",
      },
      previousApprovalStatus: { ko: "1차 승인: 보존 기록으로 분리", en: "Rev 1 approval: preserved only" },
      currentRevisionStatus: { ko: "2차 수정본 · 수정 요청 진행 중", en: "Rev 2 · Changes requested" },
      blockingQuestions: 1,
      provenanceState: { ko: "AI 보조 패스 1건 · 상업 권리 확인됨", en: "1 AI pass · commercial rights verified" },
      handoffState: { ko: "차단 질문 1건 미해결로 인계 잠금", en: "Locked by 1 open blocking question" },
      statusTone: "warn",
    },
    legacy: {
      headline: {
        ko: "메신저 캡처와 텍스트 지시가 대화창 위로 밀려 수정 항목 하나가 빠져요",
        en: "Annotated chat screenshots scroll out of view and one note gets missed",
      },
      detail: {
        ko: "'4컷 왼쪽 배경 조금 어둡게, 대사 여백도' 같은 메시지가 다른 화차 대화와 섞여 채색 담당자가 말풍선 여백 요청을 놓친 채 재전송해요.",
        en: "Mixed episode chat threads bury the balloon margin request, forcing another full round of export and re-upload.",
      },
      riskLabel: { ko: "위험: 수정 위치 모호·피드백 누락", en: "Risk: ambiguous region & dropped note" },
      fileLabel: { ko: "스크린샷_2026_캡처_빨간펜.jpg (대화창 42줄 위)", en: "screenshot_redpen.jpg (42 messages up)" },
      chatNote: { ko: "채팅 기록: '아까 말씀하신 게 3컷 배경인가요 4컷 배경인가요?'", en: "Chat: 'Did you mean the Panel 3 or Panel 4 background?'" },
    },
  },
  {
    id: "approve",
    stepNumber: 3,
    shortLabel: { ko: "버전 고정 승인", en: "Locked approval" },
    title: { ko: "3단계 · 차단 질문 해결 후 PD가 현재본을 확정 승인해요", en: "Step 3 · Blocking pin resolves and PD approves current revision" },
    toonstudio: {
      headline: {
        ko: "차단 질문 0건 확인 뒤 2차 수정본에 PD 승인 영수증이 고정돼요",
        en: "With zero blocking questions, the PD locks an approval receipt to Revision 2",
      },
      detail: {
        ko: "마감 시간이 지나도 자동 승인하지 않아요. 실제 PD의 승인 시각·대상 버전·권리 점검 통과 여부가 원고 이력에 영구 기록돼요.",
        en: "Deadlines never auto-approve. The PD's timestamp, target revision, and rights clearance are recorded on the manuscript trail.",
      },
      previousApprovalStatus: { ko: "1차 승인: 보존 기록 유지", en: "Rev 1 approval: preserved history" },
      currentRevisionStatus: { ko: "2차 수정본 · PD 승인 완료", en: "Rev 2 · Approved by PD" },
      blockingQuestions: 0,
      provenanceState: { ko: "권리·AI 출처 점검 통과", en: "Rights & AI provenance passed" },
      handoffState: { ko: "대사 넣기·출고 공정으로 전달 준비 완료", en: "Ready to hand off to lettering" },
      statusTone: "good",
    },
    legacy: {
      headline: {
        ko: "이모지 반응 하나로 '승인된 셈' 치고 넘어가 나중에 책임 소재가 흐려져요",
        en: "A thumbs-up emoji stands in for approval with no record of which file it covered",
      },
      detail: {
        ko: "누가 어느 수정본을 최종 승인했는지 기록이 없어, 연재처 검수 반려가 나면 메신저 검색으로 30분씩 과거 대화를 뒤져요.",
        en: "When a publisher flags an error, the team wastes 30 minutes searching chat logs to see which file was approved.",
      },
      riskLabel: { ko: "위험: 승인 증빙 부재·재확인 지연", en: "Risk: no audit trail & slow rework" },
      fileLabel: { ko: "12화_최종_최최종_수정완료.psd", en: "ep12_final_final_done.psd" },
      chatNote: { ko: "채팅 기록: 👍 반응 1개 (어느 파일에 대한 승인인지 불분명)", en: "Chat: 1 thumbs-up reaction (unclear which upload)" },
    },
  },
  {
    id: "handoff",
    stepNumber: 4,
    shortLabel: { ko: "공정 인계 수락", en: "Handoff accepted" },
    title: { ko: "4단계 · 대사·출고 담당자가 승인본을 인수 수락해요", en: "Step 4 · Lettering owner explicitly accepts the approved cut" },
    toonstudio: {
      headline: {
        ko: "다음 담당자의 '인수 수락'이 기록되며 수정·승인·출고 사슬이 끊김 없이 이어져요",
        en: "Explicit next-owner acceptance closes the loop from revision to release",
      },
      detail: {
        ko: "대사·출고 담당자는 승인된 2차 수정본과 AI 출처·권리 점검표를 그대로 이어받아 인수 수락 버튼을 눌러요. 구버전으로 작업하는 실수가 사라져요.",
        en: "Lettering opens the exact approved Revision 2 with rights and AI disclosure already attached, eliminating work on stale files.",
      },
      previousApprovalStatus: { ko: "1차 승인: 보존 기록 유지", en: "Rev 1 approval: preserved history" },
      currentRevisionStatus: { ko: "2차 수정본 · 승인·출고 후보 확정", en: "Rev 2 · Approved release candidate" },
      blockingQuestions: 0,
      provenanceState: { ko: "연재처 출고·AI 표시 점검 완료", en: "Release & AI disclosure verified" },
      handoffState: { ko: "대사 작업 담당자 인수 수락 완료", en: "Accepted by lettering owner" },
      statusTone: "good",
    },
    legacy: {
      headline: {
        ko: "대사 작업 담당자가 예전 공유 폴더 링크로 작업해 마감 2시간 전 재작업이 터져요",
        en: "Lettering works on an older Drive folder link, triggering rework 2 hours before deadline",
      },
      detail: {
        ko: "인수 확인 절차가 없으니 전달자는 '보냈다'고 믿고, 다음 담당자는 어제 받은 파일에 대사를 얹어 마감 직전 원고를 다시 합쳐야 해요.",
        en: "Without explicit handoff acceptance, the sender assumes delivery while the next teammate letters yesterday's version.",
      },
      riskLabel: { ko: "위험: 구버전 기반 재작업·마감 지연", en: "Risk: stale-file rework & missed deadline" },
      fileLabel: { ko: "공유폴더 / 12화_구버전 (최신본과 분리됨)", en: "Shared Drive / ep12_old_folder" },
      chatNote: { ko: "채팅 기록: '어제 링크로 대사를 다 넣었는데 새 파일이 있었나요?'", en: "Chat: 'I already lettered yesterday's link—there was a newer file?'" },
    },
  },
];
