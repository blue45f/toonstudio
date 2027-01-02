import type { StudioCommandConflict } from "./catalog-builders";

/* --------------------------------------------------------------- conflicts */

/**
 * Every disagreement the five lists have with each other, measured rather than
 * inferred. The shortcut-uniqueness test allows a collision **only** when it is
 * declared here, so silently adding a clashing chord fails the suite.
 */
export const COMMAND_CONFLICTS: readonly StudioCommandConflict[] = Object.freeze([
  {
    id: "shift-s-saveview-vs-sizelock",
    kind: "shortcut-collision",
    key: "⇧S",
    commandIds: ["view.save-current-view"],
    detail:
      "view 리졸버(보기 저장)와 drawing 리졸버(크기 잠금)가 `⇧S` 를 동시에 주장하고 view 가 먼저 실행되므로 크기 잠금은 도달 불가 dead code 다.",
    evidence: [
      "studio-view-controls.ts:698 (보기 저장)",
      "studio-drawing-shortcuts.ts:259 (크기 잠금 — 도달 불가)",
    ],
    resolution:
      "크기 잠금은 아직 카탈로그 명령이 아니다. 키맵 흡수 시 단일 리졸버가 되면 충돌이 컴파일 타임에 드러나므로 그 시점에 크기 잠금에 별도 chord 를 배정한다.",
  },
  {
    id: "cmd-d-duplicate-vs-deselect",
    kind: "shortcut-collision",
    key: "⌘D",
    commandIds: ["edit.duplicate", "select.deselect"],
    detail:
      "빠른 액세스 팔레트는 복제를 `⌘D` 로 광고하지만, 메뉴·키맵·도움말은 `⌘D` 를 선택 해제에 배정한다. 메뉴의 복제는 `⌘J` 다.",
    evidence: [
      "studio-quick-access-integration.ts:155-161 (duplicate, ⌘D)",
      "studio-edit-controls.ts:56 (deselect, ⌘D)",
      "studio-edit-controls.ts:71 (duplicate, ⌘J)",
      "studio-app-settings.ts:106 (deselect-pixels, Mod+D)",
    ],
    resolution:
      "팔레트 흡수(3단계)에서 팔레트 표기를 `⌘J` 로 정정한다. 카탈로그의 정본은 edit.duplicate=⌘J, select.deselect=⌘D.",
  },
  {
    id: "cmd-j-duplicate-layer-vs-edit",
    kind: "shortcut-collision",
    key: "⌘J",
    commandIds: ["edit.duplicate", "layer.duplicate"],
    detail:
      "Photoshop/CSP 관례에 따라 `⌘J` 는 선택/레이어 복제에 공통으로 바인딩되어 있으며, 선택 요소가 있으면 요소 복제, 없으면 활성 레이어 복제로 동작한다.",
    evidence: [
      "studio-edit-controls.ts:71 (edit.duplicate, ⌘J)",
      "studio-app-settings.ts:118 (duplicate-layer, Mod+J)",
    ],
    resolution:
      "컨텍스트 인식 디스패처가 선택 유무에 따라 요소 복제와 레이어 복제로 분기한다.",
  },
  {
    id: "c-crop-vs-transparent",
    kind: "shortcut-collision",
    key: "C",
    commandIds: ["tool.crop", "color.toggle-transparent"],
    detail:
      "`C` 단축키는 포토샵 자르기(Crop) 툴과 클립스튜디오 투명색(Transparent) 그리기 모드에 동시 정의되어 있다. 드로잉 캔버스 포커스 시 투명색 모드로 전환된다.",
    evidence: [
      "studio-app-settings.ts:95 (tool-crop, C)",
      "studio-app-settings.ts:115 (toggle-transparent-color, C)",
      "studio-drawing-shortcuts.ts:76 (toggle-transparent-color, C)",
    ],
    resolution:
      "드로잉/브러시 활성 시에는 투명색 그리기가 우선되며, 선택 모드에서는 자르기 툴이 동작하도록 컨텍스트 기반으로 분기한다.",
  },
  {
    id: "delete-clear-vs-remove",
    kind: "behavior-divergence",
    key: "Delete",
    commandIds: ["edit.clear-selection", "edit.delete-selection"],
    detail:
      "`Delete` 키 경로만 말풍선 포인트 / 픽셀 영역 / 엘리먼트 3분기를 갖는다. 메뉴의 `선택 영역 내용 삭제`(내용 지우기)와 팔레트·라디얼의 `선택 삭제`(요소 삭제)가 다른 결과를 낸다.",
    evidence: [
      "StudioPage.tsx:24030-24058 (키보드 3분기)",
      "studio-edit-controls.ts:64 (clear-selection, Delete)",
      "studio-quick-access-integration.ts:163-169 (delete, Delete)",
    ],
    resolution:
      "두 명령을 분리 유지하고, `Delete` 는 컨텍스트에 따라 둘 중 하나로 라우팅하는 단일 디스패처를 둔다. 메뉴·팔레트 라벨을 '내용 지우기' / '요소 삭제'로 구분한다.",
  },
  {
    id: "zoom-chord-divergence",
    kind: "shortcut-divergence",
    commandIds: ["view.zoom-in", "view.zoom-out", "view.fit-width"],
    detail:
      "메뉴는 확대·축소를 `=`/`-`, 화면 맞춤을 `Home` 으로 문서화하는데 도움말은 `⌘ +`/`⌘ −`/`⌘ 0` 으로 문서화한다. 같은 명령의 두 문서가 다르다.",
    evidence: [
      "studio-main-menu-groups.ts:603,613,662",
      "StudioShortcutsHelp.tsx:128,129,130",
    ],
    resolution:
      "키맵 흡수(1단계)에서 실제 바인딩을 계측해 정본을 정하고, 메뉴·도움말이 카탈로그의 `shortcut` 을 렌더하도록 바꾼다(수기 문자열 제거).",
  },
  {
    id: "cmd-s-unbound",
    kind: "unbound-shortcut",
    key: "⌘S",
    commandIds: ["file.save-draft"],
    detail:
      "메뉴와 빠른 액세스 deck 이 모두 `⌘S` 를 표시하지만 `KeyS`+meta 핸들러가 없다. 합성 keydown 결과 defaultPrevented=false 로 재확인됐다.",
    evidence: [
      "studio-main-menu-groups.ts:237",
      "studio-quick-access-integration.ts:85-92",
    ],
    resolution:
      "키맵 흡수(1단계)에서 바인딩을 추가하거나 표기를 제거한다. 표기만 남기는 선택지는 금지한다.",
  },
  {
    id: "dead-keymap-entries",
    kind: "dead-entry",
    commandIds: ["edit.undo", "edit.redo", "tool.hand"],
    detail:
      "커스터마이즈 키맵의 `undo`·`redo`·`tool-hand` 3개는 설정에서 바꿔도 아무 일도 일어나지 않는다. 실제 처리는 StudioPage 하드코딩이다.",
    evidence: [
      "studio-app-settings.ts:104 (undo)",
      "studio-app-settings.ts:105 (redo)",
      "studio-app-settings.ts:85 (tool-hand)",
      "StudioPage.tsx:23821 (하드코딩 undo)",
    ],
    resolution:
      "키맵 흡수(1단계)의 첫 작업. 레지스트리가 chord→CommandId 를 단일 소스로 갖게 되면 dead 엔트리는 구조적으로 불가능해진다.",
  },
  {
    id: "eyedropper-toggle-divergence",
    kind: "behavior-divergence",
    commandIds: ["tool.eyedropper"],
    detail:
      "키보드 `I` 와 툴레일은 토글이고, Quick Deck·라디얼은 항상 ON 이다. 같은 명령이 진입점에 따라 다르게 동작한다.",
    evidence: [
      "StudioPage.tsx:23581-23586 (키보드 토글)",
      "StudioLeftToolRail.tsx:787-793 (툴레일 토글)",
      "StudioPage.tsx:23117-23119 (라디얼 항상 ON)",
    ],
    resolution:
      "라디얼 흡수(4단계)에서 토글 시맨틱으로 통일한다. 스포이드는 '집고 원래 도구로 복귀'가 CSP·Procreate 공통 기대다.",
  },
  {
    id: "fill-id-divergence",
    kind: "id-divergence",
    commandIds: ["tool.fill"],
    detail:
      "같은 채우기 명령을 키맵은 `tool-fill`, 메뉴는 `draw/fill`, 팔레트는 `fill`, 라디얼은 `advanced-fill` 로 부른다.",
    evidence: [
      "studio-app-settings.ts:88",
      "studio-main-menu-groups.ts:1025",
      "studio-quick-access-integration.ts:15",
      "studio-quick-actions.ts:32 (advanced-fill)",
    ],
    resolution: "`tool.fill` 로 수렴. 라디얼의 `advanced-fill` 은 alias 로만 남긴다.",
  },
  {
    id: "balloon-id-divergence",
    kind: "id-divergence",
    commandIds: ["insert.balloon", "text.add-balloon"],
    detail:
      "메뉴 `insert/bubble` 과 라디얼·팔레트 `add-bubble` 이 같은 결과를 내지만 별도 id 로 유지된다.",
    evidence: [
      "studio-main-menu-groups.ts:528",
      "studio-quick-actions.ts:30",
      "studio-quick-access-integration.ts:24",
    ],
    resolution:
      "`text.add-balloon` 으로 수렴하고 메뉴 항목은 같은 명령을 가리키게 한다. §15.3 은 말풍선을 Text & Balloon 그룹에 둔다.",
  },
  {
    id: "transform-tool-vs-pixel",
    kind: "id-divergence",
    commandIds: ["tool.transform", "transform.pixel-selection"],
    detail:
      "키맵의 `tool-transform`(⇧T, 변형 도구)과 팔레트의 `transform`(픽셀 선택 변형)이 같은 단어를 쓰지만 다른 명령이다.",
    evidence: [
      "studio-app-settings.ts:95",
      "studio-quick-access-integration.ts:129-136",
    ],
    resolution:
      "라벨을 '변형 도구' / '픽셀 선택 변형'으로 명시 분리하고 팔레트 표기를 바꾼다.",
  },
  {
    id: "help-row-multiplexing",
    kind: "row-covers-multiple-commands",
    commandIds: [
      "tool.smudge",
      "tool.wet-mix",
      "edit.cut",
      "edit.copy",
      "edit.paste",
      "edit.paste-in-place",
      "layer.bring-front",
      "layer.bring-forward",
      "layer.send-back",
      "layer.send-backward",
      "brush.size-decrease",
      "brush.size-increase",
    ],
    detail:
      "도움말 37행 중 6행이 두 명령을 한 줄에 겸한다(`N · ⇧N`, `⌘X · ⌘C`, `⌘V · ⌘⇧V`, `⌘] · ⌘⇧]`, `⌘[ · ⌘⇧[`, `[ · ]`). 그래서 도움말 행 수(37)와 명령 수는 1:1 이 아니다.",
    evidence: [
      "StudioShortcutsHelp.tsx:49-55,63-66,91,92,111,112",
    ],
    resolution:
      "도움말이 카탈로그에서 렌더되면 행 병합은 표시 레이어의 결정이 된다. 병합 규칙을 `shortcut` 값에서 파생하도록 만든다.",
  },
]);
