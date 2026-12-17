import { useEffect, useLayoutEffect, useRef, type ReactNode } from "react";

import { planStudioBrushStudioBodyLayout } from "./studio-brush-studio-body-layout";

/** 세 칸 묶음의 직속 자식만 본다. 설정 탭 안의 다른 부품에도 탭 줄과 `<aside>`가 있다. */
const TAB_ROW_SELECTOR = ':scope > [role="tablist"]';
const TAB_PANEL_SELECTOR = ':scope > [role="tabpanel"]';
const PREVIEW_SELECTOR = ":scope > aside";
const SELECTED_TAB_SELECTOR = ':scope > [role="tab"][aria-selected="true"]';
const GOAL_START_SELECTOR = '[data-studio-brush-goal-start="true"]';

interface StudioBrushStudioBodyParts {
  /** 탭 줄·설정 탭 패널·미리보기를 담은 세 칸 묶음. 계획 결과가 크기를 바꾸므로 지켜보지 않는다. */
  readonly columns: HTMLElement;
  readonly tabRow: HTMLElement;
  /** 계획 결과가 크기를 바꾸므로 지켜보지 않는다. */
  readonly tabPanel: HTMLElement | null;
  readonly preview: HTMLElement | null;
}

function findBodyParts(root: HTMLElement): StudioBrushStudioBodyParts | null {
  for (const child of Array.from(root.children)) {
    if (!(child instanceof HTMLElement)) continue;
    const tabRow = child.querySelector<HTMLElement>(TAB_ROW_SELECTOR);
    if (!tabRow) continue;
    return {
      columns: child,
      tabRow,
      tabPanel: child.querySelector<HTMLElement>(TAB_PANEL_SELECTOR),
      preview: child.querySelector<HTMLElement>(PREVIEW_SELECTOR),
    };
  }
  return null;
}

/** 계획의 입력 상자들이다. 스크롤 본문, 세 칸 묶음을 뺀 직속 자식(기본값 복원 줄·목표 고르기), 미리보기, 탭 줄. */
function observedBoxes(root: HTMLElement): HTMLElement[] {
  const parts = findBodyParts(root);
  const boxes: HTMLElement[] = [root];
  for (const child of Array.from(root.children)) {
    if (child instanceof HTMLElement && child !== parts?.columns) boxes.push(child);
  }
  if (parts?.preview) boxes.push(parts.preview);
  if (parts) boxes.push(parts.tabRow);
  return boxes;
}

/** Chromium이 배치를 셈하는 단위(1/64px)다. 화면 좌표를 축소 비율로 나눌 때 생기는 소수 잡음을 이 단위로 걷어 낸다. */
const LAYOUT_UNITS_PER_PX = 64;

function roundToLayoutUnit(length: number): number {
  return Math.round(length * LAYOUT_UNITS_PER_PX) / LAYOUT_UNITS_PER_PX;
}

interface StudioBrushStudioBodyMeter {
  /** 화면 좌표로 잰 길이를 CSS 배치 px로 바꾼다. */
  readonly toLayout: (visualLength: number) => number;
  /** 요소 테두리 상자의 높이(CSS 배치 px). */
  readonly heightOf: (element: Element) => number;
  /** 스크롤 내용 맨 위에서 요소 맨 위까지의 거리(CSS 배치 px). 스크롤 위치와 상관없다. */
  readonly offsetOf: (element: Element) => number;
}

/**
 * 스크롤 본문 안의 상자를 CSS 배치 px로 잰다. 모달은 열릴 때 전역 진입 애니메이션(globals.css의
 * `dialog-materialize`, `scale(0.98)` → `none`)으로 조상 요소가 잠시 줄어든다. `getBoundingClientRect`는 그 축소가
 * 담긴 화면 좌표이고 `clientHeight`·`scrollTop`·사용자 속성은 배치 px라, 섞으면 계획이 약 2% 어긋난다. transform이
 * 끝나도 상자 크기는 그대로라 ResizeObserver가 다시 알리지 않으므로 틀린 값이 남는다. 그래서 루트의 화면 높이와
 * 계산된 배치 높이의 비율로 화면 좌표를 배치 px로 되돌린다.
 */
