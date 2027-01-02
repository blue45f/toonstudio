import {
  ko,
  en,
  vendorAlias,
  csp,
  cspEn,
  ps,
  psKo,
  krita,
  procreate,
  ours,
  defineCommand,
  menu,
  editMenu,
  quickAccess,
  radial,
  keymap,
  help,
  drawingOption,
  selectMenuTool,
  type StudioCommandCatalogEntry,
} from "./catalog-builders";

export const STUDIO_COMMAND_ENTRIES_TOOLS_INSERT: readonly StudioCommandCatalogEntry[] =
  Object.freeze([
  /* -------------------------------------------------------------- window */
  defineCommand({
    id: "window.canvas-only",
    labels: [ko("캔버스만 보기"), en("Canvas only")],
    aliases: [csp("전체 화면 표시"), ps("Screen Mode"), krita("Canvas Only Mode"), procreate("Full Screen"), ours("화면 넓게"), ours("캔버스만"), ours("Zen 집중"), ours("집중 모드"), vendorAlias("toonstudio", "en")("Widen canvas view"), vendorAlias("toonstudio", "en")("Full-screen canvas")],
    shortcut: "`",
    origins: [
      menu("window/canvas-only", { shortcut: "`" }),
      keymap("toggle-chrome", { shortcut: "`" }),
      help("view.toggleCanvas", { shortcut: "`" }),
    ],
  }),
  defineCommand({
    id: "window.quick-hud",
    labels: [
      ko("캔버스 퀵 HUD", "포인터 근처에 6칸짜리 퀵 HUD를 열어요."),
      en("Canvas Quick HUD"),
    ],
    aliases: [ours("퀵 HUD"), csp("Quick Access")],
    shortcut: "Shift+Space",
    origins: [keymap("quick-hud", { shortcut: "Shift+Space" })],
  }),
  defineCommand({
    id: "window.quick-access-palette",
    labels: [ko("빠른 액세스 팔레트"), en("Quick access palette")],
    aliases: [csp("퀵 액세스"), ps("Command Search"), krita("Search Actions")],
    shortcut: "⇧Q",
    origins: [menu("window/quick-access-palette", { shortcut: "⇧Q" })],
  }),
  defineCommand({
    id: "window.command-bar",
    labels: [
      ko("명령 바", "메뉴바 아래에 늘 떠 있는 명령 바를 보이거나 숨겨요. 칸 구성은 명령 바 설정에서 바꿔요."),
      en("Command bar"),
    ],
    aliases: [csp("커맨드 바"), cspEn("Command Bar"), krita("Toolbars")],
    origins: [
      menu("window/command-bar", {
        note: "호스트가 toggleCommandBar 를 배선하기 전에는 메뉴 행이 스스로 비활성화된다(메뉴바 명령 바 설정이 대체 경로).",
      }),
    ],
  }),
  defineCommand({
    id: "window.left-panel",
    labels: [ko("왼쪽 패널 표시 전환"), en("Toggle left panel")],
    aliases: [ps("Toggle Panels"), krita("Show Dockers")],
    origins: [menu("window/left-panel")],
  }),
  defineCommand({
    id: "window.right-panel",
    // 이 행이 여닫는 패널은 스스로를 "작업 패널"이라고 부른다
    // (`StudioInspectorNavigator` COPY.panelTitle, `StudioInspectorAsideShell`
    // aria-label). 검색 색인의 canonical 이름은 화면에 보이는 이름이어야 하므로
    // 라벨이 그쪽을 따라가고, 예전 이름 "속성 패널"은 손버릇이 끊기지 않게
    // 우리 레거시 별칭으로 남긴다.
    labels: [ko("작업 패널 표시 전환"), en("Toggle work panel")],
    aliases: [
      ours("속성 패널"), ours("레이어 패널"), ours("레이어 창"), ours("레이어"),
      ps("Properties Panel"),
      krita("Tool Options Docker"),
    ],
    origins: [menu("window/right-panel")],
  }),
  defineCommand({
    id: "window.tool-properties",
    labels: [ko("도구 속성", "지금 도구와 선택한 항목의 속성 팔레트를 열어요."), en("Tool properties")],
    aliases: [csp("도구 속성"), ps("Options Bar"), krita("Tool Options"), procreate("Brush Settings")],
    origins: [radial("properties"), quickAccess("properties")],
  }),
  defineCommand({
    id: "window.reference-panel",
    labels: [ko("참고 이미지 창"), en("Reference window")],
    aliases: [csp("서브 뷰"), ps("Reference Panel"), krita("Reference Images Tool"), procreate("Reference")],
    origins: [menu("window/reference-window")],
  }),
  defineCommand({
    id: "window.page-sequence",
    labels: [ko("페이지 시퀀스"), en("Page sequence")],
    aliases: [csp("페이지 관리"), ps("Artboards")],
    origins: [menu("comic/page-sequence")],
  }),
  // 화면 구성 세 단계(간단히·집중·전체). 문서 팝오버의 '화면 구성'과 같은 이름으로도 찾힌다.
  defineCommand({ id: "window.density-simple", labels: [ko("간단히 레이아웃", "기본 화면 구성으로 돌아가요."), en("Simple layout")],
    aliases: [ours("화면 구성 간단히"), ours("간단히"), ours("기본 화면")], origins: [menu("window/density-simple")] }),
  defineCommand({ id: "window.density-focus", labels: [ko("집중 작업"), en("Focus layout")],
    aliases: [ours("슈퍼심플"), ours("화면 구성 집중"), ours("집중"), procreate("Minimal UI")], origins: [menu("window/density-focus")] }),
  defineCommand({ id: "window.density-full", labels: [ko("전체 레이아웃"), en("Full layout")],
    aliases: [ours("전체 기능"), ours("화면 구성 전체")], origins: [menu("window/density-full")] }),
  defineCommand({ id: "window.all-tools", labels: [ko("모든 도구 보기", "레일에 없는 도구까지 한 창에서 골라요."), en("All tools")],
    aliases: [ours("모든 도구"), ours("전체 도구"), ours("도구 목록")], origins: [menu("window/all-tools")] }),
  defineCommand({
    id: "window.collapse-side-panels",
    labels: [ko("패널 접어 넓게"), en("Collapse side panels")],
    aliases: [ps("Collapse Panels"), krita("Hide Dockers")],
    origins: [menu("window/wide")],
  }),
  defineCommand({
    id: "window.tools-companion",
    labels: [ko("멀티 디스플레이 작업공간…"), en("Multi-display companion…")],
    aliases: [ps("New Window for"), krita("New Window")],
    origins: [menu("window/tools-companion")],
  }),
  defineCommand({ id: "window.device-guide", labels: [ko("이 기기에서 할 수 있는 작업"), en("Tasks available on this device")], aliases: [ours("기기 안내")], origins: [menu("window/device-guide")] }),
  defineCommand({
    id: "window.app-settings",
    labels: [ko("애플리케이션 설정"), en("Application settings")],
    aliases: [csp("환경 설정"), ps("Preferences"), krita("Configure Krita"), procreate("Settings")],
    origins: [
      menu("edit/app-settings"),
      editMenu("app-settings"),
    ],
  }),

  /* ---------------------------------------------------------------- tool */
  defineCommand({
    id: "tool.select",
    labels: [ko("오브젝트 선택", "요소를 선택하고 옮겨요."), en("Object select")],
    aliases: [csp("오브젝트"), ps("Move Tool"), krita("Select Shapes Tool"), procreate("Selection")],
    shortcut: "V",
    origins: [
      keymap("tool-select", { shortcut: "V" }),
      radial("select"),
      quickAccess("select", { shortcut: "V" }),
    ],
  }),
  defineCommand({
    id: "tool.hand",
    labels: [ko("핸드(팬)"), en("Hand (pan)")],
    aliases: [csp("손바닥"), ps("Hand Tool"), krita("Pan Tool"), procreate("두 손가락 드래그")],
    shortcut: "Space",
    origins: [
      keymap("tool-hand", {
        shortcut: "Space",
        status: "dead",
        note: "studio-app-settings.ts:85 — 재매핑해도 아무 일도 일어나지 않는다.",
      }),
    ],
  }),
  defineCommand({
    id: "tool.pen",
    labels: [ko("펜"), en("Pen")],
    aliases: [csp("펜"), cspEn("Pen"), ps("Brush Tool"), krita("Freehand Brush Tool"), procreate("Brush")],
    shortcut: "B",
    origins: [
      keymap("tool-pen", { shortcut: "B" }),
      menu("brush/pen", { shortcut: "B" }),
      radial("pen"),
      quickAccess("pen", { shortcut: "B" }),
      help("drawing.pen", { shortcut: "B" }),
    ],
    note: "펜/지우개 전환이 8사이트에 복붙돼 있고 부수효과가 4갈래다(ux-audit-v5 §2.4).",
  }),
  defineCommand({
    id: "tool.pixel-pen",
    labels: [ko("픽셀 펜"), en("Pixel pen")],
    aliases: [csp("도트 펜"), ps("Pencil Tool"), krita("Pixel Brush")],
    shortcut: "P",
    origins: [keymap("tool-pixel", { shortcut: "P" })],
  }),
  defineCommand({
    id: "tool.eraser",
    labels: [ko("지우개"), en("Eraser")],
    aliases: [csp("지우개"), ps("Eraser Tool"), krita("Eraser"), procreate("Erase")],
    shortcut: "E",
    origins: [
      keymap("tool-eraser", { shortcut: "E" }),
      menu("brush/eraser", { shortcut: "E" }),
      radial("eraser"),
      quickAccess("eraser", { shortcut: "E" }),
      help("drawing.eraser", { shortcut: "E" }),
    ],
  }),
  defineCommand({
    id: "tool.fill",
    labels: [ko("채우기"), en("Fill")],
    // "페인트 버킷"은 한국어권 Photoshop 사용자가 실제로 부르는 이름이다.
    // 감사 §2.8 8개 질의 중 1번이 이 표기로 들어온다.
    aliases: [
      csp("채우기"),
      ps("Paint Bucket"),
      psKo("페인트 버킷"),
      psKo("페인트 통"),
      krita("Fill Tool"),
      procreate("ColorDrop"),
    ],
    shortcut: "G",
    origins: [
      keymap("tool-fill", { shortcut: "G" }),
      menu("brush/fill", { shortcut: "G" }),
      quickAccess("fill", { shortcut: "G" }),
      radial("advanced-fill", {
        note: "라디얼만 `advanced-fill` 로 부른다 — conflict `fill-id-divergence`.",
      }),
      help("edit.fill", { shortcut: "G" }),
    ],
  }),
  defineCommand({
    id: "tool.eyedropper",
    labels: [ko("스포이드"), en("Eyedropper")],
    aliases: [csp("스포이트"), ps("Eyedropper Tool"), krita("Color Sampler"), procreate("Color Picker")],
    shortcut: "I",
    origins: [
      keymap("tool-eyedropper", { shortcut: "I" }),
      radial("eyedropper"),
      quickAccess("eyedropper", { shortcut: "I" }),
    ],
    note: "키보드·툴레일은 토글, Quick Deck·라디얼은 항상 ON — conflict `eyedropper-toggle-divergence`.",
  }),
  defineCommand({
    id: "tool.lasso",
    labels: [ko("올가미 선택"), en("Lasso select")],
    aliases: [csp("올가미 선택"), ps("Lasso Tool"), krita("Freehand Selection"), procreate("Freehand")],
    shortcut: "L",
    origins: [
      menu("select/lasso", { shortcut: "L" }),
      keymap("tool-lasso", { shortcut: "L" }),
    ],
  }),
  selectMenuTool("poly-lasso", "다각형 올가미", "Polygonal lasso",
    [csp("선택 범위(꺾은선)"), ps("Polygonal Lasso"), krita("Polygonal Selection")],
    "툴레일은 올가미 버튼을 lasso → poly-lasso → off 로 순환시켜 이름을 노출하지 않는다."),
  defineCommand({
    id: "tool.marquee-rect",
    labels: [ko("사각 선택"), en("Rectangular marquee")],
    aliases: [csp("선택 범위(직사각형)"), ps("Rectangular Marquee"), krita("Rectangular Selection"), procreate("Rectangle")],
    shortcut: "M",
    origins: [
      menu("select/marquee-rect", { shortcut: "M" }),
      keymap("tool-marquee", { shortcut: "M" }),
    ],
  }),
  defineCommand({
    id: "tool.marquee-ellipse",
    labels: [ko("원형 선택"), en("Elliptical marquee")],
    aliases: [csp("선택 범위(타원)"), ps("Elliptical Marquee"), krita("Elliptical Selection"), procreate("Ellipse")],
    shortcut: "⇧M",
    origins: [
      menu("select/marquee-ellipse", { shortcut: "⇧M" }),
      keymap("tool-marquee-circle", { shortcut: "Shift+M" }),
    ],
  }),
  selectMenuTool("magic-wand", "자동 선택 (마술봉)", "Magic wand",
    [csp("자동 선택"), ps("Magic Wand"), krita("Contiguous Selection"), procreate("Automatic"), ours("매직완드")]),
  selectMenuTool("quick-select", "빠른 선택", "Quick select", [ps("Quick Selection Tool")]),
  selectMenuTool("selection-brush", "선택 브러시", "Selection brush"),
  selectMenuTool("color-range", "색 범위 선택", "Color range select",
    [csp("색역 선택"), ps("Color Range"), krita("Similar Color Selection")]),
  defineCommand({
    id: "tool.transform",
    labels: [ko("변형"), en("Transform")],
    aliases: [csp("변형"), ps("Free Transform"), krita("Transform Tool"), procreate("Transform")],
    shortcut: "⇧T",
    origins: [keymap("tool-transform", { shortcut: "Shift+T" })],
    note: "팔레트의 `transform`(픽셀 선택 변형)과 다른 명령이다 — conflict `transform-tool-vs-pixel`.",
  }),
  defineCommand({
    id: "tool.crop",
    labels: [ko("자르기"), en("Crop")],
    aliases: [csp("자르기"), ps("Crop Tool"), krita("Crop Tool"), procreate("Crop & Resize")],
    shortcut: "C",
    origins: [keymap("tool-crop", { shortcut: "C" })],
  }),
  defineCommand({
    id: "tool.comment",
    labels: [ko("위치 댓글"), en("Pin comment")],
    aliases: [ps("Note Tool"), ours("위치 댓글")],
    shortcut: "⌥C",
    origins: [keymap("tool-comment", { shortcut: "Alt+C" })],
  }),
  defineCommand({
    id: "tool.smudge",
    labels: [ko("문지르기"), en("Smudge")],
    aliases: [csp("색 혼합"), ps("Smudge Tool"), krita("Smudge Brush"), procreate("Smudge")],
    shortcut: "N",
    origins: [
      keymap("tool-blend", { shortcut: "N" }),
      help("drawing.blendWet", {
        shortcut: "N · ⇧N",
        note: "한 행이 문지르기·혼색 두 명령을 겸한다.",
      }),
    ],
  }),
  defineCommand({
    id: "tool.wet-mix",
    labels: [ko("혼색 브러시"), en("Wet mix brush")],
    aliases: [csp("색 혼합 · 흐리기"), ps("Mixer Brush"), krita("Color Smudge Brush")],
    shortcut: "⇧N",
    origins: [
      keymap("tool-wet-mix", { shortcut: "Shift+N" }),
      radial("wet-mix"),
      quickAccess("wet-mix"),
      help("drawing.blendWet", { shortcut: "N · ⇧N" }),
    ],
  }),
  defineCommand({
    id: "tool.dodge-burn",
    labels: [ko("닷지 · 번"), en("Dodge · burn")],
    aliases: [csp("닷지"), ps("Dodge Tool"), krita("Dodge and Burn"), procreate("Adjustments")],
    shortcut: "O",
    origins: [
      keymap("tool-dodge-burn", { shortcut: "O" }),
      radial("dodge-burn"),
      quickAccess("dodge-burn"),
      help("drawing.dodgeBurn", { shortcut: "O" }),
    ],
  }),
  defineCommand({
    id: "tool.liquify",
    labels: [ko("리퀴파이"), en("Liquify")],
    aliases: [csp("액화"), ps("Liquify"), krita("Liquify Transform"), procreate("Liquify")],
    shortcut: "J",
    origins: [keymap("tool-liquify", { shortcut: "J" })],
  }),
  defineCommand({
    id: "tool.lettering",
    labels: [ko("레터링(텍스트 · 말풍선)"), en("Lettering (text · balloon)")],
    aliases: [csp("텍스트"), ps("Type Tool"), krita("Text Tool"), procreate("Add Text")],
    shortcut: "T",
    origins: [
      keymap("tool-lettering", { shortcut: "T" }),
      help("edit.text", { shortcut: "T" }),
    ],
  }),
  defineCommand({
    id: "tool.zoom",
    labels: [ko("보기 확대 · 축소"), en("Zoom tool")],
    aliases: [csp("돋보기"), ps("Zoom Tool"), krita("Zoom Tool")],
    shortcut: "Z",
    origins: [keymap("tool-zoom", { shortcut: "Z" })],
  }),
  defineCommand({
    id: "tool.rotate-view",
    labels: [ko("보기 회전"), en("Rotate view tool")],
    aliases: [csp("회전"), ps("Rotate View Tool"), krita("Rotate Canvas")],
    shortcut: "R",
    origins: [keymap("tool-rotate-view", { shortcut: "R" })],
  }),
  defineCommand({
    id: "tool.smart-shape",
    labels: [ko("스마트 도형"), en("Smart shape")],
    aliases: [csp("도형"), ps("Shape Tool"), krita("Shape Tools"), procreate("QuickShape")],
    origins: [menu("brush/smart-shape")],
  }),

  defineCommand({
    id: "brush.correct-current-stroke",
    labels: [ko("현재 스트로크 교정"), en("Correct current stroke")],
    aliases: [procreate("Edit Shape"), csp("도형 편집")],
    shortcut: "⌥⇧Q",
    origins: [menu("brush/correct-current-stroke", { shortcut: "⌥⇧Q" }), keymap("correct-current-stroke", { shortcut: "Alt+Shift+Q" }), quickAccess("correct-current-stroke", { shortcut: "⌥⇧Q" })],
  }),

  /* --------------------------------------------------------------- brush */
  defineCommand({
    id: "brush.size-decrease",
    labels: [ko("브러시 작게"), en("Decrease brush size")],
    aliases: [csp("브러시 크기 줄이기"), ps("Decrease Brush Size"), krita("Decrease Brush Size")],
    shortcut: "[",
    origins: [
      keymap("brush-smaller", { shortcut: "[" }),
      help("drawing.brushSize", { shortcut: "[ · ]" }),
    ],
    note: "클램프가 2원화돼 있다: studio-brush-library.ts:184 [1,80] vs studio-draw-ux.ts:17 {min:1,max:80}.",
  }),
  defineCommand({
    id: "brush.size-increase",
    labels: [ko("브러시 크게"), en("Increase brush size")],
    aliases: [csp("브러시 크기 늘리기"), ps("Increase Brush Size"), krita("Increase Brush Size")],
    shortcut: "]",
    origins: [
      keymap("brush-larger", { shortcut: "]" }),
      help("drawing.brushSize", { shortcut: "[ · ]" }),
    ],
  }),
  defineCommand({
    id: "brush.size-step",
    labels: [ko("브러시 크기 미세 조절"), en("Fine brush size step")],
    aliases: [ps("Brush Size Step")],
    shortcut: "⇧[ · ⇧]",
    origins: [help("drawing.brushSizeStep", { shortcut: "⇧ [ · ⇧ ]" })],
  }),
  defineCommand({
    id: "brush.opacity-step",
    labels: [ko("브러시 불투명도 조절"), en("Brush opacity step")],
    aliases: [csp("불투명도"), ps("Opacity"), krita("Opacity")],
    shortcut: "⌥[ · ⌥]",
    origins: [help("drawing.opacity", { shortcut: "⌥ [ · ⌥ ]" })],
  }),
  defineCommand({
    id: "brush.recent-slot",
    labels: [ko("최근 브러시 슬롯"), en("Recent brush slot")],
    aliases: [csp("보조 도구 전환"), procreate("Brush Library")],
    shortcut: "1–6",
    origins: [help("drawing.recentBrushSlots", { shortcut: "1–6" })],
  }),
  defineCommand({
    id: "brush.save-slot",
    labels: [ko("브러시 슬롯 저장"), en("Save brush slot")],
    aliases: [csp("보조 도구 등록"), krita("Save New Brush Preset")],
    shortcut: "⇧1–6",
    origins: [help("drawing.saveBrushSlot", { shortcut: "⇧ 1–6" })],
  }),
  defineCommand({
    id: "brush.straighten-stroke",
    labels: [ko("직선 그리기"), en("Straighten stroke")],
    aliases: [csp("직선"), ps("Straight Line"), procreate("QuickLine")],
    shortcut: "⇧+드래그",
    origins: [help("drawing.straighten", { shortcut: "⇧ + 드래그", status: "documented-only" })],
  }),
  defineCommand({
    id: "brush.background-tone",
    labels: [ko("배경 · 톤"), en("Background · tone")],
    aliases: [csp("톤"), ps("Halftone Pattern"), krita("Screentone")],
    origins: [menu("brush/bg")],
  }),
  defineCommand({
    id: "brush.palette-brand",
    labels: [ko("팔레트 · 브랜드"), en("Palette · brand")],
    aliases: [csp("컬러 세트"), ps("Swatches"), krita("Palette Docker")],
    origins: [menu("brush/style")],
  }),
  defineCommand({
    id: "brush.preset-browser",
    labels: [ko("브러시 프리셋 목록"), en("Brush preset browser")],
    aliases: [csp("보조 도구 팔레트"), ps("Brush Presets"), krita("Brush Presets Docker")],
    origins: [menu("brush/preset-browser")],
  }),
  defineCommand({
    id: "brush.studio",
    labels: [ko("브러시 스튜디오"), en("Brush Studio")],
    aliases: [csp("보조 도구 상세"), ps("Brush Settings"), procreate("Brush Studio")],
    origins: [menu("brush/brush-studio")],
  }),
  defineCommand({
    id: "brush.natural-media",
    labels: [ko("자연 매체 · 안료"), en("Natural media · pigment")],
    aliases: [csp("수채 경계"), krita("Watercolor / MyPaint engines")],
    origins: [menu("brush/natural-media")],
  }),
  defineCommand({
    id: "brush.saved-library",
    labels: [ko("내 브러시"), en("My brushes")],
    aliases: [csp("내 보조 도구"), ps("Brushes Panel"), krita("Resource Manager")],
    origins: [menu("brush/my-brushes")],
  }),
  defineCommand({
    id: "brush.import-pack",
    labels: [ko("브러시 가져오기"), en("Import brushes")],
    aliases: [csp("소재 읽어들이기"), ps("Load Brushes"), krita("Import Brush Preset")],
    origins: [menu("brush/import-pack")],
  }),
  defineCommand({
    id: "brush.pixel-art",
    labels: [ko("픽셀 아트"), en("Pixel art")],
    aliases: [ours("제한 팔레트"), ps("Pixel Grid")],
    origins: [menu("brush/pixel-art")],
  }),
  defineCommand({
    id: "brush.silk-flow",
    labels: [ko("실크 대칭"), en("Silk symmetry")],
    aliases: [ours("실크 플로우"), procreate("Symmetry")],
    origins: [menu("brush/silk-flow")],
  }),

  /* --------------------------------------------------------------- color */
  defineCommand({
    id: "color.swap-primary-secondary",
    labels: [ko("주 · 보조 색 교체"), en("Swap primary and secondary color")],
    aliases: [csp("그리기색과 배경색 전환"), ps("Switch Foreground/Background"), krita("Swap Foreground/Background")],
    shortcut: "X",
    origins: [
      keymap("swap-colors", { shortcut: "X" }),
      help("drawing.swapColors", { shortcut: "X" }),
    ],
  }),
  defineCommand({
    id: "color.toggle-transparent",
    labels: [ko("투명색 그리기 토글"), en("Toggle transparent color")],
    aliases: [csp("투명색"), cspEn("Transparent color"), ours("투명 브러시")],
    shortcut: "C",
    origins: [keymap("toggle-transparent-color", { shortcut: "C" })],
  }),

  /* ----------------------------------------------------------- transform */
  defineCommand({
    id: "transform.pixel-selection",
    labels: [ko("픽셀 선택 변형"), en("Transform pixel selection")],
    aliases: [csp("선택 범위 변형"), ps("Transform Selection"), krita("Transform Selection")],
    origins: [menu("transform/pixel-transform"), quickAccess("transform")],
  }),
  defineCommand({
    id: "transform.flip-selection-horizontal",
    labels: [ko("선택 좌우 반전"), en("Flip selection horizontally")],
    aliases: [csp("좌우 반전"), ps("Flip Horizontal"), krita("Mirror Horizontally")],
    shortcut: "⇧H",
    origins: [keymap("flip-selection-h", { shortcut: "Shift+H" })],
  }),
  defineCommand({
    id: "transform.flip-selection-vertical",
    labels: [ko("선택 상하 반전"), en("Flip selection vertically")],
    aliases: [csp("상하 반전"), ps("Flip Vertical"), krita("Mirror Vertically")],
    shortcut: "⇧V",
    origins: [keymap("flip-selection-v", { shortcut: "Shift+V" })],
  }),

  /* -------------------------------------------------------------- insert */
  defineCommand({
    id: "insert.template",
    labels: [ko("템플릿 · 소재"), en("Template · assets")],
    aliases: [csp("소재"), ps("Libraries"), krita("Resources"), ours("템플릿 · 에셋")],
    origins: [menu("window/template")],
  }),
  defineCommand({
    id: "insert.collage",
    labels: [ko("콜라주"), en("Collage")],
    aliases: [ours("콜라주")],
    origins: [menu("comic/collage")],
  }),
  defineCommand({
    id: "insert.elements",
    labels: [ko("요소 · 도형"), en("Elements · shapes")],
    aliases: [csp("도형"), ps("Custom Shape")],
    origins: [menu("vector/elements")],
  }),
  defineCommand({
    id: "insert.balloon",
    labels: [ko("말풍선"), en("Speech balloon")],
    aliases: [csp("말풍선"), cspEn("Balloon"), ours("말풍선 삽입")],
    origins: [menu("text/bubble")],
    note: "라디얼·팔레트의 `add-bubble`(text.add-balloon)과 중복 — conflict `balloon-id-divergence`.",
  }),
  defineCommand({
    id: "insert.text",
    labels: [ko("텍스트"), en("Text")],
    aliases: [csp("텍스트"), ps("Type Tool"), krita("Text Tool")],
    origins: [menu("text/text")],
  }),
  defineCommand({
    id: "layer.adjustment", labels: [ko("보정 레이어 만들기"), en("New Adjustment Layer")],
    aliases: [ps("Adjustment Layer"), csp("색조 보정 레이어")], origins: [menu("layer/adjustment")],
  }),
  defineCommand({
    id: "insert.image",
    labels: [ko("이미지…"), en("Image…")],
    aliases: [csp("화상 읽어들이기"), ps("Place Embedded"), krita("Insert Image")],
    origins: [menu("layer/image")],
  }),
  defineCommand({
    id: "insert.mannequin-3d",
    labels: [ko("3D 데생 인형"), en("3D drawing mannequin")],
    aliases: [csp("3D 데생 인형"), cspEn("3D Drawing Figure")],
    origins: [menu("3d/mannequin3d")],
  }),
  defineCommand({
    id: "insert.character-3d",
    labels: [ko("3D 캐릭터 작업실"), en("3D Character Studio")],
    aliases: [csp("3D 소재"), ours("VRM 캐릭터"), ours("3D 캐릭터"), ours("캐릭터 셰이퍼"), ours("Character Shaper"),
      ours("셰이퍼"), ours("캐릭터 만들기"), ours("인물·포즈 편집"), ours("프리셋 캐릭터"), ours("헤어"), ours("의상")],
    origins: [menu("3d/character")],
  }),
  defineCommand({
    id: "insert.background-3d",
    labels: [ko("3D 배경"), en("3D background")],
    aliases: [csp("3D 배경 소재")],
    origins: [menu("3d/bg3d")],
  }),
  defineCommand({
    id: "insert.sculpt-3d",
    labels: [ko("3D 스컬프트"), en("3D sculpt")],
    aliases: [ours("스컬프트 작업대"), krita("Sculpt")],
    origins: [menu("3d/sculpt", { status: "legacy", note: "저장된 조형 명령이 조형 탭을 연다." })],
  }),
  defineCommand({
    id: "insert.page",
    labels: [ko("새 페이지"), en("New page")],
    aliases: [csp("페이지 추가"), ps("New Artboard")],
    origins: [menu("comic/page")],
  }),

  /* ---------------------------------------------------------------- text */
  defineCommand({
    id: "text.add-balloon",
    labels: [ko("말풍선 추가", "기본 대사 말풍선을 지금 페이지에 추가해요."), en("Add speech balloon")],
    aliases: [csp("말풍선 추가"), ours("대사 말풍선")],
    origins: [radial("add-bubble"), quickAccess("add-bubble")],
    note: "메뉴의 `insert/bubble` 과 같은 결과를 내지만 별도 id 로 유지되고 있다.",
  }),
]);

