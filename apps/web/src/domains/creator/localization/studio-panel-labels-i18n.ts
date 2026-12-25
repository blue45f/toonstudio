/**
 * creator 루트 패널이 쓰는 ko/en 라벨 사전: 소재 메뉴 정렬, 캔버스 설정의 그리드 간격과 접히는 구역 로딩 문구,
 * 종이 표면 고르기, 도구 보조 창의 창 배치 동기화 안내.
 *
 * 네 화면은 `localizeText(t, 한국어 기본 문구, key)`로 문구를 부르지만 키가 어느 사전에도 없어서, 영어를 비롯한 한국어 밖의
 * 화면에도 한국어 기본 문구가 그대로 보였다. `registerI18nLocaleEntries`로 ko/en 키를 등록하고(ai/studio-free-image-layer-edit-i18n.ts와
 * 같은 지연 등록 패턴), 네 화면이 이 모듈을 side-effect import 해서 그 청크가 평가될 때 동기로 등록된다(네 화면 모두
 * 스튜디오 진입 그래프 밖이다). ko 값은 소스의 한국어 기본 문구와 같아야 한다. 같은 네임스페이스의 나머지 키는 스튜디오
 * JSON 팩(assetMenu·canvas·toolsCompanion)이 맡는다.
 *
 * ko/en 밖의 로케일은 폴백 사슬(en → ko)을 따른다. 스튜디오 JSON 팩(키 수 래칫)에는 넣지 않는다.
 * 키 짝·실제 참조·기본 문구 일치는 studio-panel-labels-i18n.test.ts가 고정한다.
 */
import { registerI18nLocaleEntries } from "@/shared/lib/i18n";

registerI18nLocaleEntries("ko", {
  // 소재 메뉴 정렬 (StudioAssetMenuPanel)
  "studio.assetMenu.sort.recent": "최근 사용순",
  "studio.assetMenu.sort.frequency": "사용 빈도순",
  // 캔버스 설정 (StudioInspectorCanvasControls)
  "studio.canvas.gridSize": "그리드 간격",
  "studio.canvas.gridAxis": "격자 줄 방향",
  "studio.canvas.gridAxis.both": "가로·세로",
  "studio.canvas.gridAxis.horizontal": "가로줄만",
  "studio.canvas.gridAxis.vertical": "세로줄만",
  "studio.canvas.guideColor": "격자·안내선 색",
  "studio.canvas.printFrames": "재단선 보기",
  "studio.canvas.printFramesLegend": "실선은 재단선, 긴 점선은 도련선, 짧은 점선은 기본 틀이에요. 화면에만 보이고 내보내는 그림에는 나오지 않아요.",
  "studio.canvas.surfaceLoading": "배경·종이 질감을 여는 중...",
  "studio.canvas.resizeLoading": "크기·여백을 여는 중...",
  "studio.canvas.guideLinesLoading": "가이드선을 여는 중...",
  "studio.canvas.styleLoading": "연출 스타일을 여는 중...",
  "studio.canvas.panelGutterPresets": "컷 간격 의미 프리셋",
  "studio.canvas.gutterPreset.tight": "촘촘하게",
  "studio.canvas.gutterPreset.dialogue": "대화 호흡",
  "studio.canvas.gutterPreset.pause": "한 박자 쉼",
  "studio.canvas.gutterPreset.scene-change": "장면 전환",
  "studio.canvas.gutterPresetHint.tight": "빠른 액션·연속 동작",
  "studio.canvas.gutterPresetHint.dialogue": "일상 대화·설명",
  "studio.canvas.gutterPresetHint.pause": "감정 전환·여운",
  "studio.canvas.gutterPresetHint.scene-change": "시간·장소가 바뀔 때",
  // 종이 표면 (StudioPaperSurfacePicker)
  "studio.canvas.paperSurface": "종이 표면",
  "studio.canvas.paperSurfaceHint": "종이의 결·흡수성에 따라 브러시의 자국과 번짐이 달라져요. 배경색은 별도예요.",
  "studio.canvas.paperGrainVisible": "편집 화면에서 종이 결 미리보기",
  // 도구 보조 창 (StudioToolsCompanionPage)
  "studio.toolsCompanion.layoutSettings.liveSyncDegraded": "창끼리 배치를 맞출 수 없어서 이 창은 SQLite에 저장된 배치만 써요.",
});

registerI18nLocaleEntries("en", {
  // 소재 메뉴 정렬 (StudioAssetMenuPanel)
  "studio.assetMenu.sort.recent": "Recently used",
  "studio.assetMenu.sort.frequency": "Most used",
  // 캔버스 설정 (StudioInspectorCanvasControls)
  "studio.canvas.gridSize": "Grid spacing",
  "studio.canvas.gridAxis": "Grid line direction",
  "studio.canvas.gridAxis.both": "Horizontal and vertical",
  "studio.canvas.gridAxis.horizontal": "Horizontal lines only",
  "studio.canvas.gridAxis.vertical": "Vertical lines only",
  "studio.canvas.guideColor": "Grid and guide color",
  "studio.canvas.printFrames": "Show print guides",
  "studio.canvas.printFramesLegend": "Solid line: trim. Long dashes: bleed. Short dashes: inner border. They appear on screen only, never in exported images.",
  "studio.canvas.surfaceLoading": "Opening background and paper texture...",
  "studio.canvas.resizeLoading": "Opening size and margins...",
  "studio.canvas.guideLinesLoading": "Opening guide lines...",
  "studio.canvas.styleLoading": "Opening comic styles...",
  "studio.canvas.panelGutterPresets": "Cut spacing presets",
  "studio.canvas.gutterPreset.tight": "Tight",
  "studio.canvas.gutterPreset.dialogue": "Dialogue pace",
  "studio.canvas.gutterPreset.pause": "A beat of pause",
  "studio.canvas.gutterPreset.scene-change": "Scene change",
  "studio.canvas.gutterPresetHint.tight": "Fast action and continuous motion",
  "studio.canvas.gutterPresetHint.dialogue": "Everyday dialogue and explanation",
  "studio.canvas.gutterPresetHint.pause": "Emotional shift and lingering mood",
  "studio.canvas.gutterPresetHint.scene-change": "When time or place changes",
  // 종이 표면 (StudioPaperSurfacePicker)
  "studio.canvas.paperSurface": "Paper surface",
  "studio.canvas.paperSurfaceHint": "Brush marks and bleeding change with the paper's grain and absorbency. The background color is set separately.",
  "studio.canvas.paperGrainVisible": "Preview paper grain while editing",
  // 도구 보조 창 (StudioToolsCompanionPage)
  "studio.toolsCompanion.layoutSettings.liveSyncDegraded": "Windows can't sync their placement, so this window uses only the layout saved in SQLite.",
});