function createBodyMeter(root: HTMLElement): StudioBrushStudioBodyMeter {
  const rootBox = root.getBoundingClientRect();
  const layoutHeight = Number.parseFloat(getComputedStyle(root).getPropertyValue("height"));
  const scale = Number.isFinite(layoutHeight) && layoutHeight > 0 && rootBox.height > 0 ? rootBox.height / layoutHeight : 1;
  const toLayout = (visualLength: number) => roundToLayoutUnit(visualLength / scale);
  return {
    toLayout,
    heightOf: (element) => toLayout(element.getBoundingClientRect().height),
    offsetOf: (element) => roundToLayoutUnit(
      (element.getBoundingClientRect().top - rootBox.top) / scale - root.clientTop + root.scrollTop,
    ),
  };
}

function writeLength(root: HTMLElement, name: string, value: number | null): void {
  const next = value === null ? "" : `${value}px`;
  if (root.style.getPropertyValue(name) === next) return;
  if (value === null) root.style.removeProperty(name);
  else root.style.setProperty(name, next);
}

/** 상자들을 재어 배치 계획을 루트의 CSS 사용자 속성으로 적는다. 바뀐 값만 쓴다. */
function applyBodyLayout(root: HTMLElement): void {
  const parts = findBodyParts(root);
  const meter = parts ? createBodyMeter(root) : null;
  const layout = planStudioBrushStudioBodyLayout(parts && meter ? {
    bodyHeight: root.clientHeight,
    leadHeight: meter.offsetOf(parts.columns),
    previewHeight: parts.preview ? meter.heightOf(parts.preview) : undefined,
    tabRowHeight: meter.heightOf(parts.tabRow),
  } : {});
  writeLength(root, "--studio-brush-preview-top", layout.previewTop);
  writeLength(root, "--studio-brush-tabs-top", layout.tabRowTop);
  writeLength(root, "--studio-brush-pinned-height", layout.pinnedHeight);
  writeLength(root, "--studio-brush-settings-min-height", layout.settingsMinHeight);
  writeLength(root, "--studio-brush-columns-min-height", layout.columnsMinHeight);
}

function canMeasureBoxes(): boolean {
  return typeof ResizeObserver !== "undefined";
}

/** 본문 안에서 초점을 받은 요소다. 초점이 본문 밖(머리줄 등)에 있거나 아무 데도 없으면 `null`이다. */
function focusedElementIn(root: HTMLElement): HTMLElement | null {
  const focused = root.ownerDocument.activeElement;
  return focused instanceof HTMLElement && focused !== root && root.contains(focused) ? focused : null;
}

/** 계산된 sticky `top`이 길이면 위에 붙어 있다. 아무것도 붙이지 않는 계획과 폭 640px 이상에서는 `auto`다. */
function isPinned(element: HTMLElement): boolean {
  return Number.isFinite(Number.parseFloat(getComputedStyle(element).getPropertyValue("top")));
}

/**
 * 설정 탭 패널의 맨 위가 위에 붙인 덩어리 바로 아래에 오도록 스크롤 본문을 옮긴다. 설정 탭 패널의 계산된
 * `scroll-margin-top`은 폭 640px 미만에서 붙인 높이이고 그 이상에서는 0이라, 폭 기준을 스크립트에 두지 않는다.
 * 다만 붙지 않은 탭 줄에 초점이 있으면 탭 줄의 맨 위를 기준으로 옮겨, 초점 받은 탭이 본문 위로 밀려 가려지지
 * 않게 한다(폭 640px 이상에서는 탭 줄과 설정 탭 패널의 맨 위가 같다). 본문이 스크롤되지 않는 크기에서는 대입해도
 * 아무 일이 없다.
 */
