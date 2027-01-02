import {
  ko,
  en,
  filterLabel,
  csp,
  cspEn,
  ps,
  psKo,
  krita,
  procreate,
  ours,
  defineCommand,
  menu,
  keymap,
  help,
  type StudioCommandCatalogEntry,
} from "./catalog-builders";

export const STUDIO_COMMAND_ENTRIES_FILTER: readonly StudioCommandCatalogEntry[] =
  Object.freeze([
  /* -------------------------------------------------------------- filter */
  defineCommand({
    id: "filter.last",
    labels: [ko("마지막 필터 다시 열기"), en("Reopen last filter")],
    aliases: [ps("Last Filter"), krita("Repeat Filter")],
    origins: [menu("filter/last-filter")],
  }),
  defineCommand({
    id: "filter.gaussian-blur",
    labels: [filterLabel("gaussian-blur"), en("Gaussian blur")],
    aliases: [csp("가우시안 흐리기"), ps("Gaussian Blur"), krita("Gaussian Blur"), procreate("Gaussian Blur")],
    shortcut: "⌘⇧1",
    origins: [menu("filter/gaussian-blur", { shortcut: "⌘⇧1" })],
  }),
  defineCommand({
    id: "filter.motion-blur",
    labels: [filterLabel("motion-blur"), en("Motion blur")],
    aliases: [csp("이동 흐리기"), ps("Motion Blur"), krita("Motion Blur"), procreate("Motion Blur")],
    shortcut: "⌘⇧2",
    origins: [menu("filter/motion-blur", { shortcut: "⌘⇧2" })],
  }),
  defineCommand({
    id: "filter.hue-saturation-brightness",
    labels: [filterLabel("hue-saturation-brightness"), en("Hue / saturation / brightness")],
    aliases: [csp("색조·채도·명도"), ps("Hue/Saturation"), krita("HSV Adjustment"), procreate("Hue, Saturation, Brightness")],
    shortcut: "⌘⇧3",
    origins: [menu("filter/hue-saturation-brightness", { shortcut: "⌘⇧3" })],
  }),
  defineCommand({
    id: "filter.brightness-contrast",
    labels: [filterLabel("brightness-contrast"), en("Brightness / contrast")],
    aliases: [csp("밝기·대비"), ps("Brightness/Contrast"), krita("Brightness/Contrast")],
    shortcut: "⌘⇧4",
    origins: [menu("filter/brightness-contrast", { shortcut: "⌘⇧4" })],
  }),
  defineCommand({
    id: "filter.color-curves",
    labels: [filterLabel("color-curves"), en("Color curves")],
    aliases: [csp("톤 커브"), ps("Curves"), krita("Color Adjustment Curves"), procreate("Curves")],
    shortcut: "⌘⇧5",
    origins: [menu("filter/color-curves", { shortcut: "⌘⇧5" })],
  }),
  // 아래 둘은 위 필터들과 달리 픽셀을 굽지 않는다 — 선택 레이어의 보정 파라미터를
  // 편집하는 비파괴 경로(§15.3 Filter ▸ Adjustment Layer)로, 인스펙터 보정 패널을 연다.
  defineCommand({
    id: "filter.levels",
    labels: [ko("레이어 보정 · 레벨"), en("Layer adjustment · Levels")],
    aliases: [cspEn("Level Correction"), ps("Levels"), krita("Levels")],
    origins: [menu("filter/levels")],
    note: "검색 코퍼스의 `property.levels` 와 같은 목적지다. 이쪽은 메뉴에서 가는 명령 경로.",
  }),
  defineCommand({
    id: "filter.tone-curve",
    labels: [ko("레이어 보정 · 톤 커브"), en("Layer adjustment · Tone curve")],
    aliases: [cspEn("Tonal Correction"), psKo("곡선"), krita("Color Adjustment Curves")],
    origins: [menu("filter/tone-curve")],
    note: "파괴적 `filter.color-curves`(색상 커브 다이얼로그)와 다른 명령이다 — 이쪽은 레이어 보정.",
  }),
  defineCommand({
    id: "filter.mosaic",
    labels: [filterLabel("mosaic"), en("Mosaic / pixelate")],
    aliases: [csp("모자이크"), ps("Mosaic"), krita("Pixelize")],
    origins: [menu("filter/mosaic")],
  }),
  defineCommand({
    id: "filter.radial-blur",
    labels: [filterLabel("radial-blur"), en("Radial blur")],
    aliases: [csp("방사 흐리기"), ps("Radial Blur"), krita("Lens Blur")],
    origins: [menu("filter/radial-blur")],
  }),
  defineCommand({
    id: "filter.zoom-blur",
    labels: [filterLabel("zoom-blur"), en("Zoom blur")],
    aliases: [csp("줌 흐리기"), ps("Radial Blur · Zoom")],
    origins: [menu("filter/zoom-blur")],
  }),
  defineCommand({
    id: "filter.chromatic-aberration",
    labels: [filterLabel("chromatic-aberration"), en("Chromatic aberration")],
    aliases: [ps("Lens Correction"), procreate("Chromatic Aberration")],
    origins: [menu("filter/chromatic-aberration")],
  }),
  defineCommand({
    id: "filter.glitch",
    labels: [filterLabel("glitch"), en("Glitch")],
    aliases: [procreate("Glitch"), ours("글리치")],
    origins: [menu("filter/glitch")],
  }),
  defineCommand({
    id: "filter.scanline",
    labels: [filterLabel("scanline"), en("Scanline (CRT)")],
    aliases: [ps("Halftone Pattern · Line"), ours("스캔라인")],
    origins: [menu("filter/scanline")],
  }),
  defineCommand({
    id: "filter.vignette",
    labels: [filterLabel("vignette"), en("Vignette")],
    aliases: [ps("Lens Correction · Vignette"), krita("Vignette"), procreate("Vignette")],
    origins: [menu("filter/vignette")],
  }),
  defineCommand({
    id: "filter.lens-flare",
    labels: [filterLabel("lens-flare"), en("Lens flare")],
    aliases: [ps("Lens Flare"), krita("Lens Flare")],
    origins: [menu("filter/lens-flare")],
  }),
  defineCommand({
    id: "filter.emboss",
    labels: [filterLabel("emboss"), en("Emboss")],
    aliases: [csp("엠보스"), ps("Emboss"), krita("Emboss")],
    origins: [menu("filter/emboss")],
  }),
  defineCommand({
    id: "filter.solarize",
    labels: [filterLabel("solarize"), en("Solarize")],
    aliases: [ps("Solarize"), krita("Solarize")],
    origins: [menu("filter/solarize")],
  }),
  defineCommand({
    id: "filter.threshold",
    labels: [filterLabel("threshold"), en("Threshold")],
    aliases: [csp("2치화"), ps("Threshold"), krita("Threshold"), ours("한계값 (흑백 2값)"), ours("먹선 임계값")],
    origins: [menu("filter/threshold")],
  }),
  defineCommand({
    id: "filter.oil-paint",
    labels: [filterLabel("oil-paint"), en("Oil paint")],
    aliases: [ps("Oil Paint"), krita("Oilpaint")],
    origins: [menu("filter/oil-paint")],
  }),
  defineCommand({
    id: "filter.surface-blur",
    labels: [filterLabel("surface-blur"), en("Surface blur")],
    aliases: [ps("Surface Blur"), krita("Edge preserving blur")],
    origins: [menu("filter/surface-blur")],
  }),
  defineCommand({
    id: "filter.lens-blur",
    labels: [filterLabel("lens-blur"), en("Lens blur")],
    aliases: [ps("Lens Blur"), krita("Lens Blur")],
    origins: [menu("filter/lens-blur")],
  }),
  defineCommand({
    id: "filter.field-iris-blur",
    labels: [filterLabel("field-iris-blur"), en("Field / iris blur")],
    aliases: [ps("Iris Blur"), ours("필드 아이리스 블러")],
    origins: [menu("filter/field-iris-blur")],
  }),
  defineCommand({
    id: "filter.tilt-shift-blur",
    labels: [filterLabel("tilt-shift-blur"), en("Tilt-shift blur")],
    aliases: [ps("Tilt-Shift"), procreate("Perspective Blur")],
    origins: [menu("filter/tilt-shift-blur")],
  }),
  defineCommand({
    id: "filter.selective-gaussian-blur",
    labels: [filterLabel("selective-gaussian-blur"), en("Selective Gaussian blur")],
    aliases: [krita("Gaussian Blur · selective")],
    origins: [menu("filter/selective-gaussian-blur")],
  }),
  defineCommand({
    id: "filter.tileable-blur",
    labels: [filterLabel("tileable-blur"), en("Tileable blur")],
    aliases: [krita("Blur · wrap around"), ours("타일러블 블러")],
    origins: [menu("filter/tileable-blur")],
  }),
  defineCommand({
    id: "filter.line-cleanup",
    labels: [filterLabel("line-cleanup"), en("Line art cleanup")],
    aliases: [csp("선화 추출"), ps("Sketch Cleanup")],
    origins: [menu("filter/line-cleanup")],
  }),
  defineCommand({
    id: "filter.screentone-removal",
    labels: [filterLabel("screentone-removal"), en("Screentone removal")],
    aliases: [csp("톤 제거"), ours("스크린톤 제거")],
    origins: [menu("filter/screentone-removal")],
  }),
  defineCommand({
    id: "filter.jpeg-artifact-reduction",
    labels: [filterLabel("jpeg-artifact-reduction"), en("JPEG artifact reduction")],
    aliases: [ps("Reduce Noise · JPEG Artifact"), ours("JPEG 아티팩트 감소")],
    origins: [menu("filter/jpeg-artifact-reduction")],
  }),
  defineCommand({
    id: "filter.edge-aware-denoise",
    labels: [filterLabel("edge-aware-denoise"), en("Edge-aware denoise")],
    aliases: [ps("Reduce Noise"), krita("Wavelet Noise Reducer"), ours("엣지 보존 노이즈 감소")],
    origins: [menu("filter/edge-aware-denoise")],
  }),
  defineCommand({
    id: "filter.dust-scratches",
    labels: [filterLabel("dust-scratches"), en("Dust and scratches")],
    aliases: [ps("Dust & Scratches")],
    origins: [menu("filter/dust-scratches")],
  }),
  defineCommand({
    id: "filter.difference-of-gaussians",
    labels: [filterLabel("difference-of-gaussians"), en("Difference of Gaussians")],
    aliases: [krita("Edge Detection · DoG"), ps("High Pass")],
    origins: [menu("filter/difference-of-gaussians")],
  }),
  defineCommand({
    id: "filter.color-to-alpha",
    labels: [filterLabel("color-to-alpha"), en("Color to alpha")],
    aliases: [krita("Color to Alpha"), ps("Blending Options · Blend If")],
    origins: [menu("filter/color-to-alpha")],
  }),
  defineCommand({
    id: "filter.duotone",
    labels: [filterLabel("duotone"), en("Sepia / duotone")],
    aliases: [ps("Duotone"), krita("Gradient Map")],
    origins: [menu("filter/duotone")],
  }),
  defineCommand({
    id: "filter.noise-add",
    labels: [filterLabel("noise-add"), en("Add noise")],
    aliases: [ps("Add Noise"), krita("Random Noise"), procreate("Noise")],
    origins: [menu("filter/noise-add")],
  }),
  // 필터 유니온 웨이브 16종. 엔진·다이얼로그·검색 메타데이터는 이미 출하돼 있었지만
  // 메뉴 행이 없어 갤러리 검색으로만 도달할 수 있었다 — 이 16개가 그 문이다.
  defineCommand({
    id: "filter.wave-warp",
    labels: [filterLabel("wave-warp"), en("Wave warp")],
    aliases: [ps("Wave"), krita("Wave"), ours("사인 웨이브")],
    origins: [menu("filter/wave-warp")],
  }),
  defineCommand({
    id: "filter.ripple-warp",
    labels: [filterLabel("ripple-warp"), en("Ripple warp")],
    aliases: [ps("Ripple"), krita("Ripple"), ours("원형 리플")],
    origins: [menu("filter/ripple-warp")],
  }),
  defineCommand({
    id: "filter.fisheye",
    labels: [filterLabel("fisheye"), en("Fisheye")],
    aliases: [ps("Spherize"), krita("Lens Correction · barrel")],
    origins: [menu("filter/fisheye")],
  }),
  defineCommand({
    id: "filter.twirl",
    labels: [filterLabel("twirl"), en("Twirl")],
    aliases: [ps("Twirl"), krita("Twirl"), ours("트월 회전")],
    origins: [menu("filter/twirl")],
  }),
  defineCommand({
    id: "filter.pinch-bloat",
    labels: [filterLabel("pinch-bloat"), en("Pinch / bloat")],
    aliases: [ps("Pinch"), ours("핀치 · 블로트"), ours("핀치 / 블로트")],
    origins: [menu("filter/pinch-bloat")],
  }),
  defineCommand({
    id: "filter.lens-distortion",
    labels: [filterLabel("lens-distortion"), en("Lens distortion")],
    aliases: [ps("Lens Correction"), krita("Lens Correction")],
    origins: [menu("filter/lens-distortion")],
  }),
  defineCommand({
    id: "filter.film-grain-pro",
    labels: [filterLabel("film-grain-pro"), en("Cinema film grain")],
    aliases: [ps("Film Grain"), krita("Film Grain")],
    origins: [menu("filter/film-grain-pro")],
  }),
  defineCommand({
    id: "filter.salt-pepper",
    labels: [filterLabel("salt-pepper"), en("Salt and pepper noise")],
    aliases: [krita("Random Pick"), ours("소금 후추 노이즈")],
    origins: [menu("filter/salt-pepper")],
  }),
  defineCommand({
    id: "filter.rgb-noise",
    labels: [filterLabel("rgb-noise"), en("RGB channel noise")],
    aliases: [krita("Noise · RGB"), ours("채널 노이즈")],
    origins: [menu("filter/rgb-noise")],
  }),
  defineCommand({
    id: "filter.perlin-texture",
    labels: [filterLabel("perlin-texture"), en("Fractal value texture")],
    aliases: [ps("Clouds · Difference"), krita("Pattern · fractal")],
    origins: [menu("filter/perlin-texture")],
  }),
  defineCommand({
    id: "filter.pointillize",
    labels: [filterLabel("pointillize"), en("Pointillize")],
    aliases: [ps("Pointillize"), krita("Halftone · dots"), ours("포인틸리즘")],
    origins: [menu("filter/pointillize")],
  }),
  defineCommand({
    id: "filter.stained-glass",
    labels: [filterLabel("stained-glass"), en("Stained glass")],
    aliases: [ps("Stained Glass"), krita("Halftone · cells")],
    origins: [menu("filter/stained-glass")],
  }),
  defineCommand({
    id: "filter.poster-edges",
    labels: [filterLabel("poster-edges"), en("Poster edges")],
    aliases: [ps("Poster Edges"), csp("포스터화")],
    origins: [menu("filter/poster-edges")],
  }),
  defineCommand({
    id: "filter.photocopy",
    labels: [filterLabel("photocopy"), en("Photocopy")],
    aliases: [ps("Photocopy"), krita("Threshold · high contrast"), ours("고대비 포토카피")],
    origins: [menu("filter/photocopy")],
  }),
  defineCommand({
    id: "filter.normal-map",
    labels: [filterLabel("normal-map"), en("Normal map")],
    aliases: [ps("Generate Normal Map"), krita("Height to Normal Map")],
    origins: [menu("filter/normal-map")],
  }),
  defineCommand({
    id: "filter.god-rays",
    labels: [filterLabel("god-rays"), en("God rays")],
    aliases: [ps("Radial Blur · zoom light"), ours("갓 레이"), ours("볼류메트릭 광선")],
    origins: [menu("filter/god-rays")],
  }),
  defineCommand({
    id: "filter.polar-coordinates",
    labels: [filterLabel("polar-coordinates"), en("Polar coordinates")],
    aliases: [csp("극좌표"), ps("Polar Coordinates"), krita("Polar Coordinates")],
    origins: [menu("filter/polar-coordinates")],
  }),
]);

