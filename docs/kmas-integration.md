# KMAS 오픈 API 연동 운영 설계

> 목적: 크롤 의존을 **공식 공공데이터**로 대체/보강하기 위한 KMAS(한국만화영상진흥원 만화규장각)
> 오픈 API 운영 설계. 2026-09-16 로그인된 승인 계정에서 관리자 승인 상태와 인증 만료일 `2027-07-06`을 확인했다.
> 승인키로 `bookAndWebtoonList`를 실호출해 HTTP 200, `resultState=success`, ISBN·줄거리 필드를 검증했으며 키 값은 서버 비밀 저장소에만 둔다.

## 1. KMAS API 스펙 (확인됨)

- **엔드포인트**(REST, JSON):
  - `https://www.kmas.or.kr/openapi/search/dcmtDtaList` — 소장 도서·웹툰·잡지·영상 등 통합 조회
  - `https://www.kmas.or.kr/openapi/search/bookAndWebtoonList` — 도서·웹툰 조회(제목/ISBN 검색)
- **인증**: `prvKey`(발급 인증키) 쿼리 파라미터 필수.
- **승인 상태**: 관리자 승인 완료. 현재 인증 만료일은 `2027-07-06`; 만료 전 갱신 상태를 운영 점검한다.
- **요청 파라미터**: `pageNo`, `viewItemCnt`(최대 100), `startDate`/`endDate`, `title`, `isbn`, 작가명, 출판사명.
- **제공 데이터**: 작품명·작가(글/그림)·출판사·ISBN·장르·줄거리·`imageDownloadUrl`·가격·페이지수 등.
- **한도**: 일 1,000회 · 활용기간 승인일로부터 12개월.
- **성격**: 공공데이터(공신력). 신청 시 활용목적/활용내용 심의 후 승인.
- **전체 목록 호출 제약**: 2026-07 실응답 기준 `bookAndWebtoonList?prvKey=...`와
  `dcmtDtaList?prvKey=...`처럼 인증키만 붙인 무조건 목록 호출은 `resultState=error`,
  `resultMessage=데이터가 없습니다.`를 반환한다. `KMAS_UPDATE_MODE=full-list` 검증 경로는 유지하되,
  운영 병합은 기존 카탈로그 제목/ISBN을 검색 조건으로 사용한다.

## 2. 아키텍처 — KMAS는 "읽는 플랫폼"이 아니라 "메타데이터 보강 공식 소스"

기존 카탈로그는 크롤러(`scripts/crawlers/*`) → `Title[]` → `merge-catalog.mjs`(mergeTitle/
mergeAvailability) → `data/catalog/catalog.json.gz` → `catalog:gen` → 정적 서빙 파이프라인이다.
KMAS는 사용자가 회차를 읽는 유통 플랫폼이 아니라 **메타데이터·시놉시스·썸네일 URL 보강 소스**이므로,
availability(보러가기) 플랫폼이 아니라 **enrichment(보강) 소스**로 붙인다.

```
scripts/kmas-fetch.mjs / scripts/kmas-update-catalog.mjs
  → KMAS API 응답 조회(prvKey, 기본은 기존 카탈로그 제목 기반 검색; full-list 검증 모드 제공)
  → 응답 itemList → Title 호환 객체 매핑(§3, imageDownloadUrl은 URL 문자열로만 저장)
  → data/kmas-catalog.json (or stdout)
  → merge-catalog.mjs 로 base 카탈로그에 병합
     · 매칭: ISBN 우선, 없으면 정규화 제목(norm)
     · 보강: 썸네일 URL·시놉시스·작가·출판사·장르를 KMAS 값으로 우선(공식)
     · 신규: 크롤에 없던 KMAS 작품 추가
  → catalog:gen → 정적 서빙
```

## 3. 필드 매핑 (승인 계정 실응답 확인)

KMAS 승인 계정의 실응답 item → `Title`(packages/core/src/types.ts):

| Title 필드 | KMAS 소스 | 비고 |
|---|---|---|
| `id` | `mastrId` 또는 `isbn` 기반 식별자 | 안정적 고유키 |
| `title` | `prdctNm`, 폴백 `title` | |
| `author` / `artist` | `sntncWritrNm`·`writrNm`·`storyWritrNm` / `pictrWritrNm` | |
| `synopsis` | `outline` | **공식 시놉시스 → 크롤 원문 대체**(COMPLIANCE §2 갭 해소) |
| `coverImage` | `imageDownloadUrl` | 기존 크롤 썸네일 URL과 같은 메타데이터로 저장. 이미지 바이너리 저장 금지. 표시할 때는 표지 프록시(`/api/cover`)가 중계한다(§6 ⚠️) |
| `genres` | `mainGenreCdNm` | 기존 taxonomy로 매핑 |
| `type` | `listSeCd`·`listSeCdNm` | webtoon/webnovel |
| `availability` | (KMAS는 유통 아님) | 기존 크롤 availability 유지, KMAS는 미설정 |

