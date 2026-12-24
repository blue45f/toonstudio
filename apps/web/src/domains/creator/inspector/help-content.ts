import { helpRecipeEnglishText } from "./help-recipe-english";

import type { StudioHelpCenterSection } from "../studio-help-center-channel";

export type StudioContextHelpView = "home" | "tool" | "troubleshooting";

export interface StudioContextHelpStep {
  readonly title: string;
  readonly body: string;
}

export interface StudioContextHelpFix {
  readonly symptom: string;
  readonly resolution: string;
}

export interface StudioContextHelpGuide {
  readonly id: string;
  readonly commandIds: readonly string[];
  readonly eyebrow: string;
  readonly title: string;
  readonly summary: string;
  readonly outcome: string;
  readonly steps: readonly StudioContextHelpStep[];
  readonly tips: readonly string[];
  readonly troubleshooting: readonly StudioContextHelpFix[];
  readonly relatedRecipeIds: readonly string[];
  readonly tutorialId?: string;
}

export type StudioHelpRecipeDestination =
  | {
      readonly type: "view";
      readonly label: string;
      readonly view: Exclude<StudioContextHelpView, "home">;
    }
  | {
      readonly type: "section";
      readonly label: string;
      readonly section: Exclude<StudioHelpCenterSection, "current-tool">;
    }
  | {
      readonly type: "command-search";
      readonly label: string;
    }
  | {
      readonly type: "manual";
      readonly label: string;
    };

export interface StudioHelpRecipe {
  readonly id: string;
  readonly title: string;
  readonly summary: string;
  readonly keywords: readonly string[];
  readonly checks: readonly StudioContextHelpStep[];
  readonly primaryAction: StudioHelpRecipeDestination;
  readonly secondaryAction?: StudioHelpRecipeDestination;
}