function scrollBodyToSettings(root: HTMLElement, tabRow: HTMLElement, tabPanel: HTMLElement): void {
  const focused = focusedElementIn(root);
  const anchor = focused && tabRow.contains(focused) && !isPinned(tabRow) ? tabRow : tabPanel;
  // `scroll-margin-top`의 계산된 값은 늘 px 길이라(`auto`가 없다) 단위를 따로 가리지 않는다.
  const pinnedHeight = Number.parseFloat(getComputedStyle(tabPanel).getPropertyValue("scroll-margin-top")) || 0;
  root.scrollTop = Math.max(0, createBodyMeter(root).offsetOf(anchor) - pinnedHeight);
}

/**
 * 요소 전체가 스크롤 본문의 보이는 칸 안에 있는가. 목표 고르기는 세 칸 묶음 위에 있어 위에 붙인 덩어리에 가리지
 * 않으므로 본문의 보이는 칸만 본다. 잴 수 없으면(jsdom) 보인다고 본다.
 */
function isWhollyInBody(root: HTMLElement, element: HTMLElement): boolean {
  if (!(root.clientHeight > 0)) return true;
  const meter = createBodyMeter(root);
  const top = meter.offsetOf(element) - root.scrollTop;
  return top >= -1 && top + meter.heightOf(element) <= root.clientHeight + 1;
}

/**
 * 탭 줄만 가장 가까운 쪽으로 밀어 탭 전체가 보이게 한다. 탭 줄은 폭 640px 미만에서 가로로, 그 이상에서는 세로로
 * 스크롤된다. 잴 수 없으면(jsdom) 밀지 않는다.
 */
function scrollTabIntoRow(root: HTMLElement, tabRow: HTMLElement, tab: HTMLElement): void {
  if (!(tabRow.clientWidth > 0) || !(tabRow.clientHeight > 0)) return;
  const meter = createBodyMeter(root);
  const row = tabRow.getBoundingClientRect();
  const box = tab.getBoundingClientRect();
  const left = meter.toLayout(box.left - row.left) - tabRow.clientLeft;
  const right = left + meter.toLayout(box.width) - tabRow.clientWidth;
  if (left < 0) tabRow.scrollLeft += left;
  else if (right > 0) tabRow.scrollLeft += Math.min(left, right);
  const top = meter.toLayout(box.top - row.top) - tabRow.clientTop;
  const bottom = top + meter.toLayout(box.height) - tabRow.clientHeight;
  if (top < 0) tabRow.scrollTop += top;
  else if (bottom > 0) tabRow.scrollTop += Math.min(top, bottom);
}

/**
 * 설정 탭 패널의 처음을 보여 준다. 목표 고르기 카드를 키보드로 누르면 초점이 그 카드에 남는데, 본문을 옮겨 카드가
 * 보이는 칸 밖으로 나가면 초점을 고른 탭으로 옮긴다. 고른 탭은 위에 붙어 있거나 설정 바로 위에 있다. 브라우저의
 * 초점 스크롤이 다른 스크롤 상자(overflow-hidden 대화상자 패널 등)를 옮기지 않도록 막고, 탭 줄만 직접 민다.
 * 마우스로 누른 카드에 초점을 두는 Chromium에서도 옮긴 초점은 앞 초점의 `:focus-visible` 상태를 따라 고리가 없다.
 */
function revealSettings(root: HTMLElement): void {
  const parts = findBodyParts(root);
  if (!parts?.tabPanel) return;
  const { tabRow, tabPanel } = parts;
  const focused = focusedElementIn(root);
  scrollBodyToSettings(root, tabRow, tabPanel);
  const goalStart = focused?.closest(GOAL_START_SELECTOR);
  if (!focused || !goalStart || !root.contains(goalStart) || isWhollyInBody(root, focused)) return;
  const selectedTab = tabRow.querySelector<HTMLElement>(SELECTED_TAB_SELECTOR);
  if (!selectedTab) return;
  selectedTab.focus({ preventScroll: true });
  scrollBodyToSettings(root, tabRow, tabPanel);
  scrollTabIntoRow(root, tabRow, selectedTab);
}

