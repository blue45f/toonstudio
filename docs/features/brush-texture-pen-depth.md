# 펜 입력으로 바뀌는 질감 깊이

작성 기준일: 2026-12-22 · 대상: 브러시 편집기 펜촉 탭 "종이 결 무늬"의 "깊이를 바꾸는 입력", 도장을 찍어 그리는 브러시의 종이 질감

필압·기울기·속도 같은 펜 입력이 도장마다 종이 질감의 깊이를 바꾼다. 세게 누를수록 높이 방식에서는 종이의 빈 곳까지 색이 차고,
곱하기 방식에서는 질감이 또렷해진다. 전에는 이 계산이 엔진에만 있었다. 어떤 렌더러도 입력을 넘기지 않아 설정을 켜도 그림이 그대로였다.

## 1. 상태 요약

| 영역 | 상태 | 근거 |
| --- | --- | --- |
| 깊이 계산(세기·곡선·뒤집기·최소 깊이) | current | `brush/studio-brush-texture-combine.ts` |
| 도장마다 입력을 읽어 깊이 배율을 적기 | current | `brush/studio-brush-dab-input-fields.ts` |
| 화면과 PNG | current | `brush/studio-brush-texture-pen-depth.ts`, `studio-dynamic-brush-coverage-renderer.ts` |
| SVG 내보내기 | current | `export/studio-svg-export-freehand.ts`, `export/studio-svg-r8-streaming-export.ts` |
| 브러시 편집기의 조절과 시험 패드 | current. 기본값은 "사용 안 함" | `brush/StudioBrushGrainTextureSection.tsx`, `brush/StudioBrushLiveTestPad.tsx` |
| 가져온 Photoshop 브러시(ABR)의 깊이 컨트롤 | current. 팁마다 질감을 입히는 브러시만 | `studio-abr-import.ts` |
| GPU 드라이 미디어 계획 | 도장마다 깊이를 싣는다. 화면에 쓰일지는 기존 권한 규칙이 정한다 | `planning/canonical-vnext-dry-media-product-adapter.ts` |
| 셰이더 안에서 필압 표와 종이 이빨을 계산하는 단계 | 있으나 제품에서는 꺼짐 | [텍스처 브러시 셰이더](textured-brush-pressure-tooth-shader.md) 5절 |
| 드로잉 키트가 도장을 직접 만드는 `web-*` 브러시 | target(없음) | 6절 |

경로는 모두 `apps/web/src/domains/creator/` 아래다.

## 2. 계산

```text
응답      = 입력 ^ 곡선                    (뒤집으면 (1 − 입력) ^ 곡선)
배율      = 1 − 세기 × (1 − 응답)
도장 깊이 = 질감 진하기 × max(최소 깊이, 깊이 흔들림 × 배율)
```

입력은 0~1로 맞춘 값이다. 세기는 0~1, 곡선은 0.05~4다. 깊이 흔들림은 획마다 한 번 뽑은 값이고 끄면 1이다.

| 입력 | 0과 1의 뜻 | 그 입력이 없는 기기에서 |
| --- | --- | --- |
| 필압 | 누르지 않음 → 가장 세게 | 마우스는 화면이 속도로 만든 필압을 쓴다 |
| 배럴 압력 | 한쪽 끝 → 반대쪽 끝 | 0.5로 고정 |
| 속도 | 멈춤 → 브러시의 최고 속도 | 모든 기기에서 잰다 |
| 기울기 | 세움 → 눕힘 | 0(가장 얕음) |
| 기울기 방향, 획 방향 | 한 바퀴를 0~1로 나눔 | 배율 1(깊이 그대로) |
| 펜 회전 | 0° → 360° | 0(가장 얕음) |

깊이가 그림을 바꾸는 방향은 섞는 방식마다 다르다. 편집기 안내 문구도 방식에 맞춰 달라진다.

