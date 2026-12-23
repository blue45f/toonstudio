# 타로 아트 27장 — 생성 provenance·권리 근거 기록

- 기록일: 2026-12-23. 기준: 이 커밋에 든 파일과 원본 시트의 실측(바이트·SHA-256·
  크기·임베드 메타데이터). 기계판독용 동일 기록은 옆의 `provenance.json`.
- 배경: 이전 덱(2026-10-06 사진풍 24장, 2026-12-16 뒷면)은 생성 도구·모델·
  프롬프트가 남아 있지 않아 라이선스 감사 REPORT 문제 10으로 지적됐다. 덱 전체를
  사이트의 원고 그림체로 다시 그리면서 생성 경로를 처음부터 기록한다.
- 법률 자문이 아닌 엔지니어링 기록이다. 확정할 수 없는 것은 확정으로 쓰지 않는다.

## 구성 (27장)

메이저 아르카나 22장(`major-00~21`) + 마이너 슈트 대표 4장
(`suit-wands·cups·swords·pentacles`) + 카드 뒷면 1장(`tarot-back.webp`).
앞면의 소비 경로는 `apps/web/src/domains/fortune/tarot-art.ts`의 `getTarotArtPath`이며,
`tarot-art.test.ts`가 메이저 22장과 슈트 4장이 모두 있는지 확인한다. 뒷면은
카드를 고르는 화면(`FortuneToolInputForms.tsx`)이 직접 참조한다.

## 생성 경로

- 도구: Google Gemini 웹 앱의 '이미지 생성하기'. 그리는 동안 앱이 표시한 모델은
  "Nano Banana 3"이다. 프로젝트 소유자의 Google AI Ultra 구독에 포함된 기능이며
  종량 API는 쓰지 않았다.
- 날짜: 2026-12-23.
- 입력: 글 프롬프트만 썼다. 참고 그림·스톡·상용 덱은 넣지 않았다. 프롬프트 전문은
  `provenance.json`의 `generation.deck.sheets[].prompt`에 있다.
- 후처리: 시트 한 장에 네 칸 → 흰 여백에서 잘라 2:3으로 맞추고 640×960 WebP(`cwebp -q 80`)로
  변환했다. 그림을 고치거나 덧그리지 않았다.
- 메타데이터: 원본 JPEG 시트에는 C2PA 매니페스트가 있었다(아래 표). 웹용 WebP로
  바꾸면서 메타데이터가 빠졌으므로 그 사실과 원본 해시를 여기에 남긴다.

| 시트 | 카드 | 원본 크기(px) | C2PA | 원본 SHA-256 (앞 16) |
|---|---|---|---|---|
| sheet-1 | major-00 · major-01 · major-02 · major-03 | 1664x2496 | 있음 | `758e4ae7e55d00e8…` |
| sheet-2 | major-04 · major-05 · major-06 · major-07 | 1664x2496 | 있음 | `9edb5a4d21a8fcaf…` |
| sheet-3 | major-08 · major-09 · major-10 · major-11 | 1664x2496 | 있음 | `38b6906ea69685eb…` |
| sheet-4 | major-12 · major-13 · major-14 · major-15 | 1664x2496 | 있음 | `66804a7248fb0d2e…` |
| sheet-5 | major-16 · major-17 · major-18 · major-19 | 1664x2496 | 있음 | `0ad4dddd366f96a6…` |
| sheet-6 | major-20 · unused · suit-wands · suit-cups | 1664x2496 | 있음 | `e87aa352cc6cb508…` |
| sheet-7 | suit-swords · suit-pentacles · tarot-back · major-21 | 1664x2496 | 있음 | `6b090a426ca78a67…` |

## 권리 근거

