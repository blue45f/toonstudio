/**
 * Authored, offline-first help graph for the Studio.
 *
 * Command search answers “where is it?” and tutorials answer “show me the whole
 * workflow”. This graph fills the missing middle: what the current tool does,
 * the shortest safe path to a visible result, and how to recover when that path
 * does not work. Every article names only UI and behaviour that exists in the
 * product; execution stays with the command registry and StudioPage handlers.
 */

import { normalizeStudioSearchText, tokenizeStudioSearchQuery } from "../workspace/search-text";
import { guidedHelpEnglishText } from "./guided-help-english";

import type { StudioHelpCenterSection } from "../studio-help-center-channel";

export type StudioGuidedHelpCategory =
  | "start"
  | "drawing"
  | "selection"
  | "adjustment"
  | "workflow"
  | "recovery";

export interface StudioGuidedHelpStep {
  readonly title: string;
  readonly body: string;
}

export interface StudioGuidedHelpProblem {
  readonly title: string;
  readonly cause: string;
  readonly fix: string;
}

export type StudioGuidedHelpAction =
  | Readonly<{
      type: "command-search";
      label: string;
    }>
  | Readonly<{
      type: "support";
      label: string;
      section: Exclude<StudioHelpCenterSection, "current-tool">;
    }>
  | Readonly<{
      type: "manual";
      label: string;
    }>;

export interface StudioGuidedHelpArticle {
  readonly id: string;
  readonly commandId?: string;
  readonly category: StudioGuidedHelpCategory;
  readonly title: string;
  readonly eyebrow: string;
  readonly summary: string;
  readonly outcome: string;
  readonly steps: readonly StudioGuidedHelpStep[];
  readonly checks?: readonly string[];
  readonly tips?: readonly string[];
  readonly problems: readonly StudioGuidedHelpProblem[];
  readonly aliases: readonly string[];
  readonly relatedIds?: readonly string[];
  readonly tutorialIds?: readonly string[];
  readonly primaryAction: StudioGuidedHelpAction;
  readonly featured?: boolean;
}

export interface StudioGuidedHelpIntent {
  readonly id: string;
  readonly label: string;
  readonly description: string;
  readonly articleId: string;
}

const toolAction = (): StudioGuidedHelpAction => ({
  type: "command-search",
  label: "F1에서 기능·설정 찾기",
});

