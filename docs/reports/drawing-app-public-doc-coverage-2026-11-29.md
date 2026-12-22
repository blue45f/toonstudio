# 드로잉 앱 공개 문서 기능 대조와 빈자리 순위 — 2026-11-29

작성 기준일: 2026-11-30 · 성격: 특정 시점의 대조 기록(역사 자료). 현재 동작의 정본은 각 기능 문서다.

이 보고서는 주요 드로잉 앱 다섯 곳과 습식 잉크·수채 공개 데모의 **공개 문서**에 적힌 필터·브러시·관련 기능을 ToonStudio 와
하나씩 대조한 결과, 빈자리 순위, 그중 이미 채운 것을 적는다.
[`brush-filter-rea-internalization-2026-10-29.md`](brush-filter-rea-internalization-2026-10-29.md) 가 [미확인]으로 남긴
Procreate·ibisPaint·MediBang 의 기능 범위를 이 대조로 채운다.

## 1. 방법과 근거 범위

- **근거**: 각 앱의 공식 공개 문서만 썼다. 앱 바이너리·설치본·웹 번들·셰이더·상수·브러시 파일·프리셋은 열거나 분석하지 않았다.
  [ADR-0026](../adr/0026-labs-experimental-apps-engine-selection-and-promotion.md) 18항(경쟁 제품은 공개 매뉴얼의 파라미터 의미와
  기능 목록만 쓴다)을 따른다.
- **출처**(2026-11-29 열람):
  - Procreate Handbook v5.4(`help.procreate.com`): 조정 15종, Brush Studio 설정, 듀얼 브러시, 칠하기·문지르기·지우기, Apple Pencil,
    QuickShape·그리기 도우미 등 22쪽.
  - ibisPaint X 공식 강좌(`ibispaint.com/lecture`, 영·일 202강, 필터 강좌 76강)와 새 기능 안내(Ver.3.2~14.1).
  - MediBang Paint 공식 사이트(`medibangpaint.com`)의 PC·Steam 릴리스 노트와 튜토리얼.
  - Clip Studio Paint 사용자 가이드 Ver.5.0(`help.clip-studio.com`).
  - Photopea 설명서(`photopea.com/learn`): 조정·필터, 브러시 도구, 흐림 갤러리, 소실점 등.
  - Krita 설명서(`docs.krita.org`, 2026-11-30 열람): 브러시 센서 목록(`brush_settings/tablet_sensors.html`). 3절의 획 무작위
    입력에만 썼고, 2절 결과 표의 출처에는 넣지 않았다.
  - 습식 잉크·수채: "Miralab Wet Ink" 라는 공개 저장소·사이트는 없다. 가장 가까운 공개 데모·논문(MoXi, Curtis et al. 1997 등)으로
    대조했다.
- **분류**: 항목마다 ToonStudio 의 대응 모듈을 찾아 충족(제품에 연결됨), 부분(엔진만 있음·매개변수나 모드가 모자람), 없음으로 나눴다.
  분류는 대조한 사람의 판단이며, 앱의 실제 동작과 픽셀 단위로 같다는 뜻이 아니다.

## 2. 결과

| 출처 | 항목 | 충족 | 부분 | 없음 |
| --- | ---: | ---: | ---: | ---: |
| Procreate | 233 | 121 | 71 | 41 |
| ibisPaint X | 167 | 111 | 48 | 8 |
| MediBang Paint | 94 | 63 | 29 | 2 |
| Clip Studio Paint | 156 | 84 | 68 | 4 |
| Photopea | 95 | 70 | 19 | 6 |
| 습식 잉크·수채 공개 데모·논문 | 87 | 42 | 32 | 13 |
| **합계** | **832** | **491** | **267** | **74** |

- 빈자리 341개(부분 267·없음 74)를 같은 기능끼리 묶어 99개 빈자리로 정리했다. 다시 확인해 충족으로 옮긴 것 7개, 보류 8개다.
- 빈자리의 대부분(267/341)은 "없음"이 아니라 "부분"이다. 엔진은 있는데 매개변수·모드·제품 연결이 모자란 경우라, 새 엔진보다
  노출·연결의 비용 대비 효과가 크다.
- 보류: Apple Pencil Pro 쥐기·두 번 탭·호버(웹 API 없음), Scribble(iPadOS 가 웹 입력란에 제공), Procreate 구버전 호환 토글
  (Classic Taper·Classic Normal Combine), Photoshop 호환 8bf 플러그인(웹에서 실행 불가), 동작이 공개되지 않은 기능.

## 3. 이미 채운 것

