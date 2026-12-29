# 메뉴와 도구 아이콘 원본 기록

2026-12-29부터 2026-12-30까지 툰스튜디오 웹 화면의 아이콘 128개를 제작했다. 용도별로 16개씩 묶었다. 각 파일은 384 × 384 픽셀 WebP이며 여덟 파일의 합은 528,820바이트다.

## 제작과 사용 범위

OpenAI ImageGen으로 투명한 바탕에 먹선, 주홍과 청록, 노란색을 쓴 그림을 제작했다. 직접 쓴 장면 설명과 먼저 만든 자체 아이콘을 참고 자료로 썼다. 사용자의 원고나 인물 사진, 다른 서비스의 아이콘을 제공하지 않았다. 배경이 불투명하게 나온 캐릭터 초안은 폐기하고 투명하게 다시 생성했다.

웹 메뉴와 조작부에서만 쓴다. 원고, 저장된 장면, 내보낸 파일, 소재 거래와 배포용 라이브러리에 넣지 않는다. 이미지 이름으로 기능을 설명하지 않고 해당 버튼의 이름을 화면 언어로 제공한다.

## 제작 규격

원본마다 4열 4행의 그림을 나누고 알파 채널로 경계를 확인했다. 각 그림의 비율을 유지한 채 가장 긴 변을 90픽셀로 맞춰 96픽셀 정사각형에 담았다. 이웃 그림이 보이지 않도록 네 면에 최소 3픽셀을 비웠다. WebP 품질은 92, 알파 품질은 100이다.

| 용도 | 파일 | 원본 크기(픽셀) | 배포 바이트 |
| --- | --- | ---: | ---: |
| 홈과 주요 메뉴 | [`navigation.webp`](../../apps/web/public/brand/ink-tide/icons/navigation.webp) | 1,254 × 1,254 | 63,496 |
| 제작 방식과 작업실 | [`creator.webp`](../../apps/web/public/brand/ink-tide/icons/creator.webp) | 1,254 × 1,254 | 68,000 |
| 탐색과 자료 | [`discovery.webp`](../../apps/web/public/brand/ink-tide/icons/discovery.webp) | 1,254 × 1,254 | 70,772 |
| 계정과 도움말 | [`utility.webp`](../../apps/web/public/brand/ink-tide/icons/utility.webp) | 1,254 × 1,254 | 63,970 |
| 그림과 원고 편집 | [`paint.webp`](../../apps/web/public/brand/ink-tide/icons/paint.webp) | 1,254 × 1,254 | 63,384 |
| 선택과 도형 | [`selection.webp`](../../apps/web/public/brand/ink-tide/icons/selection.webp) | 1,254 × 1,254 | 69,116 |
| 캐릭터와 카메라 | [`character.webp`](../../apps/web/public/brand/ink-tide/icons/character.webp) | 1,254 × 1,254 | 63,668 |
| 빠른 조작 | [`action.webp`](../../apps/web/public/brand/ink-tide/icons/action.webp) | 1,254 × 1,254 | 66,414 |

[아이콘 배치표](../../apps/web/src/shared/components/icons/IconArtwork.tsx)에서 한 줄에 한 묶음을 정의한다. 맨 위 왼쪽부터 오른쪽으로 읽고 다음 행으로 내려간다. 그림이 도착하기 전이나 읽지 못한 상태, 고대비·강제 색상 모드, 인쇄에서는 같은 위치에 SVG 선 그림을 표시한다. 이름만으로도 조작할 수 있게 버튼 이름과 선택 상태를 따로 유지한다.

## 파일 확인

| 묶음 | PNG 원본 SHA-256 | WebP SHA-256 |
| --- | --- | --- |
| 홈과 주요 메뉴 | `641873571ce3702885ee537f3d3df6ce9cea8330c56cae28fe13316eab5c6b07` | `724f917d955801e140c0cfcbace1fe726505f91a2151e644c354d3ff48b19173` |
| 제작 방식과 작업실 | `dabe1ad4426f064a4b680ed32eba3c9e6f1848195b08bf210b52500cce50f382` | `e1eb1f03540c1553f920b5b00a93ceb6e1465af001f3cbff672fe17e318b0d15` |
| 탐색과 자료 | `1d7f646100daa9560128c1034fb0ddad460f38e810fadbe44cf1a9d636b38344` | `ba9b2adca3f013910744a3f9fe7fded39a206ac9ee5abe94a8678be9bac3cea3` |
| 계정과 도움말 | `e66dfd885e69eb28c8351d755e4e38848cd683e4a973fa823392163dc6e86af0` | `1f9fc95e7eb13e73ac23e6139372849c13068a79a3612794501ab9b8c5179898` |
| 그림과 원고 편집 | `3f4f2fa7fc2c65ed12f158770e8619b4450e84217f70548ee730d074b33dc45d` | `613f2f501112df89a03b4b45d35d708984f4866da67f6396507c1528e0670826` |
| 선택과 도형 | `d930354b55b3cd3ea3e2ad7c1963cabfed9c62df36b3dd399eac73f6cee548a0` | `d92ea1f8a870a46cd0d393ecc5d91e53ac13c536a41021b62f516adc664a8b29` |
| 캐릭터와 카메라 | `fdad366a2911920a2216cdbaf7c8a7408ce50bbf29406b66428f78a5e6d098e5` | `980914f2941da1d852d0db5da28e63d58632203ee48d698aecd891bbe374d6e8` |
| 빠른 조작 | `43b291dfa021789ca891956900211b6ffb391d097d84719035f109b7dc5e7b28` | `4bfc4fa51e92933fe3bfeab67eed56ae0528b74a0b7dfbce53859920e336ce79` |