const ARTICLES: readonly StudioGuidedHelpArticle[] = [
  {
    id: "workflow.find-feature",
    category: "start",
    title: "기능·설정 찾기",
    eyebrow: "가장 빠른 출발점",
    summary: "메뉴를 외우지 않아도 F1 검색에서 기능, 설정, 패널, 튜토리얼을 한 번에 찾아요.",
    outcome: "찾은 항목이 어디 있는지, 지금 실행할 수 있는지 확인하고 바로 이동해요.",
    steps: [
      { title: "F1 누르기", body: "캔버스에 포커스가 있어도 기능·설정 찾기가 열려요." },
      { title: "익숙한 말로 검색", body: "ToonStudio에서 쓰는 이름은 물론, 다른 앱에서 쓰던 용어로도 찾을 수 있어요." },
      { title: "배지 확인 후 열기", body: "실행, 이동, 튜토리얼, 도움말 배지를 보면 항목이 어디로 이어지는지 알 수 있어요. Enter는 배지에 표시된 동작만 실행해요." },
    ],
    checks: ["텍스트를 편집하는 중에는 F1을 가로채지 않아요.", "범위를 좁혀 결과가 없으면 전체 범위에서는 몇 개가 나오는지 알려 줘요."],
    tips: ["기능 이름을 몰라도 ‘밝게’, ‘선택’, ‘배경 지우기’처럼 하고 싶은 일로 검색해 보세요."],
    problems: [
      { title: "검색 결과가 너무 적어요", cause: "검색 범위가 현재 패널로 좁혀져 있을 수 있어요.", fix: "범위를 ‘전체’로 바꾸거나 ‘전체에서 보기’를 누르세요." },
      { title: "항목이 ‘사용 불가’로 나와요", cause: "선택한 대상이나 지금 편집 상태가 그 명령을 쓸 조건에 맞지 않아요.", fix: "항목에 적힌 이유를 확인하세요. 캔버스에서 대상을 고르거나 하던 동작을 끝낸 뒤 다시 시도하세요." },
    ],
    aliases: ["검색", "명령 팔레트", "command palette", "actions", "quick actions", "도구 찾기"],
    relatedIds: ["workflow.shortcuts", "workflow.recovery"],
    primaryAction: toolAction(),
    featured: true,
  },
  {
    id: "workflow.shortcuts",
    category: "start",
    title: "단축키를 부담 없이 익히기",
    eyebrow: "작업 흐름 유지",
    summary: "전체 표를 외우기보다 자주 쓰는 도구와 기본 조작부터 검색해 확인해요.",
    outcome: "펜, 지우개, 되돌리기, 화면 이동처럼 자주 하는 조작을 손에 익혀요.",
    steps: [
      { title: "? 키로 단축키 열기", body: "기능 이름이나 키로 검색할 수 있는 단축키 도움말이 열려요." },
      { title: "기본 조작부터 확인", body: "선택과 이동, 화면 이동과 확대, 취소와 되돌리기처럼 어느 편집기에나 있는 조작부터 익혀요." },
      { title: "사용자 설정과 함께 보기", body: "앱 설정에서 단축키를 바꿨다면 도움말에도 바뀐 키가 보여요." },
    ],
    tips: ["그릴 때는 B, E, [와 ], ⌘Z 네 가지만 익혀도 작업이 훨씬 빨라져요."],
    problems: [
      { title: "표시된 키와 키보드가 달라요", cause: "운영체제나 키보드 배열에 따라 기호 위치가 다를 수 있어요.", fix: "앱 설정의 단축키에서 현재 배치를 확인하고 충돌이 있으면 원하는 키로 다시 지정하세요." },
    ],
    aliases: ["shortcut", "keyboard", "핫키", "키보드", "?"],
    relatedIds: ["workflow.find-feature", "tool.pen"],
    primaryAction: toolAction(),
    featured: true,
  },
  {
    id: "tool.pen",
    commandId: "tool.pen",
    category: "drawing",
    title: "펜으로 선 그리기",
    eyebrow: "현재 도구 가이드",
    summary: "브러시 프리셋, 굵기, 불투명도, 필압, 안정화를 맞춰 자유롭게 선을 그려요.",
    outcome: "손을 떼면 한 획이 저장되고 바로 다음 획을 이어 그릴 수 있어요.",
    steps: [
      { title: "펜 선택", body: "도구막대에서 펜을 고르거나 B 키를 눌러요." },
      { title: "굵기와 농도 맞추기", body: "하단 그리기 옵션에서 브러시 크기와 불투명도를 조절해요. [ 와 ] 키로 크기를 빠르게 바꿀 수 있어요." },
      { title: "짧은 시험선 긋기", body: "캔버스 가장자리에 짧게 그어 필압과 안정화를 확인한 뒤 본선을 그려요." },
    ],
    checks: ["선택한 레이어가 잠겨 있지 않은지 확인하세요.", "필압이 필요하면 브라우저가 펜 입력을 받고 있는지 확인하세요."],
    tips: ["떨림은 안정화를 조금씩 올려 잡으세요. 너무 높여 선이 늦게 따라오면 다시 낮춰 균형을 맞추세요.", "X 키로 주 색과 보조 색을 바꿀 수 있어요."],
    problems: [
      { title: "선이 그려지지 않아요", cause: "레이어가 잠겼거나, 퀵 마스크가 켜져 있거나, 색이 투명하거나, 입력이 막혀 있을 수 있어요.", fix: "레이어 잠금과 퀵 마스크(Q)를 확인하고, 현재 색의 불투명도를 올린 뒤 짧은 선으로 다시 시험하세요." },
      { title: "선이 너무 늦게 따라와요", cause: "안정화 값이 높거나, 브러시 엔진 설정이 기기에 비해 무거울 수 있어요.", fix: "안정화를 낮추고 단순한 프리셋으로 비교한 뒤 필요한 질감 옵션을 하나씩 다시 켜세요." },
    ],
    aliases: ["brush", "브러시", "붓", "ink", "연필", "pencil"],
    relatedIds: ["tool.eraser", "tool.eyedropper", "workflow.brush-studio"],
    tutorialIds: ["pen", "brush"],
    primaryAction: toolAction(),
    featured: true,
  },
  {
    id: "tool.eraser",
    commandId: "tool.eraser",
    category: "drawing",
    title: "지우개로 안전하게 다듬기",
    eyebrow: "현재 도구 가이드",
    summary: "획이나 이미지에서 지울 부분만 브러시 크기와 농도에 맞춰 지워요.",
    outcome: "손을 뗀 한 획씩 따로 되돌릴 수 있어요.",
    steps: [
      { title: "지우개 선택", body: "도구막대에서 지우개를 고르거나 E 키를 눌러요." },
      { title: "선보다 조금 크게 맞추기", body: "[ 와 ] 키나 그리기 옵션으로 지우개 크기를 맞춰요." },
      { title: "짧게 나누어 지우기", body: "길게 한 번에 지우기보다 짧게 나눠 지우면, 실수한 부분만 ⌘Z로 되돌리기 쉬워요." },
    ],
    tips: ["다시 그리려면 B 키로 바로 펜에 돌아갈 수 있어요.", "경계를 부드럽게 지우려면 불투명도를 낮추고 필압을 함께 쓰세요."],
    problems: [
      { title: "지웠는데 다시 보여요", cause: "겹쳐 있는 다른 레이어의 선이 보이거나, 비파괴 마스크를 편집하는 중일 수 있어요.", fix: "레이어 패널에서 눈 아이콘을 하나씩 꺼 실제 대상 레이어를 확인하세요." },
    ],
    aliases: ["erase", "rubber", "삭제", "지우기"],
    relatedIds: ["tool.pen", "workflow.layers"],
    tutorialIds: ["eraser"],
    primaryAction: toolAction(),
    featured: true,
  },
  {
    id: "tool.pixel-pen",
    commandId: "tool.pixel-pen",
    category: "drawing",
    title: "픽셀 펜으로 또렷하게 찍기",
    eyebrow: "현재 도구 가이드",
    summary: "안티앨리어싱 없이 문서 픽셀을 한 칸씩 채워 도트와 픽셀 아트를 만들어요.",
    outcome: "확대해도 가장자리가 흐려지지 않는 칸 단위 획이 그려져요.",
    steps: [
      { title: "픽셀 펜 선택", body: "도구막대에서 픽셀 펜을 고르고 작업 영역을 충분히 확대해요." },
      { title: "칸 크기 확인", body: "100% 이상 확대해 한 칸이 문서 픽셀 하나에 맞는지 확인해요." },
      { title: "짧은 획으로 형태 만들기", body: "모서리와 대각선은 한 칸씩 확인하며 찍고, 큰 면은 채우기 도구로 채워요." },
    ],
    checks: ["부드러운 브러시가 아니라 픽셀 펜 렌더 모드인지 확인하세요."],
    tips: ["캔버스를 돌렸거나 배율이 정수가 아니면 모양이 달라 보이기 쉬워요. 100% 배율로 자주 확인하세요."],
    problems: [
      { title: "가장자리가 흐려 보여요", cause: "보기 배율이 정수가 아니거나 브라우저 확대가 적용됐을 수 있어요.", fix: "캔버스를 100% 또는 정수 배율로 맞추고 결과를 다시 확인하세요." },
    ],
    aliases: ["pixel", "도트 펜", "pencil tool", "pixel brush", "도트"],
    relatedIds: ["tool.fill", "workflow.layers"],
    primaryAction: toolAction(),
  },
  {
    id: "tool.fill",
    commandId: "tool.fill",
    category: "drawing",
    title: "닫힌 영역 색 채우기",
    eyebrow: "현재 도구 가이드",
    summary: "선 안쪽을 찾아 한 번에 칠해요. 경계는 허용치, 틈 닫기, 참조 범위로 조절해요.",
    outcome: "클릭한 지점과 이어진 영역이 현재 색으로 채워져요.",
    steps: [
      { title: "채우기 선택", body: "도구막대에서 채우기를 고르거나 G 키를 눌러요." },
      { title: "경계 조건 맞추기", body: "선이 끊겼다면 틈 닫기를 올리고, 비슷한 색까지 채우려면 허용치를 조금씩 조절해요." },
      { title: "영역 안쪽 클릭", body: "경계선 말고 면 안쪽을 누르고 결과를 확인해요. 색이 새면 ⌘Z로 되돌린 뒤 값을 한 단계씩 바꿔요." },
    ],
    checks: ["픽셀 선택이 있으면 그 안에서만 채워져요.", "여러 레이어의 선을 경계로 쓸 때는 참조 범위를 확인하세요."],
    tips: ["작은 틈 하나 때문에 전체가 새면 허용치를 크게 올리기보다 틈 닫기를 먼저 조절하세요."],
    problems: [
      { title: "페이지 전체가 칠해졌어요", cause: "경계선이 열려 있거나, 지금 참조 범위에서 선을 찾지 못했어요.", fix: "⌘Z로 되돌린 뒤 틈 닫기와 참조 레이어를 확인하고 선 안쪽에서 다시 클릭하세요." },
      { title: "가장자리에 흰 테두리가 남아요", cause: "채움 확장이나 허용치가 선 아래까지 닿지 않았어요.", fix: "채움 확장을 조금 올리고 작은 구역에서 결과를 비교하세요." },
    ],
    aliases: ["paint bucket", "bucket", "페인트 버킷", "버킷", "flood fill", "색칠"],
    relatedIds: ["tool.pixel-pen", "tool.lasso", "workflow.layers"],
    tutorialIds: ["fill"],
    primaryAction: toolAction(),
    featured: true,
  },
  {
    id: "tool.smart-shape",
    commandId: "tool.smart-shape",
    category: "drawing",
    title: "스마트 도형으로 선 정리하기",
    eyebrow: "현재 도구 가이드",
    summary: "손으로 그린 선, 원, 사각형, 삼각형을 획 끝에서 잠깐 멈추면 알아보고 반듯하게 다듬어요.",
    outcome: "손맛은 살리면서 알아본 도형의 외곽을 정리해요.",
    steps: [
      { title: "스마트 도형 켜기", body: "펜 도구를 선택한 뒤 그리기 옵션에서 스마트 도형을 켜요." },
      { title: "한 획으로 그리기", body: "원이나 사각형은 되도록 닫힌 한 획으로 그리고, 시작점 근처까지 이어 주세요." },
      { title: "끝에서 잠깐 멈추기", body: "손을 떼기 전에 획 끝에서 잠깐 멈춰 미리보기를 확인한 뒤 놓아요." },
    ],
    tips: ["인식이 불안하면 크기를 키우고 꼭짓점 방향을 또렷하게 꺾어 보세요."],
    problems: [
      { title: "그냥 자유선으로 남아요", cause: "끝에서 멈춘 시간이 짧거나 모양이 닫히지 않았을 수 있어요.", fix: "끝점을 시작점 가까이 가져오고 미리보기가 나타날 때까지 잠깐 멈추세요." },
    ],
    aliases: ["QuickShape", "auto draw", "도형 보정", "shape recognition", "스마트 셰이프"],
    relatedIds: ["tool.pen", "workflow.comic-layout"],
    tutorialIds: ["smart-shape"],
    primaryAction: toolAction(),
  },
  {
    id: "tool.eyedropper",
    commandId: "tool.eyedropper",
    category: "drawing",
    title: "캔버스에서 색 가져오기",
    eyebrow: "현재 도구 가이드",
    summary: "캔버스에 보이는 색을 집어 그리기 색으로 써요.",
    outcome: "누른 지점의 색이 주 색이 되어 바로 그릴 수 있어요.",
    steps: [
      { title: "색 가져오기 선택", body: "도구막대에서 스포이드를 고르거나, 펜을 쓰는 중에 임시 색 가져오기 키를 눌러요." },
      { title: "원하는 지점 누르기", body: "색이 섞인 가장자리보다 색이 분명한 면 안쪽을 클릭해요." },
      { title: "주 색 확인", body: "색 표시가 바뀌었는지 확인하고 펜으로 돌아가 시험선을 그어요." },
    ],
    tips: ["Alt를 누른 채 클릭하면 펜 흐름을 끊지 않고 잠깐 색을 가져올 수 있어요."],
    problems: [
      { title: "원하는 색보다 탁해요", cause: "반투명한 가장자리나 위 레이어와 섞인 색을 집었을 수 있어요.", fix: "불투명한 면 안쪽을 다시 찍거나 레이어 표시를 잠깐 정리해 원본 색을 확인하세요." },
    ],
    aliases: ["eyedropper", "color picker", "스포이드", "색상 추출", "sample color"],
    relatedIds: ["tool.pen", "tool.wet-mix"],
    primaryAction: toolAction(),
  },
  {
    id: "tool.select",
    commandId: "tool.select",
    category: "selection",
    title: "객체 선택하고 옮기기",
    eyebrow: "현재 도구 가이드",
    summary: "캔버스 요소를 골라 이동, 크기 변경, 정렬 같은 다음 편집을 적용할 대상을 정해요.",
    outcome: "선택 테두리와 핸들이 나타나고, 속성 패널이 그 요소의 속성으로 바뀌어요.",
    steps: [
      { title: "선택 도구 켜기", body: "도구막대에서 선택을 고르거나 V 키를 눌러요." },
      { title: "요소 클릭 또는 범위 드래그", body: "한 요소는 클릭하고, 여러 요소는 빈 곳에서 드래그해 둘러싸요." },
      { title: "이동·크기 변경", body: "선택 안쪽을 드래그해 옮기고, 테두리 핸들로 크기를 조절해요." },
    ],
    checks: ["잠긴 레이어의 요소는 선택하거나 옮길 수 없을 수 있어요."],
    tips: ["Shift를 누른 채 클릭하면 기존 선택에 요소를 더할 수 있어요."],
    problems: [
      { title: "뒤에 있는 요소가 계속 선택돼요", cause: "요소가 겹친 순서나 투명한 영역 때문에 다른 요소가 잡힐 수 있어요.", fix: "그 자리를 마우스 오른쪽 단추로 누르고 «여기 겹친 레이어»에서 고르세요. 레이어 패널에서 직접 골라도 돼요." },
    ],
    aliases: ["move tool", "selection", "선택 도구", "오브젝트 선택", "이동"],
    relatedIds: ["tool.transform", "workflow.layers"],
    primaryAction: toolAction(),
    featured: true,
  },
  {
    id: "tool.transform",
    commandId: "tool.transform",
    category: "selection",
    title: "변형으로 크기와 방향 바꾸기",
    eyebrow: "현재 도구 가이드",
    summary: "선택한 대상의 크기, 위치, 회전, 변형을 미리 보고 확정해요.",
    outcome: "확정하기 전에는 미리보기로 조정하고, 확정한 뒤에도 되돌리기로 이전 상태로 돌아갈 수 있어요.",
    steps: [
      { title: "대상 선택", body: "먼저 선택 도구나 레이어 패널에서 바꿀 요소를 골라요." },
      { title: "변형 시작", body: "변형 도구를 켜고 모서리 핸들이나 회전 핸들을 드래그해요." },
      { title: "확정 또는 취소", body: "결과가 맞으면 확정하고, 아니면 Esc로 지금 변형을 취소해요." },
    ],
    tips: ["큰 변형 전에는 원본 레이어를 복제하거나 비파괴 변형 경로가 있는지 먼저 확인하세요."],
    problems: [
      { title: "변형 핸들이 보이지 않아요", cause: "선택한 대상이 없거나, 다른 도구가 입력을 쓰고 있을 수 있어요.", fix: "Esc로 하던 동작을 끝내고 요소를 다시 선택한 뒤 변형을 시작하세요." },
    ],
    aliases: ["free transform", "scale", "rotate", "warp", "크기 변경", "회전"],
    relatedIds: ["tool.select", "tool.crop", "tool.liquify"],
    primaryAction: toolAction(),
  },
  {
    id: "tool.crop",
    commandId: "tool.crop",
    category: "selection",
    title: "그림 자르기",
    eyebrow: "현재 도구 가이드",
    summary: "고른 그림 한 장에서 남길 부분만 남겨요. 페이지와 다른 요소는 바뀌지 않아요.",
    outcome: "정한 틀 밖의 그림이 잘려요. 페이지를 자르는 곳은 설정 패널의 «페이지» 탭이에요. 둘 다 되돌릴 수 있어요.",
    steps: [
      { title: "그림을 고르고 시작", body: "자를 그림 레이어를 고른 뒤 자르기 도구를 누르면 그림에 틀이 나타나요." },
      { title: "모서리 맞추기", body: "틀의 모서리를 끌어 남길 부분을 정한 뒤 적용해요. 틀 밖의 그림은 지워져요." },
      { title: "페이지를 자를 때", body: "«페이지 자르기·늘리기»에서 기준점과 크기를 정하거나, 요소를 고르고 «선택에 맞춰 자르기»를 눌러요." },
    ],
    checks: ["페이지를 자르면 밖으로 나간 요소는 지워지지 않고 남아요. 페이지를 다시 늘리면 보여요."],
    tips: ["그림의 원본을 남기고 싶으면 레이어를 복제해 두고 잘라요."],
    problems: [
      { title: "페이지가 잘리지 않아요", cause: "자르기 도구는 고른 그림만 잘라요.", fix: "설정 패널의 «페이지» 탭 맨 아래에 있는 «페이지 자르기·늘리기»에서 페이지의 크기를 바꾸세요." },
    ],
    aliases: ["crop", "trim", "재단", "캔버스 크롭", "캔버스 자르기"],
    relatedIds: ["tool.transform", "workflow.export"],
    primaryAction: toolAction(),
  },
  {
    id: "tool.hand",
    commandId: "tool.hand",
    category: "start",
    title: "화면만 이동하기",
    eyebrow: "현재 도구 가이드",
    summary: "작품은 건드리지 않고 화면만 옮겨 다른 영역으로 가요.",
    outcome: "문서 내용은 그대로이고 화면 중심만 움직여요.",
    steps: [
      { title: "핸드 도구 또는 Space", body: "핸드 도구를 고르거나, 다른 도구를 쓰는 중에 Space를 눌러요." },
      { title: "캔버스 드래그", body: "보고 싶은 쪽의 반대 방향으로 캔버스를 끌어요." },
      { title: "작업 도구로 복귀", body: "Space에서 손을 떼면 쓰던 도구로 돌아가 이어서 작업해요." },
    ],
    tips: ["위치를 잃었을 때는 화면 맞춤과 100% 보기로 빠르게 기준을 되찾을 수 있어요."],
    problems: [
      { title: "요소가 움직였어요", cause: "핸드 도구가 아니라 선택 도구로 드래그했을 수 있어요.", fix: "⌘Z로 되돌린 뒤 Space를 누른 상태인지 확인하고 다시 이동하세요." },
    ],
    aliases: ["pan", "hand tool", "화면 이동", "캔버스 이동", "space drag"],
    relatedIds: ["workflow.shortcuts", "tool.select"],
    primaryAction: toolAction(),
  },
  {
    id: "tool.marquee-rect",
    commandId: "tool.marquee-rect",
    category: "selection",
    title: "사각형 픽셀 선택",
    eyebrow: "현재 도구 가이드",
    summary: "이미지에서 직사각형 범위를 골라 보정, 삭제, 이동, 채우기가 그 안에만 적용되게 해요.",
    outcome: "이어지는 픽셀 작업은 점선 경계 안쪽에만 적용돼요.",
    steps: [
      { title: "사각 선택 고르기", body: "픽셀 선택 도구에서 사각형 방식을 선택해요." },
      { title: "한 모서리에서 반대편으로 드래그", body: "필요한 영역보다 조금 넉넉하게 잡은 뒤 추가나 빼기로 다듬어요." },
      { title: "선택 범위 안에서 작업", body: "보정이나 채우기를 적용하고, 끝나면 선택을 해제해요." },
    ],
    tips: ["선택이 남아 있으면 다음 채우기와 보정도 그 안에만 적용돼요. 브러시로 긋는 선은 잘리지 않아요."],
    problems: [
      { title: "채우기나 보정이 일부에만 돼요", cause: "전에 만든 픽셀 선택이 아직 남아 있을 수 있어요.", fix: "선택 해제(⌘/Ctrl+D)를 실행한 뒤 다시 적용하세요." },
    ],
    aliases: ["rectangular marquee", "사각 선택", "marquee", "영역 선택"],
    relatedIds: ["tool.marquee-ellipse", "tool.lasso", "select.quick-mask"],
    primaryAction: toolAction(),
  },
  {
    id: "tool.marquee-ellipse",
    commandId: "tool.marquee-ellipse",
    category: "selection",
    title: "원형 픽셀 선택",
    eyebrow: "현재 도구 가이드",
    summary: "타원이나 원형 범위를 골라 그 안에만 픽셀 작업을 적용해요.",
    outcome: "이어지는 작업은 타원형 점선 경계 안쪽에만 적용돼요.",
    steps: [
      { title: "원형 선택 고르기", body: "픽셀 선택 도구에서 원형 방식을 선택해요." },
      { title: "바깥 상자를 그리듯 드래그", body: "타원이 들어갈 직사각형의 한 모서리에서 반대편으로 드래그해요." },
      { title: "추가·빼기로 다듬기", body: "필요하면 선택 모드를 바꿔 작은 영역을 더하거나 빼요." },
    ],
    tips: ["정원에 가깝게 만들 때는 비율 고정 보조키나 속성 옵션을 확인하세요."],
    problems: [
      { title: "원이 원하는 위치에서 시작하지 않아요", cause: "드래그 시작점이 원의 중심이 아니라 바깥 상자의 모서리일 수 있어요.", fix: "원 전체를 감싸는 사각형을 상상하고 왼쪽 위에서 오른쪽 아래로 다시 드래그하세요." },
    ],
    aliases: ["elliptical marquee", "원형 선택", "타원 선택", "ellipse selection"],
    relatedIds: ["tool.marquee-rect", "tool.lasso"],
    primaryAction: toolAction(),
  },
  {
    id: "tool.lasso",
    commandId: "tool.lasso",
    category: "selection",
    title: "올가미로 자유롭게 선택",
    eyebrow: "현재 도구 가이드",
    summary: "고칠 부분의 둘레를 손으로 그려 모양이 불규칙한 영역을 선택해요.",
    outcome: "그린 외곽선 안쪽에만 보정, 삭제, 채우기 같은 작업이 적용돼요.",
    steps: [
      { title: "올가미 선택", body: "픽셀 선택 도구에서 올가미를 골라요." },
      { title: "대상 둘레를 한 바퀴 그리기", body: "시작점으로 돌아오도록 외곽을 그리고 손을 떼요." },
      { title: "경계 확인 후 작업", body: "빠진 곳은 더하기, 넘친 곳은 빼기 모드로 다듬고 원하는 작업을 적용해요." },
    ],
    tips: ["각진 모서리는 다각형 올가미가 빠르고, 부드러운 형태는 자유 올가미가 편해요."],
    problems: [
      { title: "선택이 반대로 됐어요", cause: "선택 반전이 켜져 있거나 이전 선택과 합쳐졌을 수 있어요.", fix: "선택 해제 후 새 선택으로 다시 시작하거나 선택 반전을 한 번 실행해 확인하세요." },
    ],
    aliases: ["lasso", "자유 선택", "freehand selection", "올가미 선택"],
    relatedIds: ["tool.marquee-rect", "select.quick-mask", "tool.fill"],
    primaryAction: toolAction(),
  },
  {
    id: "select.quick-mask",
    commandId: "select.quick-mask",
    category: "selection",
    title: "퀵 마스크로 선택 영역 칠하기",
    eyebrow: "현재 도구 가이드",
    summary: "브러시로 마스크를 칠해 복잡한 선택을 눈으로 보며 만들고 고쳐요.",
    outcome: "퀵 마스크를 끄면 칠한 부분이 일반 선택 경계로 바뀌어요.",
    steps: [
      { title: "퀵 마스크 켜기", body: "선택 메뉴나 Q 키로 퀵 마스크 모드에 들어가요." },
      { title: "브러시로 범위 칠하기", body: "마스크 표시를 보며 선택에 넣거나 뺄 부분을 칠해요." },
      { title: "Q로 선택 경계 변환", body: "다시 Q를 눌러 일반 선택으로 돌아온 뒤 경계를 확인해요." },
    ],
    checks: ["퀵 마스크 표시 색은 작품에 실제로 칠해지는 색이 아니에요."],
    tips: ["가장자리는 작은 브러시, 큰 면은 큰 브러시로 나누면 빨라요."],
    problems: [
      { title: "그림에 색을 칠한 것처럼 보여요", cause: "퀵 마스크의 반투명 표시가 작품 색처럼 보일 수 있어요.", fix: "Q로 모드를 끄고 점선 선택 경계가 만들어졌는지 확인하세요." },
    ],
    aliases: ["quick mask", "quickmask", "마스크로 선택", "선택 칠하기"],
    relatedIds: ["tool.lasso", "tool.marquee-rect", "workflow.layers"],
    tutorialIds: ["quick-mask"],
    primaryAction: toolAction(),
  },
  {
    id: "tool.smudge",
    commandId: "tool.smudge",
    category: "adjustment",
    title: "색 밀어 섞기",
    eyebrow: "현재 도구 가이드",
    summary: "새 색을 더하지 않고, 이미 칠한 색을 드래그 방향으로 밀어 경계를 부드럽게 섞어요.",
    outcome: "색이 밀리는 모습이 긋는 동안 바로 보이고, 획마다 되돌릴 수 있어요.",
    steps: [
      { title: "이미지 대상 준비", body: "이미지를 선택하거나 색 밀어 섞기 도구를 켜요. 벡터 획만 있으면 편집용 이미지 복사본이 준비될 수 있어요." },
      { title: "크기와 강도 낮게 시작", body: "경계보다 조금 큰 브러시와 낮은 강도로 시험해요." },
      { title: "섞고 싶은 방향으로 드래그", body: "색 경계를 짧게 밀고 손을 떼어 결과를 확인해요." },
    ],
    tips: ["한 번에 세게 문지르기보다 약한 획을 겹치면 형태와 명암을 지키기 쉬워요."],
    problems: [
      { title: "전체가 뭉개져요", cause: "브러시가 너무 크거나 밀기 강도가 높을 수 있어요.", fix: "⌘Z 후 크기와 강도를 절반 가까이 낮추고 짧은 획으로 다시 시도하세요." },
    ],
    aliases: ["smudge", "blend", "문지르기", "손가락 도구", "색 밀기"],
    relatedIds: ["tool.wet-mix", "tool.dodge-burn", "workflow.layers"],
    tutorialIds: ["smudge"],
    primaryAction: toolAction(),
  },
  {
    id: "tool.wet-mix",
    commandId: "tool.wet-mix",
    category: "adjustment",
    title: "물감처럼 섞어 칠하기",
    eyebrow: "현재 도구 가이드",
    summary: "현재 색을 칠하면서 바닥색을 붓에 묻혀 함께 섞는 혼색 브러시예요.",
    outcome: "새 색과 원래 색이 긋는 동안 눈앞에서 섞이고, 손을 떼면 한 획으로 저장돼요.",
    steps: [
      { title: "이미지와 현재 색 준비", body: "칠할 이미지를 선택하고 섞을 새 색을 골라요." },
      { title: "칠하는 양과 색 줍기 맞추기", body: "바닥색 섞기와 색 줍기를 낮은 값으로 두고 작게 시험해 봐요." },
      { title: "색 경계를 가로질러 칠하기", body: "새 색에서 바닥색 쪽으로, 또는 그 반대로 짧게 드래그하며 섞이는 정도를 확인해요." },
    ],
    tips: ["깨끗한 색을 다시 묻히고 싶으면 색 줍기를 낮추거나 획을 새로 시작하세요."],
    problems: [
      { title: "새 색이 거의 보이지 않아요", cause: "바닥색 줍기나 섞기 값이 칠하는 양보다 높을 수 있어요.", fix: "칠하는 양을 올리고 바닥색 섞기·색 줍기를 낮춘 뒤 비교하세요." },
    ],
    aliases: ["wet mix", "wet paint", "혼색", "물감 섞기", "색 섞기"],
    relatedIds: ["tool.smudge", "tool.eyedropper", "workflow.brush-studio"],
    tutorialIds: ["wet-mix"],
    primaryAction: toolAction(),
  },
  {
    id: "tool.dodge-burn",
    commandId: "tool.dodge-burn",
    category: "adjustment",
    title: "문지른 곳만 밝게, 어둡게, 선명하게",
    eyebrow: "현재 도구 가이드",
    summary: "브러시로 문지른 부분만 밝게 또는 어둡게 하거나 채도를 바꿔 명암과 시선을 다듬어요.",
    outcome: "고른 보정이 긋는 동안 바로 보이고, 손을 떼면 한 획으로 저장돼요.",
    steps: [
      { title: "대상 이미지 선택", body: "보정할 이미지를 고르고 닷지·번 도구를 켜요." },
      { title: "모드와 강도 정하기", body: "밝게, 어둡게, 채도 중 하나를 고르고 낮은 강도로 시작해요." },
      { title: "한 방향으로 얇게 쌓기", body: "한 번에 세게 바꾸지 말고 짧은 획을 여러 번 겹치며 결과를 확인해요." },
    ],
    tips: ["얼굴과 재질은 확대·축소를 오가며 전체 명암이 무너지지 않는지 확인하세요."],
    problems: [
      { title: "색이 회색이나 형광처럼 변해요", cause: "강도나 채도 보정이 너무 많이 쌓였을 수 있어요.", fix: "⌘Z 후 강도를 낮추고 새 레이어 또는 복사본에서 더 약하게 쌓으세요." },
    ],
    aliases: ["dodge", "burn", "sponge", "닷지", "번", "밝게", "어둡게", "채도"],
    relatedIds: ["tool.smudge", "workflow.layers"],
    tutorialIds: ["dodge-burn"],
    primaryAction: toolAction(),
  },
  {
    id: "tool.liquify",
    commandId: "tool.liquify",
    category: "adjustment",
    title: "리퀴파이로 형태 밀기",
    eyebrow: "현재 도구 가이드",
    summary: "이미지를 브러시 방향으로 밀어 비율과 실루엣을 섬세하게 고쳐요.",
    outcome: "드래그한 곳 주변이 부드럽게 따라 움직이며 형태가 바뀌어요.",
    steps: [
      { title: "대상 복사본 준비", body: "중요한 원본은 복제해 두거나 비파괴 편집이 되는지 확인한 뒤 이미지를 선택해요." },
      { title: "큰 브러시·낮은 강도로 시작", body: "고칠 부위보다 넓은 브러시와 낮은 강도로 전체 형태부터 맞춰요." },
      { title: "짧게 밀고 전체 보기", body: "한 번 밀 때마다 확대와 전체 보기를 오가며 실루엣을 확인해요." },
    ],
    tips: ["작은 브러시로 여러 번 밀면 표면이 울기 쉬워요. 큰 흐름부터 고치세요."],
    problems: [
      { title: "선이 울퉁불퉁해졌어요", cause: "브러시가 너무 작거나 같은 자리를 여러 번 세게 밀었을 수 있어요.", fix: "되돌린 뒤 더 큰 브러시와 낮은 강도로 한두 번만 움직이세요." },
    ],
    aliases: ["liquify", "warp", "push", "형태 보정", "왜곡"],
    relatedIds: ["tool.transform", "workflow.layers"],
    primaryAction: toolAction(),
  },
  {
    id: "tool.comment",
    commandId: "tool.comment",
    category: "workflow",
    title: "캔버스에 댓글 핀 남기기",
    eyebrow: "현재 도구 가이드",
    summary: "검토할 위치에 핀을 놓고 그 자리에 의견을 남겨요.",
    outcome: "페이지의 그 위치에 연결된 댓글 스레드가 생겨요.",
    steps: [
      { title: "댓글 도구 선택", body: "댓글 핀 배치 모드를 켜요." },
      { title: "문제가 보이는 위치 클릭", body: "말풍선, 선화, 여백처럼 무엇을 가리키는지 분명한 곳에 핀을 놓아요." },
      { title: "바로 고칠 수 있게 쓰기", body: "무엇이 문제인지와 어떻게 바꾸면 좋을지 함께 적고 댓글을 등록해요." },
    ],
    tips: ["‘이상함’보다 ‘모바일에서 대사가 잘리니 오른쪽 여백 12px 확보’처럼 확인할 수 있는 기준을 적으세요."],
    problems: [
      { title: "댓글 위치가 가리키던 곳과 어긋나요", cause: "확대 배율이 다르거나 요소를 옮긴 뒤라 핀 기준이 달라졌을 수 있어요.", fix: "지금 페이지와 확대 배율을 확인하고, 가리킬 곳에 새 핀을 남기세요." },
    ],
    aliases: ["comment", "annotation", "피드백", "댓글 핀", "검수 의견"],
    relatedIds: ["workflow.export", "workflow.comic-layout"],
    primaryAction: toolAction(),
  },
  {
    id: "workflow.layers",
    category: "workflow",
    title: "레이어로 원본 지키기",
    eyebrow: "안전한 편집 흐름",
    summary: "선화, 채색, 말풍선, 보정을 레이어로 나눠 두면 실수를 되돌리기 쉽고 고칠 범위도 분명해져요.",
    outcome: "원본을 덮어쓰지 않고 작업마다 따로 숨기고, 비교하고, 고칠 수 있어요.",
    steps: [
      { title: "역할별로 레이어 나누기", body: "선화, 밑색, 그림자, 말풍선, 효과를 나누고 알아보기 쉬운 이름을 붙여요." },
      { title: "그룹과 잠금 사용", body: "다 그린 묶음은 그룹으로 정리하고, 움직이면 안 되는 레이어는 잠가요." },
      { title: "원본 보존 경로 선택", body: "보정 전 복제, 마스크, 스마트 필터처럼 되돌릴 수 있는 방법을 먼저 써요." },
    ],
    checks: ["편집하기 전마다 선택한 레이어와 잠금 상태를 확인하세요."],
    tips: ["효과 이름보다 역할과 장면을 함께 적으면 긴 원고에서도 찾기 쉬워요. 예: ‘03컷_인물_그림자’."],
    problems: [
      { title: "어느 레이어를 고쳐야 할지 모르겠어요", cause: "이름이 기본값이거나 요소가 여러 레이어에 흩어져 있을 수 있어요.", fix: "눈 아이콘을 하나씩 꺼 보며 대상을 찾고, 찾으면 바로 역할에 맞는 이름을 붙여 그룹으로 정리하세요." },
    ],
    aliases: ["layer", "레이어 패널", "그룹", "마스크", "클리핑", "원본 보존"],
    relatedIds: ["tool.select", "tool.fill", "workflow.export"],
    primaryAction: toolAction(),
    featured: true,
  },
  {
    id: "workflow.brush-studio",
    category: "workflow",
    title: "현재 브러시 편집에서 질감 다듬기",
    eyebrow: "개인화 작업 흐름",
    summary: "팁, 간격, 산포, 질감, 필압, 혼색, 엔진을 바꿔 가며 쓰임새에 맞는 브러시를 만들어요.",
    outcome: "미리보기로 비교한 설정을 브러시 프리셋으로 저장해 다시 쓸 수 있어요.",
    steps: [
      { title: "가까운 프리셋에서 시작", body: "연필, 잉크, 마커, 수채처럼 원하는 느낌에 가장 가까운 브러시를 복제해요." },
      { title: "한 축씩 바꾸기", body: "팁, 간격, 질감, 필압, 혼색을 한꺼번에 바꾸지 말고 하나씩 바꾸며 미리보기에서 차이를 확인해요." },
      { title: "실제 크기로 시험 후 저장", body: "실제 원고 배율과 평소 획 속도로 시험하고, 쓰임새가 드러나는 이름으로 저장해요." },
    ],
    tips: ["질감이 강하면 작은 화면에서 뭉쳐 보일 수 있어요. 썸네일 크기에서도 확인하세요."],
    problems: [
      { title: "미리보기와 실제 획이 달라요", cause: "캔버스 배율, 필압, 속도, 바닥색, 렌더 엔진 조건이 다를 수 있어요.", fix: "크기, 색, 입력 장치를 같게 맞춰 비교하고, 엔진과 후처리 옵션을 하나씩 끄며 원인을 좁히세요." },
    ],
    aliases: ["brush studio", "브러시 설정", "custom brush", "브러시 제작", "듀얼 브러시"],
    relatedIds: ["tool.pen", "tool.wet-mix", "workflow.shortcuts"],
    tutorialIds: ["brush", "dual-brush"],
    primaryAction: toolAction(),
  },
  {
    id: "workflow.lettering",
    category: "workflow",
    title: "말풍선과 대사 넣기",
    eyebrow: "만화 제작 흐름",
    summary: "대사를 먼저 정리하고 말풍선 크기, 꼬리, 글자 강약을 함께 다듬어요.",
    outcome: "읽는 순서와 말하는 사람이 분명한 대사가 페이지에 놓여요.",
    steps: [
      { title: "대사 단위로 추가", body: "텍스트나 말풍선 도구로 한 호흡의 대사를 한 덩어리로 만들어요." },
      { title: "읽는 순서에 맞춰 배치", body: "시선 흐름을 따라 말풍선을 놓고, 인물이나 중요한 그림을 가리지 않는지 확인해요." },
      { title: "꼬리와 여백 다듬기", body: "꼬리 끝이 말하는 사람을 향하게 하고, 글자 둘레 안쪽 여백을 고르게 맞춰요." },
    ],
    tips: ["모바일 축소 보기에서 글자 크기와 말풍선 순서를 반드시 다시 확인하세요."],
    problems: [
      { title: "대사가 답답하거나 읽기 어려워요", cause: "한 말풍선에 든 문장이 길거나 안쪽 여백과 줄 간격이 좁을 수 있어요.", fix: "대사를 말풍선 두 개로 나누고, 글자 크기보다 여백과 줄 간격을 먼저 조정해 보세요." },
    ],
    aliases: ["speech bubble", "balloon", "lettering", "대사", "텍스트", "말풍선"],
    relatedIds: ["workflow.comic-layout", "workflow.export"],
    tutorialIds: ["bubble", "dialogue"],
    primaryAction: toolAction(),
    featured: true,
  },
  {
    id: "workflow.comic-layout",
    category: "workflow",
    title: "컷과 읽는 흐름 정리하기",
    eyebrow: "만화 제작 흐름",
    summary: "컷 크기, 여백, 시선 방향, 대사 순서를 함께 보며 페이지 리듬을 만들어요.",
    outcome: "독자가 다음 컷과 대사를 자연스럽게 따라가는 페이지가 돼요.",
    steps: [
      { title: "큰 장면부터 배치", body: "강조할 장면과 정보가 많은 장면의 크기를 먼저 정해요." },
      { title: "컷 사이 리듬 맞추기", body: "시간이 이어지는 컷은 가깝게 두고, 장면이 바뀌는 곳은 여백을 넓혀 구분해요." },
      { title: "줄여서 확인", body: "페이지 전체와 모바일 폭에서 시선이 어디로 움직이는지 확인해요." },
    ],
    tips: ["디테일을 보기 전에 흑백 썸네일처럼 축소해 명암 덩어리와 읽는 순서를 확인하세요."],
    problems: [
      { title: "어디부터 읽어야 할지 헷갈려요", cause: "크기가 비슷한 컷과 말풍선이 서로 눈길을 끌거나, 여백 방향이 흐름과 어긋날 수 있어요.", fix: "첫 컷의 크기와 명암을 키우고, 말풍선을 읽는 방향에 맞춰 다시 정렬하세요." },
    ],
    aliases: ["panel", "컷", "프레임", "웹툰 레이아웃", "페이지 구성", "gutter"],
    relatedIds: ["tool.smart-shape", "workflow.lettering", "workflow.export"],
    primaryAction: toolAction(),
  },
  {
    id: "workflow.export",
    category: "workflow",
    title: "내보내기 전 검수",
    eyebrow: "출고 안전망",
    summary: "원고를 파일로 만들기 전에 크기, 잘림, 글자, 색, 숨은 레이어, 저장 상태를 점검해요.",
    outcome: "의도한 페이지 순서와 품질로 파일을 만들고, 다시 열어 확인할 수 있어요.",
    steps: [
      { title: "페이지와 레이어 검수", body: "숨김, 잠금, 임시 레이어와 페이지 순서를 확인하고, 남은 선택 경계는 해제해요." },
      { title: "실제 소비 크기로 보기", body: "모바일 폭과 100% 배율에서 글자, 선, 효과, 가장자리 잘림을 확인해요." },
      { title: "형식 선택 후 다시 열기", body: "용도에 맞는 형식과 크기로 내보낸 뒤, 결과 파일을 따로 열어 마지막으로 확인해요." },
    ],
    checks: ["저장 상태가 최신인지 확인하고, 긴 원고는 원본 프로젝트와 출력 파일을 분리해 보관하세요."],
    tips: ["검수용 작은 파일과 최종 납품 파일을 나눠 두면 수정이 빨라져요."],
    problems: [
      { title: "내보낸 파일의 글자나 효과가 달라요", cause: "폰트, 색 공간, 합성, 출력 배율이 달라서일 수 있어요.", fix: "같은 페이지 한 장을 시험 삼아 내보내 원본과 비교하세요. 문제가 되는 효과는 단순하게 바꾸거나 래스터화해 보세요." },
    ],
    aliases: ["export", "내보내기", "출력", "저장", "publish", "납품", "검수"],
    relatedIds: ["workflow.lettering", "workflow.layers", "workflow.recovery"],
    primaryAction: toolAction(),
    featured: true,
  },
  {
    id: "workflow.recovery",
    category: "recovery",
    title: "저장·복구 문제 해결",
    eyebrow: "문제가 생겼을 때",
    summary: "임시저장, 체크포인트, 저장 공간, 안전 모드의 실제 상태를 보고 가장 안전한 복구 방법을 골라요.",
    outcome: "브라우저에 남은 복구 항목과 지금 할 수 있는 조치를 확인해요.",
    steps: [
      { title: "추가 편집 멈추기", body: "저장이 실패하거나 화면이 이상하면 입력을 멈추고, 지금 상태를 더 덮어쓰지 마세요." },
      { title: "복구 가이드에서 실측 상태 확인", body: "임시저장, 체크포인트, 저장소 상태와 권장 조치를 확인해요." },
      { title: "가능하면 먼저 내보내기", body: "지금 문서가 열려 있다면, 복구하거나 저장소를 정리하기 전에 파일로 먼저 내보내요." },
    ],
    checks: ["복구 가이드는 확인할 수 없는 값을 0건으로 표시하지 않고 ‘확인 못 함’으로 따로 보여 줘요."],
    tips: ["저장소 정리는 원본을 내보내 둔 뒤 작은 범위부터 하세요."],
    problems: [
      { title: "복구 항목이 정말 0건인지 알 수 없어요", cause: "브라우저가 저장소 접근을 막았거나, 지금 화면에서 저장소를 읽지 못했을 수 있어요.", fix: "기기 진단과 브라우저 권한을 확인한 뒤, 같은 브라우저와 프로필에서 같은 사이트 주소로 다시 여세요." },
    ],
    aliases: ["recovery", "autosave", "checkpoint", "복구", "임시저장", "저장 실패", "안전 모드"],
    relatedIds: ["workflow.export", "workflow.find-feature"],
    primaryAction: { type: "support", label: "복구 가이드 열기", section: "recovery" },
    featured: true,
  },
];

