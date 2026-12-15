# 웹툰 장면 네 곳의 입체 배경과 인물 시야 검수

상태 `current` · 2026-12-15 · Studio의 장면 선택·가져오기용 자산

## 실제 컷에서 확인할 부분

[장면 선택 코드](../../apps/web/src/domains/creator/bg3d/studio-stage-webtoon-scenes.ts)의 인물 위치와 카메라를 썼다. 아래 이미지는 선택 창의 960×612 예시다. 편집기에서는 배경과 인물을 각자 이동하거나 카메라를 돌릴 수 있다.

| 첫차가 오기 전 | 다음 역에서 |
| --- | --- |
| ![새벽 작업실의 책상과 두 인물](../../apps/web/public/assets/3d/webtoon-scenes/previews/before-sunrise.webp) | ![전동차 안에서 이야기하는 두 인물](../../apps/web/public/assets/3d/webtoon-scenes/previews/train-door.webp) |
| 창문, 러그, 원고, 조명이 있는 작업실의 깊이를 늘렸다. | 출입문과 좌석, 기둥이 있는 객실을 연장했다. |
| **아침 창가에서** | **유리 온실의 비밀** |
| ![창가에 선 인물과 책이 놓인 콘솔](../../apps/web/public/assets/3d/webtoon-scenes/previews/window-call.webp) | ![장미 회랑 앞의 두 인물과 아치 너머의 정원](../../apps/web/public/assets/3d/webtoon-scenes/previews/rose-hall.webp) |
| 양쪽 벽을 늘리고 화초와 압화, 책을 배치했다. | 앞뒤 아치 사이에 통로를 내고 기둥과 지붕, 장미 덩굴을 입체로 배치했다. |

## 파일 검수

[배포 파일 목록](../../apps/web/public/assets/3d/webtoon-scenes/webtoon-scene-manifest.json)과 실제 GLB의 SHA-256 및 용량을 대조했다. glbforge의 `desktop-hero`와 `mobile-hero` 프로필 점수는 각각 100이다. 압축본·복원본의 glTF 검사에서 오류·경고가 없었다. 제품 가져오기와 Three.js r187의 Chromium WebGL 렌더를 확인했다. 아래 호출 수는 배경 모델 한 개의 기본 패스 기준이다.

| 파일 | 바이트 | 삼각형 | 호출 | 텍스처 긴 변(px) | SHA-256 |
| --- | ---: | ---: | ---: | ---: | --- |
| `comic-loft-desktop.glb` | 1671536 | 74206 | 2 | 1792 | `115b727b5203ef71b26cadf9737d4436085aa9edb824b3142c9aa91e579fee66` |
| `comic-loft-mobile.glb` | 996120 | 48176 | 2 | 1024 | `dcdf65ce47f397c0b5f02cbfa1d19b16b3eee2c56cf1303067b6399685ad4863` |
| `spring-metro-desktop.glb` | 671308 | 41664 | 1 | 2048 | `2c7290178e94afd7a797564a926b9f53c7cd738724eb9d8edcfc4c99b42e4135` |
| `spring-metro-mobile.glb` | 385632 | 26168 | 1 | 1280 | `f3e73622dbd3be3bf98f43d7eab79503f487d5ba1b7fa801b6d15faf42a5e97d` |
| `cloud-balcony-desktop.glb` | 1128456 | 76516 | 1 | 1792 | `147894b892d1220a2ac7a782a7a41c2ec73bf99b70ba43d2934927e49e0adf14` |
| `cloud-balcony-mobile.glb` | 682064 | 51116 | 1 | 1024 | `1e18fbbaf27c6d4e68f4736aebeab5feefda0f00a7936e26b285e6d3bdc6d0b8` |
| `orangerie-desktop.glb` | 2258300 | 62756 | 1 | 1920 | `c6ba204a6b172b9f09d2ecc8b11698ae58cdd6c73944615df37201329f5d5589` |
| `orangerie-mobile.glb` | 1213996 | 50854 | 1 | 1024 | `19dd91634a27b67ac93814147caf388f71e5d27ac7b68c31f8bb6c44ddfe74f9` |

## 카메라와 배치

- 22명 × 7자리 × 2개 프로필 × 7개 화면비로 2,156개의 배치를 검사했다. 좌석 수는 작업실·객실·온실이 각 두 자리, 창가가 한 자리다. 화면 크기는 504×896, 512×640, 600×600, 375×812, 948×720, 340×256, 960×612를 썼다.
- 기본 포즈의 관절 변환을 반영한 정점 13,522,852개를 투영했다. 화면 가장자리에 걸린 인물은 없었다. 960×612 창가의 도훈 모바일 모델이 하단 여백 4.337%로 가장 좁았다. 이 비율에서만 10건이 5% 미만이었다. 나머지 비율의 최소 여백은 5.50%였다.
- 높이 480px의 CPU 깊이 검사에서 인물에 해당하는 24,432,827픽셀을 비교했다. 배경이 8mm 넘게 앞선 픽셀은 0개였다. 작업실에서 바닥과 신발이 맞닿는 2픽셀의 깊이 차는 최대 0.225mm였다.
- 두 자리 장면은 같은 인물을 두 번 쓰지 않는 순서 있는 배역 조합 19,404건을 비교했다. 두 인물의 투영 영역 사이 최소 간격은 화면 너비의 6.712%였다. 작업실에서 다혜와 원재의 모바일 모델을 948×720으로 본 경우다.
- 온실의 앞뒤 시야는 Blender 4.3.2와 제품 Three.js에서 같은 위치 86,400개를 검사했다. 원본은 모두 막혔다. 새 파일은 중앙이 전부 열렸고 왼쪽과 오른쪽은 데스크톱 86.83%와 86.96%, 모바일 88.07%와 86.99%가 열렸다. 나머지는 격자와 장식이 차지한다. 통로에 굴절용 유리막은 없다. 기둥을 아주 가까이 보면 장미 텍스처의 해상도가 낮아지고 덩굴 일부가 석재에 가린다.

## 판정 범위와 재확인

기본 배역·카메라와 파일별 검수만 기록한다. 직접 변경한 포즈나 카메라, 편집 가능한 메시 위상, 실기기별 프레임 속도, 상업 이용 권리는 별도로 확인한다. 이전 온실 두 파일의 신규 선택 보류는 유지한다. 이미 저장한 파일 해시는 배경으로 인식하며 원고를 수정하지 않는다.

저장소 루트에서 의존성을 설치한 뒤 다음 명령으로 실제 파일, 보고서, 신규 선택 및 원고 복원 검사를 실행할 수 있다. 명령은 배포나 원고 쓰기를 하지 않는다. 모델의 SHA가 바뀌면 새 파일로 시야와 렌더를 다시 확인한다.

```sh
pnpm exec vitest run studio-stage-catalog-review.test.ts studio-stage-webtoon-scenes.test.ts StudioWebtoonStageLibrary.test.tsx
```
