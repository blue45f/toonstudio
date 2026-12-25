# 드로잉 앱 공개 문서 기능 대조 2 — 2026-12-24

작성 기준일: 2026-12-24 · 성격: 특정 시점의 대조 기록(역사 자료). 현재 동작의 정본은 각 기능 문서다.

[첫 대조](drawing-app-public-doc-coverage-2026-11-29.md)는 Procreate, ibisPaint, MediBang, Clip Studio Paint, Photopea와 습식 잉크 데모를 다뤘다.
이 보고서는 그때 보지 않은 그림 프로그램 열일곱 가지의 공개 설명서를 읽고, 새로 찾은 빈자리와 만들 순서를 적는다. 첫 대조의 99개 순위에 이미 있는 것은
다시 적지 않는다(색 있는 그림 촉, 두 붓을 겹친 브러시, 선 넘김 방지, 캔버스 그라데이션 도구 등).

## 1. 방법과 범위

- **근거**: 공식 설명서, 도움말, 변경 기록, 제품 소개 쪽만 읽었다. 프로그램을 실행하거나 분석하지 않았고, GPL 소스와 브러시 파일, 프리셋도 열지 않았다.
  [ADR-0026](../adr/0026-labs-experimental-apps-engine-selection-and-promotion.md) 18항을 따른다.
- **우리 쪽 판단**: 커밋 `be2aaca50`의 코드를 읽어 정했다. "있음"은 브러시, 설정, 필터가 코드의 목록이나 화면에 있다는 뜻이다. 값이 화면에서 픽셀까지 닿는지는
  3절에 적은 빈자리에서만 끝까지 따라갔다.
- **세는 법**: 설명서의 항목을 사람이 묶어 셌다. 크기를 가늠하는 숫자이지 점수가 아니다. 픽셀로 비교한 것은 없다.

## 2. 결과