export const STUDIO_CONTEXT_HELP_GUIDES = [
  {
    id: "draw-with-pen",
    commandIds: ["tool.pen"],
    eyebrow: "그리기",
    title: "펜으로 안정적인 선 그리기",
    summary: "브러시 크기와 불투명도를 먼저 정하고, 짧게 시험 삼아 그어 필압과 보정을 확인해요.",
    outcome: "지금 캔버스와 입력 장치에서 선이 어떻게 나오는지 빠르게 확인할 수 있어요.",
    steps: [
      { title: "레이어와 색 확인", body: "그릴 레이어가 보이고 잠겨 있지 않은지, 전경색이 배경과 구분되는지 확인해요." },
      { title: "작게 시험하기", body: "짧은 선을 그어 크기, 불투명도, 필압 반응을 확인한 뒤 필요한 값만 조정해요." },
      { title: "긴 선은 나눠 그리기", body: "한 번에 완성하려 하기보다 형태를 잡는 선과 정리하는 선을 나누면 고치기가 쉬워요." },
    ],
    tips: ["너무 크게 확대하면 떨림이 실제보다 크게 보일 수 있어요.", "선이 늦게 따라오면 먼저 진단에서 입력 지연과 렌더러 상태를 확인하세요."],
    troubleshooting: [
      { symptom: "선이 보이지 않음", resolution: "레이어 표시와 잠금, 선택 영역, 현재 색의 알파 값을 차례로 확인하세요." },
      { symptom: "선이 끊기거나 늦음", resolution: "진단 화면에서 포인터 이벤트와 GPU 상태를 확인하고, 브러시 크기를 잠시 줄여 비교해 보세요." },
    ],
    relatedRecipeIds: ["stroke-not-visible", "canvas-lag"],
    tutorialId: "pen",
  },
  {
    id: "pixel-pen",
    commandIds: ["tool.pixel-pen"],
    eyebrow: "픽셀 작업",
    title: "픽셀 가장자리를 선명하게 유지하기",
    summary: "픽셀 펜은 흐림 없이 작은 단위로 고칠 때 좋아요. 실제 픽셀 경계를 보며 형태를 정리하세요.",
    outcome: "안티앨리어싱으로 흐려지지 않는 또렷한 픽셀 형태를 만들 수 있어요.",
    steps: [
      { title: "픽셀 격자 확인", body: "충분히 확대해 한 번 찍을 때 몇 픽셀이 칠해지는지 확인해요." },
      { title: "작은 크기부터 시작", body: "1~몇 픽셀 크기로 외곽선을 먼저 정리하고 필요한 부분만 넓혀요." },
      { title: "실제 배율 재확인", body: "중간중간 100% 보기로 돌아가 전체 인상을 확인해요." },
    ],
    tips: ["확대 화면의 매끄러움보다 100% 배율의 실루엣을 기준으로 판단하세요."],
    troubleshooting: [{ symptom: "가장자리가 흐려 보임", resolution: "픽셀 펜이 선택돼 있는지, 확대 화면의 보간 때문에 흐려 보이는 건 아닌지 구분해 확인하세요." }],
    relatedRecipeIds: ["stroke-not-visible"],
  },
  {
    id: "erase-cleanly",
    commandIds: ["tool.eraser"],
    eyebrow: "수정",
    title: "지우개로 형태를 깨끗하게 정리하기",
    summary: "큰 면을 먼저 지우고 작은 크기로 가장자리를 다듬으면 같은 곳을 여러 번 오가지 않아도 돼요.",
    outcome: "원래 형태는 지키면서 필요 없는 픽셀과 선을 차근차근 지울 수 있어요.",
    steps: [
      { title: "대상 레이어 확인", body: "지울 내용이 있는 레이어를 선택하고 잠금 상태를 확인해요." },
      { title: "큰 영역부터 제거", body: "넓은 부분을 알맞은 크기로 먼저 지운 뒤, 외곽선 근처에서는 크기를 줄여요." },
      { title: "투명 영역 점검", body: "배경색을 바꾸거나 레이어를 숨겨 남은 픽셀이 없는지 확인해요." },
    ],
    tips: ["되돌리기를 반복하기보다 지우개 크기를 먼저 줄이는 편이 빨라요."],
    troubleshooting: [{ symptom: "지워지지 않음", resolution: "레이어 잠금과 퀵 마스크를 확인하고, 편집 대상이 벡터나 텍스트 객체는 아닌지 보세요." }],
    relatedRecipeIds: ["stroke-not-visible", "missing-object"],
    tutorialId: "eraser",
  },
  {
    id: "fill-closed-area",
    commandIds: ["tool.fill"],
    eyebrow: "채색",
    title: "빈틈 없이 영역 채우기",
    summary: "경계의 작은 틈과 레이어 상태를 확인한 뒤, 작은 영역부터 채워 결과를 확인해요.",
    outcome: "원하는 경계 안쪽만 빠르게 채우고, 색이 새는 원인도 쉽게 찾을 수 있어요.",
    steps: [
      { title: "경계 닫기", body: "채울 영역을 확대해 선 사이에 작은 틈이나 투명한 픽셀이 없는지 확인해요." },
      { title: "작은 영역 시험", body: "복잡한 면 전체보다 작은 닫힌 영역에서 먼저 채워 봐요." },
      { title: "허용 범위 조정", body: "가장자리가 남거나 색이 넘칠 때만 허용 범위와 틈 보정 값을 조금씩 바꿔요." },
    ],
    tips: ["선 레이어를 복제해 두고 채색하면 되돌리기 쉬워요.", "색이 넘치는 건 대개 경계에 틈이 있거나 참조 레이어가 맞지 않아서예요."],
    troubleshooting: [
      { symptom: "캔버스 전체가 채워짐", resolution: "확대해 경계가 끊긴 곳을 찾아 닫은 뒤 다시 채워 보세요." },
      { symptom: "가장자리에 흰 틈이 남음", resolution: "허용 범위와 가장자리 확장 값을 한 단계씩 올리며 비교하세요." },
    ],
    relatedRecipeIds: ["fill-leaks", "missing-object"],
    tutorialId: "fill",
  },
  {
    id: "smart-shape",
    commandIds: ["tool.smart-shape"],
    eyebrow: "도형",
    title: "스마트 도형을 정확하게 만들기",
    summary: "대략적인 형태를 먼저 만들고, 핸들과 속성에서 수치와 모서리를 조정하는 순서가 가장 빨라요.",
    outcome: "몇 번이고 고칠 수 있는 깔끔한 도형을 만들고 다른 요소와 정렬할 수 있어요.",
    steps: [
      { title: "기본 형태 만들기", body: "캔버스에서 원하는 크기와 비율에 가깝게 드래그해요." },
      { title: "핸들로 형태 보정", body: "선택 핸들과 도형 속성으로 크기, 회전, 모서리 값을 조정해요." },
      { title: "정렬 상태 확인", body: "확대와 축소를 번갈아 보며 주변 요소와 간격이 고른지 확인해요." },
    ],
    tips: ["여러 개 쓸 도형은 완성한 뒤 복사하면 같은 편집을 반복하지 않아도 돼요."],
    troubleshooting: [{ symptom: "도형이 선택되지 않음", resolution: "선택 도구로 바꾼 뒤 레이어 잠금과 선택 영역을 확인하세요." }],
    relatedRecipeIds: ["missing-object", "selection-confusing"],
    tutorialId: "smart-shape",
  },
  {
    id: "blend-with-smudge",
    commandIds: ["tool.smudge"],
    eyebrow: "블렌딩",
    title: "스머지로 색 경계 부드럽게 연결하기",
    summary: "낮은 강도와 작은 크기로 시작해 색의 흐름을 따라 짧게 움직이면 질감이 덜 뭉개져요.",
    outcome: "색 경계를 자연스럽게 잇고 원래 명암은 그대로 지킬 수 있어요.",
    steps: [
      { title: "낮은 강도로 시작", body: "한 번 움직일 때 색을 너무 많이 끌고 가지 않게 강도를 낮게 설정해요." },
      { title: "형태 방향 따라가기", body: "면의 굴곡과 빛의 방향을 따라 짧은 획을 겹쳐요." },
      { title: "원본 질감 되살리기", body: "필요하면 마지막에 작은 브러시로 중요한 가장자리와 질감을 다시 넣어요." },
    ],
    tips: ["길게 왔다 갔다 문지르면 색이 탁해질 수 있어요. 짧게 나누세요."],
    troubleshooting: [{ symptom: "색이 지나치게 뭉개짐", resolution: "되돌린 뒤 강도와 브러시 크기를 낮추고 더 짧게 문지르세요." }],
    relatedRecipeIds: ["canvas-lag"],
    tutorialId: "smudge",
  },
  {
    id: "wet-mix",
    commandIds: ["tool.wet-mix"],
    eyebrow: "블렌딩",
    title: "습식 혼합으로 자연스러운 색 만들기",
    summary: "섞을 두 색을 조금씩만 묻히고, 중간색을 확인하며 차근차근 섞어요.",
    outcome: "색이 탁해지지 않게 하면서 그림 같은 중간색과 경계를 만들 수 있어요.",
    steps: [
      { title: "두 색의 비율 확인", body: "작은 영역에서 어느 색이 더 많이 끌려오는지 먼저 확인해요." },
      { title: "중간색 쌓기", body: "한 방향으로 짧게 반복해 중간색을 만들고, 반대 방향으로는 되도록 문지르지 않아요." },
      { title: "경계 다시 세우기", body: "섞다가 흐려진 중요한 부분은 원래 색과 작은 브러시로 다시 살려요." },
    ],
    tips: ["새 레이어나 복제 레이어에서 시험하면 원본과 빠르게 비교할 수 있어요."],
    troubleshooting: [{ symptom: "전체가 회색·갈색으로 탁해짐", resolution: "되돌린 뒤 한 번에 섞는 색 수와 문지르는 횟수를 줄이세요." }],
    relatedRecipeIds: ["canvas-lag"],
    tutorialId: "wet-mix",
  },
  {
    id: "dodge-burn",
    commandIds: ["tool.dodge-burn"],
    eyebrow: "명암",
    title: "닷지·번으로 명암을 안전하게 보정하기",
    summary: "낮은 강도로 넓게 여러 번 쌓고, 중간 배율에서 전체 대비를 자주 확인해요.",
    outcome: "입체감은 살리면서 하이라이트가 하얗게 날아가거나 그림자가 뭉개지는 것을 줄일 수 있어요.",
    steps: [
      { title: "낮은 강도 선택", body: "한 번에 세게 하기보다 여러 번 쌓을 수 있게 약한 값에서 시작해요." },
      { title: "빛 방향 통일", body: "장면의 빛 방향과 면의 굴곡을 따라 넓게 칠해요." },
      { title: "전체 대비 확인", body: "100%와 맞춤 보기를 오가며 부분 보정이 지나치지 않은지 확인해요." },
    ],
    tips: ["복제 레이어에서 작업하면 전후 비교와 강도 조절이 쉬워요."],
    troubleshooting: [{ symptom: "색이 뜨거나 검게 뭉침", resolution: "강도를 낮추고 더 큰 브러시로 여러 번 나눠 칠하세요." }],
    relatedRecipeIds: ["missing-object"],
    tutorialId: "dodge-burn",
  },
  {
    id: "liquify",
    commandIds: ["tool.liquify"],
    eyebrow: "변형",
    title: "리퀴파이로 형태를 자연스럽게 보정하기",
    summary: "큰 형태를 낮은 강도로 먼저 움직이고, 작은 크기로 세부를 정리해요.",
    outcome: "윤곽의 흐름은 지키면서 비율과 실루엣을 조금씩 고칠 수 있어요.",
    steps: [
      { title: "큰 형태부터", body: "넓은 크기와 낮은 강도로 전체 실루엣부터 조정해요." },
      { title: "짧게 밀기", body: "한 번에 멀리 끌기보다 짧게 여러 번 밀어 왜곡을 조절해요." },
      { title: "세부 복원", body: "작은 크기로 눈, 입, 모서리처럼 눈에 띄는 부분을 다시 정리해요." },
    ],
    tips: ["원본 레이어를 복제해 두면 너무 비틀어졌을 때 빠르게 되돌릴 수 있어요."],
    troubleshooting: [{ symptom: "주변 픽셀까지 휘어짐", resolution: "브러시 크기와 강도를 낮추고 변형 범위를 더 작게 나누세요." }],
    relatedRecipeIds: ["missing-object", "canvas-lag"],
  },
  {
    id: "quick-mask",
    commandIds: ["select.quick-mask"],
    eyebrow: "선택",
    title: "퀵 마스크로 복잡한 선택 영역 다듬기",
    summary: "선택 범위를 마스크처럼 칠하고 지우면서 가장자리를 직접 다듬어요.",
    outcome: "머리카락이나 소품 틈처럼 자동 선택이 놓치는 복잡한 영역도 꼼꼼하게 선택할 수 있어요.",
    steps: [
      { title: "선택 범위 표시", body: "퀵 마스크를 켜면 선택에 들어간 곳과 빠진 곳이 색 오버레이로 보여요." },
      { title: "브러시로 보정", body: "경계를 확대하고 작은 브러시와 지우개로 넣을 곳과 뺄 곳을 정리해요." },
      { title: "선택으로 복귀", body: "퀵 마스크를 끄고 선택 테두리와 빠진 곳을 다시 확인해요." },
    ],
    tips: ["경계가 복잡할수록 큰 브러시로 내부를 채운 뒤 작은 브러시로 외곽을 정리하세요."],
    troubleshooting: [{ symptom: "그리기 결과가 캔버스에 남지 않음", resolution: "퀵 마스크가 켜져 있으면 칠한 내용이 그림이 아니라 선택 범위에 들어가요. 퀵 마스크를 끄고 다시 그리세요." }],
    relatedRecipeIds: ["stroke-not-visible", "selection-confusing"],
    tutorialId: "quick-mask",
  },
  {
    id: "pan-canvas",
    commandIds: ["tool.hand"],
    eyebrow: "탐색",
    title: "캔버스를 빠르게 이동하기",
    summary: "일반 마우스에서도 휠로 세로, Shift+휠로 가로로 이동해요. 스페이스나 휠 버튼을 누른 채 드래그하면 어느 방향으로든 화면을 옮길 수 있어요.",
    outcome: "그리기 흐름을 끊지 않고 세로 웹툰과 넓은 작업 영역을 빠르게 둘러볼 수 있어요.",
    steps: [
      { title: "세로·가로 이동", body: "휠로 위아래를 이동하고, 좌우로 이동할 때는 Shift를 누른 채 휠을 굴려요." },
      { title: "자유 이동", body: "스페이스를 누른 채 캔버스를 드래그하거나, 이동으로 설정한 휠 버튼을 누른 채 원하는 방향으로 드래그해요." },
      { title: "전체 위치 확인", body: "필요하면 맞춤 보기로 캔버스에서 지금 위치를 다시 확인해요." },
    ],
    tips: ["휠 동작을 브러시 크기로 바꿨다면 Shift+휠은 크기를 5px씩 조절해요. 이때는 스페이스나 휠 버튼을 누른 채 드래그해 이동하세요."],
    troubleshooting: [{ symptom: "캔버스 대신 객체가 움직임", resolution: "스페이스나 휠 버튼을 먼저 누른 채 드래그하세요. 마우스 설정에서 휠 버튼 동작이 이동인지도 확인하세요." }],
    relatedRecipeIds: ["lost-on-canvas", "shortcut-conflict"],
  },
  {
    id: "select-object",
    commandIds: ["tool.select"],
    eyebrow: "선택",
    title: "객체를 정확하게 선택하고 이동하기",
    summary: "레이어 잠금과 선택 영역을 먼저 확인하고, 클릭이나 드래그로 대상을 선택해요.",
    outcome: "객체가 겹쳐 있어도 원하는 요소를 골라 안전하게 옮기고 정렬할 수 있어요.",
    steps: [
      { title: "잠금 상태 확인", body: "레이어 패널에서 대상 레이어가 보이고 잠겨 있지 않은지 확인해요." },
      { title: "작은 이동으로 검증", body: "선택한 뒤 아주 조금 움직여 맞는 객체인지 확인하고, 아니면 바로 되돌려요." },
      { title: "여러 객체는 단계적으로", body: "한 번에 모두 잡기보다 기준이 되는 객체를 먼저 고른 뒤 선택을 넓혀요." },
    ],
    tips: ["여러 개가 겹쳐 고르기 어렵다면 레이어 패널에서 대상을 먼저 찾는 편이 정확해요."],
    troubleshooting: [{ symptom: "클릭해도 선택되지 않음", resolution: "레이어 잠금과 표시 여부, 선택 영역, 퀵 마스크 상태를 확인하세요." }],
    relatedRecipeIds: ["missing-object", "selection-confusing"],
  },
  {
    id: "marquee-and-lasso",
    commandIds: ["tool.marquee-rect", "tool.marquee-ellipse", "tool.lasso"],
    eyebrow: "선택",
    title: "선택 영역을 빠르게 만들고 다듬기",
    summary: "큰 범위를 먼저 잡고, 선택 모드와 퀵 마스크로 필요한 부분만 다듬어요.",
    outcome: "편집할 범위를 정해 두면 이동, 삭제, 채색할 때 실수가 줄어요.",
    steps: [
      { title: "형태에 맞는 도구 선택", body: "직사각형, 타원, 자유 형태 중 대상 윤곽에 가장 가까운 방식을 골라요." },
      { title: "넉넉하게 시작", body: "경계 안쪽을 놓치지 않게 넉넉히 잡은 뒤, 뺄 영역을 정리해요." },
      { title: "경계 검사", body: "확대해 빠지거나 넘친 곳이 없는지 확인하고, 복잡한 부분은 퀵 마스크로 다듬어요." },
    ],
    tips: ["선택 테두리가 보이지 않더라도 선택이 남아 있을 수 있으니 동작 전 상태 표시를 확인하세요."],
    troubleshooting: [{ symptom: "채우기나 보정이 일부에만 됨", resolution: "전에 만든 선택 영역이 남아 있는지 확인하고, 필요하면 선택을 해제하세요. 브러시로 긋는 선은 선택 영역에서 잘리지 않아요." }],
    relatedRecipeIds: ["stroke-not-visible", "selection-confusing"],
  },
  {
    id: "transform-object",
    commandIds: ["tool.transform"],
    eyebrow: "변형",
    title: "크기와 회전을 안전하게 조정하기",
    summary: "대상을 고르고 조금씩 바꿔 본 뒤 주변 요소와 비율이 맞는지 확인해요.",
    outcome: "원치 않는 왜곡 없이 위치, 크기, 회전을 차근차근 조정할 수 있어요.",
    steps: [
      { title: "대상 검증", body: "선택 영역과 레이어 패널에서 변형할 객체가 맞는지 확인해요." },
      { title: "한 속성씩 조정", body: "위치, 크기, 회전을 한꺼번에 크게 바꾸지 말고 하나씩 바꿔 비교해요." },
      { title: "확정 전 전체 보기", body: "맞춤 보기로 바꿔 주변 요소와 비율, 정렬을 확인한 뒤 확정해요." },
    ],
    tips: ["복잡한 변형은 원본을 복제해 두고 적용하면 비교하고 되돌리기 쉬워요."],
    troubleshooting: [{ symptom: "원하지 않은 객체가 변형됨", resolution: "바로 취소하고, 레이어 패널에서 대상을 직접 선택한 뒤 다시 시작하세요." }],
    relatedRecipeIds: ["missing-object", "selection-confusing"],
  },
  {
    id: "crop-canvas",
    commandIds: ["tool.crop"],
    eyebrow: "자르기",
    title: "그림과 페이지를 따로 자르기",
    summary: "자르기 도구는 고른 그림 한 장만 잘라요. 페이지는 설정 패널의 «페이지» 탭에 있는 «페이지 자르기·늘리기»에서 잘라요.",
    outcome: "그림에서 필요 없는 부분을 덜어 내거나, 페이지를 원하는 쪽으로 줄이고 늘릴 수 있어요.",
    steps: [
      { title: "그림 자르기", body: "그림 레이어를 고르고 자르기 도구를 누른 뒤, 틀을 맞추고 적용해요." },
      { title: "페이지 자르기", body: "페이지 크기를 적고 기준점을 고르거나, 요소를 고른 채 «선택에 맞춰 자르기»를 눌러요." },
      { title: "밖으로 나간 요소 확인", body: "페이지 밖으로 나간 요소는 지워지지 않고 남아요. 무엇이 나가는지 누르기 전에 알려 줘요." },
    ],
    tips: ["위나 왼쪽을 늘리려면 기준점을 아래나 오른쪽으로 골라요. 그림이 그쪽에 붙어 있고 반대쪽이 늘어나요."],
    troubleshooting: [{ symptom: "필요한 요소가 페이지 밖으로 나감", resolution: "되돌리기를 누르거나 페이지를 다시 늘리세요. 요소는 원고에 그대로 남아 있어요." }],
    relatedRecipeIds: ["save-and-recovery", "export-result"],
  },
  {
    id: "sample-color",
    commandIds: ["tool.eyedropper"],
    eyebrow: "색상",
    title: "캔버스에서 정확한 색 추출하기",
    summary: "색을 찍을 지점을 충분히 확대하고, 찍은 뒤 전경색이 바뀌었는지 확인해요.",
    outcome: "그림에 이미 쓴 색을 다시 써서 색을 통일할 수 있어요.",
    steps: [
      { title: "샘플 지점 확대", body: "경계 색이 섞이지 않게 원하는 색의 안쪽을 충분히 크게 확대해요." },
      { title: "색 찍기", body: "스포이드로 한 번 찍고 전경색 표시가 바뀌었는지 확인해요." },
      { title: "시험 삼아 긋기", body: "짧게 그어 찍은 색이 주변 색과 맞는지 확인해요." },
    ],
    tips: ["반투명한 가장자리보다 불투명한 안쪽 픽셀을 찍어야 원하는 색을 얻기 쉬워요."],
    troubleshooting: [{ symptom: "원하는 색보다 탁함", resolution: "반투명한 경계나 효과가 들어간 픽셀은 피하고, 안쪽에서 다시 찍으세요." }],
    relatedRecipeIds: ["stroke-not-visible"],
  },
  {
    id: "add-comment",
    commandIds: ["tool.comment"],
    eyebrow: "협업",
    title: "고칠 곳에 분명하게 코멘트 남기기",
    summary: "코멘트 핀에 위치, 요청, 완료 조건을 함께 적어야 다른 사람이 바로 움직일 수 있어요.",
    outcome: "애매한 피드백이 줄고, 장면별로 무엇을 고쳤는지 빠르게 확인할 수 있어요.",
    steps: [
      { title: "정확한 위치 선택", body: "고칠 객체나 픽셀을 가리지 않으면서 무엇을 가리키는지 분명한 곳에 핀을 둬요." },
      { title: "할 일 위주로 쓰기", body: "지금 문제, 바라는 변경, 끝났다고 볼 기준을 한 메시지에 짧게 적어요." },
      { title: "해결 상태 바꾸기", body: "수정이 끝나면 결과를 확인한 뒤 코멘트 상태를 정리해요." },
    ],
    tips: ["‘이상해요’ 대신 ‘말풍선을 오른쪽 16px 이동’처럼 확인 가능한 요청을 적으세요."],
    troubleshooting: [{ symptom: "코멘트 위치가 어긋남", resolution: "지금 페이지와 확대율을 확인하고, 대상 가까이에 새 핀을 만들어 비교하세요." }],
    relatedRecipeIds: ["collaboration-state", "missing-object"],
  },
] as const satisfies readonly StudioContextHelpGuide[];