export const STUDIO_GUIDED_HELP_ARTICLES: readonly StudioGuidedHelpArticle[] =
  Object.freeze(ARTICLES);

export const STUDIO_GUIDED_HELP_ARTICLE_BY_ID: ReadonlyMap<string, StudioGuidedHelpArticle> =
  new Map(STUDIO_GUIDED_HELP_ARTICLES.map((article) => [article.id, article]));

const ARTICLE_BY_COMMAND_ID: ReadonlyMap<string, StudioGuidedHelpArticle> = new Map(
  STUDIO_GUIDED_HELP_ARTICLES.flatMap((article) =>
    article.commandId ? [[article.commandId, article] as const] : [],
  ),
);

export function studioGuidedHelpArticle(
  articleId: string | null | undefined,
): StudioGuidedHelpArticle | null {
  return articleId ? STUDIO_GUIDED_HELP_ARTICLE_BY_ID.get(articleId) ?? null : null;
}

export function studioGuidedHelpArticleForCommand(
  commandId: string | null | undefined,
): StudioGuidedHelpArticle | null {
  return commandId ? ARTICLE_BY_COMMAND_ID.get(commandId) ?? null : null;
}

export const STUDIO_GUIDED_HELP_INTENTS: readonly StudioGuidedHelpIntent[] = Object.freeze([
  { id: "draw", label: "선을 그리고 싶어요", description: "펜, 굵기, 필압, 안정화", articleId: "tool.pen" },
  { id: "fill", label: "색이 새지 않게 채우고 싶어요", description: "허용치, 틈 닫기, 참조 범위", articleId: "tool.fill" },
  { id: "select", label: "일부만 고쳐야 해요", description: "객체 선택, 픽셀 선택, 퀵 마스크", articleId: "tool.select" },
  { id: "lettering", label: "말풍선과 대사를 넣고 싶어요", description: "읽는 순서, 꼬리, 여백", articleId: "workflow.lettering" },
  { id: "layers", label: "원본을 지키며 편집하고 싶어요", description: "레이어, 그룹, 마스크", articleId: "workflow.layers" },
  { id: "brush", label: "내 브러시를 만들고 싶어요", description: "팁, 질감, 필압, 혼색", articleId: "workflow.brush-studio" },
  { id: "export", label: "내보내기 전에 검수하고 싶어요", description: "잘림, 글자, 색, 파일 확인", articleId: "workflow.export" },
  { id: "recover", label: "저장이나 복구가 걱정돼요", description: "임시저장, 체크포인트, 진단", articleId: "workflow.recovery" },
]);