| 프로그램 | 항목 | 있음 | 일부 | 없음 | 읽은 곳 |
| --- | ---: | ---: | ---: | ---: | --- |
| Krita 5.3 | 107 | 83 | 19 | 5 | [브러시 엔진](https://docs.krita.org/en/reference_manual/brushes/brush_engines.html), [설정](https://docs.krita.org/en/reference_manual/brushes/brush_settings/options.html), [입력](https://docs.krita.org/en/reference_manual/brushes/brush_settings/tablet_sensors.html), [도구](https://docs.krita.org/en/reference_manual/tools.html), [필터](https://docs.krita.org/en/reference_manual/filters/map.html) |
| GIMP 3.0 | 164 | 114 | 21 | 29 | [칠하기 도구](https://docs.gimp.org/3.0/en/gimp-tools-paint.html), [동역학](https://docs.gimp.org/3.0/en/gimp-tool-dynamics.html), [대칭](https://docs.gimp.org/3.0/en/gimp-symmetry-dialog.html), [필터](https://docs.gimp.org/3.0/en/filters.html) |
| Photoshop(브러시 설정, 혼합 브러시, 칠하기 도구만) | 32 | 14 | 12 | 6 | [브러시 만들기 안내](https://cpb-us-w2.wpmucdn.com/wonecks.net/dist/3/535/files/2020/03/Create-and-modify-brushes-in-Adobe-Photoshop.pdf), [칠하기 도구 안내](https://www.basearts.com/curriculum/ADOBE/Photoshop/PS_howto_use_painting_tools.pdf) |
| PaintTool SAI Ver.2 | 20 | 13 | 7 | 0 | [변경 기록](https://www.systemax.jp/en/sai/history_v2.txt) |
| Corel Painter | 57 | 31 | 16 | 10 | [브러시 분류](https://product.corel.com/help/Painter/540232071/Main/EN/Doc/Corel-Painter-Exploring-brush-categories.html), [2016 설명서](https://product.corel.com/help/Painter/540225791/Main/EN/User-Guide/Corel-Painter-2016.pdf) |
| Rebelle 8 | 44 | 26 | 13 | 5 | [설명서](https://www.escapemotions.com/products/rebelle/manual/latest/) |
| ArtRage Vitae | 24 | 15 | 4 | 5 | [소개](https://www.artrage.com/about-artrage-vitae-desktop/), [자연 매체 도구](https://www.artrage.com/manuals/natural-media-tools/) |
| Sketchbook | 24 | 16 | 5 | 3 | [브러시 종류](https://help.sketchbook.com/docs/what-are-brush-types), [대칭](https://help.sketchbook.com/docs/symmetry), [윤곽 그리기](https://help.sketchbook.com/docs/draw-outline) |
| Infinite Painter 7 | 81 | 53 | 20 | 8 | [브러시 종류](https://docs.infinitestudio.art/painter/brushes/types/), [컷](https://docs.infinitestudio.art/painter/canvas/panels/), [필터](https://docs.infinitestudio.art/painter/filters/artistic/) |
| Affinity Photo 2 | 79 | 58 | 9 | 12 | [도움말](https://affinity.help/photo2/en-US.lproj/index.html) |
| FireAlpaca, FireAlpaca SE | 71 | 54 | 11 | 6 | [브러시 분류](https://firealpaca.net/manual/brush/brush-classification/), [SE 브러시](https://firealpaca.com/fase/brush/), [필터](https://firealpaca.net/manual/menu/filter/) |
| Kleki | 31 | 28 | 3 | 0 | [브러시](https://help.kleki.com/brushes/), [필터](https://help.kleki.com/filters/) |
| Magma(옛 Aggie 주소도 여기로 이어진다) | 13 | 9 | 3 | 1 | [브러시](https://magma.com/help/articles/brush), [혼합 도구](https://magma.com/help/articles/blend-tool) |
| Drawpile | 12 | 7 | 3 | 2 | [브러시 설정](https://docs.drawpile.net/help/draw/brushsettings.html), [채우기](https://docs.drawpile.net/help/draw/floodfill.html) |
| Tayasui Sketches(스토어 소개만) | 13 | 11 | 2 | 0 | [스토어 소개](https://apps.apple.com/us/app/tayasui-sketches/id641900855) |
| Concepts | 14 | 11 | 2 | 1 | [브러시와 도구](https://concepts.app/en/manual/brushes-and-tools) |
| MyPaint(Krita, Drawpile 설명서로 봄) | 30 | 18 | 4 | 8 | [Drawpile](https://docs.drawpile.net/help/draw/mypaint.html), [Krita](https://docs.krita.org/en/reference_manual/brushes/brush_engines/mypaint_engine.html) |
| **합계** | **816** | **561** | **154** | **101** | 여러 프로그램에 같이 있는 기능은 프로그램마다 셌다 |

일부이거나 없는 것 가운데 첫 대조에 없던 것을 같은 기능끼리 묶으니 35개다.

## 3. 새로 찾은 빈자리 35개

경로는 `apps/web/src/domains/creator/` 기준이다. 값어치는 웹툰을 그리는 사람에게 얼마나 쓸모 있는지, 크기는 만드는 일의 크기다. 둘 다 읽은 사람의 판단이다.

### 3.1 값어치가 큰 것

| 빈자리 | 어디에 있나 | 지금 | 근거 |
| --- | --- | --- | --- |
| 문지른 자리만 흐리게, 또렷하게 / 다른 레이어의 색도 읽어 섞기 | [GIMP](https://docs.gimp.org/3.0/en/gimp-tool-convolve.html), [Krita](https://docs.krita.org/en/reference_manual/brushes/brush_engines/color_smudge_engine.html), Photoshop, Affinity Photo, SAI, FireAlpaca, Rebelle | **화면에 있지만 듣지 않는다.** 문지르기 패널의 "브러시 동작"과 "보이는 다른 레이어 색 함께 참조"를 골라도 아무 데도 전해지지 않는다 | `workspace/StudioSmudgePanel.tsx`, `StudioInspectorImageToolsSection.tsx`, `brush/studio-blend-refer-layer.ts` |
| 컷 안에서 시작한 획은 그 컷 안에만 남기 | [Infinite Painter](https://docs.infinitestudio.art/painter/canvas/panels/) | 펜을 뗀 뒤 획의 가운데가 든 컷으로 자른다. 가운데가 컷 사이에 떨어지면 자르지 않고, 긋는 동안에는 자르지 않아 떼는 순간 모습이 달라진다 | `workspace/element-geometry.ts`, `canvas/StudioCanvasViewportDocumentLayer.tsx` |
| 선의 가장 진한 곳까지만 번지는 채우기, 고른 선 색만 경계로 삼는 채우기 | [Krita](https://docs.krita.org/en/reference_manual/tools/fill.html) | 정한 화소만큼 넓히기만 있다. 더 섬세한 설정은 자료로만 있고 화면에도 계산에도 닿지 않는다 | `fill/advanced-fill-setting-store.ts`, `fill/advanced-fill-settings.ts` |
| 선택 범위, 도형, 컷 테두리를 지금 브러시로 따라 긋기 | [Sketchbook](https://help.sketchbook.com/docs/draw-outline), GIMP, Photoshop | 고른 폭의 고른 띠만 칠한다. 컷 테두리는 실선과 점선뿐이다 | `selection/studio-selection-border-draw.ts`, `studio-element-model.ts` |
| 컷 하나에만 듣는 원근 안내선과 자 | [Krita](https://docs.krita.org/en/reference_manual/tools/assistant.html) | 자는 페이지 전체나 레이어 묶음에 걸린다. 원근 안내선은 하나뿐이다 | `workspace/advanced-ruler-document.ts`, `drawing/studio-perspective-guide-state.ts` |

### 3.2 값어치가 중간인 것

| 빈자리 | 어디에 있나 | 지금 | 크기 | 근거 |
| --- | --- | --- | --- | --- |
| 확대해도 화면에서 같은 굵기인 붓 | [GIMP](https://docs.gimp.org/3.0/en/gimp-tools-paint.html) | **화면에 있지만 듣지 않는다.** "화면 확대 배율에 브러시 크기 고정"을 켜도 계산하는 함수를 부르는 곳이 없다 | 작음 | `brush/StudioBrushAdvancedIllustrationSection.tsx`, `brush/studio-brush-stroke-color-dynamics.ts` |
| 고른 색 묶음으로 그림의 색 바꾸기 | [Krita](https://docs.krita.org/en/reference_manual/filters/map.html), Infinite Painter | 그림에서 뽑은 색이나 정해진 색으로만 줄인다 | 작음 | `filter/gallery/studio-filter-gallery-color.ts` |
| 인물의 바닥 그림자 | [GIMP](https://docs.gimp.org/3.0/en/filters.html) | 옆으로 민 그림자와 곧게 늘인 긴 그림자만 있다 | 작음 | `filter/gallery/studio-filter-gallery-light-decor.ts`, `layer/studio-raster-layer-styles.ts` |
| 그라데이션이나 색 묶음에서 색을 뽑는 붓 | [Krita](https://docs.krita.org/en/reference_manual/brushes/brush_settings/options.html), GIMP, Painter, [Sketchbook](https://help.sketchbook.com/docs/randomizing-color) | 보조색 하나와 색 흔들림까지다 | 중간 | `brush/studio-brush-material-dynamics.ts` |
| 타일 그리기, 반 칸 밀기, 거울 축에서 끊기는 획 | [FireAlpaca](https://firealpaca.net/manual/snap-symmetry/symmetry-usage/), [GIMP](https://docs.gimp.org/3.0/en/gimp-symmetry-dialog.html), Krita, ArtRage, Sketchbook | 거울, 방사, 만화경과 32화소 간격 복사까지다. 무이음 그리기는 원고에 남지 않는 연습판에만 있다 | 중간 | `brush/studio-brush-symmetry.ts`, `StudioWrapAroundCanvas.tsx` |
| 한 번에 왔다 갔다 그어 빗금 치기 | [Infinite Painter](https://docs.infinitestudio.art/painter/guides/hatching/) | 평행 자는 있지만 빗금마다 펜을 떼야 한다 | 중간 | `drawing/studio-rulers.ts`, `StudioAdvancedRulerPanel.tsx` |
| 서로 겹치지 않는 흩뿌리기 | [FireAlpaca](https://firealpaca.com/fase/brush/) | 자국마다 따로 뿌려 서로 겹친다 | 중간 | `brush/studio-brush-dynamics-evaluate.ts` |
| 이미 칠한 것의 뒤에 칠하기, 흩어 칠하기 | [GIMP](https://docs.gimp.org/3.0/en/gimp-tools-paint.html), Photoshop | 붓의 합성 방식에 없다 | 중간 | `brush/studio-brush-composite-settings.ts` |
| 무늬와 톤으로 채우기, 칠하기 | [Magma](https://magma.com/help/articles/lasso-brush), [Infinite Painter](https://docs.infinitestudio.art/painter/fills/brushes/), Krita, GIMP, Photoshop | 다 그린 도형에만 무늬를 넣는다. 채우기와 올가미는 한 색이다 | 중간 | `StudioInspectorShapeSection.tsx`, `fill/advanced-fill-browser.ts` |
| 필압과 기울기로 바뀌는 가장자리 부드러움 | [GIMP](https://docs.gimp.org/3.0/en/gimp-tool-dynamics.html), Krita, MyPaint | 굵기, 농도, 흐름, 간격, 흩뿌림, 각도, 원형도까지만 바뀐다 | 중간 | `brush/studio-brush-dynamics-editor.ts` |
| 선 끝에 잉크가 고이거나 손글씨처럼 마무리되는 선 | [FireAlpaca](https://firealpaca.com/fase/brush/) | 끝은 가늘어지기만 한다 | 중간 | `brush/studio-brush-dynamics-types.ts` |
| 어두운 곳, 중간, 밝은 곳, 색 범위에만 필터 걸기 | [Infinite Painter](https://docs.infinitestudio.art/painter/filters/masking/), Rebelle | 레이어 효과의 밝기 조건과 사진 작업대의 색 띠에만 있다 | 중간 | `filter/camera-raw-layer-fx/RasterStudioWorkbench.tsx` |
| 그림의 결을 따라 흐르는 붓질 화풍 | [GIMP](https://docs.gimp.org/3.0/en/filters.html), [Infinite Painter](https://docs.infinitestudio.art/painter/filters/artistic/), Painter | 붓질 효과가 한 방향으로만 흐른다 | 중간 | `filter/gallery/studio-filter-gallery-paint-helpers.ts` |
| 레이어나 컷 둘레를 찢거나 태운 가장자리 | [Painter](https://product.corel.com/help/Painter/540225791/Main/EN/User-Guide/Corel-Painter-2016.pdf), [GIMP](https://docs.gimp.org/3.0/en/filters.html) | 그림 안의 밝기로 찢는 효과만 있다 | 중간 | `filter/gallery/studio-filter-gallery-sketch.ts` |
| 붓 설정의 입력 늘리기(그은 거리, 시간, 되풀이, 원근, 첫 방향) | [Krita](https://docs.krita.org/en/reference_manual/brushes/brush_settings/tablet_sensors.html), GIMP, Photoshop, MyPaint, Drawpile, Rebelle | 테이퍼, 감쇠, 거리 농도로 일부만 된다 | 중간 | `brush/studio-brush-dynamics-types.ts` |
| 명암은 두고 색만 바꾸는 붓 | [Affinity Photo](https://affinity.help/photo2/en-US.lproj/index.html)(이름만 확인), Photoshop | 그림 전체의 색 바꾸기 필터만 있다 | 중간 | `studio-app-settings.ts` |
| 그린 것을 길을 따라, 또는 바둑판으로 늘어놓기 | [Infinite Painter](https://docs.infinitestudio.art/painter/patterns/path/) | 정해진 문양만 늘어놓는다 | 중간 | `brush/studio-pattern-brush.ts` |
| 그림에서 색을 가져오는 붓, 사진을 붓질로 자동으로 그리기 | [Rebelle](https://www.escapemotions.com/products/rebelle/manual/latest/starting-painting/tracing/), [Infinite Painter](https://docs.infinitestudio.art/painter/cloning/artistic/), ArtRage, Painter, Krita, GIMP, Drawpile | 고른 색과 그 변주만 쓴다. 참고 그림 도구는 보기만 한다 | 큼 | `brush/studio-brush-material-dynamics.ts` |
| MyPaint 브러시로 바로 긋기 | [GIMP](https://docs.gimp.org/3.0/en/gimp-tool-mypaint-brush.html), Krita, Drawpile | 브러시 196개가 있지만 이미 그은 획을 바꾸는 데만 쓴다 | 큼 | [`mypaint-cc0-brush-library.md`](../features/mypaint-cc0-brush-library.md) |

### 3.3 값어치가 작은 것

| 빈자리 | 어디에 있나 | 지금 | 크기 |
| --- | --- | --- | --- |
| 브러시를 바꿔도 질감, 합성 방식, 촉 지키기 | [Krita](https://docs.krita.org/en/reference_manual/brushes/brush_settings/locked_brush_settings.html), Photoshop | 크기와 불투명도만 지킨다 | 작음 |
| 획마다 묶음 안의 다른 브러시로 바뀌기 | [Sketchbook](https://help.sketchbook.com/docs/randomizing-brushes) | 없다 | 작음 |
| 분사의 모양(가운데, 고리, 뭉침, 기울이면 부채꼴) | [Krita](https://docs.krita.org/en/reference_manual/brushes/brush_engines/spray_brush_engine.html), Photoshop | 둥글게 또는 방향을 따라 흩뿌린다 | 작음 |
| 색상별 곡선과 다른 채널로 움직이는 곡선 | [Krita](https://docs.krita.org/en/reference_manual/filters/adjust.html) | 전체와 빨강, 초록, 파랑 곡선이 있다 | 작음 |
| 물감이 넘지 못하는 형판, 칠했다 벗기는 마스킹액 | [Rebelle](https://www.escapemotions.com/products/rebelle/manual/latest/starting-painting/masking-tools/), ArtRage | **약속만 있다.** 마스킹액 브러시의 설명은 색을 막는다고 하지만, 그 계산을 부르는 곳은 시험뿐이다 | 중간 |
| 닳는 연필 촉과 붓털 설정 | Photoshop, Painter | 닳는 연필 하나가 있고 바꿀 수는 없다 | 중간 |
| 벡터 촉, 한 브러시에 획 셋 | [FireAlpaca](https://firealpaca.com/fase/brush/) | 정해진 모양이나 작은 그림이다 | 중간 |
| 물감을 섞어 보는 판 | [Rebelle](https://www.escapemotions.com/products/rebelle/manual/latest/interface/panel-mixing-palette/), Painter, ArtRage | 두 색을 비율로 섞는 계산만 있다 | 중간 |
| 뿌린 뒤 하나씩 고칠 수 있는 스티커 | [ArtRage](https://www.artrage.com/manuals/natural-media-tools/) | 한 획으로 묶인다 | 중간 |
| 사진의 작은 흠 고치기(적목, 색 번짐, 테두리 얼룩, 원근 복제) | [Affinity Photo](https://affinity.help/photo2ipad/en-US.lproj/pages/Filters/filters_applying.html), [GIMP](https://docs.gimp.org/3.0/en/gimp-tool-perspective-clone.html) | 선명도, 안개, 색 띠까지다 | 중간 |
| 남은 무늬와 효과(가지 뻗기, 불꽃, 스피로그래프, 종이 넘김, 직물, 블라인드 등) | [GIMP](https://docs.gimp.org/3.0/en/filters.html), Painter, Infinite Painter | 필터 갤러리의 163가지에 없다 | 큼 |

## 4. 먼저 만들 것

새 브러시 엔진이 필요 없고, 그날그날의 작업에 바로 닿는 순서다. 아직 만들지 않았다(target).

1. **듣지 않는 단추 살리기**: 문지르기의 흐리기와 또렷하게, 다른 레이어 색 참조, 화면 배율에 맞춘 붓 크기. 결과는 보통 그림이라 저장 형식이 늘지 않는다.
2. **컷 안에서 시작한 획은 그 컷에 남기기**: 펜을 댈 때 컷을 정하고 긋는 동안에도 자른다. 새 획에만 걸어 이미 그린 것은 그대로 둔다. 컷 밖으로 튀어나오는 그림을
   위해 끄는 단추를 둔다.
3. **선의 가장 진한 곳까지만 채우기**: 설정은 이미 있으니 계산과 화면을 잇는다.
4. **지금 브러시로 테두리 긋기**: 보통 획을 만들어 저장, 내보내기, 함께 편집이 그대로 이해하게 한다.
5. **컷 하나에만 듣는 원근 안내선과 자**: 2번과 같이 "펜이 어느 컷에 있나"를 쓴다.

첫 대조의 남은 자리(선 넘김 방지, 색 있는 그림 촉, 두 붓을 겹친 브러시, 꺾은선과 곡선, 획 겹침)와 함께 순서를 정한다.

## 5. 읽지 못한 것과 한계

- Photoshop의 필터와 필터 갤러리: Adobe 도움말이 자동 읽기를 받지 않았다. 브러시와 칠하기 도구만 옛 안내서의 공개 사본으로 봤다.
- PaintTool SAI: 공식 설명서를 찾지 못해 변경 기록만 봤다. "없음 0"은 모두 갖췄다는 뜻이 아니다.
- Tayasui Sketches는 스토어 소개만, ArtRage는 제품과 도구 쪽만, MyPaint는 다른 프로그램의 설명서로만 봤다.
- Corel Painter의 설정과 효과는 2016년 설명서 기준이라 그 뒤에 더해진 것이 빠졌을 수 있다.
- 3절의 컷 자르기는 코드로 확인했고 화면에서 보지는 않았다.
- 이름과 상표는 비교를 위해서만 적는다. 화면 글과 코드 이름에는 쓰지 않는다. 브러시, 무늬, 색 묶음 자료는 옮기지 않는다.
