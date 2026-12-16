import type { ModuleOnboardingGuide } from "./module-onboarding-model";

/**
 * 주요 모듈 첫 진입 안내 카탈로그.
 * 여정 순서(기획·콘티 → 3D·소재 → 작화 → 검수·협업 → 출고)와 마켓·메시지를 담는다.
 * 단계 문구는 실제 화면 동작만 적는다. 없는 기능을 안내하지 않는다.
 */
export const MODULE_ONBOARDING_GUIDES: Readonly<Record<string, ModuleOnboardingGuide>> = {
  planning: {
    moduleId: "planning",
    version: 1,
    title: { ko: "기획·콘티 시작하기", en: "Start planning and storyboarding" },
    steps: [
      {
        id: "script",
        title: { ko: "원고부터 넣기", en: "Start with your script" },
        body: { ko: "대본을 붙여 넣으면 장면과 컷으로 나눠 줘요.", en: "Paste a script and it splits into scenes and cuts." },
      },
      {
        id: "approve-plan",
        title: { ko: "계획 먼저 확인", en: "Check the plan first" },
        body: { ko: "컷 계획을 승인한 뒤에만 생성이 시작돼요. 계획 단계는 비용이 들지 않아요.", en: "Generation starts only after you approve the cut plan. Planning costs nothing." },
      },
      {
        id: "lock-style",
        title: { ko: "그림체는 작품 단위", en: "Style is per work" },
        body: { ko: "그림체를 바꾸면 이미 그린 컷을 다시 그려야 해요. 시작할 때 정해 두세요.", en: "Changing the style means redrawing finished cuts. Set it at the start." },
      },
    ],
  },
  stage: {
    moduleId: "stage",
    version: 1,
    title: { ko: "3D·소재 무대 쓰기", en: "Use the 3D and asset stage" },
    steps: [
      {
        id: "place",
        title: { ko: "소재를 끌어다 놓기", en: "Drag assets in" },
        body: { ko: "빈 무대에 소재를 놓으면 그 자리에 배치돼요.", en: "Drop an asset on the empty stage to place it there." },
      },
      {
        id: "pose",
        title: { ko: "선택한 부위만 움직이기", en: "Move only what you select" },
        body: { ko: "관절을 잠그면 그 지점이 중심이 돼요. 잠금은 색 배지로 보여요.", en: "Lock a joint to make it the pivot. Locks show as color badges." },
      },
      {
        id: "camera",
        title: { ko: "카메라 각도 저장", en: "Save camera angles" },
        body: { ko: "정한 각도는 컷 배경으로 그대로 이어져요.", en: "Saved angles carry into cut backgrounds as-is." },
      },
    ],
  },
  drawing: {
    moduleId: "drawing",
    version: 1,
    title: { ko: "작화 화면 쓰기", en: "Use the drawing screen" },
    steps: [
      {
        id: "panels",
        title: { ko: "모바일 패널", en: "Mobile panels" },
        body: { ko: "손잡이를 위아래로 밀어 패널 크기를 바꾸고, 아래로 밀어 닫아요.", en: "Drag the handle to resize panels, swipe down to close." },
      },
      {
        id: "undo",
        title: { ko: "되돌리기", en: "Undo" },
        body: { ko: "실행 취소 버튼으로 획 단위로 되돌릴 수 있어요.", en: "Undo steps back stroke by stroke." },
      },
      {
        id: "lettering",
        title: { ko: "식자는 비용 없이", en: "Lettering is free" },
        body: { ko: "말풍선 배치와 글자 수정은 크레딧이 들지 않아요.", en: "Placing balloons and editing text costs no credits." },
      },
    ],
  },
  review: {
    moduleId: "review",
    version: 1,
    title: { ko: "검수·협업 시작하기", en: "Start review and collaboration" },
    steps: [
      {
        id: "inbox",
        title: { ko: "한곳에서 확인", en: "One inbox" },
        body: { ko: "담당 작업, 열린 검수, 인수인계를 이 화면에서 함께 봐요.", en: "Assigned work, open reviews and handoffs live here together." },
      },
      {
        id: "pins",
        title: { ko: "핀으로 짚어 말하기", en: "Comment with pins" },
        body: { ko: "컷 위에 핀을 찍으면 위치가 함께 전달돼요. 해결하면 핀 색이 바뀌어요.", en: "Pin a spot on a cut to attach the location. Resolved pins change color." },
      },
      {
        id: "approval",
        title: { ko: "승인은 기록으로", en: "Approval is recorded" },
        body: { ko: "승인한 사람, 버전, 시각이 자동으로 남아요.", en: "Who approved, which version and when are recorded automatically." },
      },
    ],
  },
  export: {
    moduleId: "export",
    version: 1,
    title: { ko: "출고 전 점검", en: "Check before export" },
    steps: [
      {
        id: "preflight",
        title: { ko: "규격 먼저 보기", en: "See the spec first" },
        body: { ko: "플랫폼 규격을 넘는 항목은 잘리기 전에 수치로 보여 줘요.", en: "Anything over the platform spec is shown in numbers before cropping." },
      },
      {
        id: "preview",
        title: { ko: "휴대폰 폭으로 미리보기", en: "Preview at phone widths" },
        body: { ko: "독자가 보는 세로 스크롤 그대로 확인할 수 있어요.", en: "Check the exact vertical scroll readers will see." },
      },
      {
        id: "provenance",
        title: { ko: "출처 표시 유지", en: "Provenance stays" },
        body: { ko: "AI 생성물 출처 표시는 내보낸 파일에도 남아요.", en: "AI provenance marks stay in exported files." },
      },
    ],
  },
  market: {
    moduleId: "market",
    version: 1,
    title: { ko: "소재 마켓 둘러보기", en: "Browse the asset market" },
    steps: [
      {
        id: "license",
        title: { ko: "권리 범위 확인", en: "Check the license" },
        body: { ko: "소재마다 쓸 수 있는 범위가 카드에 적혀 있어요.", en: "Each asset card states where you may use it." },
      },
      {
        id: "library",
        title: { ko: "내 보관함으로", en: "Into your library" },
        body: { ko: "담은 소재는 작품 재료에서 바로 배치할 수 있어요.", en: "Saved assets can be placed straight from your work materials." },
      },
      {
        id: "billing",
        title: { ko: "결제는 아직 열지 않았어요", en: "Billing is not open yet" },
        body: { ko: "사업자등록 전이라 실결제는 받지 않아요. 무료 소재부터 써 보세요.", en: "Real payments are not accepted yet. Start with free assets." },
      },
    ],
  },
  messages: {
    moduleId: "messages",
    version: 1,
    title: { ko: "메시지함 쓰기", en: "Use your inbox" },
    steps: [
      {
        id: "tabs",
        title: { ko: "탭으로 나누기", en: "Tabs split the list" },
        body: { ko: "대화, 요청, 보관함을 탭으로 오가요.", en: "Move between chats, requests and archived with tabs." },
      },
      {
        id: "requests",
        title: { ko: "요청은 따로 확인", en: "Requests stay separate" },
        body: { ko: "처음 온 메시지는 요청 탭에서 수락한 뒤 대화가 시작돼요.", en: "First messages wait in Requests until you accept." },
      },
    ],
  },
};

export function moduleOnboardingGuide(moduleId: string): ModuleOnboardingGuide | null {
  return MODULE_ONBOARDING_GUIDES[moduleId] ?? null;
}