`stats`(조회수·평점 등)는 KMAS 미제공 → 기존 크롤/추정값 유지, `statsEstimated` 규약 준수.

## 4. 수동 보강 경계

KMAS는 작품의 유통 플랫폼(`availability`)이 아니라 공식 메타데이터 보강 소스입니다. 별도 런타임
소스 레지스트리나 스케줄러에 등록하지 않고, 운영자가 필요할 때 로컬 명령으로만 실행합니다.
`scripts/kmas-update-catalog.mjs`가 기존 작품 제목을 공식 API로 조회해 시놉시스·연령등급·썸네일 URL을
병합하며, 이미지 바이너리는 저장하지 않습니다.

## 5. 활성화

```bash
# 공식 응답을 별도 JSON으로 확인
KMAS_PRV_KEY=<서버 비밀> pnpm kmas:fetch

# 기존 catalog.json.gz에 선택적으로 병합하고 정적 파일 재생성
KMAS_PRV_KEY=<서버 비밀> pnpm kmas:update-catalog

# 사용자 요청 기반 런타임 레퍼런스 검색
KMAS_PRV_KEY=<서버 비밀>
KMAS_LIVE_SEARCH=1
KMAS_MERGE_ON_ACCESS=0
```

카탈로그 보강은 운영자가 결과를 검토한 뒤 수동으로 커밋·재배포하며, KMAS 갱신을 실행하는
GitHub Actions나 주기 작업은 두지 않는다. `/api/kmas/references` 런타임 검색은 사용자 요청이
있을 때만 호출하고 30분 프로세스 캐시·동시 요청 제한을 적용한다. 일 1,000회 한도와
`2027-07-06` 만료일을 함께 점검하며, 키가 없으면 기존 카탈로그와 공개 기본 기능을 유지한다.

## 6. 컴플라이언스 효과

- KMAS 소스 작품은 **시놉시스가 공식 API 응답** → 크롤 시놉시스의 저작권 리스크 완화.
- `imageDownloadUrl`은 URL 문자열만 `coverImage` 메타데이터로 저장하고, 이미지 바이너리는 저장하지 않는다.
- **서버 프록시 중계 종료(2027-01-02 결정):** 표지 프록시 허용 목록에서 `www.kmas.or.kr`를 제외했다. 승인 범위가 확인되지 않은 제3자 이미지 중계와 엣지 캐시를 남기지 않기 위해서다. 웹 클라이언트는 KMAS 표지를 직접 연결하고 깨진 첨부 URL은 차단한다. 아래는 종료 전 기록이다. ⚠️ **서버 프록시 중계(2026-10-08 코드 확인):** 이 문서의 이전 판은 "서버 프록시로도 중계하지 않는다"고 적었으나, 2026-10-07 커밋
  (c4e69dd9·48dd2cf5)부터 표지 프록시 허용 목록(`apps/api/src/modules/catalog/catalog-url-policy.ts`의 `COVER_ORIGINS`)에
  `https://www.kmas.or.kr`가 있고 웹 클라이언트(`apps/web/src/shared/lib/cover-proxy.ts`)도 KMAS 표지를 `/api/cover?u=…`로 바꿔
  받는다. 이유는 코드 주석대로 방문자 브라우저가 KMAS를 직접 호출하면 IP·리퍼러가 노출되기 때문이다. 프록시는 Referer를 만들지 않고
  (핫링크 보호를 우회하지 않음) 응답을 10MiB까지만 중계하며 브라우저 1시간·엣지 1일 캐시를 허용한다. 이 중계가 KMAS 승인 범위와
  맞는지는 저장소로 확인할 수 없으므로 유지·제외는 운영자가 결정한다(COMPLIANCE §2). 이 문서는 정책 결정이 날 때까지 코드의 현재
  동작만 기록한다.
- 데이터 출처가 정당(공식 오픈API) → DB제작자권리·성과도용 리스크의 근본 완화(COMPLIANCE §2 ③).
- 커버리지: KMAS로 채운 작품은 공식, 미커버 작품은 기존 크롤(점진 대체). 출처 표기 유지.