export const STUDIO_COMMAND_ENTRIES_AI: readonly StudioCommandCatalogEntry[] =
  Object.freeze([
  /* ------------------------------------------------------------------ ai */
  defineCommand({
    id: "ai.assist",
    labels: [ko("AI 어시스트"), en("AI assist")],
    aliases: [ps("Generative Fill"), ours("AI 어시스트")],
    origins: [menu("ai/ai-assist")],
  }),
  defineCommand({
    id: "ai.stock-images",
    labels: [ko("스톡 이미지"), en("Stock images")],
    aliases: [ps("Adobe Stock")],
    origins: [menu("ai/stock")],
  }),
  defineCommand({
    id: "ai.integrations",
    labels: [ko("연동 설정"), en("Integrations")],
    aliases: [ours("연동 설정")],
    origins: [menu("ai/integrations")],
  }),
]);

export const STUDIO_COMMAND_ENTRIES_DRAWING_OPTIONS: readonly StudioCommandCatalogEntry[] =
  Object.freeze([
  /* ---------------------------------------------- drawing options (행2 옵션 팝오버) */
  defineCommand({ id: "brush.stabilizer-strength", labels: [ko("손떨림 보정 강도", "누를 때마다 끔, 약함, 표준, 강함 순서로 바뀌어요."), en("Stroke stabilizer strength")],
    aliases: [ours("보정"), csp("손떨림 보정"), ps("Smoothing"), krita("Stabilizer"), procreate("StreamLine")], origins: [drawingOption("stabilizer")] }),
  defineCommand({ id: "brush.quickshape-snap", labels: [ko("도형 스냅", "그린 뒤 잠깐 멈추면 직선, 사각형, 타원으로 정리해요."), en("QuickShape snap")],
    aliases: [ours("스냅"), ours("그린 뒤 멈추면 도형"), csp("도형 보정")], origins: [drawingOption("quickshape")] }),
  defineCommand({ id: "brush.size-lock", labels: [ko("브러시 크기 고정", "브러시를 바꿔도 지금 두께를 유지해요."), en("Lock brush size")],
    aliases: [ours("크기 고정"), ours("두께 고정")], origins: [drawingOption("size-lock")] }),
  defineCommand({ id: "brush.stroke-sound", labels: [ko("필기음", "종이에 쓰는 소리를 차분함, 생생함, 무음 순서로 바꿔요."), en("Drawing sound")],
    aliases: [ours("소리"), ours("ASMR")], origins: [drawingOption("foley")] }),
  defineCommand({ id: "brush.nib-effect", labels: [ko("펜촉 효과", "그릴 때 펜촉 반응 효과를 바꿔요."), en("Nib feel effect")], origins: [drawingOption("nib-vfx")] }),
  defineCommand({ id: "brush.tactile-relief", labels: [ko("실물 질감", "획에 종이·물감 같은 입체 질감을 더해요."), en("Tactile relief")], origins: [drawingOption("tactile")] }),
  defineCommand({ id: "view.symmetry-guide", labels: [ko("대칭 그리기", "누를 때마다 끔, 좌우, 상하, 방사, 만화경, 실크 순서로 바뀌어요."), en("Symmetry guide")],
    aliases: [csp("대칭자"), ps("Symmetry"), krita("Mirror Tools"), procreate("Drawing Guide Symmetry")], origins: [drawingOption("symmetry")] }),
  defineCommand({ id: "view.quick-wheel", labels: [ko("퀵 휠 열기", "캔버스 위에 자주 쓰는 동작 바퀴를 열어요. 그리는 중에는 Q로도 열려요."), en("Open quick wheel")],
    aliases: [procreate("QuickMenu"), ours("방사형 메뉴")], origins: [drawingOption("quick-wheel")] }),
  defineCommand({ id: "view.mini-dock", labels: [ko("빠른 조절 바", "화면 아래에 두께·불투명도 조절 바를 열거나 닫아요."), en("Quick adjustment dock")], origins: [drawingOption("mini-dock")] }), defineCommand({ id: "color.primary-picker", labels: [ko("색", "선과 채우기에 쓸 주 색을 골라요."), en("Color")], aliases: [ours("색상"), ours("컬러"), ours("주 색"), csp("중간색"), csp("근사색"), csp("컬러 히스토리"), cspEn("Intermediate Color"), cspEn("Approximate Color"), cspEn("Color History")], origins: [drawingOption("color")] }),
  defineCommand({ id: "view.rail-handedness", labels: [ko("도구 레일 좌우 바꾸기", "왼손잡이라면 도구 레일을 오른쪽으로 옮겨요."), en("Swap tool rail side")],
    aliases: [ours("왼손잡이"), ours("손잡이 전환")], origins: [drawingOption("handedness")] }),
]);