const CATEGORY_LABEL: Readonly<Record<StudioGuidedHelpCategory, string>> = Object.freeze({
  start: "시작과 탐색",
  drawing: "그리기",
  selection: "선택과 변형",
  adjustment: "부분 보정",
  workflow: "제작 흐름",
  recovery: "복구",
});

export function studioGuidedHelpCategoryLabel(category: StudioGuidedHelpCategory): string {
  return CATEGORY_LABEL[category];
}

export interface StudioGuidedHelpSearchResult {
  readonly article: StudioGuidedHelpArticle;
  readonly score: number;
  readonly matchedOn: "title" | "alias" | "content";
}

function articleSearchFields(article: StudioGuidedHelpArticle): readonly string[] {
  return [
    article.title,
    article.eyebrow,
    article.summary,
    article.outcome,
    article.commandId ?? "",
    ...article.aliases, ...guidedHelpEnglishText(article.id),
    ...article.steps.flatMap((step) => [step.title, step.body]),
    ...(article.checks ?? []),
    ...(article.tips ?? []),
    ...article.problems.flatMap((problem) => [problem.title, problem.cause, problem.fix]),
  ];
}

function scoreStudioGuidedHelpArticle(
  article: StudioGuidedHelpArticle,
  normalizedQuery: string,
  tokens: readonly string[],
): StudioGuidedHelpSearchResult | null {
  const normalizedTitle = [article.title, guidedHelpEnglishText(article.id)[0] ?? ""].map(normalizeStudioSearchText)
    .find((title) => title.includes(normalizedQuery)) ?? normalizeStudioSearchText(article.title);
  const normalizedAliases = article.aliases.map(normalizeStudioSearchText);
  const normalizedFields = articleSearchFields(article).map(normalizeStudioSearchText);

  if (!tokens.every((token) => normalizedFields.some((field) => field.includes(token)))) {
    return null;
  }

  let score = 0;
  let matchedOn: StudioGuidedHelpSearchResult["matchedOn"] = "content";
  if (normalizedTitle === normalizedQuery) {
    score += 160;
    matchedOn = "title";
  } else if (normalizedTitle.startsWith(normalizedQuery)) {
    score += 120;
    matchedOn = "title";
  } else if (normalizedTitle.includes(normalizedQuery)) {
    score += 90;
    matchedOn = "title";
  }

  const aliasExact = normalizedAliases.some((alias) => alias === normalizedQuery);
  const aliasPartial = normalizedAliases.some((alias) => alias.includes(normalizedQuery));
  if (aliasExact) {
    score += 135;
    if (matchedOn === "content") matchedOn = "alias";
  } else if (aliasPartial) {
    score += 80;
    if (matchedOn === "content") matchedOn = "alias";
  }

  for (const token of tokens) {
    if (normalizedTitle.includes(token)) score += 35;
    else if (normalizedAliases.some((alias) => alias.includes(token))) score += 28;
    else score += 10;
  }
  if (article.featured) score += 4;

  return { article, score, matchedOn };
}

export function searchStudioGuidedHelp(
  query: string,
  limit = 12,
): readonly StudioGuidedHelpSearchResult[] {
  const tokens = tokenizeStudioSearchQuery(query);
  if (tokens.length === 0) {
    return STUDIO_GUIDED_HELP_ARTICLES
      .filter((article) => article.featured)
      .slice(0, limit)
      .map((article) => ({ article, score: 0, matchedOn: "content" as const }));
  }
  const normalizedQuery = normalizeStudioSearchText(query);
  return STUDIO_GUIDED_HELP_ARTICLES
    .map((article) => scoreStudioGuidedHelpArticle(article, normalizedQuery, tokens))
    .filter((result): result is StudioGuidedHelpSearchResult => result !== null)
    .sort((left, right) => right.score - left.score || left.article.title.localeCompare(right.article.title, "ko"))
    .slice(0, Math.max(1, limit));
}