- 프로젝트 소유자가 자기 Google 계정에서 글 프롬프트로 생성한 1차 제작물이다.
- Google 서비스 약관(<https://policies.google.com/terms>, 2026-12-23 확인)은 원본 콘텐츠를
  만들어 주는 서비스에 대해 Google이 그 콘텐츠의 소유권을 주장하지 않는다고 적고 있다.
- 타로의 아르카나 주제·슈트 상징은 전통적(퍼블릭 도메인) 소재다. 특정 덱의 그림을 옮겨
  그리지 않았다.
- caveat: 순수 AI 생성물의 저작권 성립은 관할마다 다를 수 있고, 제공자가 타 사용자에게
  유사 출력을 낼 수 있다. 이 기록은 생성 경로와 약관 근거이지 저작권 등록 증명이 아니다.

## 파일별 실측표

전체 SHA-256은 `provenance.json`에 있다(여기는 앞 16자리).

| 파일 | 그룹 | 크기(px) | 바이트 | SHA-256 (앞 16) | provenance 상태 |
|---|---|---|---|---|---|
| `major-00.webp` | major-arcana | 640x960 | 90,708 | `044c24deffdf9388…` | first-party-generated-gemini-image-tool |
| `major-01.webp` | major-arcana | 640x960 | 78,252 | `e46ec8a52e11217f…` | first-party-generated-gemini-image-tool |
| `major-02.webp` | major-arcana | 640x960 | 135,544 | `646db34ced418be5…` | first-party-generated-gemini-image-tool |
| `major-03.webp` | major-arcana | 640x960 | 146,842 | `a3cd2f5a35711a86…` | first-party-generated-gemini-image-tool |
| `major-04.webp` | major-arcana | 640x960 | 113,222 | `126210f097691952…` | first-party-generated-gemini-image-tool |
| `major-05.webp` | major-arcana | 640x960 | 132,788 | `33fea0a36f4d266d…` | first-party-generated-gemini-image-tool |
| `major-06.webp` | major-arcana | 640x960 | 119,142 | `b93a1ad9c16c9116…` | first-party-generated-gemini-image-tool |
| `major-07.webp` | major-arcana | 640x960 | 130,414 | `cb3f9e968d730936…` | first-party-generated-gemini-image-tool |
| `major-08.webp` | major-arcana | 640x960 | 121,956 | `703b4f3468c0079e…` | first-party-generated-gemini-image-tool |
| `major-09.webp` | major-arcana | 640x960 | 86,418 | `94db678378ed0d76…` | first-party-generated-gemini-image-tool |
| `major-10.webp` | major-arcana | 640x960 | 123,418 | `8e21df1c6c99a5c3…` | first-party-generated-gemini-image-tool |
| `major-11.webp` | major-arcana | 640x960 | 114,092 | `cab2c6358e22ef6c…` | first-party-generated-gemini-image-tool |
| `major-12.webp` | major-arcana | 640x960 | 85,594 | `12be09b8a5671f6f…` | first-party-generated-gemini-image-tool |
| `major-13.webp` | major-arcana | 640x960 | 149,362 | `a0f80872bc1a7148…` | first-party-generated-gemini-image-tool |
| `major-14.webp` | major-arcana | 640x960 | 139,808 | `b157458f92f67f3d…` | first-party-generated-gemini-image-tool |
| `major-15.webp` | major-arcana | 640x960 | 54,100 | `7249d7f3a72f52c9…` | first-party-generated-gemini-image-tool |
| `major-16.webp` | major-arcana | 640x960 | 129,414 | `48e7c5e1131109fd…` | first-party-generated-gemini-image-tool |
| `major-17.webp` | major-arcana | 640x960 | 115,610 | `bd9c7d47f787308c…` | first-party-generated-gemini-image-tool |
| `major-18.webp` | major-arcana | 640x960 | 144,994 | `01bcbae3c1b27d1d…` | first-party-generated-gemini-image-tool |
| `major-19.webp` | major-arcana | 640x960 | 141,394 | `91886f27bc90a6cd…` | first-party-generated-gemini-image-tool |
| `major-20.webp` | major-arcana | 640x960 | 110,976 | `71ce62efcdf27323…` | first-party-generated-gemini-image-tool |
| `major-21.webp` | major-arcana | 640x960 | 135,522 | `bd93f05ec7da8658…` | first-party-generated-gemini-image-tool |
| `suit-wands.webp` | minor-suit-representative | 640x960 | 59,788 | `de5bae560debd67a…` | first-party-generated-gemini-image-tool |
| `suit-cups.webp` | minor-suit-representative | 640x960 | 87,300 | `1c59ab485dd553e3…` | first-party-generated-gemini-image-tool |
| `suit-swords.webp` | minor-suit-representative | 640x960 | 111,652 | `d68c1b29174fad56…` | first-party-generated-gemini-image-tool |
| `suit-pentacles.webp` | minor-suit-representative | 640x960 | 119,688 | `39f5dbbde4f84e20…` | first-party-generated-gemini-image-tool |
| `tarot-back.webp` | card-back | 640x960 | 117,230 | `53f4c0945ffc19c6…` | first-party-generated-gemini-image-tool |

이전 덱의 파일과 기록은 git 이력에 남아 있다.

## 유지 규칙

- 이 폴더에 아트를 추가·교체하면 같은 커밋에서 이 문서와 `provenance.json`에
  파일 행과 생성 경로(도구·모델·날짜·약관 근거)를 함께 남긴다. 메타데이터가
  있는 원본(C2PA 등)은 웹 변환으로 지우기 전에 그 사실을 먼저 기록한다.
- 파일을 교체하면 SHA-256이 달라지므로 표를 갱신한다 — 해시가 어긋나는
  파일은 이 기록의 근거를 승계하지 않는다.
- 그림 스물일곱 장은 한 벌이다. 한 장만 다른 그림체로 바꾸지 않는다.