interface StudioBrushStudioScrollBodyProps {
  /** 지금 보이는 설정 분류. 마운트 뒤에 바뀌면 설정 탭 패널의 처음을 보여 준다. */
  readonly section: string;
  readonly children: ReactNode;
}

/**
 * "현재 브러시 편집" 대화상자에서 머리줄 아래 전부(기본값 복원 줄·목표 고르기·세 칸 묶음)를 담는 하나의
 * 세로 스크롤 본문이다. 상자들을 재어 `planStudioBrushStudioBodyLayout`의 결과를 루트의 CSS 사용자 속성으로
 * 적고, 어느 값을 쓸지는 대화상자의 `max-sm:`·`sm:` 클래스가 고른다.
 *
 * 초점을 받은 설정이 붙인 덩어리 밑에 숨지 않게 하는 여백은 본문의 `scroll-padding-top`이 아니라 설정 탭 패널과
 * 그 자손의 `scroll-margin-top`(붙인 높이)으로 둔다. 본문에 여백을 두면 붙어 있는 미리보기·탭 줄 자체가 여백 띠
 * 안에 있어 가려진 것으로 계산되므로, 그 안의 단추에 키보드 초점이 갈 때마다 브라우저가 본문을 수백 px 되돌린다.
 * 설정을 보여 주려고 본문을 옮길 때도 키보드 초점을 받은 탭이나 목표 카드를 보이는 칸 밖에 두지 않는다.
 */
export function StudioBrushStudioScrollBody({ section, children }: StudioBrushStudioScrollBodyProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  // StrictMode가 마운트 효과를 두 번 돌려도 첫 마운트에는 옮기지 않도록, 마지막으로 본 분류와 비교한다.
  const seenSectionRef = useRef(section);

  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root || !canMeasureBoxes()) return undefined;
    applyBodyLayout(root);
    let frame = 0;
    // 관찰 통지 안에서 바로 쓰면, 쓴 값이 지켜보는 상자의 크기를 바꿀 때(예: 일반 스크롤 막대가 생겨 본문 폭이
    // 줄 때) 브라우저가 ResizeObserver 되먹임 오류를 window에 낸다. 다음 그리기 직전 한 번으로 모아 쓴다.
    const observer = new ResizeObserver(() => {
      if (frame !== 0) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        applyBodyLayout(root);
      });
    });
    for (const box of observedBoxes(root)) observer.observe(box);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, []);

  useLayoutEffect(() => {
    if (seenSectionRef.current === section) return;
    seenSectionRef.current = section;
    const root = rootRef.current;
    if (!root) return;
    if (canMeasureBoxes()) applyBodyLayout(root);
    revealSettings(root);
  }, [section]);

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return undefined;
    let frame = 0;
    // 목표 고르기는 "관련 설정을 연다"고 약속하므로, 분류가 그대로여도 설정을 보여 준다. 이 리스너는 React의
    // 클릭 처리보다 먼저 불리므로, 고른 목표가 그려진 뒤(다음 그리기 직전)에 옮긴다.
    const handleClick = (event: MouseEvent) => {
      if (!(event.target instanceof Element)) return;
      const goalStart = event.target.closest(GOAL_START_SELECTOR);
      const button = event.target.closest("button");
      if (!goalStart || !button || !root.contains(goalStart) || !goalStart.contains(button)) return;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        frame = 0;
        if (canMeasureBoxes()) applyBodyLayout(root);
        revealSettings(root);
      });
    };
    root.addEventListener("click", handleClick);
    return () => {
      root.removeEventListener("click", handleClick);
      cancelAnimationFrame(frame);
    };
  }, []);

  return (
    <div
      ref={rootRef}
      data-studio-brush-studio-scroll-body="true"
      className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain"
    >
      {children}
    </div>
  );
}