const GUIDE_BY_COMMAND = new Map<string, StudioContextHelpGuide>(
  STUDIO_CONTEXT_HELP_GUIDES.flatMap((guide) =>
    guide.commandIds.map((commandId) => [commandId, guide] as const),
  ),
);

export function getStudioContextHelpGuide(
  commandId: string | null | undefined,
): StudioContextHelpGuide | null {
  if (!commandId) return null;
  return GUIDE_BY_COMMAND.get(commandId) ?? null;
}

export const STUDIO_HELP_RECIPES = [
  {
    id: "stroke-not-visible",
    title: "선이나 지우개 결과가 보이지 않아요",
    summary: "도구를 의심하기 전에 레이어, 퀵 마스크, 색 상태를 차례로 확인하세요.",
    keywords: ["펜", "브러시", "선", "안그려짐", "지우개", "입력", "퀵마스크"],
    checks: [
      { title: "레이어", body: "지금 레이어가 보이는지, 잠겨 있지 않은지, 맞는 페이지에 있는지 확인해요." },
      { title: "퀵 마스크", body: "켜져 있으면 그은 선이 그림이 아니라 선택 범위에 들어가요. 꺼서 일반 편집으로 돌아와요." },
      { title: "도구와 색", body: "현재 도구, 크기, 불투명도, 전경색 알파 값을 확인하고 짧게 시험 삼아 그어 봐요." },
    ],
    primaryAction: { type: "view", label: "현재 도구 확인", view: "tool" },
    secondaryAction: { type: "section", label: "입력 진단 열기", section: "diagnostics" },
  },
  {
    id: "fill-leaks",
    title: "채우기가 밖으로 새거나 가장자리가 남아요",
    summary: "경계 틈과 허용 범위를 따로 확인하면 여러 번 눌러 보지 않고도 원인을 찾을 수 있어요.",
    keywords: ["채우기", "버킷", "누수", "틈", "경계", "흰선", "허용범위"],
    checks: [
      { title: "경계 확대", body: "선이 만나는 모서리와 좁은 통로를 확대해 투명한 틈이 있는지 확인해요." },
      { title: "작은 영역 시험", body: "문제가 다시 생기는 작은 닫힌 영역에서 먼저 채워 보며 비교해요." },
      { title: "한 값씩 변경", body: "허용 범위와 가장자리 확장을 한꺼번에 바꾸지 말고 하나씩 조정해요." },
    ],
    primaryAction: { type: "view", label: "채우기 가이드 보기", view: "tool" },
    secondaryAction: { type: "command-search", label: "채우기 설정 찾기" },
  },
  {
    id: "selection-confusing",
    title: "일부 영역만 편집되거나 선택이 이상해요",
    summary: "남아 있는 선택이나 퀵 마스크는 화면에서 놓치기 쉬운데, 편집 범위를 막고 있을 수 있어요.",
    keywords: ["선택", "라쏘", "마키", "퀵마스크", "일부", "범위", "테두리"],
    checks: [
      { title: "선택 표시", body: "선택 테두리와 상태 표시에서 선택이 남아 있는지 확인해요." },
      { title: "퀵 마스크", body: "퀵 마스크가 켜져 있다면 꺼서 일반 편집 상태로 돌아와요." },
      { title: "레이어 범위", body: "지금 편집 대상이 원하는 레이어와 객체인지 레이어 패널에서 확인해요." },
    ],
    primaryAction: { type: "view", label: "선택 도구 가이드", view: "tool" },
    secondaryAction: { type: "command-search", label: "선택 해제 찾기" },
  },
  {
    id: "missing-object",
    title: "객체나 레이어가 사라진 것처럼 보여요",
    summary: "지워졌다고 단정하기 전에 표시 여부, 잠금, 순서, 페이지, 캔버스 위치를 확인하세요.",
    keywords: ["레이어", "객체", "사라짐", "안보임", "가시성", "잠금", "페이지"],
    checks: [
      { title: "레이어 상태", body: "눈 아이콘, 잠금, 불투명도, 상위 그룹의 표시 여부를 확인해요." },
      { title: "쌓임 순서", body: "다른 객체나 배경 뒤로 숨었는지 레이어 순서를 확인해요." },
      { title: "위치와 페이지", body: "맞춤 보기로 캔버스 전체를 보고, 지금 페이지가 맞는지 확인해요." },
    ],
    primaryAction: { type: "command-search", label: "레이어 명령 찾기" },
    secondaryAction: { type: "section", label: "복구 기록 확인", section: "recovery" },
  },
  {
    id: "lost-on-canvas",
    title: "확대하다 작업 위치를 잃었어요",
    summary: "캔버스 맞춤 보기와 손 도구로 지금 위치를 빠르게 다시 잡아요.",
    keywords: ["확대", "축소", "줌", "캔버스", "손도구", "위치", "길잃음"],
    checks: [
      { title: "맞춤 보기", body: "캔버스 전체가 보이는 보기 명령으로 위치를 다시 잡아요." },
      { title: "중앙으로 이동", body: "스페이스를 누른 채 드래그해 작업 영역을 화면 가운데로 옮겨요." },
      { title: "적정 배율", body: "세부 작업 전에 한 단계 낮은 배율에서 주변을 확인해요." },
    ],
    primaryAction: { type: "view", label: "손 도구 가이드", view: "tool" },
    secondaryAction: { type: "command-search", label: "보기 명령 찾기" },
  },
  {
    id: "canvas-lag",
    title: "선이 늦거나 캔버스가 버벅여요",
    summary: "입력 문제인지 렌더링 문제인지 먼저 가린 뒤, 큰 브러시, 캔버스, 효과를 하나씩 바꿔 비교하세요.",
    keywords: ["느림", "버벅", "지연", "렉", "성능", "gpu", "입력", "렌더링"],
    checks: [
      { title: "진단 캡처", body: "문제가 생긴 상태 그대로 입력, 렌더러, GPU 진단 정보를 먼저 확인해요." },
      { title: "작은 조건 비교", body: "브러시 크기나 캔버스 배율을 낮춰 입력 지연이 달라지는지 비교해요." },
      { title: "효과 분리", body: "무거운 효과나 레이어 여러 개를 잠시 숨겨 무엇이 느리게 만드는지 찾아요." },
    ],
    primaryAction: { type: "section", label: "시스템 진단 열기", section: "diagnostics" },
    secondaryAction: { type: "section", label: "버그 보고 준비", section: "bug-report" },
  },
  {
    id: "save-and-recovery",
    title: "저장 결과가 의심되거나 이전 상태로 돌아가고 싶어요",
    summary: "같은 작업을 다시 하기 전에 복구 후보와 지금 저장 상태를 확인하세요.",
    keywords: ["저장", "복구", "자동저장", "초안", "버전", "되돌리기", "유실"],
    checks: [
      { title: "현재 상태 보존", body: "가능하면 지금 상태를 별도 버전으로 남겨 더 잃지 않게 해요." },
      { title: "복구 후보 비교", body: "시간과 페이지 정보로 가장 최근의 정상 후보를 찾아요." },
      { title: "복구 후 검증", body: "페이지 수, 레이어, 최근 수정 내용을 확인한 뒤 작업을 이어가요." },
    ],
    primaryAction: { type: "section", label: "복구 센터 열기", section: "recovery" },
    secondaryAction: { type: "manual", label: "사용자 설명서 보기" },
  },
  {
    id: "shortcut-conflict",
    title: "단축키가 기억나지 않거나 예상과 다르게 동작해요",
    summary: "입력칸에 포커스가 있는지, 브라우저 단축키와 겹치는지 가리고, 명령 검색에서 지금 연결된 키를 확인하세요.",
    keywords: ["단축키", "키보드", "shortcut", "충돌", "명령", "f1"],
    checks: [
      { title: "포커스 위치", body: "텍스트 입력칸이나 검색창에 포커스가 있으면 캔버스 단축키가 동작하지 않을 수 있어요." },
      { title: "명령 검색", body: "F1에서 기능 이름을 검색해 명령과 표시된 단축키를 확인해요." },
      { title: "브라우저 충돌", body: "브라우저가 먼저 가로채는 조합인지 확인하고, 메뉴에서 같은 기능을 실행해 봐요." },
    ],
    primaryAction: { type: "command-search", label: "명령 검색 열기" },
    secondaryAction: { type: "manual", label: "단축키 설명서 보기" },
  },
  {
    id: "terminology-gap",
    title: "다른 편집기에서 쓰던 기능 이름을 찾기 어려워요",
    summary: "다른 편집기에서 쓰던 이름을 한국어나 영어로 검색하면 ToonStudio 명령으로 이어 줘요.",
    keywords: ["용어", "동의어", "포토샵", "클립스튜디오", "영어", "기능이름", "검색"],
    checks: [
      { title: "용어 사전", body: "알고 있는 제품명이나 기능 이름으로 동의어를 찾아요." },
      { title: "명령 검색", body: "찾은 ToonStudio 용어를 F1 명령 검색에 넣어 실행할 수 있는 기능인지 확인해요." },
      { title: "현재 도구 비교", body: "지금 고른 도구의 다른 이름과 관련 명령을 함께 확인해요." },
    ],
    primaryAction: { type: "section", label: "용어 사전 열기", section: "terminology" },
    secondaryAction: { type: "command-search", label: "명령 검색 열기" },
  },
  {
    id: "export-result",
    title: "내보낸 파일의 크기나 여백, 선명도가 달라요",
    summary: "출력 형식, 캔버스 크기, 자르기 범위, 투명 배경을 하나씩 확인하세요.",
    keywords: ["내보내기", "다운로드", "export", "해상도", "여백", "투명", "품질"],
    checks: [
      { title: "캔버스 범위", body: "자르기 범위와 페이지 크기에 필요 없는 여백이 들어가지 않았는지 확인해요." },
      { title: "출력 설정", body: "파일 형식, 배율, 배경 투명도, 품질 옵션이 용도에 맞는지 확인해요." },
      { title: "실제 크기 검증", body: "받은 파일을 100% 배율로 열어, 편집기의 확대 화면과 따로 비교해요." },
    ],
    primaryAction: { type: "command-search", label: "다운로드 명령 찾기" },
    secondaryAction: { type: "manual", label: "사용자 설명서 보기" },
  },
  {
    id: "collaboration-state",
    title: "협업자의 변경이나 코멘트 상태가 맞지 않아 보여요",
    summary: "지금 프로젝트, 페이지, 온라인 상태를 확인하고, 문제가 생긴 상황을 기록해 둔 뒤 진단하세요.",
    keywords: ["협업", "동기화", "코멘트", "커서", "변경", "온라인", "충돌"],
    checks: [
      { title: "같은 범위 확인", body: "두 사람이 같은 프로젝트와 페이지를 보고 있는지 먼저 확인해요." },
      { title: "새 변경 비교", body: "작은 변경 하나를 시험 삼아 만들고, 양쪽 화면에 언제 반영되는지 확인해요." },
      { title: "재현 정보 보존", body: "시간, 페이지, 작업 순서, 진단 정보를 함께 남겨 동기화 문제를 추적해요." },
    ],
    primaryAction: { type: "section", label: "시스템 진단 열기", section: "diagnostics" },
    secondaryAction: { type: "section", label: "버그 보고 작성", section: "bug-report" },
  },
] as const satisfies readonly StudioHelpRecipe[];

const normalizeSearchText = (value: string) =>
  value
    .normalize("NFKC")
    .toLocaleLowerCase("ko-KR")
    .replace(/[^0-9a-z가-힣]+/g, " ")
    .trim();

export function filterStudioHelpRecipes(query: string): readonly StudioHelpRecipe[] {
  const tokens = normalizeSearchText(query).split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return STUDIO_HELP_RECIPES;

  return STUDIO_HELP_RECIPES.filter((recipe) => {
    const haystack = normalizeSearchText(
      [
        recipe.title,
        recipe.summary,
        ...recipe.keywords, helpRecipeEnglishText(recipe.id),
        ...recipe.checks.flatMap((check) => [check.title, check.body]),
      ].join(" "),
    );
    return tokens.every((token) => haystack.includes(token));
  });
}

export function getStudioHelpRecipe(recipeId: string): StudioHelpRecipe | null {
  return STUDIO_HELP_RECIPES.find((recipe) => recipe.id === recipeId) ?? null;
}