| 섞는 방식 | 깊이가 깊어지면 | 남는 색의 평균(깊이 0.02 / 0.1 / 0.3 / 1) |
| --- | --- | --- |
| 높이 | 색이 넓게 묻는다. 진하게 칠한 곳은 0.17부터 결이 모두 찬다 | 0.010 / 0.250 / 0.731 / 0.926 |
| 선형 높이 | 색이 넓게 묻는다. 얕을 때 높이보다 많이 묻는다 | 0.060 / 0.320 / 0.755 / 0.933 |
| 곱하기 | 질감이 또렷해지고 색은 옅어진다 | 0.495 / 0.475 / 0.424 / 0.245 |

평균은 칠한 진하기와 질감 값을 각각 0~1에서 고르게 넣어 계산한 것이다. 높이 방식은 얕은 쪽에서 크게 달라진다. 그래서 편집기는 "질감 진하기가 20% 안팎일 때 차이가 가장 잘 보여요"라고 안내한다.

## 3. 저장된 그림과의 관계

- 획은 원본 점과 필압, 정규화한 브러시 설정만 저장하고 도장은 그릴 때마다 다시 만든다. 깊이 배율은 도장에만 있고 저장하지 않는다.
- 질감 섹션의 깊이 컨트롤에 `perDab: true` 표시가 있을 때만 새 계산을 쓴다. 표시가 없는 저장본은 도장과 질감 설정에 새 값이 생기지
  않아 그림이 예전과 같다. 예전에 가져온 Photoshop 브러시에는 표시가 없고, 편집기는 그런 브러시를 "사용 안 함"으로 보여 준다.
- 표시를 남기는 곳은 두 군데다. 편집기에서 입력을 고를 때와, 팁마다 질감을 입히는(`textureEachTip`) Photoshop 브러시를 새로 가져올 때다.

## 4. 그리는 경로

도장을 만드는 곳은 인과 적층 계획(그리는 중과 확정)과 전체 획 계획 두 곳이고, 둘 다 `studioBrushDabInputFields` 하나로 배율을 적는다.
칠하는 쪽은 `createStudioBrushDabGrainResolver`로 도장에 맞는 질감을 고른다. 배율이 없는 도장에는 원래 질감 객체를 그대로 돌려주므로
설정을 켜지 않은 브러시는 할 일이 늘지 않는다.

| 경로 | 하는 일 |
| --- | --- |
| Canvas(화면, PNG, 큰 획 스트리밍) | 도장을 칠하기 직전에 질감을 고른다. 미리 만든 결 무늬는 깊이만 바꿔 다시 쓴다 |
| SVG(벡터, R8 종이 질감) | 도장마다 같은 함수로 질감을 고른다 |
| 편집기 시험 패드 | 같은 함수로 캔버스와 SVG 미리보기를 그린다 |
| GPU 드라이 미디어 계획 | 도장의 `grainDepth`에 그 도장의 깊이를 싣는다. 이 셰이더는 곱하기만 하므로 다른 섞는 방식, 밝기·대비 조절, 질감 뒤집기, 부드러운 질감, 깊이 흔들림이 있으면 Canvas로 그린다 |

## 5. 검증

2026-12-22에 소프트웨어 렌더링 Chromium(1440×900, 2배 해상도)에서 "초크"(굵기 16)로 필압을 0.06에서 1까지 고르게 올린 획을 그었다.
질감 섞는 방식은 높이, 질감 진하기는 20%다. 획을 여덟 토막으로 나눠 길이 1px 에 쌓인 잉크 양을 쟀다.

| 토막 가운데의 필압 | 0.12 | 0.24 | 0.35 | 0.47 | 0.59 | 0.71 | 0.82 | 0.94 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 사용 안 함 | 2.85 | 3.36 | 4.78 | 5.99 | 6.43 | 7.94 | 7.82 | 9.55 |
| 필압 | 1.35 | 2.07 | 3.39 | 3.44 | 6.31 | 7.19 | 8.73 | 8.14 |
| 필압, 뒤집기 | 3.41 | 2.62 | 4.96 | 4.26 | 3.31 | 3.21 | 2.45 | 2.72 |

이 브러시는 필압이 굵기와 농도도 바꾸므로 "사용 안 함"도 함께 올라간다. 획마다 난수가 달라 토막 값은 조금씩 흔들린다.

