# 시각 창작·대화·그룹 공유 통합

- 상태: migration
- 기준일: 2026-12-10
- 코드 대조 기준: `870b574896c296ad09012ff099d083c00e500c72`
- 구현 경로: 쉬운 웹툰 제작실, 캐릭터 대화, 내 소재, 회원 카페
- 이 문서는 구현·검증 범위를 구분하며 운영 배포 완료를 뜻하지 않는다.

## 확인 근거

공식 [2026 공모전](https://c-contest.tooning.io/)은 캐릭터 AI·매직·에디터·보드 네 도구와 결과물 전달 흐름을 설명한다.
공식 [캐릭터 AI 소개](https://toonsquare.imweb.me/158)는 다중 캐릭터 대화, 요약, 낭독, 사용자 캐릭터 설정, 학교용 모니터링을 안내한다.
공모전에 연결된 [기본 교안](https://docs.google.com/presentation/d/1CRubnIhdKGVrc-X-4UWLLm8hjKeJdrES4R5FZ2n6Iws/htmlpresent)을 기능 조사에 참고했다.

현재 세션에서 REA 전용 MCP는 노출되지 않아 공식 `rea-agents@7.0.0` CLI로 공개 JavaScript를 정적 분석했다. 비로그인 첫 HTML과 직접 연결된 같은 출처 JavaScript 세 개(합계 140,255바이트)를 정상 HTTP로 수집했다. 세 파일 전체 분석은 파일당 20초 제한에 걸려 `provider_timeout`, exit 1로 끝났고, `main.caa3edf3bf5b37ac.js` 한 파일을 선택한 두 번째 실행은 exit 0으로 완료됐다.

성공한 범위는 24,052바이트·AST 노드 5,317개·파싱 실패 0개이며, coverage는 `partial`이다. 이 제한된 결과에서 기능별 라우트나 제품 API 계약을 새로 검증하지 못했다. 원문 번들과 전체 분석 JSON은 저장소에 포함하지 않는다. 기능 대조는 공식 공개 문서와 ToonStudio의 실제 source/tests를 근거로 한다.

Mac 연결은 Desktop Commander 월간 한도로, 브라우저 확인은 renderer 오류 및 실행기 Chromium 본체 누락으로 막혔다. Playwright의 공식 다운로드도 HTTP 403으로 실패했다. 로그인 후 전 기능 실사용이나 공급자 내부 코드·모델을 분석한 것으로 기록하지 않는다.

REA 명령은 `rea-agents analyze-javascript-application <수집한 로컬 디렉터리> --artifact-format directory --source-path main.caa3edf3bf5b37ac.js --semantic-analysis structure-only --max-heap-mb 128 --analysis-timeout-ms 30000 --detail summary --no-retain --json`이다. 대상 코드는 실행하지 않았다.

| 수집한 공개 URL | 바이트 | SHA-256 |
| --- | ---: | --- |
| https://tooning.io/ | 119,488 | `32b6983b3ead1ee618826c50e5e56f43b49e65f8e0f88a062a250b324a2b47fe` |
| https://tooning.io/polyfills.0487bea582797fee.js | 78,475 | `24647dc8a4a8d71481b3e67fe2f8c334e89c8443e234e8d5de7eaf5b9492f7e8` |
| https://tooning.io/scripts.90536e9eea4ba13a.js | 37,728 | `945fc540f2d3624a2db5036466f99688e9b7698187b1000283b01b435d787d02` |
| https://tooning.io/main.caa3edf3bf5b37ac.js | 24,052 | `352746c251bd64849a60d517765a603f06709d8e15d7cbebb96124b79ea5e9aa` |

## 구현 범위

| 영역 | 기존 동작 | 이번 변경 |
| --- | --- | --- |
| 쉬운 만화 | 표정·포즈·캐릭터 외형·컷·배경·말풍선·효과·PNG/JSON | 계정별 작품 보관함, 자동저장·복원, 제목·폴더, 복제, 검증 JSON 가져오기, undo/redo, 컷별 PDF 출력 |
| 원고 보존 | 작은 포맷 전환 시 초과 컷 제거 가능 | 컷이 초과하면 전환 거절, 원문 보존, 저장 실패·SPA 이동 후 계정별 복구 초안 |
| 캐릭터 대화 | 단일 캐릭터, 기기 대화 저장, BYOK, 낭독 | 최대 네 명의 순차 응답, 화자·수신자 보존, 중단·부분 실패 재시도, 선택 요약·Markdown, 생성 중 장면 초안 대기 및 수락 후 소비 |
| AI 이미지 | 내 소재 생성·저장·캔버스 삽입 | 내 소재 카드에서 그룹 보드 초안 준비 |
| 그룹 공유 | 회원 카페의 실제 게시물·댓글·좋아요·권한·초대 API | 작품·선택 대화·이미지 → 공유 준비 → 그룹 선택 → 명시 가져오기 → 기존 게시 API |
| 계정 경계 | 네이티브 인증 세대 및 기존 저장 authority | 비동기 계정 변경·화면 이탈 fence, 공유 초안 계정 격리, 기존 보드 원고 덮어쓰기 차단 |

새 화면은 `/community/share`이며 기존 제작·대화·소재 카드 버튼에서 실제 연결한다.
공유 준비 단계는 로컬 초안만 만들며 다른 사용자에게 자동 게시하지 않는다.
작성 중인 글이나 복원 대기 원고가 있으면 창작 초안 가져오기를 막고 기존 원고를 남긴다. 공유 준비에서 고친 제목·본문·이미지 선택은 그룹을 바꿔도 유지한다. 실제로 가져온 공유 초안을 게시한 경우에만 해당 원본 초안을 정리한다. 제출 대기 중 새로 작성한 내용은 그대로 남긴다.

## 저장·공유 계약

- 쉬운 만화는 기존 Studio 로컬 데이터베이스 authority를 사용한다. 서버 다중 기기 동기화라고 표시하지 않는다.
- 편집 중 복구 초안은 계정별 sessionStorage에 검증 후 보존한다. SQLite 저장이 확인되면 해당 저장 세대의 초안만 정리한다. sessionStorage가 차단되면 같은 탭의 메모리와 페이지 종료 경고를 사용하며, 브라우저 강제 종료에도 내구 저장이 완료된 것으로 표시하지 않는다.
- PDF는 기존 라이터를 동적으로 불러 한 컷을 한 페이지로 출력한다. 계정 변경·화면 이탈·렌더 실패를 검사하며 일부 컷만 담은 결과를 성공 처리하지 않는다.
- 그룹 대화의 낭독은 메시지별 인물 음성 설정을 사용한다. 자동 낭독은 그룹의 마지막 응답에 적용하며 모든 인물의 연속 자동 낭독을 구현했다고 표시하지 않는다.
- 기존 `toonstudio.easy-comic` JSON을 검증해 새 작품 ID로 가져온다. 알 수 없는 필드·부적절한 참조·잘못된 enum은 거절한다.
- 공유 초안은 같은 탭의 sessionStorage에 계정별로 보관한다. URL에는 무작위 ID만 넣으며 본문·이미지는 넣지 않는다.
- 공유 초안 상한은 제목 100자·본문 10,000자다. 게시 API의 실제 한도는 제목 2–80자·본문 2–1,200자다.
- 초과 원문은 자동으로 자르지 않는다. 공유 준비에서 사용자가 게시 범위를 고른다.
- 이미지는 기존 계약을 재사용한다. 최대 세 장, 장당 2MiB, PNG/JPEG/WebP data URL만 게시한다.
- 이미지 카드와 만화 결과는 첨부용 축소본으로 공유하며 원본 자산을 수정하지 않는다.
- 일반 게시글의 공개 링크 정책과 비공개 그룹 권한은 기존 서버 정책을 유지한다.
- AI 요약은 사용자가 선택한 메시지와 구성한 AI 연결을 사용한다. 학생의 비공개 대화를 교사에게 자동 전송하는 경로는 추가하지 않는다.

## 남아 있는 범위

아래 항목은 이번 변경으로 완료했다고 볼 수 없다.

- 원격 그룹의 동영상 파일 첨부와 장문 파일 첨부 계약
- 학생 계정 일괄 발급·교사 승인·학생 대화 모니터링의 별도 권한과 동의 모델
- 공개 문서만으로 확인되지 않은 최신 베타 글쓰기·타자·리딩·퀴즈의 실제 기능
- 기존 일반 Studio 이미지 퀵바에서 메타데이터 변경만으로는 그림이 바뀌지 않는 표정·포즈·의상 경로
- 실제 공급자를 통한 이미지·대화 품질 및 제품 간 동일 결과 검증
- 최신 로그인 화면, 요금제별 제한, 모든 출력 형식의 실사용 확인

기존 쉬운 만화의 SVG 캐릭터 편집은 실제 렌더링을 바꾸지만 일반 이미지 퀵바와 동일한 구현이 아니다.

## 검증 및 인계

소스 저장과 Git blob readback은 실행했다. 구현 과정에서 작성한 Vitest는 통합 후 실행 결과를 확인해야 한다.
아래 범위를 우선 검증하며, 실행하지 않은 항목을 통과로 기록하지 않는다.

- `apps/web/src/domains/creator/easy-comic` 저장·controller·Page·director 회귀
- `apps/web/src/domains/character-chat` 기존 저장·소유자·프롬프트·사용량 및 새 다중 대화 회귀
- `apps/web/src/domains/creator/AssetBoardShareButton.test.tsx`
- `apps/web/src/domains/community/creation-share-draft.test.ts`
- `apps/web/src/domains/community/components/fan-cafe-incoming-draft.test.tsx`
- 기존 보드 제출·인증 경합 회귀, 변경 범위 타입·lint, 하네스와 번들 경계
- 데스크톱 1440×900 및 모바일 375×812의 실제 연결·저장·복원·공유 준비 화면

기준 정책의 core·verify CI와 실제 화면 검증 전에는 main 병합·운영 배포 완료로 보고하지 않는다.