export const STUDIO_COMMAND_ENTRIES_HELP_AND_WORKFLOW: readonly StudioCommandCatalogEntry[] =
  Object.freeze([
  /* ---------------------------------------------------------------- help */
  defineCommand({
    id: "help.feature-tutorials",
    labels: [ko("사용법 · 기능 튜토리얼"), en("Feature tutorials")],
    aliases: [csp("사용법"), ps("Learn"), krita("Tutorials")],
    origins: [menu("help/feature-tutorials")],
  }),
  defineCommand({
    id: "help.shortcuts",
    labels: [ko("단축키 · 기본 조작"), en("Shortcuts")],
    aliases: [csp("단축키 설정"), ps("Keyboard Shortcuts"), krita("Configure Shortcuts"), procreate("Gesture Controls")],
    shortcut: "?",
    origins: [
      menu("help/shortcuts", { shortcut: "?" }),
      keymap("shortcuts-help", { shortcut: "?" }),
      help("view.help", { shortcut: "?" }),
    ],
  }),
  defineCommand({
    id: "help.command-search",
    labels: [
      ko("명령 · 속성 통합 검색", "명령, 속성, 패널, 튜토리얼을 한 번에 찾아요."),
      en("Command search"),
    ],
    aliases: [
      csp("명령 검색"),
      cspEn("Command Search"),
      ps("Search"),
      krita("Search Actions"),
      procreate("빠른 메뉴"),
    ],
    shortcut: "F1",
    origins: [menu("help/command-search", { shortcut: "F1" })],
    note: "다이얼로그와 F1 바인딩은 Wave D 가 출하했고, 이 항목이 메뉴 진입점을 낸다.",
  }),
  defineCommand({
    id: "help.terminology-search",
    labels: [
      ko("CSP · Photoshop 용어 찾기", "쓰던 프로그램의 기능 이름이 ToonStudio에서는 무엇인지 찾아봐요."),
      en("Vendor terminology dictionary"),
    ],
    aliases: [csp("용어"), ps("Terminology"), krita("Terminology")],
    origins: [menu("help/terminology-search")],
  }),
  defineCommand({
    id: "help.current-tool",
    labels: [
      ko("현재 도구 도움말", "지금 쓰고 있는 도구의 단축키, 다른 이름, 관련 기능을 봐요."),
      en("Current tool help"),
    ],
    aliases: [csp("도구 설명"), ps("Tool Help"), krita("Tool Options Help")],
    origins: [menu("help/current-tool")],
    note: "산문 도움말(HelpGraph)이 아직 없어 카탈로그 실측 정보만 보여 준다.",
  }),
  defineCommand({
    id: "help.diagnostics",
    labels: [
      ko("기기 · 브라우저 진단", "WebGPU, 저장소, 안전 모드 상태를 실제로 측정해 확인해요."),
      en("Device and browser diagnosis"),
    ],
    aliases: [ps("System Info"), krita("System Information"), ours("진단")],
    origins: [menu("help/diagnostics")],
  }),
  defineCommand({
    id: "help.recovery",
    labels: [
      ko("복구 가이드", "임시저장, 체크포인트, 저장 상태와 지금 할 수 있는 조치를 봐요."),
      en("Recovery guide"),
    ],
    aliases: [csp("복구"), ps("Recovery"), ours("복구 센터")],
    origins: [menu("help/recovery")],
  }),
  defineCommand({
    id: "help.licenses",
    labels: [
      ko("라이선스 · 서드파티 고지", "빌드할 때 만든 오픈소스 고지와 엔진 라이선스 점검 결과를 봐요."),
      en("Licenses and third-party notices"),
    ],
    aliases: [ps("Legal Notices"), krita("Show license text"), ours("서드파티 고지")],
    origins: [menu("help/licenses")],
  }),
  defineCommand({
    id: "help.bug-report",
    labels: [
      ko("버그 리포트 패키지", "진단 측정값과 이번 세션의 오류를 개인정보 없이 묶어 복사하거나 저장해요."),
      en("Bug report package"),
    ],
    aliases: [ps("Report a Problem"), krita("Report Bug"), ours("버그 신고")],
    origins: [menu("help/bug-report")],
  }),

  /* ------------------------------------------- shipped-but-doorless (E) */
  /*
   * Wave E. Every entry below names a surface the product already ships and
   * the menubar could not reach: the 프로젝트 센터 sheet's five panels, the
   * animation timeline, the team/review flow and the story room. None of them
   * is a new feature; each is a new door, so the origin list is `menu` only.
   */
  defineCommand({
    id: "file.quick-start",
    labels: [ko("빠른 시작 · 새 작업", "템플릿이나 웹툰 마법사로 새 작업을 시작해요."), en("Quick start")],
    aliases: [csp("새로 만들기"), ps("New"), krita("New File"), ours("빠른 시작")],
    origins: [menu("file/quick-start")],
  }),
  defineCommand({
    id: "file.checkpoints",
    labels: [ko("저장 기록", "이름 붙인 복구 지점을 만들고, 이전 시점과 비교하거나 되돌려요."), en("Version checkpoints")],
    aliases: [csp("작품 이력"), ps("History Snapshot"), krita("Save Incremental Version"), ours("버전"), ours("수정이력"), ours("수정 이력")],
    origins: [menu("file/checkpoints")],
  }),
  defineCommand({
    id: "file.publish-preflight",
    labels: [ko("게시 사전검사"), en("Publish preflight")],
    aliases: [ps("Preflight"), ours("게시 사전검사")],
    origins: [menu("file/publish-preflight")],
  }),
  defineCommand({
    id: "file.publish-package",
    labels: [ko("게시 패키지"), en("Publish package")],
    aliases: [csp("작품 내보내기"), ps("Package"), ours("게시 패키지")],
    origins: [menu("file/publish-package")],
  }),
  defineCommand({
    id: "file.rights-manifest",
    labels: [ko("소재 권리 감사", "출처, 라이선스, 경고를 한 표로 모아 내보내요."), en("Asset rights audit")],
    aliases: [ps("Credits"), ours("에셋 권리 감사")],
    origins: [menu("file/rights-manifest")],
  }),
  defineCommand({
    id: "edit.auto-actions",
    labels: [ko("자동 액션 · 매크로", "액션 세트를 고치고 적용하거나, 매크로를 기록해요."), en("Auto actions and macros")],
    aliases: [csp("오토 액션"), ps("Actions"), krita("Recorder"), procreate("Actions")],
    origins: [menu("edit/auto-actions")],
  }),
  defineCommand({
    id: "view.navigator",
    labels: [ko("미니맵 · 탐색"), en("Navigator")],
    aliases: [csp("내비게이터"), ps("Navigator"), krita("Overview Docker")],
    origins: [menu("view/navigator")],
  }),
  defineCommand({
    id: "view.underlay",
    labels: [ko("밑그림 오버레이", "이메레스 밑그림을 반투명한 잠금 레이어로 깔아요."), en("Sketch underlay")],
    aliases: [csp("밑그림"), ps("Template Layer"), krita("Reference Images"), ours("이메레스")],
    origins: [menu("view/underlay")],
  }),
  defineCommand({
    id: "canvas.document-settings",
    labels: [ko("캔버스 크기 · 문서 설정"), en("Canvas size and document settings")],
    aliases: [csp("캔버스 사이즈 변경"), ps("Canvas Size"), krita("Resize Canvas"), procreate("Canvas")],
    origins: [menu("canvas/canvas-settings")],
  }),
  defineCommand({
    id: "canvas.webtoon-guides",
    labels: [
      ko("웹툰 플랫폼 규격 가이드", "지금 문서 위에 네이버, 카카오, WEBTOON의 표준 폭과 안전 영역을 표시해요."),
      en("Webtoon platform width guides"),
    ],
    aliases: [ours("웹툰 규격"), ours("네이버 690"), ours("카카오 720"), csp("웹툰 가이드")],
    origins: [menu("canvas/webtoon-guides")],
  }),
  defineCommand({
    id: "canvas.apply-webtoon-vertical",
    labels: [ko("현재 캔버스 · 범용 고화질 웹툰", "지금 원고를 1080 × 8000px 비율로 다시 배치해요."), en("Apply universal high-resolution webtoon size")],
    aliases: [ours("1080 웹툰"), csp("웹툰 캔버스")],
    origins: [menu("canvas/apply-webtoon-vertical")],
  }),
  defineCommand({
    id: "canvas.apply-webtoon-naver",
    labels: [ko("현재 캔버스 · 네이버", "지금 원고를 690 × 8000px 비율로 다시 배치해요."), en("Apply Naver webtoon size")],
    aliases: [ours("네이버 690"), csp("웹툰 원고")],
    origins: [menu("canvas/apply-webtoon-naver")],
  }),
  defineCommand({
    id: "canvas.apply-webtoon-kakao",
    labels: [ko("현재 캔버스 · 카카오", "지금 원고를 720 × 8000px 비율로 다시 배치해요."), en("Apply Kakao webtoon size")],
    aliases: [ours("카카오 720"), csp("웹툰 원고")],
    origins: [menu("canvas/apply-webtoon-kakao")],
  }),
  defineCommand({
    id: "canvas.apply-webtoon-canvas",
    labels: [ko("현재 캔버스 · WEBTOON Canvas", "지금 원고를 800 × 8000px 비율로 다시 배치해요."), en("Apply WEBTOON Canvas size")],
    aliases: [ours("웹툰 캔버스 800"), csp("웹툰 원고")],
    origins: [menu("canvas/apply-webtoon-canvas")],
  }),
  defineCommand({
    id: "canvas.grid",
    labels: [ko("그리드"), en("Grid")],
    aliases: [csp("그리드"), ps("Show Grid"), krita("Show Grid"), procreate("Drawing Guide")],
    origins: [menu("canvas/grid")],
  }),
  defineCommand({
    id: "canvas.sticky-note",
    labels: [ko("스티키 노트"), en("Sticky note")],
    aliases: [ours("스티키"), ps("Note")],
    origins: [menu("canvas/sticky-note")],
  }),
  defineCommand({
    id: "vector.erase-to-intersection",
    labels: [ko("교차점까지 지우기"), en("Erase to intersection")],
    aliases: [csp("교점까지"), krita("Vector Eraser"), ours("교차점까지 지우기")],
    origins: [menu("vector/erase-to-intersection")],
  }),
  defineCommand({
    id: "text.dialogue-batch",
    labels: [ko("대사 일괄 편집", "한 표에서 대사를 나누고 합치고 루비를 달아요."), en("Batch dialogue editing")],
    aliases: [csp("스토리 에디터"), ps("Paragraph Text"), ours("배치 대사 편집")],
    origins: [menu("text/dialogue-batch")],
  }),
  defineCommand({
    id: "text.dialogue-translate",
    labels: [ko("대사 번역 · 다국어"), en("Dialogue translation")],
    aliases: [ours("대사 번역"), ps("Translate")],
    origins: [menu("text/dialogue-translate")],
  }),
  defineCommand({
    id: "text.localization-qa",
    labels: [
      ko(
        "현지화 QA · 넘침·문체 검사",
        "번역 대사의 말풍선 넘침과 영문 레터링 문체를 검사해 MQM 품질 점수를 내요.",
      ),
      en("Localization QA"),
    ],
    aliases: [ours("현지화 QA"), ours("번역 검수"), ours("넘침 보고서")],
    origins: [menu("text/localization-qa")],
  }),
  defineCommand({
    id: "comic.tone",
    labels: [ko("톤 · 스크린톤"), en("Screentone library")],
    aliases: [csp("톤"), ps("Halftone Pattern"), krita("Screentone"), ours("톤")],
    origins: [menu("comic/tone")],
  }),
  defineCommand({
    id: "comic.writer-room",
    labels: [ko("Writer Room · 대본"), en("Writer Room")],
    aliases: [csp("스토리 에디터"), ours("Writer Room")],
    origins: [menu("comic/writer-room")],
  }),
  defineCommand({
    id: "comic.storyboard",
    labels: [ko("스토리보드 그리드", "회차 전체를 격자로 보고 샷과 카메라 태그를 붙여요."), en("Storyboard grid")],
    aliases: [ps("Contact Sheet"), ours("스토리보드 그리드")],
    origins: [menu("comic/storyboard")],
  }),
  defineCommand({
    id: "comic.story-bible",
    labels: [ko("제작 바이블", "설정과 약속·회수 기록을 한곳에서 관리해요."), en("Production bible")],
    aliases: [ours("제작 바이블")],
    origins: [menu("comic/story-bible")],
  }),
  defineCommand({
    id: "comic.continuity",
    labels: [ko("마감·품질 검사"), en("Finishing quality inspection")],
    aliases: [
      ours("연속성 검사"),
      ours("이야기 연속성 검사"),
      ours("마감 검사"),
      ours("품질 검사"),
    ],
    origins: [menu("comic/continuity")],
  }),
  defineCommand({
    id: "comic.scroll-preview",
    labels: [ko("세로 스크롤 미리보기"), en("Vertical scroll preview")],
    aliases: [ours("세로 스크롤 미리보기")],
    origins: [menu("comic/scroll-preview")],
  }),
  defineCommand({
    id: "comic.animatic",
    labels: [ko("애니매틱 타임라인", "컷 길이와 카메라 이동을 미리 재생해 봐요."), en("Animatic timeline")],
    aliases: [ours("애니매틱")],
    origins: [menu("comic/animatic")],
  }),
  defineCommand({
    id: "comic.webtoon-assistant",
    labels: [
      ko(
        "웹툰 창작 보조 센터",
        "플랫폼 규격 검사, 자동 슬라이서, 스크롤 페이싱, 텐션 맵, 효과음 사전, 컬러 조화, 포커스 타이머를 쓸 수 있어요.",
      ),
      en("Webtoon Creator Assistant"),
    ],
    aliases: [ours("웹툰 보조 툴킷"), ours("웹툰 어시스턴트"), ours("텐션 맵")],
    origins: [menu("comic/webtoon-assistant")],
  }),
  defineCommand({
    id: "comic.ai-super-suite",
    labels: [
      ko(
        "AI 웹툰 생성 슈퍼 스위트",
        "툰 필터 화풍 변환, 음영 어시스트, 고화질 프롬프트 증강, 콘티 디렉터, 감정 말풍선을 쓸 수 있어요.",
      ),
      en("AI + Smart Webtoon Suite"),
    ],
    aliases: [ours("AI + 스마트 제작 스위트"), ours("AI 슈퍼 스위트"), ours("툰필터"), ours("AI 음영"), ours("AI 콘티")],
    origins: [menu("comic/ai-super-suite")],
  }),
  defineCommand({
    id: "animation.timeline",
    labels: [ko("타임라인", "여러 레이어의 키프레임을 한 타임라인에서 다뤄요."), en("Animation timeline")],
    aliases: [csp("타임라인"), ps("Timeline"), krita("Animation Timeline"), procreate("Animation Assist")],
    origins: [menu("animation/timeline")],
  }),
  defineCommand({
    id: "animation.frame-cel",
    labels: [ko("프레임 애니메이션", "선택한 이미지의 프레임을 편집하고 GIF, APNG, WebM으로 내보내요."), en("Frame animation")],
    aliases: [csp("애니메이션 셀"), ps("Frame Animation"), krita("Animation Docker")],
    origins: [menu("animation/frame-anim")],
  }),
  defineCommand({
    id: "animation.onion-skin",
    labels: [ko("어니언 스킨"), en("Onion skin")],
    aliases: [csp("오니언 스킨"), ps("Onion Skins"), krita("Onion Skins"), procreate("Onion Skin")],
    origins: [menu("animation/onion-skin")],
  }),
  defineCommand({
    id: "collaboration.team",
    labels: [ko("팀 · 공유 권한", "멤버, 초대, 권한과 라이브 세션을 관리하는 창을 열어요."), en("Team and sharing")],
    aliases: [ps("Share"), ours("팀 작업공간"), ours("함께"), ours("공유·초대"), ours("초대")],
    origins: [menu("collaboration/team")],
    note: "데스크톱에서 라이브 세션이 없으면 이 패널은 메뉴 이전까지 열 방법이 없었다.",
  }),
  defineCommand({
    id: "collaboration.comments",
    labels: [ko("댓글 패널"), en("Comments panel")],
    aliases: [ps("Comments"), ours("댓글"), ours("핀 댓글"), ours("위치 댓글")],
    origins: [menu("collaboration/comments")],
    note: "위치 댓글 핀 배치는 별도 명령(`tool.comment`, ⌥C)이다.",
  }),
  defineCommand({
    id: "collaboration.page-review",
    labels: [ko("페이지 검토 · 승인"), en("Page review and approval")],
    aliases: [ps("Review"), ours("페이지 검토")],
    origins: [menu("collaboration/page-review")],
  }),
  defineCommand({
    id: "collaboration.send-to-compare",
    labels: [ko("현재 페이지를 비교 검수로 보내기"), en("Send current page to comparison review")],
    aliases: [ours("비교 검수 보내기")],
    origins: [menu("collaboration/send-to-compare")],
    note: "현재 페이지 캡처를 workId 비교 수신함에 넣고, 회차 룸이 비교 풀 reference로 합친다.",
  }),
  defineCommand({
    id: "collaboration.ephemeral-board",
    labels: [ko("빠른 화이트보드"), en("Quick whiteboard")],
    aliases: [ours("휘발 보드")],
    origins: [menu("collaboration/ephemeral-board")],
  }),
]);