| 빈자리 | 공개 근거 | 구현 |
| --- | --- | --- |
| 삼각·육각 픽셀화, 점(사각·육각) | ibisPaint 강좌 | `pixelate.triangle`·`pixelate.hexagon`·`pixelate.color-dots`([blue45f/toonstudio#3019](https://github.com/blue45f/toonstudio/pull/3019)) |
| 노이즈 양식(구름·뭉게·능선)·크기·옥타브·난류·채널 | Procreate 핸드북 | `noise.procedural`(같은 PR) |
| 색수차(원근·이동·확대) | Procreate 핸드북, ibisPaint 강좌 | `distort.chromatic-aberration`(같은 PR) |
| 입체화(원근) | ibisPaint 강좌 | `stylize.perspective-extrude`(같은 PR) |
| 색 바꾸기 | ibisPaint 강좌, Photopea 설명서 | `color.replace-color`([blue45f/toonstudio#3020](https://github.com/blue45f/toonstudio/pull/3020)) |
| 평행선·동심원·방사선 그라데이션 | ibisPaint 강좌 | `render.wave-gradation`(같은 PR) |
| 시어(비침 무늬) | ibisPaint 강좌 | `texture.sheer`(같은 PR) |
| 스캐터 점당 개수·개수 지터(순위 19) | 네 앱 | 브러시 동역학 `stampsPerPosition`·`stampsPerPositionJitter`([blue45f/toonstudio#3030](https://github.com/blue45f/toonstudio/pull/3030)) |
| 리퀴파이 복원·매끄럽게(순위 18) | Procreate 핸드북, GIMP 설명서 | 여러 획 누적 세션·브러시 크기 매끄럽게([blue45f/toonstudio#3033](https://github.com/blue45f/toonstudio/pull/3033)) |
| 글리치 4방식 | Procreate 핸드북 | `distort.glitch`([blue45f/toonstudio#3034](https://github.com/blue45f/toonstudio/pull/3034)) |
| 평균색 | Photopea 안내 | `blur.average`(같은 PR) |
| 젖빛 유리 보통·확대·이동 | ibisPaint 강좌 | `blur.frosted-glass`(같은 PR) |
| 극좌표(위상·여백, 양방향) | ibisPaint 강좌 | `distort.polar-coordinates`(같은 PR) |
| 입체화(평행) | ibisPaint 강좌 | `stylize.parallel-extrude`(같은 PR) |
| 회전 대칭 갈래 수 2~32(홀수 포함) | MediBang 강좌(회전 대칭 펜의 "수", 꽃잎 5갈래) | 대칭 갈래 수 선택지 2·3·4·5·6·8·10·12·16·24·32(같은 PR) |
| 사각 모자이크 큰 칸 2~256·회전(순위 23) | MediBang 설명서, ibisPaint 강좌 | `pixelate.square`([blue45f/toonstudio#3035](https://github.com/blue45f/toonstudio/pull/3035)) |
| 렌즈 흐림 빛 강조·조리개(순위 20) | MediBang 설명서, ibisPaint 강좌 | `blur.lens-bokeh`(같은 PR) |
| 결정화(칸 크기·무작위도·타일링, 순위 82 일부) | CSP 사용 설명서(Filters › Crystallize), Photopea 4.2 안내 | `pixelate.crystallize`([blue45f/toonstudio#3036](https://github.com/blue45f/toonstudio/pull/3036)) |
| 획 시작 무작위 회전, 획마다 한 번 정하는 입력(순위 76 일부) | Procreate 핸드북(Shape › Randomized), Krita 설명서(Sensors › Fuzzy Stroke) | 브러시 동역학 입력원 `stroke-random`("획 무작위", 각도에 켜면 −180~180°)(같은 PR) |
| 전통 문양 일곱 가지(순위 58) | MediBang 안내(和柄フィルター: 이름·크기·각도·밀도·투명 바탕·색 바꾸기·무작위 색) | `render.traditional-pattern`([blue45f/toonstudio#3037](https://github.com/blue45f/toonstudio/pull/3037)) |
| 극좌표 역변환(극 → 직교)·최근접 보간이 스마트 필터에서 실제로 그려짐(순위 63 일부) | CSP 사용 설명서, ibisPaint 강좌 | 렌더 속성 누락 수정(같은 PR) |
| 단일 브러시 `.brush` 가져오기(순위 30 일부) | Procreate 핸드북(브러시 가져오기·공유) | 브러시 파일 선택기·형식 감지에 `.brush` 추가, 기존 `.brushset` 해석기가 루트 `Brush.archive` 를 읽음(같은 PR). `.brushlibrary` 는 아직 없음 |
| 톤 지우기·회색으로(순위 80) | CSP 사용 설명서(Smart Tools › Remove tones) | `noise.remove-tones`([blue45f/toonstudio#3038](https://github.com/blue45f/toonstudio/pull/3038)) |
| 색 지터 밝게·어둡게 분리(순위 67 일부) | Procreate 핸드북(Brush Studio › Color dynamics) | 색 동역학 `valueJitterBalance`, 브러시 설정의 밝게·어둡게 지터 슬라이더(같은 PR) |
| 움직임·방사·회전 흐림의 방향·거리·옮기는 중심(순위 17 일부) | CSP 사용 설명서(Filters › Blur), Procreate 핸드북(Perspective Blur) | 필터 갤러리 `blur.motion`·`blur.radial`·`blur.spin`([blue45f/toonstudio#3040](https://github.com/blue45f/toonstudio/pull/3040)). 중심은 캔버스 위 끌기 대신 % 슬라이더 |
| 커스텀 노이즈의 두 색·지속성·컷오프·감마·오프셋·늘이기·각도·포스터화(순위 83 일부) | MediBang 설명서(Custom Noise) | 필터 갤러리 `render.two-tone-noise`([blue45f/toonstudio#3042](https://github.com/blue45f/toonstudio/pull/3042)). 프리셋·공유 코드는 없음 |
| 망점 톤 생성: 선수·농도·각도·위치, 원·사각·마름모·타원·선·십자·X·별·모래, 원본 명암·고정·그라데이션 농도, 풀컬러(순위 13 일부) | CSP 사용 설명서(Screentones), ibisPaint 강좌(Screen Tone) | 필터 갤러리 `sketch.screentone`(같은 PR) |
| 사진·그림 → 만화 원고(선 + 명도 구간 톤, 순위 14 일부) | CSP 사용 설명서(Convert to lines and tones) | 필터 갤러리 `sketch.lines-and-tones`(같은 PR). 아티스틱(색면) 변환·3D 캡처 입력은 없음 |
| 사진 → 애니메이션 배경(색면 + 선, 색만·선만, 순위 14 일부) | CSP 사용 설명서(Filters › Artistic) | 필터 갤러리 `artistic.color-and-lines`([blue45f/toonstudio#3043](https://github.com/blue45f/toonstudio/pull/3043)) |
| 수채 젖은 가장자리 필터(폭·세기, 순위 41 일부) | ibisPaint 강좌(Wet Edge) | 필터 갤러리 `artistic.wet-edge`(같은 PR). 레이어 효과·브러시와 공유하는 커널은 아님 |
| 선화 추출 3점 레벨(어두운·중간·밝은 점, 종이 → 투명, 순위 12 일부) | MediBang 설명서(Line Extraction) | 필터 갤러리 `sketch.line-levels`(같은 PR) |
| 수미나가시(먹·물 동심 고리, 부채질 흐름·소용돌이·빗질 한 방향/오가기, 원본 그림 흘리기, 순위 99 일부) | Lu·Jaffer 외 "Mathematical Marbling"(IEEE CG&A 2012), Jaffer 공개 노트(Dropping Paint·Mathematics·Serpentine) | 필터 갤러리 `render.suminagashi`([blue45f/toonstudio#3044](https://github.com/blue45f/toonstudio/pull/3044)). 3D NPR 수채·사진 자동 수채(기존 `watercolor` 엔진)·무지개 자동 스플랫은 그대로 |
| 브러시 보조색 섞기(필압·속도·기울기로 보조 그리기 색 쪽으로)·획마다 색 변화가 실제 획 색에 들어감, CSP 고급 설정이 정규화·저장·협업·커밋 재생·SVG 내보내기에 남음(순위 75 일부) | CSP 사용 설명서([Color jitter](https://help.clip-studio.com/en-us/manual_en/810_subtools/C.htm): 붓끝 색 바꾸기·획마다 무작위·보조 그리기 색과 섞기) | 브러시 동역학 dab 의 `subColorMix`·`strokeColorShift`, 정규화의 `cspBrushExtensions` 보존([blue45f/toonstudio#3045](https://github.com/blue45f/toonstudio/pull/3045)). 보조색·획 색은 기본 프리셋의 인과 적층 계획에도 연결([blue45f/toonstudio#3048](https://github.com/blue45f/toonstudio/pull/3048)). 들어가기/빼기·모서리·체류·괘선·패턴은 인과 계획에서 아직(5절) |
| 필압·기울기·펜 회전 → 색조·채도·밝기·보조색(순위 75 나머지) | Procreate 핸드북 v5.4(Brush Studio › Color dynamics › [Color Pressure·Color Tilt·Color barrel roll](https://help.procreate.com/procreate/handbook/brushes/brush-studio-settings)) | 색 동역학 `colorDynamics.inputColor`(입력마다 색조·채도·밝기 −100~100%, 보조색 0~100%), 브러시 설정 "펜 입력 → 색" 슬라이더 12개([blue45f/toonstudio#3052](https://github.com/blue45f/toonstudio/pull/3052)). 공개 문구만으로 정한 해석: 양 ±1 이 입력 범위에서 색조 360°·채도와 밝기 두 단위를 쓸고(밝기는 흰색·검정 쪽으로 섞기), 필압 0.5·세운 펜·회전 0° 에서는 고른 색 그대로다. 양수는 입력이 커질수록 속성을 올리므로 핸드북의 필압 밝기 100%("흰색에서 검정으로")는 −100%, 필압 채도 100%("흰색에서 완전히 채도 높은 색으로")는 +100% 다. 보조색은 양 × 입력이라 약한 필압은 기본 색이다. 획 단위 색 지터의 밝게·어둡게 분리와 획 단위 보조색은 아직(획 단위 색조·채도·명도는 CSP 고급 설정) |
| 획 진행 감쇠(순위 38 일부) | Procreate 핸드북 v5.4(Brush Studio › Stroke path › [Fall Off](https://help.procreate.com/procreate/handbook/brushes/brush-studio-settings): 완전한 불투명도로 시작해 갈수록 흐리게, 끝까지 올리면 빠르게 보이지 않게) | 브러시 동역학 `strokeFalloff`(0~100%), 브러시 설정 "테이퍼 세부 조정"의 "획 진행 감쇠" 슬라이더([blue45f/toonstudio#3053](https://github.com/blue45f/toonstudio/pull/3053)). 공개 문구만으로 정한 해석: 불투명도가 획 길이 4096·(1 − 양)² + 16 문서 px 마다 반으로 준다(50% 면 약 1,040 px, 100% 면 16 px). 걸어간 거리만 보므로 그리는 중 앞부분 dab 이 바뀌지 않고 크기·위치는 그대로다. 카스레·잉크 고갈·정지 시 재충전은 아직 |
| 물방울(둥글게)(순위 89) | ibisPaint X 강좌 [Filter (Style): Waterdrop (Rounded)](https://ibispaint.com/lecture/index.jsp?no=144)(새 레이어에 그린 빗방울 점 → 유리 위 빗방울, 광원 위치·거리·평평함·높이) | 필터 갤러리 `stylize.waterdrop`([blue45f/toonstudio#3053](https://github.com/blue45f/toonstudio/pull/3053)). 광원은 위치 대신 방향, 반짝임·그림자 세기·물 진하기는 더함. 방울마다 제 크기의 돔 높이·음영·그림자 식은 공개 설명만 보고 정한 해석 |
| 아이리스 흐림(순위 91 일부) | Photopea 설명서 [Blur Gallery Filter](https://www.photopea.com/learn/blur-gallery)(Iris Blur: 타원 가운데 흐림 0, 윤곽 쪽으로 정한 값까지 서서히 커짐) | 필터 갤러리 `blur.iris`([blue45f/toonstudio#3053](https://github.com/blue45f/toonstudio/pull/3053)). 캔버스 조절점 대신 슬라이더, 여러 핀의 필드 흐림·경로 흐림은 아직 |
| 옆·진행 방향 흩어짐(순위 76 일부) | Procreate 핸드북 v5.4(Brush Studio › Stroke path › Jitter Lateral·Jitter Linear: 도장을 획에 수직·같은 방향으로 옮김) | 브러시 동역학 `scatterLateral`·`scatterLinear`(산포 원의 옆·진행 몫 0~100%), 브러시 스튜디오 산포 묶음 슬라이더 2개([blue45f/toonstudio#3053](https://github.com/blue45f/toonstudio/pull/3053)). 원형도 가로/세로·비틀기 기준은 아직 |
| 혼색 물감 흐림·흐림 무작위·섞기 무작위(순위 46 일부) | Procreate 핸드북 v5.4(Brush Studio › Wet Mix › Blur·Blur Jitter·Wetness Jitter) | 혼색 브러시 `blur`·`blurJitter`·`wetnessJitter`(탭 단위 선택, 혼색 패널 슬라이더 3개)([blue45f/toonstudio#3057](https://github.com/blue45f/toonstudio/pull/3057)). 흐림은 발자국 안 R/4 상자 흐림, 무작위는 획 첫 점과 도장 순번의 해시. Dilution·Charge·Attack·Pull·Grade 의 나머지 세부와 입력 매핑은 아직 |
| QR 코드 그리기(순위 70) | ibisPaint X 강좌 [Filter (Draw): QR Code](https://ibispaint.com/lecture/index.jsp?no=145)(글자를 넣고 크기·색을 고른 뒤 위치를 정함) | 필터 갤러리 `render.qr-code`([blue45f/toonstudio#3057](https://github.com/blue45f/toonstudio/pull/3057)). 기호는 qrcode 패키지(MIT), 그리기는 픽셀마다 모듈 넓이를 나눈 상자 적분. 위치는 끌기 대신 % 슬라이더, 오류 정정·여백·밝은 칸 칠하기는 더함 |
| 필압 평활(순위 8 일부) | Krita 설명서 [Freehand Brush Tool](https://docs.krita.org/en/reference_manual/tools/freehand_brush.html)(Smoothing › Smooth Pressure: 필압 입력에도 평활을 걸어 굵기 등이 고르게 됨) | 브러시 동역학 `pressureSmoothing`(획을 따라 걸어간 거리 기반 한 극 저역 필터, 인과 적층·일반 계획 공통), "입력원별 반응" 묶음 슬라이더([blue45f/toonstudio#3058](https://github.com/blue45f/toonstudio/pull/3058)). Krita 는 손떨림 보정의 부가 선택이지만 여기서는 브러시별 설정이고 식은 여기서 정함. 모션 필터링·빠른 획 강화·시작점 평균은 아직 |
| 획마다 보조색 무작위(순위 67 일부) | Procreate 핸드북 v5.4(Brush Studio › Color dynamics › Stroke color jitter › Secondary color: 획마다 기본 색과 보조색 사이의 무작위 색) | 색 동역학 `strokeSecondaryJitter`(획 시드로 정한 0~양 비율을 그 획 모든 dab 의 보조색 섞기로), 색상 변화 및 지터 묶음 슬라이더([blue45f/toonstudio#3059](https://github.com/blue45f/toonstudio/pull/3059)). 도장마다 보조색은 기존 전경/배경색 혼합 지터(기준 비율 둘레 ± 무작위)가 맡고, 색 지터 대상 선택은 아직 |
| 혼색 희석·물감 양·결 깊이, 흐림 설정 전달 고침(순위 46 나머지) | Procreate 핸드북 v5.4(Brush Studio › Wet Mix › Dilution·Charge·Grade, Attack·Pull) | 혼색 패널 슬라이더 3개: 희석 → 코어 `solventDilution`, 물감 양 → 도장당 소모 0.06 × ((1 − 양) ÷ 0.5)², 결 깊이 → `paperGrainDepth`. Attack·Pull 은 기존 도포량·묻힘율이 맡음. 순위 46 일부 행의 흐림 세 값이 Worker 요청 복사에서 빠져 실제 화면에 적용되지 않던 것을 고치고 요청을 끝까지 거치는 시험을 더함([blue45f/toonstudio#3060](https://github.com/blue45f/toonstudio/pull/3060)). Attack 의 기울기·방위각·배럴 롤 연결은 아직 |
| 팁 뒤집기 X/Y(순위 68) | Procreate 핸드북 v5.4(Brush Studio › Shape › Flip X·Flip Y), Photoshop 도움말(Shape Dynamics › Flip X·Y Jitter) | 브러시 동역학 `tipFlipX`·`tipFlipY`(도장마다 뒤집을 확률, 1=항상·0.5=무작위), dab `flipX`·`flipY`. 팁 알파 맵을 거울처럼 뒤집어(캐시) 표본 팁·R8 팁·SVG 내보내기가 같은 맵을 그리고, 보조 팁은 합성 전체를 함께 뒤집음. 산포 묶음 슬라이더 2개([blue45f/toonstudio#3061](https://github.com/blue45f/toonstudio/pull/3061)). 역방향 획에서 뒤집기와 정규 dry-media GPU 경로는 아직 |
| 손떨림 보정 빠를 때만(순위 8 일부) | ibisPaint X 강좌 [Stabilizer](https://ibispaint.com/lecture/index.jsp?no=50)(Real Time › Fast Strokes: 빠르게 그을수록 보정이 세짐) | 손떨림 보정 프리셋 "빠를 때만"(표준 강도 6, "느릴 때만"과 같은 0.6 CSS px/ms 문턱을 뒤집은 속도 게이트)([blue45f/toonstudio#3065](https://github.com/blue45f/toonstudio/pull/3065)). 문턱 위에서 켜지는 근사라 속도에 비례해 연속으로 세지지는 않음. 고정(Constant)과 빠른 획을 한 번에 섞는 조합, 모션 필터링은 아직 |
| 포스터화 2~20단계·색 균형 밝기 유지(순위 65 일부) | CSP 사용 설명서 [Tonal Correction](https://help.clip-studio.com/en-us/manual_en/390_filters/Tonal_Correction_Effects.htm)(Posterization: 2~20단계, Color balance › Keep brightness) | 이미지 보정·스마트 필터 포스터화 상한 8 → 20(`STUDIO_POSTERIZE_MAX_LEVELS`, 오려내기 색면 수는 Photoshop Cutout 범위 2~8 그대로), 색 균형 패널 "밝기 유지". 엔진에만 있던 `preserveLuminosity` 를 실시간(Konva)·Worker·WebGPU 셰이더가 함께 따르게 함([blue45f/toonstudio#3065](https://github.com/blue45f/toonstudio/pull/3065)). HSV/HLS 고르기·색 맞춤 그라데이션 원본은 아직 |
| 메시 변형 격자 1~12칸·세로/가로 연동(순위 79) | MediBang Paint 설명서 [[PC] Using Mesh Transformation](https://medibangpaint.com/en/use/2017/04/pc-how-to-mesh-transform/)(열·행 1~12, Vertical Link·Horizontal Link: 켜면 줄이 함께 움직임) | 메시 변형 제어점 줄 수 2~13(칸 1~12, 기존 2~8 포함), `moveRasterMeshNode` 연동 옵션(잡은 점의 세로줄·가로줄을 같은 이동량으로), 고급 래스터 변형 인스펙터 체크박스·캔버스 메쉬 오버레이 토글([blue45f/toonstudio#3067](https://github.com/blue45f/toonstudio/pull/3067)). 기본 격자는 기존 4×4 제어점(MediBang 기본은 4×4칸), 줄 수를 바꾸면 변형이 초기화되는 동작은 그대로 |
| 더하기(발광) 레이어·브러시 혼합 라이브(순위 3 일부) | CSP 사용 설명서 [Blending modes](https://help.clip-studio.com/en-us/manual_en/180_layers/Blending_modes.htm)(Add (Glow): Add 보다 강한 효과), [Ink](https://help.clip-studio.com/en-us/manual_en/810_subtools/I.htm) › Blending mode(같은 레이어에 새 색을 겹치는 방식) | 레이어 혼합 선택지와 브러시 합성 목록에 `lighter`(Canvas 사전 곱 더하기)를 더해 그리는 중·저장·PNG 내보내기가 같은 합성을 씀. SVG 는 `mix-blend-mode:plus-lighter`, PSD 는 Linear Dodge 로 내보내고 가져올 때 되돌림(대응표 `export/studio-psd-blend-modes.ts` 공용)([blue45f/toonstudio#3067](https://github.com/blue45f/toonstudio/pull/3067)). CSP 의 정확한 식은 공개되지 않아 Canvas lighter 를 근사로 씀. 반전·실시간 협업 미리보기·자동 작업의 합성 목록은 아직 |
| 레트로 필름(순위 82 일부) | CSP 사용 설명서 [Filters](https://help.clip-studio.com/en-us/manual_en/390_filters/Filters.htm)(Retro film: 프리셋 Vintage·Modern·Warm, 효과 세피아·빛샘(대각선·전체)·조합, 세기는 방사 색수차와 중심, 노이즈 세기) | 필터 갤러리 `color.retro-film`([blue45f/toonstudio#3069](https://github.com/blue45f/toonstudio/pull/3069)). 프리셋이 정하는 값은 공개되지 않아 톤(노출·대비·검정 들뜸·흰색 눌림·채도·색 기울기)으로 해석하고 효과·세기·노이즈는 따로 고름. 세피아 섞는 몫·빛샘 색·입자 진폭은 여기서 정함. 노멀맵 Y 방향·연필화 토글은 아직 |
| 노멀 맵 Y 방향(순위 82 일부) | CSP 사용 설명서 [Filters](https://help.clip-studio.com/en-us/manual_en/390_filters/Filters.htm)(Normal map: 강도는 Z 축 크기, Y 방향 Y 위(OpenGL·Clip Studio 3D 표준)·Y 아래(DirectX)) | 필터 갤러리 `map.normal-map`([blue45f/toonstudio#3069](https://github.com/blue45f/toonstudio/pull/3069)). 높이는 휘도 × 알파, 3×3 소벨 기울기, Z = 강도 ÷ 10 은 여기서 정함. 팩 필터 `normal-map` 은 Y 아래 한 가지 그대로 |
| 연필화(순위 82 일부) | CSP 사용 설명서 [Filters](https://help.clip-studio.com/en-us/manual_en/390_filters/Filters.htm)(Pencil drawing: 윤곽선·해칭 켜기, 해칭 굵기·거칠기·각도, 회색조 출력) | 필터 갤러리 `sketch.pencil-drawing`([blue45f/toonstudio#3073](https://github.com/blue45f/toonstudio/pull/3073)). 바탕 씻김·윤곽선 문턱·선 간격·거칠기의 흔들림과 끊김·흑연 색은 여기서 정함. 팩 필터 `pencil-art` 는 그대로 |
| 최근 사용 필터 기록(순위 25) | ibisPaint 새 기능 안내 [newFeature](https://ibispaint.com/newFeature.jsp)(필터 분류 메뉴에 지난번에 쓴 필터를 보여 주는 History 분류, 최대 20개) | 필터 갤러리 대화상자 "기록" 분류: 적용할 때 켜진 겹의 효과 id 를 최근 것부터 최대 20개 localStorage 에 남기고 다음에 열 때 보여 줌([blue45f/toonstudio#3077](https://github.com/blue45f/toonstudio/pull/3077)). 단일 필터 메뉴는 기존 `filter.last` 다시 열기 그대로, 매개변수는 기록하지 않음 |
| 필터 대화상자 실행 취소·다시 실행(순위 22) | Procreate 핸드북 [Adjustments Interface](https://help.procreate.com/procreate/handbook/adjustments/adjustments-interface)(Undo the last change and remain in the interface) | 단일 필터·필터 갤러리 대화상자 "되돌리기"·"다시 하기" 버튼과 Ctrl/⌘+Z·Ctrl/⌘+Shift+Z·Ctrl/⌘+Y([blue45f/toonstudio#3082](https://github.com/blue45f/toonstudio/pull/3082)). 대화상자 상태를 한 걸음씩 최근 50걸음까지 남기고, 같은 슬라이더·색·글자 칸은 마지막 변경 뒤 1초 안을 한 걸음으로 묶음(걸음 수·묶음 간격은 여기서 정함). 필터 종류를 바꾸면 기록을 새로 시작하고 대화상자를 닫으면 사라짐 |
| 캔버스 끌기로 필터 양 조절(순위 26) | Procreate 핸드북 [Gaussian Blur·Motion Blur](https://help.procreate.com/procreate/handbook/adjustments/adjustments-blur)(Slide to adjust: 오른쪽으로 끌면 커지고 왼쪽이면 작아짐, 모션 흐림은 끄는 방향이 흐림 방향) | 단일 필터 대화상자의 캔버스 미리보기 구멍을 끌면 주 매개변수가 바뀜([blue45f/toonstudio#3082](https://github.com/blue45f/toonstudio/pull/3082)). 가우시안 반지름·필터 팩의 양 슬라이더는 구멍 너비만큼 끌면 범위 전체, 모션 블러는 끈 방향·길이가 각도·거리. 6px 넘게 움직여야 끌기이고 그보다 짧으면 예전처럼 닫기, 한 번 끈 것은 실행 취소 한 걸음. 끌기 문턱·범위 대응·팩 주 매개변수 고르기는 여기서 정함. 필터 갤러리 대화상자와 여러 값을 고르는 보정(색조·채도·명도, 밝기·대비, 곡선)은 아직 |
| 회전·줌 흐림 중심점(순위 17 나머지) | CSP 사용 설명서 [Filters](https://help.clip-studio.com/en-us/manual_en/390_filters/Filters.htm)(Radial blur·Spin blur 의 중심) | 블러 패널·스마트 필터 `spin-blur`·`zoom-blur`·필터 팩 방사형·줌 블러가 함께 쓰는 `blurFx` 스핀·줌에 중심 X·Y(그림 너비·높이의 %, 기본 50)([blue45f/toonstudio#3082](https://github.com/blue45f/toonstudio/pull/3082)). 가운데면 저장 값에서 생략해 이전 문서·프리셋은 그대로. 캔버스 위 끌기로 중심 옮기기는 아직 |
| 리퀴파이 결정·가장자리(순위 43 일부) | Procreate 핸드북 [Liquify](https://help.procreate.com/procreate/handbook/adjustments/adjustments-liquify)(Crystals: 획 주변 픽셀을 고르지 않게 밀어 날카로운 조각, Edge: 점이 아니라 선으로 빨아들여 두 반쪽을 접음) | 리퀴파이 모드 `crystals`·`edge`([blue45f/toonstudio#3082](https://github.com/blue45f/toonstudio/pull/3082)). 결정은 부풀리기를 dab 둘레 12조각마다 다른 양(0.2~1, 결정적 해시)으로 나누고, 가장자리는 앞뒤 dab 으로 잰 획 방향 선의 법선 성분만 오므린다. 조각 수·세기 범위는 여기서 정함. Distortion·Momentum 과 펜 비틀기는 아직 |
| 퀵 필터(룩) 강도(순위 72 일부) | CSP 사용 설명서 [Filters](https://help.clip-studio.com/en-us/manual_en/390_filters/Filters.htm)(Quick Filters 대화상자 Strength: 값이 클수록 효과가 세짐) | 원클릭 룩 패널 "룩 강도" 0~100% 슬라이더([blue45f/toonstudio#3103](https://github.com/blue45f/toonstudio/pull/3103)). 강도를 바꾸면 마지막에 적용한 룩을 새 강도로 다시 적용. 0 이 중립인 숫자·세기 키는 비례로, 곡선은 대각선 쪽으로, 포스터화는 20단계 쪽으로 줄이고 흑백은 생동감 채도로 근사(이 대응은 여기서 정함). 세피아·선화·그라데이션 맵은 0일 때만 꺼짐. 룩별 세부 조정(Adjust)은 아직 |
| 스마트 스무딩(순위 81) | CSP 사용 설명서 [Smart Tools](https://help.clip-studio.com/en-us/manual_en/390_filters/Smart_Tools.htm)(Smart Smoothing: 키운 그림의 픽셀 노이즈를 줄이고 매끄럽게, 세기 약·중·강 = 2·3·4배 확대용, 노이즈 제거) | 필터 갤러리 `noise.smart-smoothing`([blue45f/toonstudio#3103](https://github.com/blue45f/toonstudio/pull/3103)). 학습 모델 대신 결정적 근사: 3×3 중앙값(노이즈 제거), 배율 k 넓이 평균 축소 → 링잉 방지 Catmull-Rom 확대 → 언샤프 40%. 단계·언샤프 양은 여기서 정함. 처리 장치 선택·미리보기 중단은 해당 없음 |
| 리퀴파이 왼쪽·오른쪽 밀기(순위 43 일부) | CSP 사용 설명서 [Liquify tool](https://help.clip-studio.com/en-us/manual_en/360_transform/Liquify_tool.htm)(Push left·Push right: 그리는 획의 왼쪽·오른쪽으로 이미지를 옮김), Photopea 3.7 블로그(Liquify 필터 Push Left) | 리퀴파이 모드 `push-left`·`push-right`([blue45f/toonstudio#3103](https://github.com/blue45f/toonstudio/pull/3103)). 밀기와 같은 dab·가중치의 이동 벡터를 진행 방향 왼쪽 (y, −x)·오른쪽 (−y, x)으로 90° 돌린다. 한 점 탭은 밀기처럼 방향이 없어 버린다. 편집 영역 제한·Distortion·Momentum·펜 비틀기는 아직 |
| 필드 흐림(순위 91 일부) | Photopea 설명서 [Blur Gallery Filter](https://www.photopea.com/learn/blur-gallery)(Field Blur: 흐림 값을 가진 점, 값이 다른 점을 여러 개 두면 고급 흐림) | 필터 갤러리 `blur.field`([blue45f/toonstudio#3103](https://github.com/blue45f/toonstudio/pull/3103)). 캔버스 조절점 대신 핀 수(1~3)와 핀마다 위치·흐림 슬라이더, 핀 사이는 역거리 제곱 가중(짧은 변 기준 거리)으로 이어 픽셀마다 반경을 정하고 아이리스 흐림과 같은 누적합 표 상자 흐림 커널로 흐린다. 보간 방식은 여기서 정함. 경로 흐림·틸트 시프트 다중 핀은 아직 |
| 극좌표 구면화(순위 63 일부) | CSP 사용 설명서 [Filters](https://help.clip-studio.com/en-us/manual_en/390_filters/Filters.htm)(Polar coordinates › Spherize: 그림을 공 겉면에 비춘 것처럼) | 필터 갤러리 `distort.polar-coordinates` 변환에 "구면화"([blue45f/toonstudio#3103](https://github.com/blue45f/toonstudio/pull/3103)). 내접 타원 안을 반구 정사영으로 보고 화면 반지름 r 픽셀이 원본 반지름 (2/π)·asin(r) 을 가져와 가운데가 약 1.57배 커지고 타원 밖은 그대로. 정사영·타원 맞춤은 여기서 정함 |
| 곡면·파노라마 변환·기하 왜곡(순위 88 일부) | CSP 사용 설명서 [Filters](https://help.clip-studio.com/en-us/manual_en/390_filters/Filters.htm)(Distort › Curved surface: 세기 ±·원통/구면·각도·범위 반지름·모양, Convert to Panorama: 왜곡·중심축 각도·확대 배율, Geometric Distortion: 왜곡 ±·확대 배율) | 필터 갤러리 `distort.curved-surface`·`distort.panorama`·`distort.geometric`([blue45f/toonstudio#3103](https://github.com/blue45f/toonstudio/pull/3103)). 캔버스 위 중심 끌기 대신 중심 X·Y 슬라이더. 사상 식(asin·sin 섞기, 원통 투영, r² 반지름 보정)과 범위는 여기서 정함. 핀치·물결·지그재그 등 다른 왜곡 필터의 공통 영역 제한은 아직 |
| 테이퍼 시작·끝 길이 연동(순위 36 일부) | Procreate 핸드북 [Brush Studio Settings](https://help.procreate.com/procreate/handbook/brushes/brush-studio-settings)(Taper › Link Tip Sizes: 켜면 두 슬라이더 중 하나를 움직일 때 다른 쪽도 같은 값으로 맞춤) | 브러시 스튜디오 "도장 간격과 테이퍼"의 "시작·끝 길이 연동" 토글([blue45f/toonstudio#3103](https://github.com/blue45f/toonstudio/pull/3103)). 연동은 편집 화면 상태라 브러시 설정에 저장하지 않음(여기서 정함). Tip Animation·Classic Taper 는 아직 |
| 그레인 움직임(순위 표 밖) | Procreate 핸드북 [Brush Studio Settings](https://help.procreate.com/procreate/handbook/brushes/brush-studio-settings)(Grain › Movement: 0% 는 결이 캔버스에 붙은 질감 고정, 100% 는 결이 붓과 함께 굴러감) | 그레인 `movement`(0~1)와 브러시 스튜디오 그레인 묶음 "그레인 움직임" 슬라이더, Procreate 브러시 가져오기의 Movement 값 연결([blue45f/toonstudio#3108](https://github.com/blue45f/toonstudio/pull/3108)). 결 기준점을 원래 기준점에서 dab 중심 쪽으로 movement 만큼 옮기는 사상은 여기서 정함. 발자국 결 표본·R8 종이 팁 합성에 적용하고, 정규 WebGPU 결 레시피는 아직 |
| 모션 필터링·표현 되살리기(순위 8 일부) | Procreate 핸드북 [Brush Studio Settings](https://help.procreate.com/procreate/handbook/brushes/brush-studio-settings)(Stabilization › Motion Filtering: 흔들림의 끝을 평균 내지 않고 지움, Expression: 획에 표현감을 되돌림) | 브러시 동역학 `motionFilter`·`motionFilterExpression`(앞 출력 점 기준 반경 양 × 8 px 데드존, 넘은 만큼만 따라가고 Expression 만큼 지운 몫을 되돌림, 인과 적층·일반 계획 공통), "입력원별 반응" 묶음 슬라이더 2개([blue45f/toonstudio#3109](https://github.com/blue45f/toonstudio/pull/3109)). 식은 여기서 정함. StreamLine Pressure 는 21차 필압 평활이 같은 몫을 맡음 |
| 손떨림 보정 고정 + 빠를 때 조합, 픽셀 경로 그레인 움직임(순위 8 나머지) | ibisPaint X 강좌 [Stabilizer](https://ibispaint.com/lecture/index.jsp?no=50)(Real Time 에서 Constant(펜 속도와 상관없이 같은 세기)와 Fast Strokes(빠를수록 세게)를 함께 켤 수 있음), Procreate 핸드북 Grain › Movement | 손떨림 보정 프리셋 "고정 + 빠를 때"(표준 강도 7.5, 속도 게이트에 램프 폭·최소 계수를 더해 늘 절반, 0.3~1.5 CSS px/ms 에서 전체로 이어 올림), 보정 프리셋 8종 이름·설명 ko/en 문구. 팁 알파 맵을 점마다 찍는 경로도 dab 중심 기준으로 그레인 움직임을 따름([blue45f/toonstudio#3141](https://github.com/blue45f/toonstudio/pull/3141)). 램프 폭·최소 계수 값은 여기서 정함 |
| 미리보기 위 중심 옮기기(순위 17 나머지) | CSP 사용 설명서 [Filters](https://help.clip-studio.com/en-us/manual_en/390_filters/Filters.htm)(방사·줌 흐림·곡면·파노라마 변환은 캔버스 위 중심을 끌어 옮김), Photopea 설명서 [Blur Gallery Filter](https://www.photopea.com/learn/blur-gallery)(핀을 끌어 옮김) | 필터 갤러리 대화상자: 선택한 효과에 0~100% 중심 슬라이더 쌍(…centerX·…centerY, 빛 효과 …positionX·…positionY)이 있으면 결과 미리보기를 누르거나 끌어 그 자리로 중심을 옮김(방사·회전·줌 흐림, 아이리스 흐림, 색수차, 레트로 필름, 곡면·파노라마, 만화경, 파형 그라데이션, 빛 효과·초신성, QR 코드 위치 등). 끄는 동안은 되돌리기 한 걸음([blue45f/toonstudio#3143](https://github.com/blue45f/toonstudio/pull/3143)). 캔버스 위에 직접 중심 표식을 그려 끄는 것과 여러 핀 필드 흐림의 핀 끌기는 아직 |
| 필드 흐림 핀 끌기(순위 91 일부) | Photopea 설명서 [Blur Gallery Filter](https://www.photopea.com/learn/blur-gallery)(Field Blur: 흐림 값을 가진 핀을 여럿 두고 끌어 옮김) | 필터 갤러리 미리보기를 누르면 쓰고 있는 핀(핀 수 고르기 값까지) 가운데 누른 자리에서 그림 위 거리가 가장 가까운 핀을 고르고, 끄는 동안 그 핀만 옮김. 핀마다 되돌리기 한 걸음([blue45f/toonstudio#3146](https://github.com/blue45f/toonstudio/pull/3146)). 미리보기를 눌러 핀을 새로 더하거나 지우는 것은 아직(핀 수는 고르기로 정함) |
| 그라데이션 칠하기(순위 9 일부) | CSP 사용 설명서 [Gradient tool](https://help.clip-studio.com/en-us/manual_en/420_fill/Gradient_Tool.htm)·[Sub tool G](https://help.clip-studio.com/en-us/manual_en/810_subtools/G.htm)(끈 자리·길이·각도대로 만듦, 모양 Line·Circle, 바깥 처리 Do not repeat·Repeat·Reverse·Do not draw, 마디마다 색·불투명도) | 필터 갤러리 `render.gradient`(시작점·끝점 % 슬라이더를 미리보기에서 끌어 옮김, 직선·원, 시작·끝 색과 불투명도, 바깥 처리 넷, 합성 방식)([blue45f/toonstudio#3148](https://github.com/blue45f/toonstudio/pull/3148)). "그리지 않음"은 설명서에 동작이 없어 끈 범위 밖을 칠하지 않는 것으로 정함. 갤러리 효과라 투명한 곳은 칠하지 않고, 타원·세 개 이상의 마디·캔버스 위 직접 끌기는 아직 |
| 그라데이션 칠하기 타원·중간 마디(순위 9 일부) | CSP 사용 설명서 [Gradient tool](https://help.clip-studio.com/en-us/manual_en/420_fill/Gradient_Tool.htm)·[Sub tool G](https://help.clip-studio.com/en-us/manual_en/810_subtools/G.htm)(모양 Ellipse, 색 막대의 마디마다 색·불투명도) | 필터 갤러리 `render.gradient` 모양에 타원(끈 방향이 긴 축, 타원 비율 10~100% 가 짧은 축)과 중간 마디(켜기·위치 1~99%·색·불투명도)를 더함([blue45f/toonstudio#3149](https://github.com/blue45f/toonstudio/pull/3149)). 타원 비율 슬라이더와 마디 사이 선형 보간은 여기서 정함. 네 개 이상의 마디·캔버스 위 직접 끌기·투명한 곳까지 칠하는 캔버스 그라데이션 도구는 아직 |
| 경로 흐림(순위 91 일부) | Photopea 설명서 [Blur Gallery Filter](https://www.photopea.com/learn/blur-gallery)(Path Blur: 그림 위 선분, 시작·끝 조절점마다 방향과 길이(속도), 위 메뉴의 전체 속도) | 필터 갤러리 `blur.path`(시작점·끝점 % 슬라이더를 미리보기에서 끌어 옮김, 조절점마다 방향·길이, 전체 속도, 흐림 방향 양쪽·앞으로·뒤로)([blue45f/toonstudio#3151](https://github.com/blue45f/toonstudio/pull/3151)). 선분 밖은 가까운 끝의 값, 두 조절점 사이 선형 보간, 선분 기준 각도는 여기서 정함. 계산은 움직임 흐림과 같은 한~세 패스 고른 평균이고 뒤 패스는 옮긴 자리의 벡터로 다시 평균함. 여러 선분·곡선 경로와 틸트 시프트 다중 핀은 아직 |
| 핀치·소용돌이·파문·어안 렌즈(순위 88 일부) | CSP 사용 설명서 [Filters](https://help.clip-studio.com/en-us/manual_en/390_filters/Filters.htm)(Distort › Pinch: 세기 양수는 가운데로·음수는 가운데에서 멀어지게, Twirl: Twist·Tension(당기는 세기), Ripple: Rotation·Number of waves, Fish-eye lens: Distortion·렌즈 밖 투명, 넷 다 Area·Radius·Shape) | 필터 갤러리 `distort.pinch`·`distort.twirl`·`distort.ripple`·`distort.fisheye`([blue45f/toonstudio#3153](https://github.com/blue45f/toonstudio/pull/3153)). 범위(그림 전체·반지름·모양)·중심은 곡면과 함께 쓰는 공용 매개변수로 빼고(곡면 결과는 바이트까지 같음), 중심은 미리보기에서 끌어 옮김. 사상 식((1 − r)² 감쇠의 거리 배율·회전각, 파문의 sin 고리, tan 투영)·값 범위·회전 부호, Tension 을 가운데로 당기는 세기로 둔 것은 여기서 정함. 표본은 알파 곱 쌍선형. 지그재그·물결(삼각·사각 파형·무작위 범위)은 아직 |
| 지그재그·물결(순위 88 나머지) | CSP 사용 설명서 [Filters](https://help.clip-studio.com/en-us/manual_en/390_filters/Filters.htm)(Distort › ZigZag: Angle·Wave height·Number of waves, Wave: Shape 사인·삼각·사각·Number of waves·Wavelength·Amplitude 최소·최대·Horizontal·Vertical ratio·Undefined areas 감기·늘이기·Regenerate) | 필터 갤러리 `distort.zigzag`·`distort.wave`([blue45f/toonstudio#3155](https://github.com/blue45f/toonstudio/pull/3155)). 지그재그는 흔드는 방향에 수직으로 이어지는 사인 물결(그 방향 폭에 물결 수만큼), 물결은 물결마다 최소~최대 사이의 파장·진폭·위상을 문맥 시드로 뽑고(다시 무작위가 Regenerate) 가로 이동은 세로 위치의·세로 이동은 가로 위치의 물결 합 ÷ √물결 수로 둠. 식·값 범위·기본값·각도 부호는 여기서 정함. 표본은 알파 곱 쌍선형. 이로써 설명서 Distort 메뉴 열 가지를 모두 채움 |
| 반복(순위 73 일부)·표(순위 64 일부) | Photopea 튜토리얼 [Add Watermark to Photo](https://www.photopea.com/tuts/add-watermark-to-photo/)(Filter › Other › Repeat: Scale·Row Shift·Spacing·Angle), ibisPaint X 강좌 [Filter (Frame): Table](https://ibispaint.com/lecture/index.jsp?no=92)(표(칸 수): 열 수·행 수·선 굵기·여백·간격) | 필터 갤러리 `map.repeat`·`render.table`([blue45f/toonstudio#3155](https://github.com/blue45f/toonstudio/pull/3155)). 반복은 알파가 있는 픽셀의 경계 상자를 타일로 삼아 크기·가로/세로 간격·줄 밀기·각도로 되풀이하고(틈은 투명, 타일 가장자리는 덮인 몫으로 계단 없이), 표는 여백 안을 열·행 수로 똑같이 나눠 간격 0 이면 이웃 칸이 선을 함께 쓰고 띄우면 칸마다 테두리를 두름(덮인 넓이를 알파로 덮어 그림). 식·값 범위·기본값은 여기서 정함. 그림 전체를 줄여 되풀이하는 `map.small-tiles` 는 그대로 둠. 퍼펫 핀 앞뒤 순서(순위 73 나머지)와 사각 드래그로 칸을 현재 브러시로 그리는 분할 틀 도구(순위 64 나머지)는 아직 |
| 입체 부조(순위 92 일부) | ibisPaint X 강좌 [Filter (Style): Relief HQ](https://ibispaint.com/lecture/index.jsp?no=213)(레이어를 화면에서 튀어나온 입체로: 평평함·높이·매끄러움, 금속성·거칠기·반사율, 하이라이트 크기·색, 주변광 세기·환경 색, 사실적 톤, 원 안을 끌어 빛 방향) | 필터 갤러리 `stylize.relief-3d`([blue45f/toonstudio#3155](https://github.com/blue45f/toonstudio/pull/3155)). 알파 모양의 정확한 거리 변환 깊이로 높이를 만들고(평평함이 테두리 폭을 줄여 돔 → 판), 그린 색을 바탕색으로 GGX 미세면·스미스 가림·슐릭 프레넬 정반사와 램버트 난반사, 위가 밝은 하늘·고른 주변광으로 비춤. 하이라이트 크기는 빛 원판의 각반지름, 사실적 톤은 어깨 곡선, 빛 위치는 미리보기에서 끌어 옮김. 식·값 범위·기본값은 여기서 정함. 여러 레이어를 한 입체로 합치는 참조와 레이트레이싱(그림자·비침 추적)은 아직 |
| 비 내리기(순위 52 일부) | ibisPaint X 강좌 [Filter (Movie): Rain](https://ibispaint.com/lecture/index.jsp?no=165)(빗방울 색·속도·양·길이·굵기·바람, 흰색으로 눈, 6·10·30초 영상 저장) | 필터 갤러리 `render.rain`([blue45f/toonstudio#3155](https://github.com/blue45f/toonstudio/pull/3155)). 바람 각도로 기운 띠에 문서 넓이당 양만큼 빗줄기를 문맥 시드로 뿌리고 원근에 따라 먼 빗줄기를 짧고 가늘고 옅게 하며, 끝이 둥근 선을 꼬리에서 머리로 진하게 덮어 그림. 길이 0 이면 둥근 점(눈송이). 속도는 시간 슬라이더로 바꿈(100% 가 0% 와 같은 그림이라 이어 붙이면 끊김 없이 되풀이). 식·값 범위·기본값은 여기서 정함. 움직이는 영상(6~30초)으로 내보내기는 아직 |
| 극좌표 여백 비율·뒤집기·원(순위 63 나머지) | ibisPaint X [새 기능 안내](https://ibispaint.com/newFeature.jsp)(Filter (Transform): Polar Coordinates 에 Phase·Top/Bottom/Left/Right Margin·Invert Vertically/Horizontally·Circle 이 더해짐) | 필터 갤러리 `distort.polar-coordinates` 에 위 여백 비율·왼쪽 여백 비율·위아래 뒤집기·좌우 뒤집기·원([blue45f/toonstudio#3155](https://github.com/blue45f/toonstudio/pull/3155)). 위·아래·왼쪽·오른쪽 여백 네 값은 문서에 저장된 위아래·좌우 여백을 그대로 살리려고 전체 여백과 위·왼쪽 비율로 받음(새 값의 기본값은 더하기 전과 바이트까지 같음). 원을 끄면 그림 가로·세로에 맞춘 타원으로 감고, 뒤집기는 안팎·감는 방향을 바꿈. 비율·타원·뒤집기의 식은 여기서 정함 |
| 사진 자동 수채화(순위 99 일부) | C. J. Curtis·S. E. Anderson·J. E. Seims·K. W. Fleischer·D. H. Salesin, "Computer-Generated Watercolor"(SIGGRAPH 1997, [프로젝트 쪽](https://grail.cs.washington.edu/projects/watercolor/))의 5절 Kubelka-Munk 안료(흰·검은 바탕 위 색으로 산란·흡수를 거꾸로 구함, 층 반사·투과와 합성식)·6.2절 자동 수채화(투명 안료 세 겹, 겹마다 20단계 두께 조합의 최근접 색 분해) | 필터 갤러리 `artistic.photo-watercolor`([blue45f/toonstudio#3157](https://github.com/blue45f/toonstudio/pull/3157)). 안료 세 색·불투명도·농도 범위로 KM 안료를 만들어 단순화 흐림한 그림을 세 겹 두께로 나누고, 겹마다 덧칠 단계 수만큼의 평평한 바림으로 쌓은 뒤 4.3.3절 가장자리 짙어짐·4.5절 과립·낮은 주파수 물 얼룩을 그림 공간에서 근사함. 근사의 반지름·노이즈 크기·세기, 기본 안료, 찾기 표 칸 수는 여기서 정함. 유체 시뮬레이션 붓질 계획·하이라이트를 덜어 내는 매트·3D NPR 수채·무지개 자동 스플랫은 아직 |
| 리퀴파이 흐트러짐·관성(순위 43 일부) | Procreate 핸드북 [Liquify](https://help.procreate.com/procreate/handbook/adjustments/adjustments-liquify)(Distortion: 효과에 혼돈을 더해 더 꼬이고 들쭉날쭉하게, Momentum: 손을 뗀 뒤에도 효과가 이어져 획을 지나친 듯이) | 리퀴파이 동역학 `distortion`·`momentum`(0..1)과 패널 슬라이더 "흐트러짐"·"관성"([blue45f/toonstudio#3162](https://github.com/blue45f/toonstudio/pull/3162)). 흐트러짐은 획을 따라 반경 단위 호 길이로 매끄럽게 바뀌는 결정적 값 잡음으로 밀기 계열 이동 방향을 최대 ±90° 돌리고 dab 둘레 비틀림(최대 ±60° × 세기)을 더한다. 관성은 끝에서 반경만큼 잰 나가는 방향으로 관성 × 반경 3배 거리까지 세기가 0 쪽으로 줄어드는 dab 을 잇고(한 점 찍기는 제자리), 손을 떼기 전 미리보기에는 넣지 않는다. 각도 상한·잡음 격자·거리 배수는 여기서 정함. 손을 뗀 속도 반영·펜 비틀기와, Adjust 의 Amount 처럼 효과 양을 기준에 대한 비율로 내렸다 다시 올리기(지금 원형 복원은 강도만큼 한 번씩 줄인다)는 아직 |
| 리퀴파이 효과 양(순위 43 일부) | Procreate 핸드북 [Liquify](https://help.procreate.com/procreate/handbook/adjustments/adjustments-liquify)(Adjust: Amount 슬라이더를 왼쪽으로 끌면 이미 적용한 효과의 세기가 줄어듦) | 리퀴파이 "변위 다듬기"의 "효과 양" 슬라이더와 세션 보정 모드 `adjust`([blue45f/toonstudio#3165](https://github.com/blue45f/toonstudio/pull/3165)). 효과 양을 처음 고른 상태의 누적 변위 필드를 기준(100%)으로 쥐고, 손을 뗄 때 기준에 비율을 곱한 필드로 세션 원본에서 한 번 다시 굽는다(실행 취소 기록 하나). 0%면 원본으로 돌아가되 기준을 쥔 채라 다시 올릴 수 있고, 새 획·원형 복원·변위 매끄럽게는 그 결과를 새 100%로 삼는다. 결과 src 마다 비율을 기억해 실행 취소로 돌아가도 슬라이더가 그 값을 보이고, 이력 메모리 한도는 여러 상태가 함께 쥔 기준 필드를 한 번만 센다. 슬라이더 칸(5%)·기억 개수는 여기서 정함. 끄는 동안의 실시간 미리보기(지금은 손을 뗄 때 한 번 굽는다)·손을 뗀 속도 반영·펜 비틀기는 아직 |
| 선택 범위 테두리 그리기(순위 28) | CSP 사용 설명서 [Other Layer Filters](https://help.clip-studio.com/en-us/manual_en/390_filters/Other_Layer_Filters.htm)(Outline selection: 선택 범위 둘레에 테두리를 그림, 바깥쪽·경계 위·안쪽, 선 폭, 캔버스 가장자리에도 그리기) | 선택 워크벤치 테두리 상자의 "현재 색으로 테두리 그리기"와 "캔버스 가장자리에도 그리기"([blue45f/toonstudio#3165](https://github.com/blue45f/toonstudio/pull/3165)). 테두리 선택과 같은 위치·두께로, 선택 마스크의 정확한 거리 변환에서 띠 끝을 1px 램프로 끊은 안티에일리어싱 덮임을 Worker 에서 계산해 현재 색으로 고른 그림 레이어에 한 번 덧그림(실행 취소 한 번, 선택은 그대로). 가장자리를 끄면 캔버스 둘레에 선 폭보다 넓은 여백을 두고 선택 도형을 이어 그려 캔버스에서 잘라 냄. 640² 를 넘는 이미지에서 테두리 선택이 색상 범위 Worker 픽셀 상한에 걸려 거절되던 것도 고침. 램프·여백 폭은 여기서 정함. 테두리 끝 모양 사각형(Expansion type › Rectangle)과 벡터 레이어 안티에일리어싱 단계는 아직 |
| 그라데이션 칠 범위·다섯 마디·물감처럼 섞기(순위 9 나머지) | ibisPaint [새 기능 안내](https://ibispaint.com/newFeature.jsp)(Gradation Pen: Add Mode 는 기존 그림 위에 더하고 Overwrite Mode 는 레이어의 기존 그림을 지우고 그라데이션만 남김), CSP 사용 설명서 [Gradient tool](https://help.clip-studio.com/en-us/manual_en/420_fill/Gradient_Tool.htm)(색 막대 마디마다 색·불투명도) | 필터 갤러리 `render.gradient` 칠 범위(그림 있는 곳만·투명한 곳까지·그라데이션만 남기기), 따로 켜는 중간 마디 셋(다섯 마디까지), 마디 사이를 자체 7밴드 Kubelka–Munk 램프로 섞는 "물감처럼 섞기", 갤러리 매개변수 조건부 표시(`visibleWhen`)([blue45f/toonstudio#3485](https://github.com/blue45f/toonstudio/pull/3485)·[blue45f/toonstudio#3746](https://github.com/blue45f/toonstudio/pull/3746)). 투명한 곳의 혼합 모드 처리와 범위 밖 처리는 여기서 정함. 캔버스에서 바로 끄는 그라데이션 도구(갤러리 밖)는 아직 |
| 문지르기 물감 혼색·가장자리 단단함(순위 7 일부) | CSP 사용 설명서 [Blending tools](https://help.clip-studio.com/en-us/manual_en/240_brushes/Blending_tools.htm)(Blend 도구는 물감을 더하지 않고 이미 있는 색을 끌거나 흐림). 물감 혼색은 소유자 목표와 공개된 Kubelka–Munk 이론(앞 행의 자체 7밴드 코어) | 문지르기 패널 "색 섞기"(기본·물감)와 "가장자리 단단함" 0~100%([blue45f/toonstudio#3485](https://github.com/blue45f/toonstudio/pull/3485)·[blue45f/toonstudio#3746](https://github.com/blue45f/toonstudio/pull/3746)). 물감은 두 알파가 있고 색 차이가 8 을 넘는 픽셀만 KM7 로 섞고 알파는 기본과 같음. 소스 몫이 끝(0·1)에서 1/64 안쪽이면 기본 보간, 1/16 까지는 같은 몫의 보간과 부드럽게 섞어 반사율 바닥 탓에 검정이 들뜨거나 붓 가장자리에 계단이 생기지 않게 함. 설정은 버전 키로 기억하고 Worker 요청까지 전달하며, 물감 요청은 Worker 제한 시간을 120초로 둠. 문턱(8)·가장자리 몫(1/64·1/16)·원본 몫 식은 여기서 정함. 어떤 브러시 모양으로든 문지르기는 아직 |
| 혼색 브러시 섞는 방식·물감 질감 기억(순위 46 보완) | Procreate 핸드북 [Brush Studio Settings](https://help.procreate.com/procreate/handbook/brushes/brush-studio-settings)(Wet Mix 는 브러시 설정) | 혼색 브러시의 섞는 방식("분광 물감" 등)과 물감 질감을 버전 키 하나로 브라우저에 기억하고, 패널 문구를 번역 키로 옮김([blue45f/toonstudio#3485](https://github.com/blue45f/toonstudio/pull/3485)). 기본값(RGB 평균)은 그대로. 브러시마다 따로 저장하는 것은 아직 |
| 질감 섞는 방식·깊이 흔들림·최소 깊이·뒤집기(순위 34 일부) | CSP 사용 설명서 [Sub tool T](https://help.clip-studio.com/en-us/manual_en/810_subtools/T.htm)(Texture: Texture density, Invert texture, Texture mode), Procreate 핸드북 [Brush Studio Settings](https://help.procreate.com/procreate/handbook/brushes/brush-studio-settings)(Grain: Depth Jitter, Depth Minimum 은 Depth Jitter 가 켜졌을 때만, Blend Mode) | 브러시 설정 "종이 결 무늬"에 질감 섞는 방식 10종·깊이 흔들림·최소 깊이(깊이 흔들림이 0 이면 비활성)·질감 뒤집기([blue45f/toonstudio#3485](https://github.com/blue45f/toonstudio/pull/3485)·[blue45f/toonstudio#3746](https://github.com/blue45f/toonstudio/pull/3746)). 엔진에 있던 값을 노출하고, 부드러운 질감을 켠 뒤 질감 진하기가 그림에 반영되지 않던 결함을 고침. 평범한 곱하기로 돌아오면 예전 그레인 브러시와 같게 저장. 엔진이 깊이를 1/255 단위로 반올림해 높이·선형 높이가 그보다 얕으면 획이 통째로 비므로 진하기는 1% 에서 멈추고, 획마다 한 번 뽑는 깊이 흔들림이 부드럽지 않은 높이 계열 획을 비우지 않게 최소 깊이에 하한을 둠. 종이 질감 브러시는 질감 양이 0 이면 섹션 깊이와 상관없이 꺼짐으로 보이고 다른 편집으로 켜지지 않으며, 절차적 노이즈에서 곱하기와 같거나 질감이 안 보이는 방식은 안내함. 하한·안내 판정 식은 여기서 정함. 밝기·대비·질감 각도 조절과 도장마다 바뀌는 깊이 흔들림은 아직 |
| 선택 범위 안쪽 플래시(순위 27) | MediBang Paint 강좌 [Save Time with Filters ! PART 3 Urchin Flash](https://medibangpaint.com/en/use/2022/09/save-time-with-filters-3/)(선이 선택 범위에 맞춰 안쪽으로 자라고, 선이 길수록 안쪽 빈 곳이 줄어듦. 길이·길이 무작위·선 굵기·밀도·밀도 무작위·시작 위치 무작위·굵은 곳 위치) | 선택 워크벤치 테두리 상자 아래 "안쪽 플래시" 상자([blue45f/toonstudio#3761](https://github.com/blue45f/toonstudio/pull/3761)). 선택 마스크의 거리 변환(큰 그림은 블록 단위로 줄여서)으로 깊이를 재고, 경계 픽셀을 모양 번호로 섞어 간격 규칙대로 고른 뒤 둘레 6px 안 선택 픽셀의 무게중심 쪽으로 뻗어 가운데 능선에서 멈춘다. 선 길이는 그 선이 가운데까지 가는 깊이에 대한 비율이라 크기가 다른 말풍선에도 비례한 선이 나온다. Worker 에서 방추형 선을 래스터화해 겹친 곳은 큰 값을 남기고, 선택 마스크 알파를 곱해 현재 색으로 고른 그림 레이어에 한 번 덧그린다(실행 취소 한 번). "다른 모양"은 모양 번호를 하나 올린다. 선 20,000개·작업량 64,000,000 상한, 같은 입력은 같은 바이트. 단위는 원본 이미지 픽셀이고 범위·기본값·간격·굵기 규칙은 자체 값이며 공개 페이지의 표준 설정값은 쓰지 않는다. 캔버스 미리보기, 캔버스 가장자리 끄기, 설정 기억, 상한에 걸렸을 때 안내, 기능 찾기·메뉴 항목은 아직 |
| 거리 농도 곡선(순위 38 일부) | ibisPaint 강좌 [Details of Brush Parameters](https://ibispaint.com/lecture/index.jsp?no=118)(Blurring of Start·Middle·End 로 획 시작·중간·끝의 흐려짐 정도를 정하고, Jitter Blurring 은 흐려짐을 무작위로 바꾸되 그만큼 덜 흐려지게 함) | 브러시 편집기 도장 탭 "테이퍼 세부 조정"의 "거리 농도 곡선"([blue45f/toonstudio#3975](https://github.com/blue45f/toonstudio/pull/3975)). 시작·중간·끝 농도, 중간 지점, 끝 지점 거리(브러시 크기의 1~200배), 농도 무작위를 조절한다. 세 점은 단조 3차 보간(Fritsch–Carlson 1980)으로 꺾임 없이 잇고, 끝 지점 뒤로는 끝 농도를 유지한다. 농도는 도장 하나가 아니라 획이 보이는 진하기라, 도장이 겹치는 수를 팁 모양·끄는 방향·덧팁·흩뿌림·간격으로 어림해 도장 농도를 더 낮춘다. 곡선이 듣는 도장 브러시 248종을 굵기 12px 로 그려 재니 끝 농도 20% 요청이 가운데값 21%, 50% 요청이 51% 로 보였고, 10%p 넘게 빗나간 것은 각각 10종·27종이다. 오일 파스텔·목탄·연필류처럼 대부분 요청보다 진하고, 50% 에서 3종(뻣뻣한 아크릴 평붓·머리카락·털)만 옅다. 꺼져 있고 손대지 않은 브러시의 저장값과 그림은 그대로다. 거리 단위·범위·기본값·겹침 어림은 여기서 정함. 도장을 찍지 않는 매끈한 펜류와 도장 브러시 276종 가운데 28종(자체 도형·리본으로 그림)에는 적용되지 않는다(획 진행 감쇠와 같음). 흐려짐 모양 이미지(Blurring Shape), 협업 상대의 그리는 중 미리보기와 브러시·페이지 썸네일 반영은 아직 |
| 펜 떼기 꼬리(순위 36 일부) | CSP 사용 설명서 [Taper](https://help.clip-studio.com/en-us/manual_en/810_subtools/C.htm#1405297)(펜을 뗀 뒤에도 선이 펜을 따라가며 가늘어짐)·[Starting and ending by speed](https://help.clip-studio.com/en-us/manual_en/810_subtools/S.htm#1399939)(천천히 그으면 효과가 약함) | 브러시 편집기 도장 탭의 "펜 뗀 뒤 꼬리"(0~100%, [blue45f/toonstudio#3982](https://github.com/blue45f/toonstudio/pull/3982)). 떼기 직전 세 점 속도의 가운데값에 비례해 마지막 방향으로 이어지고, 0.2 px/ms 이하로 떼거나 72 ms 넘게 멈췄다 떼면 생기지 않는다. 길이는 화면 기준이라 확대해도 같아 보이고 세기 100% 의 최대가 240 px 다. 꼬리를 획의 점으로 저장해 그리는 중 화면·저장·되돌리기가 같은 모양이다. 펜 획에만 붙으며, 곧은 자·투시선에서는 그 선 위로 이어지고 휜 자와 곡선 투시에서는 붙이지 않는다. 내장 브러시 177종을 재니 선은 길어지지만 가늘어지는 정도는 필압을 쓰는 방식에 달렸다. 펜·G펜·붓펜·연필·수채·먹은 가늘게 빠지고 테크니컬 펜·마커·형광펜·스크린톤은 굵기를 지킨다. 길이·속도·멈춤 기준은 여기서 정함. 편집기 테스트 패드의 꼬리 미리보기, 휘는 꼬리, Tip Animation·Classic Taper 는 아직 |
| 어떤 브러시로든 지우기(순위 7 일부) | CSP 사용 설명서 [Drawing on the canvas](https://help.clip-studio.com/en-us/manual_en/060_pc/Drawing_on_the_canvas.htm)(브러시 색을 투명색으로 바꾸면 어떤 그리기 도구로든 지움)·MediBang 튜토리얼 [Using the Brush and Eraser Tools](https://medibangpaint.com/en/tutorial/pc/brush/)(칠하던 브러시의 질감을 지킨 채 지움)·Procreate 핸드북 [Paint, Smudge and Erase](https://help.procreate.com/procreate/handbook/brushes/paint-smudge-erase)(불투명도로 지우는 양을 줄임) | 그리기 화면의 "투명색으로 칠하기" 단추와 Shift+C([blue45f/toonstudio#3982](https://github.com/blue45f/toonstudio/pull/3982)). 켜져 있는 동안 펜 획이 지금 브러시의 모양·질감·필압 그대로 지운다. 지우개 획에 표시 하나를 더해 저장하므로 되돌리기·다시 열기·공동 문서에서 같은 모양이고, 표시를 모르는 옛 화면에서는 둥근 지우개로 보인다. 색을 고르거나 도구 단추를 누르면 꺼지고 브러시·크기·불투명도를 바꿔도 켜진 채로 남는다. 내장 브러시 172종과 브러시 팩 207종에서 지운 자국을 칠한 자국과 견주니, 2/255 를 넘게 다른 픽셀이 한 획에 많아야 12개였고 가장 큰 차이가 9/255 였다. SVG 는 같은 모양으로 지우고, PSD 는 레이어로 아래를 지울 수 없어 빈 레이어와 알림으로 남긴다. 브러시 혼합 모드·스마트 도형·3D 보정은 지우는 획에 쓰지 않는다. 긋는 동안 다른 참여자에게는 둥근 지우개로 보이고, 썸네일·PDF 는 전처럼 지운 자리를 담지 않는다. 키를 누르고 있는 동안만 지우기, 어떤 브러시로든 문지르기는 아직 |

2026-11-30 main 에는 다른 작업(커밋 `b82d0862a`, "기존 드로잉 엔진을 원고 편집과 브러시 설정에 연결")이 아래 4절의 1·4·5·6·10·12위에
해당하는 기능을 연결했다: 올가미 지우개(`fill/studio-lasso-eraser.ts`), 틈 메우기 펜과 작은 영역 선택(`selection/studio-gap-repair-pen.ts`·
`selection/studio-small-region-selection.ts`), 문서 보기 영역 가이드(`reader-preview/StudioDocumentViewAreaGuide.tsx`), 브러시 합성 방식
(`brush/studio-brush-composite-settings.ts`), 그라데이션 맵 사용자 라이브러리(`filter/studio-gradient-map-library.ts`), 원고 선화 추출
(`lt-convert/studio-manuscript-line-extract.ts`). 이 대조는 그 연결이 공개 문서의 세부(예: 올가미 지우개의 "모든 레이어")까지 맞는지
다시 확인하지 않았다.

같은 날 GPU 커널 세 개(잠재 안료, 셰이더 필압·이빨, 젖은 종이 흐름층)를 소프트웨어 WebGPU·WebGL2 에서 실제로 돌려 CPU 재현과
대조했다([`brush-filter-rea-internalization-2026-10-29.md`](brush-filter-rea-internalization-2026-10-29.md) 6절).

## 4. 남은 빈자리 상위(다음 차례)

노력은 추정치다(S 1~2일, M 며칠).

| 순위 | 빈자리 | 출처 | 노력 | 현재 |
| ---: | --- | --- | --- | --- |
| 1 | 올가미 지우개 + 모든 레이어 지우기 | CSP·ibisPaint·MediBang | S | 다른 작업이 올가미 지우개 연결(3절) |
| 3 | 더하기(발광)·반전 라이브 혼합 | CSP·ibisPaint | S | 더하기(발광) 레이어·브러시 라이브와 SVG·PSD 매핑(3절). 반전, 실시간 협업 미리보기·자동 작업의 합성 목록은 아직이고 선형 닷지는 병합 베이크 전용 |
| 4 | 덜 칠한 부분 칠하기 펜 + 먼지→선택 영역 | CSP | S | 다른 작업이 틈 메우기 펜·작은 영역 선택 연결(3절) |
| 5 | 캔버스 위 휴대폰 한 화면 가이드 | CSP | S | 다른 작업이 보기 영역 가이드 연결(3절) |
| 6 | 브러시별 혼합 모드(그리기 전에 선택) | CSP·Procreate·ibisPaint·Photopea | M | 다른 작업이 브러시 합성 방식 연결(3절) |
| 7 | 어떤 브러시로든 지우기·문지르기 | CSP·Procreate·MediBang | M | 지우기 채움: 투명색으로 칠하기(3절). 어떤 브러시로든 문지르기는 아직 |
| 8 | 손떨림 보정 확장(필압 평활·모션 필터링·빠른 획 강화) | CSP·Procreate·ibisPaint | M | 채움: 프리셋 8종(빠를 때만·고정 + 빠를 때 포함), 브러시별 필압 평활·모션 필터링(3절) |
| 9 | 래스터 그라데이션 도구 | ibisPaint | M | 도형·배경 전용 엔진, 필터 갤러리 그라데이션 칠하기(직선·원·타원, 다섯 마디까지, 칠 범위 셋, 물감처럼 섞기, 바깥 처리 넷, 미리보기 끌기, 3절)와 파형 그라데이션. 캔버스에서 바로 끄는 그라데이션 도구는 아직 |
| 10 | 그라데이션 맵 편집기·사용자 라이브러리 | Procreate·MediBang | M | 다른 작업이 사용자 라이브러리 연결(3절) |
| 11 | 팁·그레인 만들기 + 무이음 자동 반복 | 네 앱 | M | 등록기 엔진만 |
| 12 | 선화 추출 통합 대화상자 | CSP·MediBang | M | 다른 작업이 원고 선화 추출 대화상자 연결(3절). 필터 갤러리 선화 추출(레벨, 3점 레벨·종이 → 투명) |
| 13 | 망점(톤) 체계 확장 | 네 앱 | M | 필터 갤러리 망점 톤(선수·농도·각도·위치·9모양·풀컬러, 3절). 톤 레이어 대화상자·명도 구간 분리·망점 브러시는 아직 |
| 14 | 사진·3D → 웹툰 배경 변환(만화 선+톤 / 아티스틱 색면+선) | CSP·ibisPaint | M | 필터 갤러리 선화·톤 변환·색·선 아티스틱(3절). 3D 캡처 입력·선/톤 레이어 나누기·변환 프리셋은 아직 |
| 17 | 블러 중심·방향·거리 확장 | 네 앱 | M | 필터 갤러리 움직임·방사·회전 흐림(중심·방향·거리)과 블러 패널·스마트 필터·필터 팩의 회전·줌 중심점(3절). 갤러리 미리보기 위에서 누르거나 끌어 중심 옮기기(3절). 캔버스 위 중심 표식 끌기는 아직 |

## 5. 근거 경계와 확인할 것

- 기존 `apps/web/src/domains/creator/drawing/studio-procreate-*.ts` 다섯 파일(조정 엔진, Brush Studio, 브러시 프리셋, silica 코덱,
  기능 모음)의 머리말은 "REA 를 통해 역공학한 Procreate" 라고 적고 Procreate 웹 번들(`procreate-ipad-features.js`,
  `procreate-handbook-app.js`)의 REA 증거 id 를 근거로 든다. ADR-0026 18항(경쟁 제품의 프리셋 복제·리버스엔지니어링 금지)과의
  관계를 확인해야 한다. 이 대조와 위 구현은 그 파일을 가져다 쓰지 않았다.
  - 2026-11-30 확인한 참조처: 브러시 커스텀 실험실 패널(`brush/custom-tip-builder/StudioBrushCustomLabPanel.tsx`)이 브러시 감사 로더
    (`brush/catalog-uniqueness-audit/brush-catalog-unified-loader.ts`)를 거쳐 `studio-procreate-brush-presets.ts` 를 가져온다. 형식 변환 계획 표
    (`studio-format-convert-plan.ts`)가 `studio-procreate-superpowers.ts` 경로를 적고, 마운트되지 않은 쇼케이스가 Brush Studio 를 쓴다.
    조정 엔진은 시험만 가져온다.
- 2026-10-29 보고서의 Photopea 행은 REA 증거 id 를 함께 적었다. 이번 대조의 Photopea 항목은 공개 설명서만 근거로 삼았다.
- 브러시 설정의 CSP 고급 설정(들어가기/빼기·모서리 뾰족·체류 농도·괘선·패턴·보조색·획 색)은 2026-11-30 까지 브러시 동역학
  정규화(`normalizeStudioBrushDynamicsSettings`)가 버려 브러시 선택 스냅숏·정규 JSON(저장·협업)·커밋 재생·SVG 내보내기에서
  사라졌고, 보조색·획 색은 계획이 만든 `rgbTint`(전경색을 받지 못해 [24, 24, 24]·[220, 96, 64] 로 계산)를 어느 렌더도 읽지 않았다.
  빈자리 12차가 정규화 보존과 색 연결을 고쳤다. 기본 프리셋은 인과 적층 파이프라인(`causal-deposit-v4-taper-spacing`)으로
  dab 을 계획하는데, 빈자리 13차가 그 계획(`dabAt`)에도 보조색·획 색을 연결했다(dab 마다 자기 입력 표본과 획 시드로 정해 그리는
  중 앞부분이 바뀌지 않는다). 들어가기/빼기·모서리 뾰족·체류 농도·괘선·패턴은 인과 계획의 간격·접두 영수증과 얽혀 아직 그 핀이
  없는 일반 계획 경로(가져온 ABR·SUT 브러시 등)에서만 획에 나타난다. `brush/studio-brush-stroke-color-dynamics.ts` 머리말은 CSP
  정적 분석(REA) 근거를 적는다.
  이번 연결은 CSP 사용 설명서의 Color jitter 설명과 같은 동작만 이었다.
- 상표·이름: 타사 기능명(StreamLine 등)은 UI 문구로 쓰지 않는다. QR Code 는 DENSO WAVE 의 등록상표다.
- 자산: 브러시·그레인·톤·무늬 이미지와 프리셋 색 조합은 복제하지 않는다. 절차적으로 만들거나 CC0 출처를 쓴다.
- 대조 원자료(인벤토리 832개, 99개 순위표, 배정 검증 스크립트)는 작성 세션의 작업 공간에만 있었고 저장소에는 없다.

## 6. 대조 이후 편집기에 연결한 항목 (2026-11-30)

아래 번호는 4절의 원순위다. 2절의 수치는 대조 당시 집계다.

| 순위 | 편집기에서 사용할 수 있는 범위 |
| ---: | --- |
| 5 | 세로 원고 위에서 휴대폰 화면비를 고르고 실제 컷 경계와 스크롤 위치를 확인한다. 가이드는 편집 화면에만 표시된다. |
| 1 | 올가미 안쪽을 현재 래스터 레이어나 표시 중인 편집 가능 래스터 레이어들에서 지운다. 여러 레이어를 한 번에 되돌릴 수 있으며 잠금·참조 레이어를 보호한다. |
| 10 | 그라데이션 맵의 색상 지점을 추가·이동·삭제하고 이름을 붙여 다른 컷에서 다시 불러온다. 적용한 색상표는 원고에 저장된다. |
| 6·19 | 그리기 전에 브러시 혼합 모드를 선택한다. 스캐터 스탬프에서 한 번에 찍는 개수와 그 변동 폭을 설정한다. |
| 11 | 직접 그린 획이나 이미지 선택 영역으로 도장·리본 팁을 등록해 브러시 목록에서 다시 쓴다. 리본은 가로 이음새를 보정한다. 사방 무이음 그레인은 별도 항목이다. |
| 12 | 선택한 사진·3D 배경·3D 장면 캡처에 맞는 선화 설정이 열린다. 확인한 미리보기 결과를 적용하며 3D 원본은 보존한다. |
| 18 | 현재 편집 세션에서 마지막 리퀴파이 획을 그리기 전 상태로 복원하거나 그 획의 변위를 평활화한다. |
| 4 | 먼지 선택은 연결된 작은 영역을 실제 픽셀 선택으로 만든다. 보정 펜은 그은 자리에 닿는 작은 미채색 틈에 주변 색을 이어 칠한다. 두 경로의 영역 검출에는 공통 OpenCV 연결 성분 워커를 사용한다. |