| 같은 획의 경로 비교 | 결과 |
| --- | --- |
| 그리는 중, 펜을 뗀 뒤, PNG | 일곱 토막이 0.5% 안에서 같다. 마지막 토막은 펜을 뗀 뒤 3% 옅다 |
| 외관 보존 SVG | 화면과 0.5% 안에서 같다 |
| 벡터 SVG | 화면보다 11~20% 진하다. 이 기능을 꺼도 11~14% 진하므로 전부터 있던 차이고, 옅은 쪽에서 조금 더 벌어진다 |

도장 1,200개짜리 획의 자국을 계산하는 시간도 쟀다(이 컨테이너, 일곱 번의 가운데값). 깊이가 도장마다 달라도 타원·표본 팁은 최대
2ms, 부드러운 팁과 팁 그림 한 장은 0.5ms 안에서 늘었다. 가장 무거운 R8 종이 질감은 208ms에서 223ms가 됐다.

375×812, 820×1180, 1440×900 화면에서 새 조절이 잘리거나 가로로 넘치지 않는다.

시험은 다음 파일에 있다. 공통 기준은 "배율이 s인 도장은 진하기를 s배로 고정한 브러시와 똑같이 칠해지고, 표시가 없는 옛 설정은 예전과
똑같이 칠해진다"다.

- `brush/studio-brush-texture-depth-control.test.ts`, `brush/studio-brush-texture-pen-depth.test.ts`, `brush/studio-brush-dab-input-fields.test.ts`
- `brush/studio-brush-texture-pen-depth-render.test.ts`, `export/studio-svg-export-texture-depth.test.ts`
- `brush/studio-brush-grain-texture-pen-depth-edit.test.ts`, `brush/StudioBrushGrainTextureSection.pen-depth.test.tsx`, `brush/StudioBrushLiveTestPad.texture-depth.test.tsx`
- `brush/studio-abr-import.test.ts`, `brush/studio-canonical-vnext-dry-media-product-adapter.test.ts`, `canvas/studio-canonical-dry-media-authority.test.ts`

## 6. 한계

- 드로잉 키트가 도장을 직접 만드는 `web-*` 브러시(`workspace/web-drawing-stroke-bridge.ts`)는 도장에 펜 입력을 적지 않는다. 질감 깊이뿐
  아니라 필압으로 바뀌는 색도 이 브러시에는 적용되지 않는다.
- 깊이 흔들림은 여전히 획마다 한 번 뽑는다. 도장마다 흔들리지 않는다.
- 필압 표와 종이 이빨을 셰이더 안에서 계산하는 단계는 제품에서 꺼져 있다. 이 기능의 계산은 CPU가 하고, GPU 계획에는 계산한 깊이만 싣는다.
- Photoshop의 "처음 방향"과 "처음 회전"은 전부터 이어지는 방향과 회전으로 가져온다. 획 처음 값으로 고정하지 않는다.
- 실제 펜 태블릿, 실제 휴대전화, 하드웨어 GPU에서는 확인하지 않았다. 화면 시험의 필압은 브라우저 입력을 흉내 낸 것이다.

## 7. 참고한 공개 문서

- Krita 설명서 [Texture](https://docs.krita.org/en/reference_manual/brushes/brush_settings/texture.html): 질감 세기를 펜 센서에 연결한다.
- Clip Studio Paint 설명서 [Sub tool T](https://help.clip-studio.com/en-us/manual_en/810_subtools/T.htm): 질감 농도를 필압과 속도에 연결하고, 도장마다 질감을 입히는 설정이 따로 있다.
- Procreate 핸드북 [Brush Studio Settings](https://help.procreate.com/procreate/handbook/brushes/brush-studio-settings): 그레인 깊이가 필압에 반응하고, 최소 깊이는 필압과 상관없이 지키는 하한이다.

세 문서 모두 세게 누를 때 질감이 늘어나는지 줄어드는지는 적지 않았다. 방향은 섞는 방식의 식에서 나온 결과이고, 뒤집기는 이 제품이
더한 조절이다. Photoshop 설명서는 열 수 없어 확인하지 못했다. `textureEachTip` 규칙은 파일 형식의 이름과 일반 지식에 기댄 해석이다.
