# ToonStudio 인프라 지도

- 문서 상태: **current** — 2026-10-23 컷오버를 마쳤다(Core API·DB가 onpod 서울에서 운영 트래픽을 받는다). 행마다 `current`(지금 동작·검증), `migration`(진행 중), `target`(승인 대기), `legacy exception`(퇴역 예정), `retired`(삭제됨)를 따로 적는다.
- 확인일을 공급자·검증 범위별로 구분한다. **API Standard 전환·초기 인증 확인: 2026-12-08 12:06 KST**. **API·DB·메모리·보관 Pro 읽기 전용 관측: 2026-12-08 17:00~17:01 KST**(4.2절). 과거 onpod API·DB 구성·준비성 직접 조회: **2026-12-04 11:04 KST**. 추가형 마이그레이션·API 환경 동기화·이미지 교체 기록: **2026-12-04 10:50 KST**. DB 원장 무결성·순서·잠금 감사: **2026-12-04 11:06:32 KST**(4.1절). Cloudflare CLI OAuth 조회 권한: **2026-12-04 11:04 KST**(Worker·R2 HTTP 200). Cloudflare 운영 버전·R2 객체 구성 상세값은 **2026-10-29 당시 기록**이다. 과거 앱 프로세스 메모리 단일 관측은 **2026-12-03 16:06 KST**, TLS 첨부 인증서의 오프라인 대조 기록은 2026-11-08이다.
- 공개 요금·운영 현황 갱신: **2026-12-08**. Standard 적용·초기 확인과 17:00~17:01 KST의 제한된 용량·복구 관측을 반영했다. [운영비·크레딧 관리 런북](infrastructure-cost-and-credit-management.md)의 300분·24시간·7일·복귀 실증·실제 비용 대사는 **미완료**다.
- 목적: 에이전트와 사람이 "무엇이 어디서 어떤 비용으로 도는지, 비밀값은 어디에 있는지, 어떻게 다시 만드는지"를 한 곳에서 본다. 이 문서는 정책을 바꾸지 않는다. 정책 정본은 루트 `AGENTS.md` 8·9절, 배포 절차는 `DEPLOY.md`다.
- 갱신 의무: 공급자·자원·도메인·비밀 저장 위치·연결 경로를 바꾸는 변경은 **같은 변경에서 이 문서를 고친다**. 날짜와 증거 표기를 함께 바꾼다.
- 증거 표기: **[직접]** 이 Mac에서 조회하거나 실행해 확인. 별도 날짜가 없는 기존 기록은 2026-10-22 기준이며, 이후 조회는 항목에 날짜를 적는다 · **[실행 기록]** 링크한 GitHub Actions의 로그·결과 · **[벤더]** 벤더 매뉴얼의 서술(저장소가 검증하지 않음) · **[저장소]** 저장소 파일 · **미확인**.
- 비밀값은 이 문서에 쓰지 않는다. 키 **이름**과 저장 위치만 적는다(`AGENTS.md` 9절).

## 0. 에이전트 시작 체크리스트

1. 인프라·배포·DB·도메인·비밀값을 건드리는 작업이면 이 문서를 먼저 읽고, 건드린 만큼 이 문서를 고친다.
2. 실제 비밀값은 `.env.infrastructure.local`(주 작업트리 루트, Git 무시, 권한 600)에만 둔다. 출력·로그·채팅에 값을 쓰지 않는다. 새로 발급·생성한 값은 **만든 즉시** 같은 파일에 저장한다.
3. onpod는 주입한 환경변수와 DB 비밀번호를 읽을 때 가려서 보여 준다. 로컬 파일이 **유일한 사본**이므로 삭제·재생성하지 않는다(5절).
4. `onpod app deploy --attach-db`와 `onpod db rotate-password`는 DB 비밀번호를 새로 발급해 기존 값을 무효로 만든다. 평상시 배포·점검·복구에 사용하지 않는다. 별도 승인된 회전 또는 사고 복구 후 접속 문자열 동기화가 필요한 경우에만 6.4절을 따른다.
5. 컷오버는 2026-10-23에 끝났다. 2026-12-02 저장소 소유자 결정으로 onpod `toonstudio-api` 비파괴 이미지 교체·안전 플랜 최적화·비파괴 환경변수 동기화(`DATABASE_URL` 보존)는 상시 승인 범위(`deploy/STANDING_APPROVAL.json`)에 포함됐다(3·8절). 치명적 파괴 작업(`--attach-db`·`onpod app rollback`·`onpod app rm`·`onpod db rm`·`--replace-env`·파괴적 DB 마이그레이션·DNS/도메인 삭제·데이터 삭제)은 여전히 절대 금지·별도 승인 대상이다.

## 1. 구성요소 지도

| 구성요소 | 위치 | 요금 | 상태 | 비고 |
| --- | --- | --- | --- | --- |
| 도메인 `toonstudio.cloud` | Cloudflare DNS(네임서버 `elsa`·`tom`) | 도메인 갱신비 | current | 소유자가 유지하기로 한 유일한 기존 자원(2026-10-22). `api.` 하위 레코드는 없다. 퇴역 Vercel을 가리키는 `origin.` CNAME과 Vercel 팀의 도메인 등록이 남아 있다(8절) [직접] |
| 웹 정적 + 엣지 게이트웨이 | Cloudflare Static Assets + Worker `toonspectrum-web`(`deploy/cloudflare-static`) | 무료 | current | 2026-10-29 조회: 활성 버전 `4670c23c-f464-45d9-b34d-c747612d5790`, 트래픽 100%, Workers Free. 원격 버전의 Git SHA는 annotation에 없어 미확인이다. `CORE_API_ORIGIN`은 `https://toonstudio-api.onpod.ai`다. onpod 정적으로 옮길 수 없다(7.1절) [직접] |
| 대형 에셋·미디어 | Cloudflare R2 `toonspectrum-public-assets` | 무료 한도 | current | 2026-10-29 REST 목록 조회: 7,258개·3,556,610,099 B. 현재 청구 기간 대시보드는 $0.00이다. 25 MiB 초과 파일과 PR #2431부터 이관한 3D·캐릭터·텍스처를 보관한다. Static Assets 파일 수 한도(배포당 20,000개) 때문에 옮겼다. 경로는 그대로이고 Worker가 R2에서 내준다(`deploy/cloudflare-static/README.md`). onpod 버킷은 GB당 과금이라 쓰지 않는다 [직접] |
| 실시간 조정 | Cloudflare Worker + Durable Objects, `realtime.toonstudio.cloud`(`deploy/cloudflare-realtime`) | 무료 | current | 방 단위 단일 기록자 의미를 onpod 무료 앱이 대신하지 못한다 |
| 트래픽 분석 | Cloudflare Worker `toonspectrum-analytics` + D1(`TRAFFIC_ANALYTICS_STORE=d1`) | 무료 | current | Core API가 RPC로 기록한다. onpod DB에는 분석 표가 없다(7.2절) |
| apex 리다이렉트 | Cloudflare Worker(`deploy/cloudflare-apex-redirect`) | 무료 | current | |
| **Core API** | onpod 앱 `toonstudio-api`, 서울, **Standard 실제 1 vCPU·2 GiB** | 공개 플랜 월 730시간 환산 **42,525원**(실제 청구액 아님) | **current** — 2026-12-08 12:06 KST: running·single·always-on, 초기 확인 완료 | 기존 이미지 `946caebc817e3fb91917531e36f34b15f87cf52b` 유지. name·slug 인계 방식이며 장시간 성능은 미완료(4.1절) |
| **복귀용 Pro** | `toonstudio-api-pro-rollback`, 기존 앱 pause·별도 데이터 디스크 없음 | Pro 플랜 디스크 10 GB 가정의 공개 보관료 예시 약 2,000원/월. 실제 적용 용량·청구 미확인 | **current** — 2026-12-08 17:00 KST: paused, `persistent=false`·`volume_gb=0` | 현재 Standard의 Pro 상향이 우선 복귀 경로. 보관 Pro는 자동 삭제 정책 적용 여부·보존 기한을 먼저 확인한다(4.2절). 역인계·복구 시간은 미검증 |
| **PostgreSQL 원장** | onpod DB `toonstudio-db`, 서울, Dev 플랜, PG 17 | Dev 공개 기본료 0원(전체 계정 비용 아님) | **current** — 2026-12-04 구성 조회: 공급자 용량 표시 97 GB·연결 한도 30개·백업 켜짐 | 11:06 KST 읽기 전용 감사: 154개 마이그레이션 + 채택 마커 1개, 미적용·드리프트·잠금 0. TLS 서버 인증·호스트명 검증과 실제 복원은 미검증(4.1절) [직접·실행 기록: 2026-12-04] |
| Core API (구) | Render 무료 `toonspectrum-core-api`(싱가포르) | — | **retired** — 2026-10-23 05:22 KST 삭제 | 2026-10-22 19:21 KST부터 DB 인증 실패(28P01)로 재시작을 반복했다. 삭제 전 환경변수 106개를 로컬에 백업했다(5절) [직접] |
| Render 검증용 정적 사이트 19개 | `toonstudio-*-20260909` | — | **retired** — 2026-10-23 04:09 KST 삭제 | 2026-09-09 CI·레이어 검증 산출물. 저장소 참조 없음 [직접] |
| studio-live | Render `toonspectrum-studio-live` | — | 없음 | `render.yaml`에 선언만 있고 Render에 만든 적이 없다 [직접] |
| DB (구) Supabase | 프로젝트 `toonspectrum-collaboration`(`ybsgfhofuvkhywbpytnl`, ap-northeast-2) | 무료 | legacy exception — 미사용 | 2026-10-23 03:51 KST에 `ACTIVE_HEALTHY`였다(2026-10-22에는 `INACTIVE`, 재개 주체 미확인). Core API는 더 이상 이 DB·저장소를 쓰지 않는다(`SUPABASE_OBJECT_STORAGE_ENABLED=false`). 삭제는 데이터 삭제라 소유자가 직접 한다(8절) |
| DB (구) Neon | 프로젝트 `toonspectrum-production`(`tiny-boat-52396217`) | — | **retired** — 2026-10-22 15:15 KST 소유자가 삭제(Neon 사용 중단 결정, 2026-10-23 대화로 확인) | 복구하지 않는다. 유예 기간(2026-10-29 15:15 KST)이 지나면 영구 삭제된다. 같은 결정으로 다른 제품의 Neon 프로젝트 4개도 삭제했다 |
| 웹 프로토타입 | onpod 정적 사이트 `ts-web-proto` | — | **retired** — 2026-10-23 04:09 KST 삭제 | 7.1절 측정용. 헤더 에코·탐침 팟(`ts-hdr-echo`, `tsprobe-app`) 레코드도 같은 시각 정리했다 |

소유자 결정(2026-10-22, 대화): 도메인만 유지하고 나머지를 새로 만든다. 공식 운영 전이라 이전할 의미 있는 데이터가 없다. onpod를 메인으로 쓰되 무료 한도 안에서 최적의 구성을 택한다. onpod에서 무료로 가능한 것은 onpod로 둔다.

2026-10-23 재검토(소유자 요청 "무료로 유지할 수 있는 자원은 onpod로"): onpod로 옮긴 것은 Core API와 DB 둘이다. 나머지는 옮기지 않는다. 웹 정적·엣지는 7.1절 측정으로 불가, 실시간 Durable Objects는 대체 수단이 없고, R2·버킷은 onpod가 GB당 과금이며, 트래픽 분석 D1과 apex 리다이렉트는 Cloudflare 무료에서 이미 0원으로 돈다.

## 2. 요청 경로

```text
브라우저 ─▶ Cloudflare(toonstudio.cloud) ─▶ Worker toonspectrum-web
              ├─ 정적·HTML·에셋 ─▶ Static Assets (+ R2)
              ├─ /api/health, /api/health/live ─▶ Worker가 직접 응답(edge liveness, Core API를 깨우지 않음)
              ├─ 그 밖의 /api/*, /socket.io ─▶ CORE_API_ORIGIN
              │      current(2026-10-23~): onpod  toonstudio-api.onpod.ai ─▶ toonstudio-db (내부 호스트)
              │      retired: Render toonspectrum-core-api.onrender.com (삭제됨)
              └─ realtime.toonstudio.cloud ─▶ 실시간 Worker(Durable Objects)
```

- Worker는 `x-toonstudio-origin-secret` 헤더로 Core API에 출처를 증명한다. Core API는 이 헤더가 없으면 `/api/health/live`·`/api/health/ready`를 뺀 모든 경로(측정: `/`, `/api/auth/session`, `/api/health/capabilities`)에 403 `Trusted edge origin is required`를 돌려준다 [직접: `toonstudio-api`].
- `www`의 `/api/health/live`가 200이어도 Core API가 살아 있다는 뜻이 아니다. 그 경로는 Worker가 직접 응답한다 [저장소: `deploy/cloudflare-static/README.md`].
- Worker는 클라이언트 IP를 `x-forwarded-for`와 전용 헤더 `x-toonstudio-client-ip`에 실어 보낸다(`deploy/cloudflare-static/src/index.ts`, 운영 반영은 2026-10-23 Worker 릴리스부터). onpod ingress는 표준 헤더를 덮어쓰고 전용 헤더만 보존한다. 근거는 7.3절에 있다.

## 3. 승인과 정책 위치

- 2026-10-22 소유자가 대화에서 D1 안(DB·Core API를 onpod 서울에, 웹 엣지는 Cloudflare 유지)을 승인했고, 이 문서와 `docs/adr/0030-seoul-origin-hybrid-infrastructure.md`가 그 근거다.
- 2026-10-22에 소유자가 승인한 변경: `tsprobe-app`·`tsprobe-app-db` 삭제, `toonstudio-db` 생성, 스키마 적용, `toonstudio-api` 신규 배포(병렬 스테이징), 프로토타입 정적 사이트 생성과 측정.
- 2026-10-23 03:55 KST에 소유자가 대화에서 남은 단계를 일괄 승인했다("다 승인할게"): API 이미지 릴리스, Worker 릴리스, `toonstudio-api` 환경변수 추가, 원격 전용 비밀값 확보(방식은 에이전트가 Render API로 정함), 컷오버, 기존 자원 정리.
- 2026-12-02 소유자가 불필요한 승인 제약 제거를 지시함에 따라 `deploy/STANDING_APPROVAL.json`과 `deploy/DEPLOY_MANIFEST.json`을 갱신했다: 퇴역한 `render-core-api-image-deploy`를 제거하고 `onpod-core-api-image-deploy`(불변 GHCR 이미지 지정 교체), `onpod-core-api-plan-optimization`(비파괴 리소스·플랜 최적화), `onpod-core-api-env-sync`(`DATABASE_URL` 보존 추가형 환경변수 동기화)를 상시 승인 범위에 편입했다.
- 여전히 금지·별도 승인이 필요한 변경(8절): 치명적 파괴 명령(`--attach-db`·`onpod app rollback`·`onpod app rm`·`onpod db rm`·`--replace-env`), 파괴적 DB 마이그레이션, DNS 레코드 삭제, 데이터가 있는 DB 프로젝트 삭제(Supabase), 비밀값 일괄 회전, 무제한 유료 플랜 전환.

## 4. onpod 자원 대장

API의 현재 구성은 **2026-12-08 12:06 KST** Standard 전환과 초기 확인을 따른다. **2026-12-08 17:00~17:01 KST**에 API·DB 설정과 컨테이너 자원을 읽기 전용으로 다시 조회했다(4.2절). DB 원장 감사와 과거 메모리 단일 관측은 각각의 확인일을 유지하며, 이번 구성 조회가 원장 재감사를 뜻하지 않는다. 계정 잔액·거래별 사용액·지원 안내 메일은 저장소에 기록하지 않는다. 플랜·가동 상태, 제품 준비성, DB 원장 무결성, 실제 복원 검증은 각각 확인한 범위로 기록한다.

| 자원 | 값 | 비고 |
| --- | --- | --- |
| 앱 `toonstudio-api` | Standard, 실제 1 vCPU·2 GiB, single·always-on, running | 2026-12-08 12:06 KST 확인. 기존 Pro의 직접 하향이 아니라 검증한 Standard 후보에 name·slug를 인계했다 |
| API 이미지 | SHA `946caebc817e3fb91917531e36f34b15f87cf52b` | 이번 전환에서 기존 실행 이미지를 유지했다. 환경변수 111개(DB 연결 포함)와 번들 데이터 3개의 해시 동일성을 확인했다. 새 코드 빌드·릴리스 검증 결과로 해석하지 않는다 |
| DB `toonstudio-db` | Dev 플랜, PG 17, 서울, 공급자 용량 표시 97 GB, 연결 한도 30개 | 2026-12-08 17:00 KST 구성 재조회. 97 GB는 해당 자원에 표시된 용량이며 일반 Dev 보장 용량이나 논리 DB 사용량이 아니다. 공급자 사용률을 곱해 실제 데이터 크기를 추정하지 않는다 |
| DB 백업 설정 | 켜짐, PITR 보존 7일·스냅숏 보존 30일 | 2026-12-08 17:00 KST 설정 재조회. 실제 복원·복구 시간·복구 시점은 미검증이다 |
| DB 자동 확장 설정 | `auto_compute_grow_enabled=false`, `max_compute_size=dev`; `auto_grow_enabled=true`, `max_storage_gb=97` | 2026-12-08 17:00 KST 재조회. 컴퓨트 자동 상향은 꺼져 있고 저장 공간 자동 확장에는 97 GB 상한이 있다. 2026-10-23의 39 GB는 과거 설정이다 |
| 정적 사이트·탐침 팟 정리 이력 | `ts-web-proto`·`ts-hdr-echo`·`tsprobe-app` 삭제 | 2026-10-23 04:09 KST의 정리 기록이며 2026-12-03 전체 자원 부재를 증명하지 않는다 |
| DB 확장 | `pg_trgm`, `pgcrypto`, `uuid-ossp`, `citext`, `vector`, `postgis` | 2026-10-22~2026-10-29의 적용 기록. 확장 추가가 필요하면 별도 승인된 DB 절차를 따른다 |
| DB 접속 허용 | 공개 5432는 작업 시에만 IP 허용, 앱은 내부 호스트 사용 | 기존 접속 정책(6.2절). 읽기 전용 구성 점검을 위해 비밀번호·허용목록을 바꾸지 않는다 |

이미지 교체는 6.3절을 따르며, 환경변수 동기화는 별도 `onpod-core-api-env-sync` 범위에서 처리한다. 초기 구축 예시는 현행 배포 절차로 교체했으며, 실제 환경변수 값은 5절의 승인된 저장소에만 둔다.

### 4.1 API 자원 배분과 지원 종료 후 비용 검토

**최신 초기 확인(2026-12-08 12:06 KST):** Standard에서 원점 live·ready HTTP 200, 기능 상태 11개 `available`, 원점 인증 적용, 기존 테스트 계정 로그인 HTTP 201·세션 조회 HTTP 200과 인증 상태를 확인했다. 실제 실행 이미지·DB 연결·환경은 보존했다. 인증 원고 저장·협업·발행 전체 동작, 300분 작화·24시간·7일 성능 검증은 **미완료**다. [실제 인계 기록과 증거 경계](infrastructure-cost-and-credit-management.md#521-2026-12-08-실제-적용-기록)를 따른다.

**복구 배포 기록(2026-12-04):** [정본 CI](https://github.com/blue45f/toonstudio/actions/runs/47234835119)는 10:29:21 KST에 `core`·`verify`를 포함한 13개 작업이 모두 성공했다. 같은 SHA의 [운영 배포](https://github.com/blue45f/toonstudio/actions/runs/47244062674)는 10:50:09 KST에 완료됐다. 이 문서 갱신을 위한 동기화 전에 이미 끝난 실행을 확인했으며, 동일 SHA를 다시 배포하지 않았다.

| 배포 기록 시각(KST) | 실제 수행 범위 | 근거 |
| --- | --- | --- |
| 10:45:47 | 추가형 마이그레이션 20건 적용, 누적 154건 | [onpod 배포 작업](https://github.com/blue45f/toonstudio/actions/runs/47244062674/job/144748456055) |
| 10:46:33 | `sync_api_env_onpod=true`로 런타임 환경변수 110개 반영. 로그에는 `DATABASE_URL`과 기존 시크릿 보존으로 기록 | 같은 배포 작업. 실제 값은 조회·기록하지 않음 |
| 10:47:38~10:47:43 | 기존 `0beb98744bcfd43a00f95c6cb36fde5260d94c3b`에서 `1aa32026d922bf7ead8914059254a2f430b278ae`로 이미지 교체 후 원점 ready 200 | 같은 배포 작업 |
| 10:50:04 | 공식 배포 후 스모크 6/6 통과 | [스모크 작업](https://github.com/blue45f/toonstudio/actions/runs/47244062674/job/144750999887) |

배포 모드는 `api-only`였고 Cloudflare 웹·apex 작업은 `skipped`였다. 이 성공을 최신 웹 산출물의 배포로 기록하지 않는다. 11:04 KST의 `deploy:doctor`는 로컬 OAuth로 Worker·R2 조회 HTTP 200을 확인했지만, GitHub `production-deploy`의 `CLOUDFLARE_API_TOKEN`은 없어 `cloudWebReady=false`였다. 기존 셸 토큰의 충돌도 남아 있으며 이 점검에서 토큰·환경을 변경하지 않았다.

**배포 후 원장 감사(2026-12-04 11:06:32 KST):** [읽기 전용 감사](https://github.com/blue45f/toonstudio/actions/runs/47248951197/job/144759380213)의 `releaseSha`·runtime·실행 이미지가 모두 `1aa32026d922bf7ead8914059254a2f430b278ae`와 일치했다. 매니페스트 154건(`0001`~`0154`)이 모두 `applied`, 채택 마커 `__managed_history_through_0019__` 1건을 포함한 원장은 155행이었다. 미적용·드리프트·알 수 없는 행·지속 잠금은 각각 0, `truncated=false`, `integrity=verified`, `orderValid=true`였다. `readOnly`·`rolledBack`·`connectionClosed`·`hostMatched`도 모두 `true`였다. 감사가 정한 admin 관계 19개는 모두 존재하고 필수 constraint·trigger 누락은 0이지만 전체 제품 관계를 전수 검사한 결과는 아니다 [실행 기록].

**TLS 검증 한계:** 같은 감사는 TLS 1.3 암호화와 함께 `authorized=false`, `hostnameMatches=false`, `no-verify`, `channelBindingEnforced=false`, `migrationTransportVerified=false`를 기록했다. 기존 런타임 연결 관찰은 서버 인증·호스트명 검증이나 마이그레이션 전송 보안을 입증하지 않는다. 원장 감사 성공을 TLS 검증 완료로 해석하지 않으며, 신뢰할 CA·호스트명·필수 채널 바인딩을 검증하는 후속 절차가 필요하다. 이 읽기 전용 감사는 TLS 설정을 바꾸지 않았다.

**과거 장애 기록(2026-12-03):** 16:20 KST에 원점·엣지 ready 503, 16:26 KST에 준비성 대상 관계 293개 중 34개 누락과 `0135`~`0153` 19개 미적용을 확인했다. 16:33:42 KST 감사의 원장 135행(134개 적용 + 채택 마커 1개), 무결성·순서 정상·잠금 0은 당시 결과다. 이후 추가된 `0154`를 포함한 실제 적용 20건과 현재 미적용 0건은 위 2026-12-04 배포·감사 결과를 따른다. 과거의 미적용 수나 readiness 503을 현재 상태로 사용하지 않는다.

**관측값과 과거 장애를 함께 판단한다.** 2026-12-02 10:05 KST에 OOM이 기록됐고 같은 날 10:20 KST에 `cpu_micro`에서 `cpu_medium`으로 상향됐다. 2026-12-03 16:06 KST의 API 프로세스는 RSS **403.04 MiB**, VmHWM **602.34 MiB**, 현재 cgroup의 OOM 카운터는 **0**이었다 [직접: 공급자 활동 기록·컨테이너 측정]. VmHWM은 그 프로세스의 최고치이며 24시간·7일 부하 피크를 대신하지 않는다. 현재 cgroup의 0은 과거 OOM이 없었다는 의미가 아니다. 512 MB 무료/Hobby로 바로 복귀할 근거로 쓰지 않는다.

| 구성 | CPU·RAM | 공개 월 표시액(730시간 환산) | 상태 |
| --- | --- | --- | --- |
| Pro API 1대 | 공개 사양 2 vCPU·4 GB | 103,950원 | 이전 운영 비교 기준 — 현재는 복귀용 보존·paused |
| Standard API 1대 | 실제 1 vCPU·2 GiB | 42,525원 | **current** — 2026-12-08 적용·초기 확인 완료, 장시간 검증 미완료 |

단가 근거는 2026-12-08 다시 확인한 [공급자 공개 플랜 JSON](https://api.onpod.ai/v1/plans)이다. 표시상 차액은 **월 61,425원·연 737,100원(월 표시액 × 12), 약 59.1%**이며 **달성한 절감액·실제 청구액이 아니다**. 비교는 같은 730시간 기준이며 31일인 12월 전체 사용액, 저장소·전송·추가 자원 비용을 포함하지 않는다. 공개 시간 단가로 8,760시간을 계산한 차액은 반올림 후 737,091원으로, 월 표시액의 근사로 약 9원 차이가 난다.

지원 종료·크레딧 만료·소진과 실제 현금 결제 시점을 구분하는 산식, 대표 부하, 300분 guest 작화와 인증 서버 저장 검증의 경계, 성능 합격선, 전환·복귀 절차와 최종 체크리스트는 [인프라 운영비·크레딧 관리와 API 플랜 전환](infrastructure-cost-and-credit-management.md)을 따른다. 보관 Pro의 플랜 디스크를 10 GB로 가정한 공개 보관료를 더하면 **44,525원/월**이라는 예시가 나온다. 실제 `disk_gb` 표시·별도 데이터 디스크·앱 quota의 의미는 4.2절처럼 구분하며, 이 합계를 실제 월 총비용으로 확정하지 않는다. 중복 가동·부대 비용·실제 청구 대사는 별도다. Standard 적용을 성능 합격이나 유지 확정으로 기록하지 않는다.

리소스 조정은 다음 조건이 충족된 경우에만 `onpod-core-api-plan-optimization` 범위에서 검토한다.

1. 정상 준비성이 회복된 뒤 대표 부하의 24시간·7일 CPU/메모리 이력, OOM·재시작, API 오류·응답 지연, 디스크 사용량을 확인한다. 복구 전 장애 구간과 새 이미지의 부하를 구분한다. 누락된 지표는 0으로 대체하지 않는다. 프로세스 RSS 한 번만으로 2 GB에서의 안정성을 확정하지 않는다.
2. 공급자가 지원하는 전환·복귀 경로를 확인한다. 단일 앱 직접 Pro→Standard 축소는 미확인이다. 이번에는 소유자의 사전 오픈 우선 전환 요청에 따라 Standard 후보 생성→name·slug 인계→기존 Pro pause를 수행했다. 현재 Standard의 Pro 상향 선택지는 확인했으나 실제 상향 복귀와 보관 Pro 역인계·복구 시간은 미검증이다. 그룹 `scale --plan`을 단일 앱에 적용하거나 삭제·DB 재부착으로 우회하지 않는다.
3. 변경 전후 앱 식별정보는 비공개로 기록하고 주소·이미지 SHA·환경변수·연결 DB·디스크 보존을 확인한다. name·slug 인계 시 실제 앱이 바뀌므로 앱 범위 배포 키도 새 대상에 맞춰 갱신한다. 비밀값은 출력하지 않는다. API 준비성·주요 경로와 메모리·오류를 확인하고 실패하면 사전에 확인한 복귀 절차를 사용한다. 이미지 복구는 플랜 복구를 보장하지 않는다.
4. DB는 기존 Dev 구성을 유지한다. 공급자 용량 표시와 별개인 논리 DB 크기, 최대 연결 사용량, 복원 검증 없이 DB 플랜을 바꾸거나 무료 10 GB 기준에 맞춘다고 축소하지 않는다. 저장·복원 정책을 검토할 때는 백업 설정과 복원 성공 증거를 따로 확인한다.
5. 비용 점검은 앱·DB·디스크·백업·전송을 포함한다. 현재 앱/계정 비용 상한은 조회 응답에 필드가 없어 **미확인**이다. 필드 부재를 기본값 적용·무제한·설정 완료로 해석하지 않는다. 공급자 상한은 자동 증설·머신 상향을 제한하며 이미 실행 중인 자원의 과금이나 자동충전을 대신 제어하지 않는다.

지원 종료 후에도 Cloudflare 정적 웹·R2·Durable Objects·D1과 onpod API·DB의 역할은 유지한다. 자원이 작아져도 데이터·권한·복구 경계를 보존해야 하며, 지원금 소진을 위해 GPU나 추가 운영 DB를 만드는 계획은 두지 않는다. 지원 크레딧의 만료·이월은 이번 인프라 관측으로 확인되지 않았으므로 잔액이나 지급액으로 운영 가능 기간을 확정하지 않는다.

공급자 동작 근거: [앱 플랜·절전·복구 안내](https://console.onpod.ai/docs/app), [요금·상한 안내](https://console.onpod.ai/docs/billing), [DB 안내](https://console.onpod.ai/docs/db). 공급자 일반 설명보다 이 저장소의 환경변수·DB 보존 정책과 금지 명령이 우선한다.

### 4.2 Standard 운영 용량·복구 관측

**관측 시각: 2026-12-08 17:00~17:01 KST, 읽기 전용.** 기존 이미지 `946caebc817e3fb91917531e36f34b15f87cf52b`를 사용한 API·보관 Pro의 `onpod app status`, `onpod db status toonstudio-db`, `onpod usage --range 24h --json`과 컨테이너의 `/sys/fs/cgroup`을 조회했다. 값이 비밀이 아닌 용량 설정만 확인했으며 실제 환경변수 값 전체·앱 ID·계정 잔액·거래별 비용은 기록하지 않는다. 이번 점검은 배포·재시작·플랜 변경·운영 DB 쓰기·부하 시험·복원 시험을 수행하지 않았다 [직접].

| 항목 | 관측값 | 증거 경계 |
| --- | --- | --- |
| Standard 가동 | running·single·always-on, `sleeps_when_idle=false`, `restart_policy=on-failure` | API 시작 시각 2026-12-08 12:03:43 KST |
| 실제 할당량 | `cpu.max=100000 100000`, `memory.max=2147483648` | CPU 시간 1개분·2 GiB 한도. 전용 물리 코어 보장을 뜻하지 않음 |
| 현재 컨테이너 메모리 | `memory.current=358019072` B, 약 **341.4 MiB·16.7%** | 짧은 진단 프로세스도 포함될 수 있는 표본 |
| 현재 컨테이너 최고치·OOM | `memory.peak=541642752` B, 약 **516.6 MiB·25.2%**; `oom=0`·`oom_kill=0` | 현재 cgroup 범위이며 과거 컨테이너·대표 부하의 장기 최고치가 아님 |
| 공급자 Standard 집계 | CPU 평균 **0.0397%**·샘플 최대 **7.1%**, 메모리 평균 **16.251%** | 24시간 조회창에 포함된 가동 시간은 **17,640초=4시간 54분**. 24시간 검증이나 p95가 아니며 분모·표본 간격으로 처리능력을 역산하지 않음 |
| 단일 HTTP 점검 | 원점 live **200·113ms**, 원점 ready **200·293ms**, 공개 웹 경유 ready **200·424ms** | 경로별 GET 1회·네트워크 왕복 포함. 일반 API p95·인증 저장 성공 증거가 아님 |
| DB 연결·가용성 설정 | Dev·PG 17, 한도 **30**, 17:00:36 KST 표본 연결 **0**, `multi_az=false` | 최대 연결 사용량이나 독립된 재해복구 구성을 뜻하지 않음 |
| DB 백업 | 켜짐·PITR 7일·스냅숏 30일, 최근 base 기록 **2026-12-08 15:30:58 KST**, `size_bytes=0` | 이 메타데이터만으로 정상 복원·백업 실패·빈 DB를 판정하지 않음. 실제 최신 복구 가능 시점과 격리 복원은 미검증 |

DB status의 CPU·메모리 표시는 각각 약 0.446%·30.20%였지만 usage 집계에는 0이 표시됐다. 집계 0을 실제 DB 사용량 0으로 채택하지 않는다. 공급자 DB 용량 97 GB와 사용률 약 28.81%로 논리 데이터 크기를 계산하지 않는다. DB 설정 재조회와 2026-12-04 원장·TLS 감사는 서로 다른 증거다.

**용량 판정:** 현재 관측된 사전 오픈 부하에는 Standard 유지가 합리적이다. 실제 RPS·동시 편집자·대표 원고·저장 빈도 및 24시간·7일 결과가 없으므로 수용 인원이나 운영 용량을 확정하지 않는다. 상세 수락 기준은 [운영비 런북 4절](infrastructure-cost-and-credit-management.md#4-성능-합격-기준)을 따른다.

**기능 활성화·연결 예산:** 실제 `WEBDEX_PG_POOL_MAX=3`, `AUTH_RATE_LIMIT_MODE=single-instance-local`, `STUDIO_LIVE_CLUSTER_ADAPTER=memory`였다. 배포 이미지의 [3D 작업 풀](../../apps/api/src/modules/studio-ai/studio-3d-generation-postgres-store.ts) 최대 4개·[공급자 identity 풀](../../apps/api/src/modules/studio-ai/studio-3d-generation-provider-identity-store.ts) 최대 2개 등 별도 풀을 주 풀과 합산한다. 검토한 풀의 잠재 합계 9개는 실제 상시 연결 수나 전체 풀의 완전한 상한이 아니다. 배포·복귀 때 두 앱이 겹치면 연결 예산을 다시 계산하고, 다중 인스턴스는 분산 제한·실시간 계약 검증 후 도입한다.

현재 `PRIVATE_OBJECT_STORAGE_ENABLED` 미설정·`SUPABASE_OBJECT_STORAGE_ENABLED=false` 조합은 [private storage 설정](../../apps/api/src/platform/adapters/private-object-storage/private-object-storage.config.ts)을 비활성으로 만든다. [청크 완료 코드](../../apps/api/src/modules/studio-chunked-upload/studio-chunked-upload.service.ts)는 조립 전에 저장소 준비를 검사한다. 활성화하면 최대 512 MiB 파일의 청크들과 결합 버퍼를 함께 보유할 수 있으므로 완료 동시성·최대 파일 부하를 별도 검증한다. 현재의 낮은 메모리를 이 기능까지 활성화한 성능으로 확대하지 않는다. 메모리 압력 helper의 존재만으로 실제 경보·작업 제한 연결을 완료 처리하지 않는다.

**보관 Pro 수명:** 17:00 KST에 `toonstudio-api-pro-rollback`은 paused, `persistent=false`·`volume_gb=0`, 정지 시각은 **2026-12-08 12:06:19 KST**였다. [공급자 요금 안내](https://console.onpod.ai/docs/billing)는 데이터 디스크 없는 정지 팟의 7일 후 자동 삭제를 설명한다. **2026-12-15 12:06:19 KST는 정지 후 7일 경과 시각이며 실제 삭제 예약 확인값은 아니다.** `held=true`·`volume_keep_on_stop=true`가 예외를 보장하는지도 미확인이다. Standard 7일 관찰 종료 전에 정책 적용·보존 기한과 정상 이미지·설정의 재현 가능성을 확인한다. 보관 Pro는 동일 DB를 사용하는 대안이며 DB 장애·데이터 손상 복구를 대신하지 않는다.

**디스크·비용 해석:** status의 원시 `disk_gb`는 Standard **100**, 보관 Pro **20**이었고 별도 `volume_gb`는 모두 **0**이었다. [공개 플랜 디스크](https://console.onpod.ai/docs/storage)의 Standard 5 GB·Pro 10 GB와 의미가 같다고 확인되지 않았다. 이후 `df`의 큰 overlay·79% 표시도 앱 전용 사용률로 해석하지 않는다. 앱별 quota·사용량·실청구를 확인하기 전에는 원시 값으로 보관료를 계산하거나 디스크 여유 기준을 통과 처리하지 않는다.


## 5. 비밀·자격증명 위치 (값은 적지 않는다)

주 저장소: `.env.infrastructure.local`(주 작업트리 루트). 현재 줄 수 286, 권한 600, `.gitignore`의 `.env*`로 무시된다 [직접].

같은 위치의 보조 파일(둘 다 권한 600, `.env*`로 무시):

- `.env.render-backup-20261023.local` — 2026-10-23 04:01 KST에 Render API로 받은 Render 서비스 환경변수 원본(`RENDER__<서비스>__<키>`, 113줄). Render를 삭제했으므로 **Render 값의 유일한 사본**이다. 지우지 않는다.
- `.env.infrastructure.local.bak-20261023-0408` — 같은 날 `ONPOD_API_ENV_*`를 늘리기 직전의 주 저장소 사본. 컷오버가 안정되면 지워도 된다.

| 키 이름 | 의미 | 바꾸면 생기는 일 |
| --- | --- | --- |
| `ONPOD_TOKEN` | onpod 전권 사용자 토큰(`op_u_`). `~/.onpod/config.json`에도 있다 | 폐기하면 CLI·MCP 로그인이 끊긴다. GitHub Actions에는 업로드하지 않는다 |
| `ONPOD_DEPLOY_TOKEN` | GitHub Actions `production-deploy`의 `toonstudio-api` 단일 앱 범위 제한 키. 2026-12-08 새 canonical 앱 대상 키로 교체·동기화 확인 | 새 키를 `.env.infrastructure.local`(0600)에 저장하고 GitHub Environment의 해당 시크릿을 갱신했다. name이 같아도 대상 앱이 바뀌면 기존 키를 그대로 재사용하지 않는다 |
| `ONPOD_DB_SLUG` | `toonstudio-db` | — |
| `ONPOD_DATABASE_URL` | 내부 호스트 DSN, `sslmode=no-verify` | **`--attach-db` 배포와 `rotate-password`마다 비밀번호가 바뀐다.** 6.4절로 동기화한다 |
| `ONPOD_DATABASE_URL_PUBLIC` | 같은 DB의 공개 호스트 DSN, `sslmode=require`(psql용) | 위와 같다 |
| `ONPOD_API_ENV_AUTH_SESSION_SECRET` | 세션 서명. 주입 시 `AUTH_SESSION_SECRET` | 바꾸면 모든 로그인 세션이 끊긴다 |
| `ONPOD_API_ENV_AUTH_STATE_SECRET` | OAuth state 서명. 주입 시 `AUTH_STATE_SECRET` | 진행 중인 OAuth 흐름이 무효가 된다 |
| `ONPOD_API_ENV_CLOUDFLARE_EDGE_ORIGIN_SECRET` | Worker↔Core API 출처 인증. 주입 시 `CLOUDFLARE_EDGE_ORIGIN_SECRET` | 컷오버 때 Worker 시크릿 `CORE_ORIGIN_SECRET`을 **같은 값**으로 맞춰야 한다. 한쪽만 바꾸면 모든 `/api/*`가 403이 된다 |
| `ONPOD_API_ENV_PERSONAL_CLOUD_OAUTH_STATE_SECRET`, `ONPOD_API_ENV_PERSONAL_CLOUD_TOKEN_ENCRYPTION_KEY` | 개인 클라우드 연동 | 암호화 키를 바꾸면 이미 저장된 토큰을 복호화하지 못한다 |

규칙: `ONPOD_API_ENV_<이름>`은 승인된 로컬 설정 저장 형식이다. 새 환경변수는 같은 접두로 먼저 저장하고 `onpod-core-api-env-sync`의 추가형 동기화 절차로 반영한다. `DATABASE_URL`은 덮어쓰지 않으며 6.3절의 이미지 전용 교체는 환경변수를 다시 주입하지 않는다. 2026-10-23 당시 이관 목록은 88개(onpod 자체 비밀 5개, Render에서 옮긴 81개, 이관 플래그 2개)였고, 현재 키 개수를 뜻하지 않는다. 비밀이 아닌 설정도 같은 접두로 보관한다.

기존 키(모두 이름만): `B2_APPLICATION_KEY`·`B2_APPLICATION_KEY_ID`, `BACKEND_UPSTASH_QSTASH_AUTH_TOKEN`·`BACKEND_UPSTASH_QSTASH_PUBLISH_TOKEN`, `UPSTASH_COORDINATION_REST_TOKEN`, `CLOUDFLARE_WORKERS_AI_API_TOKEN`, `SUPABASE_ANON_KEY`·`SUPABASE_OBJECT_STORAGE_SERVICE_ROLE_KEY`(Supabase가 일시정지라 사실상 휴면), `NEON_DATABASE_URL`·`DATABASE_URL`(Neon, legacy), `VITE_KAKAO_JAVASCRIPT_KEY`, `MOBILE_QA_*_PASSWORD`. 다른 로컬 파일: `.env.local`(`STUDIO_AI_FREE_CLOUDFLARE_API_TOKEN` 등), `.env.mobile-qa.local`, `.env.production.local`.

Cloudflare 배포 인증 복구 이력(2026-10-29): 사용자가 계정 조회·Worker 배포/수정·로그인 유지를 허용한 뒤 Wrangler 기본 프로파일의 OAuth 로그인을 복구했다. `wrangler whoami`, Worker 배포 목록, R2 REST 목록 조회가 통과했다. scope는 `account:read`, `user:read`, `workers:write`, `workers_scripts:write`, `offline_access`다. 자격증명은 Wrangler의 암호화 파일 `~/Library/Preferences/.wrangler/config/default.enc`(권한 0600)와 macOS Keychain(`service=wrangler`, `account=default`)에 보관한다. 토큰 값을 별도 파일로 복사하지 않는다 [직접].

2026-12-03 16:24 KST에 `deploy:doctor`가 로컬 Cloudflare OAuth의 Worker·R2 조회 HTTP 200을 확인했다. 이는 인증·조회 접근의 확인이며 Worker 버전·R2 객체 구성의 2026-10-29 상세 기록을 갱신한 것이 아니다 [직접].

현재 로컬 웹·R2 배포 도구는 `pnpm run deploy:doctor`로 기존 Wrangler 세션의 Worker 버전·R2 객체 접근을 조회한다. `pnpm run deploy:web -- --wrangler-oauth`는 같은 로그인으로 R2와 정적 웹을 배포하고, 각 쓰기 직전에 원격 main과 필수 CI를 확인한다. GitHub Actions 배포는 `production-deploy` 환경의 배포용 시크릿을 사용한다.

이전 셸의 `CLOUDFLARE_API_TOKEN`·`CLOUDFLARE_API_KEY` 등은 부모 환경에서 변경하지 않았다. OAuth 명령은 자식 환경에서 `CLOUDFLARE_API_TOKEN`, `CF_API_TOKEN`, `CLOUDFLARE_API_KEY`, `CF_API_KEY`, `CLOUDFLARE_EMAIL`, `CF_EMAIL`을 제외하고 `--env-file /dev/null`을 지정한다. 이 설정이 없으면 셸·dotenv 인증이 OAuth보다 먼저 선택될 수 있다. Cloudflare MCP 연결의 자격증명은 이번 CLI 복구와 별개다. GitHub CLI의 저장소 로그인도 GHCR 패키지 업로드 권한을 뜻하지 않는다 [직접: 2026-10-29].

주의: 공식 `wrangler auth token --json`은 비밀값을 출력하며 기본 로그 파일에도 기록한다. 외부 배포 도구에서 사용할 때는 자식의 `WRANGLER_WRITE_LOGS=false`, `WRANGLER_LOG=log`를 지정하고 stdout·stderr를 메모리에서만 처리한다. 실패 응답이나 JSON 파싱 오류 원문도 출력하지 않는다. 원격 Worker 시크릿·운영 환경변수·DNS는 이 로컬 인증 복구에서 변경하지 않았다.

### 5.1 원격에만 있던 값 — 2026-10-23 확보 완료

Render MCP에는 환경변수 조회 도구가 없어서, 로그인된 Render CLI의 토큰으로 Render REST API(`GET /v1/services/{id}/env-vars`, Secret File·환경 그룹 포함)를 읽어 위 백업 파일에 저장했다. 값은 출력하지 않았다. `toonspectrum-core-api`에는 환경변수 106개가 있었고 Secret File과 환경 그룹은 없었다. 이 중 81개를 `ONPOD_API_ENV_*`로 옮겼다. 옮기지 않은 것은 Neon을 가리키던 `DATABASE_URL`, 이미지에 있는 `NODE_EXTRA_CA_CERTS`, onpod가 따로 가진 내부 비밀 5개, 당시 onpod 초기 구축의 고정 값과 같은 설정, Supabase 저장소 URL·버킷이다.

- `render.yaml`의 `sync: false` 키 63개 중 26개는 Render에도 처음부터 없었다. Apple 로그인 4개, Toss 결제 키 2개, Upstash 3개, Supabase service role 키, 무료 AI 공급자 키 대부분이 여기에 든다. 운영에서도 꺼져 있던 기능이라 확보할 값이 없다. 결제는 onpod에서도 `missing-keys`로 꺼져 있다(Render와 같다).
- `CLOUDFLARE_EDGE_ORIGIN_SECRET`은 onpod 자체 값을 유지하고, 컷오버 때 Worker `CORE_ORIGIN_SECRET`을 그 값으로 바꿨다. Render 값과 onpod 값은 서로 다르다.
- 실시간 티켓 비밀 `STUDIO_REALTIME_CLOUDFLARE_TICKET_SECRET`은 Render 값을 그대로 옮겼다. 실시간 Worker의 `REALTIME_TICKET_SECRET`과 짝이다. Worker 시크릿은 읽을 수 없어서 2026-10-23 04:46 KST에 같은 값을 실시간 Worker에 다시 넣어 짝을 확정했다(버전 `328327ec`, 코드는 기존 배포와 같다).

## 6. 절차 (복사해 쓸 수 있는 형태)

공통 전제: `onpod` CLI가 로그인되어 있고(`onpod whoami`), 환경변수 `ENVF`가 주 작업트리 루트의 `.env.infrastructure.local` 경로를 가리킨다. 출력에 비밀이 섞일 수 있는 명령은 아래처럼 마스킹을 거친다.

```sh
# 위치: 아무 디렉터리. 부작용: 없음(조회만).
export ONPOD_NO_ERROR_REPORT=1        # 선택: CLI 오류 보고를 onpod 운영팀에 보내지 않는다
onpod whoami && onpod app ls && onpod static ls && onpod db ls
```

### 6.1 마스킹 규칙

`onpod db create`·`onpod db url --rotate` 같은 명령은 비밀번호를 평문으로 출력한다. 출력은 파일로 받아 `sed -E 's#(://[^:/@ ]+:)[^@ ]+@#\1<masked>@#g'`로 가린 뒤에 읽는다. 한글 라벨(`비번:`·`사용자:`) 형태도 출력될 수 있으므로 원본을 채팅·로그에 붙이지 않는다. 2026-10-22에 이 규칙을 어겨 초기 비밀번호가 한 번 노출되어 회전했다.

### 6.2 DB에 직접 접속 (스키마 작업·점검 때만)

```sh
# 부작용: 공개 5432의 허용 범위가 넓어진다. 끝나면 --rm 으로 반드시 제거한다.
MYIP="$(curl -s ifconfig.me)/32"
onpod db allowlist toonstudio-db --add "$MYIP" --label agent       # 반영까지 수십 초. 직후 연결은 SSL EOF로 실패할 수 있다
psql "$(grep -E '^ONPOD_DATABASE_URL_PUBLIC=' "$ENVF" | cut -d= -f2-)" -c 'select now()'
onpod db allowlist toonstudio-db --rm "$MYIP"
```

- 당시 접속 기록은 TLS 1.3, 공개 libpq `sslmode=require`, 내부 Node `pg` `sslmode=no-verify`다. 첨부 지문은 7.2절의 오프라인 명령으로 확인한다. 이 목적으로 공개 접근을 열 필요는 없다.
- 허용목록은 평상시 **비어 있어야 정상**이다. 앱은 내부 호스트(`*.db.onpod.local`)로 붙으므로 허용목록이 필요 없다.

### 6.3 Core API 이미지 교체 (서울, 기존 앱 보존)

정본 클라우드 경로 `pnpm run deploy:cloud -- --api-onpod --confirm-onpod --sha <검토한-40자리-main-SHA> --watch`는 `scripts/dispatch-cloud-deploy.mjs`에서 시작하며, `scripts/cloud-deploy-onpod.mjs`가 API 이미지 교체 또는 환경 동기화 전에 추가형 마이그레이션의 checksum·순서·잠금을 검증하고 필요한 항목을 적용한다. 따라서 이 경로의 `api-only`는 DB 무변경을 뜻하지 않는다. 환경 동기화는 기본 선택이 아니며 `--sync-api-env` 또는 `sync_api_env_onpod=true`로 별도 요청한 경우에만 그 범위도 포함한다. 아래 직접 `onpod app update --image`는 이미지 전용 명령이므로 이 클라우드 경로의 마이그레이션 검증을 대신하지 않는다.

위치: 검토된 저장소 작업트리 루트. 입력: 배포 시점 `origin/main` 끝과 일치하는 40자리 SHA, 해당 SHA에서 성공한 필수 CI `core`·`verify`, 검증된 불변 GHCR 이미지. 승인 주체는 저장소 소유자이며 유효한 `deploy/STANDING_APPROVAL.json`의 `onpod-core-api-image-deploy` 범위를 따른다.

1. `pnpm run deploy:doctor -- --json`과 `node scripts/deploy-secrets-map.mjs --json`으로 대상·자격증명 경계를 확인한다. 비밀값은 출력하지 않는다.
2. clean `main`·원격 SHA·필수 CI와 이미지 SHA가 일치하는지 확인하고, 직전 정상 이미지 SHA·앱 ID·주소·DB 연결·환경변수 상태를 기록한다. **대상 이미지가 요구하는 스키마가 실제 DB와 호환되고 준비성 검증을 통과하는지 먼저 확인한다.** 추가형 마이그레이션이 남아 있으면 온팟 환경을 지원하는 승인·검증·writer 보호 절차를 갖춘 워크플로로 처리해야 하며, 이미지 전용 교체로 마이그레이션 preflight를 건너뛰지 않는다. 과거 Neon·분리 역할 전제 워크플로를 그대로 실행하지 않는다. 같은 SHA가 이미 운영에 반영됐으면 중복 배포하지 않는다.
3. 아래 명령은 이미지 **하나만** 교체한다. 환경변수·`DATABASE_URL`·DB·도메인은 이 작업의 변경 대상이 아니다. 실제 앱 교체가 일어나므로 읽기 전용 점검에 실행하지 않는다.

```sh
# 전제: 아래 변수에 검토·CI 확인을 마친 배포 대상 main SHA가 설정되어 있어야 한다.
set -eu
: "${TOONSPECTRUM_APPROVED_MAIN_SHA:?검토한 40자리 main SHA가 필요하다}"
case "$TOONSPECTRUM_APPROVED_MAIN_SHA" in
  *[!0-9a-f]*) echo "main SHA 형식 오류" >&2; exit 2 ;;
esac
[ "${#TOONSPECTRUM_APPROVED_MAIN_SHA}" -eq 40 ] || { echo "main SHA 길이 오류" >&2; exit 2; }
onpod app update toonstudio-api --image "ghcr.io/blue45f/toonspectrum-core-api:${TOONSPECTRUM_APPROVED_MAIN_SHA}"
```

4. 6.5절의 원점 live·ready, 주요 API, 이미지 SHA와 환경·DB 보존 여부를 확인한다. `running`이나 엣지 live 200만으로 성공 처리하지 않는다. 실패 시 6.6절의 검증된 이전 이미지로 복구한다.
5. 환경변수 추가·동기화는 별도 `onpod-core-api-env-sync` 절차로 수행한다. `DATABASE_URL` 덮어쓰기·`--replace-env`·환경 전체 교체를 이 이미지 배포에 섞지 않는다.

**초기 구축 이력(legacy exception, 2026-10-22~2026-10-23):** 당시 무료 앱 신규 생성은 DB 재부착과 전체 환경 파일 주입을 포함해 비밀번호가 회전했다. 그 스크립트는 현행 배포·롤백 방법이 아니며, `--free-tier`·`--attach-db`로 운영 앱을 재생성하지 않는다. 신규 DB·앱 구축이 필요하면 별도 설계·승인 절차를 따른다. 기본 포트 3000과 환경변수 계약의 근거는 `apps/api/src/main.ts` 및 5·7.3절의 당시 적용 기록이다.

### 6.4 배포·회전 뒤 DB 접속 문자열 동기화

이 절은 별도 승인된 비밀번호 회전 또는 사고 복구 뒤 로컬 사본을 맞추는 절차다. 평상시 이미지 교체·접속 확인을 위해 비밀번호를 회전하거나 DB를 재부착하지 않는다.

`--attach-db`는 새 비밀번호를 발급해 앱에 주입하고 기존 비밀번호를 무효로 만든다. 서버는 평문을 저장하지 않으므로 살아 있는 값은 **실행 중인 앱의 환경**에서만 읽을 수 있다. 읽은 값은 출력하지 않고 두 줄만 갱신한다.

```sh
# 부작용: $ENVF의 ONPOD_DATABASE_URL·ONPOD_DATABASE_URL_PUBLIC 두 줄만 바뀐다. 비밀번호 지문(sha256 앞 8자리)만 출력한다.
set -eu
LIVE=$(onpod exec toonstudio-api -- sh -c 'printf %s "$DATABASE_URL"')
LIVE="$LIVE" ENVF="$ENVF" python3 -I - <<'PY'
import os, re, hashlib, sys
live, envf = os.environ["LIVE"].strip(), os.environ["ENVF"]
m = re.match(r"^(postgres(?:ql)?)://([^:@/]+):([^@/]+)@([^:/]+):(\d+)/([^?]+)(\?.*)?$", live)
if not m or not m.group(4).endswith(".db.onpod.local"): sys.exit("예상과 다른 DATABASE_URL 형식이라 갱신하지 않는다")
scheme, user, pw, host, port, db, query = m.groups()
internal = f"{scheme}://{user}:{pw}@{host}:{port}/{db}{query or ''}"
public = f"{scheme}://{user}:{pw}@{host.replace('.db.onpod.local', '.db.onpod.ai')}:{port}/{db}?sslmode=require"
lines, seen = open(envf, encoding="utf-8").read().split("\n"), set()
for i, line in enumerate(lines):
    if line.startswith("ONPOD_DATABASE_URL="): lines[i] = "ONPOD_DATABASE_URL=" + internal; seen.add("i")
    elif line.startswith("ONPOD_DATABASE_URL_PUBLIC="): lines[i] = "ONPOD_DATABASE_URL_PUBLIC=" + public; seen.add("p")
if seen != {"i", "p"}: sys.exit("두 키가 모두 있어야 한다. 갱신하지 않는다")
open(envf, "w", encoding="utf-8").write("\n".join(lines)); os.chmod(envf, 0o600)
print("갱신 완료, 비밀번호 지문", hashlib.sha256(pw.encode()).hexdigest()[:8])
PY
```

### 6.5 배포 확인

읽기 전용 운영 진단은 수동 전용 [`operations.yml`](../../.github/workflows/operations.yml)의 `onpod-admin-readonly-audit` 스위트를 사용한다. 입력 `release_sha`는 실행 checkout과 현재 `origin/main`에 정확히 일치하는 소문자 40자리 SHA여야 한다. 현재 Standard 앱을 진단하려면 기본값이 `false`인 `allow_paid_running_app`을 명시적으로 `true`로 전달한다. 실행 시에도 알려진 유료 플랜·`running`·`single`·`always_on=true`·`sleeps_when_idle=false`를 모두 확인하며, `free_tier` 필드 누락은 `unknown`으로 남긴다. 워크플로는 운영 자격증명을 주입하기 전에 자체 읽기 전용 계약 테스트를 실행한다. 이 예외는 고정 읽기 전용 진단에만 적용되고 resume·재시작·플랜 변경·마이그레이션을 허용하지 않는다.

```sh
# 전제: 변경된 읽기 전용 워크플로가 main에 반영됐고, 현재 origin/main의 정확한 SHA를 확인했다.
: "${TOONSPECTRUM_AUDIT_MAIN_SHA:?현재 origin/main의 검토한 40자리 SHA가 필요하다}"
gh workflow run onpod-admin-readonly-audit.yml --ref main \
  -f release_sha="$TOONSPECTRUM_AUDIT_MAIN_SHA" \
  -f allow_paid_running_app=true
```

아래 배포 후 점검과 감사 결과는 실제 응답으로 판정한다. `running`·현재 OOM 카운터 0·live 200만으로 ready 또는 제품 전체가 정상이라고 기록하지 않는다.

```sh
A=https://toonstudio-api.onpod.ai
curl -sS -m 40 --retry 12 --retry-delay 4 --retry-all-errors "$A/api/health/live"        # 200 {"status":"ok"}. 절전에서 깰 때 첫 응답은 503일 수 있다
onpod logs toonstudio-api --tail 80                                                      # "Nest application successfully started" 확인
onpod exec toonstudio-api -- sh -c 'grep -E "VmRSS|VmHWM" /proc/1/status; cat /sys/fs/cgroup/memory.max /sys/fs/cgroup/memory.peak'
# 엣지 비밀이 필요한 경로는 헤더 파일로 전달한다(명령줄에 값을 쓰지 않는다)
umask 077; HF=$(mktemp); printf 'x-toonstudio-origin-secret: %s\n' "$(grep -E '^ONPOD_API_ENV_CLOUDFLARE_EDGE_ORIGIN_SECRET=' "$ENVF" | cut -d= -f2-)" > "$HF"
curl -sS -H @"$HF" "$A/api/health/capabilities"; rm -f "$HF"

# 2026-11-22 추가: 원점 live/ready·핵심 SPA 4경로·Studio COOP/COEP 자동 스모크 + 실패 시 안전 롤백 명령 안내
node scripts/verify-production-post-deploy-smoke.mjs
```

- 배포 전 드리프트 점검 유틸리티(`scripts/lib/deploy-preflight-drift.mjs`)는 `scripts/production-database-migrations.manifest`와 SQL 파일 간 드리프트, `deploy/STANDING_APPROVAL.json` 유효성, `dist/.vite/build-meta.json`의 `gitSha`/`buildId`, `.env.infrastructure.local` 필수 키 존재 여부(값 비노출)를 검사한다 [저장소: 2026-11-22].

### 6.6 롤백·철수

- **API 이미지 복구:** 배포 전에 기록한 정상 40자리 SHA와 해당 릴리스의 CI 성공·스모크 기록을 확인한 뒤, 6.3절과 같은 `onpod app update toonstudio-api --image` 경로로 그 불변 GHCR 이미지만 지정한다. 환경·`DATABASE_URL`·DB·디스크를 보존하고 원점 ready·주요 API를 다시 확인한다.
- **금지:** `onpod app rollback`은 직전 환경변수 세대로 돌아가 연결 설정을 훼손할 수 있어 사용하지 않는다. `app update --env`·`--replace-env`·`--attach-db`를 복구 명령에 섞지 않는다. 환경변수 하나의 복구는 별도 승인 범위에서 검증된 이전 값으로 해당 키만 복원한다.
- **Pro 복귀:** 우선 경로는 현재 Standard 앱의 Pro 상향이며 2026-12-08 선택지를 확인했다. 대안은 4.2절의 보존 조건·실제 존재를 먼저 확인한 `toonstudio-api-pro-rollback`의 재가동·준비성 확인 후 canonical name·slug 역인계와 앱 범위 배포 키 재갱신이다. 두 경로의 실제 복귀와 복구 시간은 미검증이며 [운영비 런북 5.3절](infrastructure-cost-and-credit-management.md#53-pro-복귀)을 따른다. 이미지 복구는 플랜·앱 인계 복구를 대신하지 않는다.
- **DB·데이터 복구:** API 자원 부족과 DB 연결 포화·스키마·데이터·권한 사고를 구분한다. API Pro 상향으로 DB 사고가 해결됐다고 판단하지 않으며, API 복귀 RTO 10분은 목표·미검증이다. DB RTO/RPO는 격리 복원과 데이터 일치 검증으로 별도 확정한다([운영비 런북 5.4절](infrastructure-cost-and-credit-management.md#54-db데이터-복구-경계)).
- **철수·삭제:** 운영 앱·DB 삭제는 이 문서의 복구 절차가 아니다. `onpod app rm`·`onpod db rm`은 금지 명령이며, 백업 설정이나 벤더의 유예 기간만으로 삭제 후 복원을 보장하지 않는다.
- 2026-12-04 배포 로그의 직전 이미지 `0beb98744bcfd43a00f95c6cb36fde5260d94c3b`는 준비성 503 이력이 있다. 배포 도구가 붙인 롤백 대상 라벨만으로 정상 복구 이미지로 확정하지 않는다. 새 이미지 `1aa32026d922bf7ead8914059254a2f430b278ae`의 CI·스모크·readiness 증거는 4.1절에 있으며, 실제 이미지 복구 시험을 수행한 것은 아니다.
- 과거 이미지 `37b51837787ea67ee26b14358a1ac84664a7c584`는 단일 소유자 옵트인이 없어 준비성 503이던 컷오버 이전 후보였다. 현재의 정상 복구 대상으로 선택하지 않는다.
- Worker 롤백: `wrangler versions deploy <버전>@100 --name toonspectrum-web`. **컷오버 이전 버전(`70517470`까지)은 `CORE_API_ORIGIN`이 삭제된 Render를 가리키므로 되돌릴 대상이 아니다.** 컷오버 버전 `8d9e24ee` 이후에 실제 정상 검증한 버전만 고른다. Cloudflare 버전의 마지막 직접 확인일은 2026-10-29이며, 실행 전 다시 조회한다.
- Render는 삭제됐다(2026-10-23). 되돌아갈 이전 원점은 없다.

## 7. 측정으로 확인한 제약과 함정 (항목별 확인일 구분)

### 7.1 onpod 정적 호스팅으로 웹 셸을 옮기면 깨지는 것 (`ts-web-proto`, 운영 빌드 산출물 2,386개·약 404 MB)

| 항목 | 결과 | 영향 |
| --- | --- | --- |
| 응답 헤더 | `_headers` 미지원. 자산이 `cache-control: no-cache, must-revalidate`로 나가고 압축은 gzip. 운영은 브로틀리와 1년 immutable | 보안 헤더(CSP·HSTS)·캐시 제어를 쓸 수 없다 [직접] |
| 교차 출처 격리 | `/studio`에서 `crossOriginIsolated=false`, `SharedArrayBuffer` 없음(운영은 둘 다 true). 스튜디오는 `sharedArrayBufferAvailable && crossOriginIsolated`로 기능 등급을 정한다 | 공유 포인터 링버퍼·SAB 워커 경로가 꺼져 등급이 내려간다. 렌더·필압 지연에 직접 닿는다 [직접, 저장소: `studio-capability-probe.ts`] |
| `/api/*` 쓰기 | `_redirects` 200 프록시는 GET·HEAD만 통과한다. `POST`·`PUT`·`PATCH`·`DELETE`·`OPTIONS`는 405 `allow: GET, HEAD`(`via: 1.1 Caddy`). 콘솔에서 `POST /api/analytics/traffic/*`가 405 | 모든 쓰기 API가 막힌다. 교차 출처 호출(CORS·쿠키·CSRF)로 재설계해야 한다 [직접] |
| 규칙 한도 | 사이트당 50개, `prefix/*` 또는 정확 경로만, 규칙이 같은 경로의 로컬 파일을 가린다 | 운영 게이트웨이의 27개 worker-first 패턴과 39개 헤더 규칙을 옮길 수 없다 [직접] |
| 용량 | 사이트당 약 100 MiB·5,000개·파일당 50 MB. 셸은 2,386개·약 404 MB(JS·CSS·mjs만 97.4 MiB) | 대형 에셋은 외부(Cloudflare)로 프록시해야 한다. Range 206 정상, 62.8 MB wasm 전송은 운영 직접 3.9초·프록시 2.6초 [직접] |
| 삽입 요소 | 우하단 고정 "Powered by Onpod" 배지(`z-index` 최대)와 JSON-LD가 자동 삽입된다 | UI를 가린다. 무료 플랜에서 끄는 방법은 미확인 [직접] |
| 지연·라우팅 | 한국에서 HTML 첫 바이트 0.29초(운영 0.21초). SPA 딥링크 200, 서비스 워커 `/sw.js` 등록·제어 정상 | 지연은 비슷하다 [직접] |

결론: 웹 정적·엣지 게이트웨이는 무료로는 옮길 수 없다. Cloudflare에 그대로 둔다. 이유는 위 표의 헤더·격리·메서드·용량 네 가지다.

### 7.2 onpod DB `toonstudio-db`의 제약

#### TLS 검증 범위 (2026-11-08)

AI3가 2026-11-06 재전송한 `onpod-managed-postgres-server-cert.pem`(1,241바이트)을 오프라인에서 대조했다. 2026-11-05 회신 PDF 3쪽, 2026-11-06 회신 PDF 1쪽, 첨부에서 계산한 X.509 DER SHA-256 지문이 모두 일치했다. 첨부를 받은 디렉터리에서 다음 명령으로 재현할 수 있다.

```sh
openssl x509 -in onpod-managed-postgres-server-cert.pem -noout -fingerprint -sha256
```

기대값은 `FF:F3:88:40:18:F2:BC:4F:14:0B:13:85:E0:95:6B:7C:D7:AD:0C:20:D1:A6:A2:20:EB:08:96:43:24:FD:8D:BD`다. 이 대조의 범위는 첨부 파일까지다. 운영 서버가 제시하는 인증서, 인증 협상과 DB 원장 상태는 이 점검에서 확인하지 않았다.

- **호스트 검증**. 첨부는 자체 서명 서버 인증서(`CA:FALSE`)다. CN과 유일한 DNS SAN은 `ip-172-31-42-0.ap-northeast-2.compute.internal`이며, 사설·공개 DB 주소 어느 쪽과도 일치하지 않는다. 따라서 이 인증서를 신뢰해도 두 주소에서 `verify-full`의 이름 검사를 통과할 수 없다.
- **공급자의 비공식 예시**. 기존 Node `no-verify`는 TLS 상대 인증을 끈다. 공급자 예시는 첨부를 `ca`로 지정하고 `rejectUnauthorized: true`를 유지하면서 호스트 이름 비교를 생략한다. 같은 인증서를 여러 DB가 공유하므로 개별 DB를 식별하지 못하며, 접속 상대의 DER 지문을 직접 비교하는 코드도 없다. 공급자는 사전 통지 없이 인증서를 교체할 수 있다고 설명했다.
- **채널 바인딩**. libpq의 `channel_binding=require`는 TLS에서 SCRAM-PLUS를 강제한다. 공급자가 시험한 순수 JS `pg@8.23.0`과 저장소의 `pg@8.23.1`은 예시의 `channelBinding: "require"`를 읽지 않는다. `enableChannelBinding: true`도 서버가 PLUS를 제시하지 않으면 일반 SCRAM을 허용한다. 공급자 자체 DB에서 확인한 로그인 오류(`28P01`)로는 강제를 입증할 수 없다. [libpq 연결 옵션](https://www.postgresql.org/docs/17/libpq-connect.html#LIBPQ-CONNECT-CHANNEL-BINDING) · [pg 옵션 처리](https://github.com/brianc/node-postgres/blob/pg@8.23.0/packages/pg/lib/client.js#L85-L89) · [SCRAM 선택](https://github.com/brianc/node-postgres/blob/pg@8.23.1/packages/pg/lib/crypto/sasl.js#L35-L45)
- **기존 DB 마이그레이션**. [0121 보존 경로](bg3d-preserving-acl-migration.md)는 신뢰 가능한 CA·호스트 이름 일치·필수 채널 바인딩을 요구한다. 첨부는 CA 입력에서 거절된다. 별도 핀 정책을 검토한다면 독립된 공급자 채널에서 기대 지문을 확인하고, 실제 인증에 쓰는 연결마다 서버 인증서 지문 불일치 또는 필수 채널 바인딩 실패 시 중단되는지 격리 환경에서 검증해야 한다. 기존 외부 허용 목록과 비밀번호를 유지한다.

#### 역할·스키마 적용 기록

- **단일 소유자 역할**: 접속 역할은 슈퍼유저가 아니고 `CREATEROLE`·`CREATEDB`가 없다. 별도 런타임 역할을 만들 수 없다. 이 때문에 공식 부트스트랩의 롤 생성·롤 ACL·롤 분리 점검 30문을 건너뛰었다(아래).
- **비밀번호**: 서버는 평문을 저장하지 않는다. `onpod db url`은 `{password}` 자리표시자만 보여 주고, 새 값은 `--rotate`·`rotate-password`·`--attach-db`로만 만들어지며 붙어 있는 앱의 기존 연결을 끊는다. 주입된 값은 읽을 때 가려진다. 로컬 파일이 유일한 사본이다(5절).
- **Dev 티어**: 공개 일반 플랜의 10 GB·계정당 1개·30일 유휴 휴면은 [벤더] 설명이다. 해당 운영 DB의 2026-12-03 공급자 용량 표시 97 GB와 혼합하지 않는다(4절). 백업 켜짐·PITR 7일·스냅숏 30일은 설정 조회 결과이며 복원 연습은 하지 않았다.
- **스키마 적용 방식**(2026-10-22, 기준 커밋 `37b51837787ea67ee26b14358a1ac84664a7c584`): 공식 `db:bootstrap:production-empty` 순서(pg_trgm → Drizzle 현재 스키마 838문·196표 → 0001~0019 구조 → 경계 → `adopt`로 원장·체크섬 채택과 0020~0113 적용 → `apply` 재실행으로 멱등 증명)를 그대로 재현하되 아래만 바꿨다. 도구와 diff는 `deploy/onpod/schema-apply/`에 있다.
  - 실행 SQL만 1건 치환: `0093_review_voice_note_constraints_repair`의 비한정 `CREATE OR REPLACE FUNCTION studio_review_voice_note_guard()`를 `public.` 한정으로 실행한다(파일은 불변이라 원장 체크섬은 원본과 같다). 원인은 0093의 `SET LOCAL search_path = pg_catalog, public` 뒤 비한정 CREATE가 `pg_catalog`에 만들어지려 해 비슈퍼유저가 거부당하는 것이다. **운영 마이그레이터가 슈퍼유저가 아니면 운영에서도 같은 실패가 난다.** 나머지 112개는 원문 그대로다.
  - 건너뜀(런타임 역할 불가): 롤 생성·NOLOGIN 게이트·`GRANT … TO 롤`·롤 분리 점검·원장 ACL의 롤 REVOKE·사후 롤 ACL/capability 30문, 마이그레이션 내부 롤 가드(0097·0098), 마지막 `verifyProductionDatabaseCapabilities`.
  - 환경 차이: TLS `require`+`channel_binding=require`(URL을 만들지 않고 `PG*` 환경변수 사용), `DROP EXTENSION pg_trgm` 제외, 사전점검이 PostGIS 객체를 "비어 있지 않음"으로 세어 `DROP SCHEMA public CASCADE`를 요구하는 부분을 "확장 소속 객체 제외"로 변경.
- **적용 결과**: 원장 114행(마이그레이션 113 + 마커 1, `applied` 전부, 체크섬 113/113 일치), 잠금 0행, 기준선 0001~0092 체크섬 92/92 일치, 필수 관계 223/223, `pg_trgm` 1.6, invalid 인덱스·NOT VALID 제약·비활성 트리거 0, 재실행 시 0 applied·113 skipped. 자체 검증 12/12 통과 [직접].
- **매니페스트 밖 표 4개**: `studio_3d_generation_jobs`·`_artifacts`·`_provider_identities`는 API가 런타임에 `CREATE TABLE IF NOT EXISTS`로 만든다(단일 역할이라 자동 생성). `traffic_web_vital`은 만들어지지 않아 웹 바이탈 수집이 실패한다. DDL은 `deploy/onpod/schema-apply/sql/40-out-of-manifest-objects.sql`에 있고 실행하지 않았다.

### 7.3 Core API `toonstudio-api`의 제약과 열린 문제

- **과거 준비성 — 2026-12-04 API 복구 확인**: 이미지 `1aa32026d922bf7ead8914059254a2f430b278ae`의 배포 후 원점·엣지 ready 200, 기능 상태 11개 `available`, 출처 인증 강제·직접 접근 403을 확인했다. 읽기 전용 감사에서 마이그레이션 154건 적용·미적용 0건·원장 무결성·순서 정상·잠금 0을 확인했다(4.1절). TLS 서버 인증·호스트명 검증과 인증 사용자의 전체 저장·협업·발행 흐름 검증은 별개다. 2026-12-03 스키마 불일치와 아래 2026-10-23 해결 기록은 과거 상태로 보존한다.

- **과거 기동(2026-10-22~2026-10-23)**: 이미지 그대로 부팅한다. `/api/health/live` 200, 인증 없는 `/api/auth/session`은 `{"authenticated":false}` 200. 직접 호출은 엣지 비밀이 없으면 403 [직접].
- **DB 준비성 — 2026-10-23 선택지 B로 해결**: 소유자가 B를 택했고 #2420이 병합됐다. 새 이미지 `4df6d1692`에 `DATABASE_RUNTIME_ROLE_MODE=single-owner`를 넣은 뒤 `/api/health/ready`가 200이 됐다(2026-10-23 04:41 KST) [직접]. 아래는 배경 기록이다. 비소유 역할(선택지 A)은 공식 운영 전 강화 과제로 남는다(8절).
- 배경(2026-10-22 측정): 단일 소유자 연결에서는 `/api/health/ready`가 503 `SERVICE_NOT_READY`이고 `/api/health/capabilities`가 `degraded`다. 상태는 `publicCatalog`·`studioLocalEditing`만 `available`, `authSession`·`serverAi` `degraded`, `communityRead`·`communityWrite`·`marketplaceRead`·`studioProjectRead`·`studioCloudSave`·`realtimeCollaboration`·`publishing`이 `unavailable`이다 [직접]. 원인은 `health-readiness.repository.ts`의 `isSchemaReady()`가 요구하는 26개 플래그 중 마켓플레이스 ACL 6개(`marketplaceResourceAclReady`·`…CloudLibraryAclReady`·`…PackageModerationAclReady`·`…PublishGateAclReady`·`…ReportAclReady`·`…ReportGateAclReady`)가 false인 것이다. 각 플래그는 "연결 역할(`current_user`)이 최소 권한이고 `WITH GRANT OPTION`이 없을 것"을 요구하는데 **표 소유자는 REVOKE해도 grant option을 항상 가진다**(롤백 트랜잭션 실측: `REVOKE ALL … FROM CURRENT_USER` 뒤에도 `DELETE WITH GRANT OPTION`이 true). 공식 마켓플레이스 ACL 빌더를 소유자에 적용해도 6개가 모두 false였다. 나머지 20개는 소유자로 true다. **SQL만으로는 풀 수 없고 비소유 로그인 역할이 필요하다.** 같은 이유로 `creator_career_confirmation_require_ready()`도 실패해 경력 확인 기능을 쓸 수 없다.
  - 선택지 A(권장, 코드 변경 없음): onpod가 같은 DB에 비소유 로그인 역할을 발급하게 한다(`onpod db`에는 역할 생성 명령이 없다 — 지원 문의). 역할이 생기면 소유자로 `GRANT CONNECT ON DATABASE … TO <역할>; GRANT USAGE ON SCHEMA public TO <역할>;`를 실행하고, `scripts/run-production-database-migrations.mjs --mode apply … --runtime-database-role <역할>`로 ACL 30문을 적용한 뒤 앱 `DATABASE_URL`을 그 역할로 바꾼다.
  - 선택지 B(옵트인 코드 변경 — **채택: [#2420](https://github.com/blue45f/toonstudio/pull/2420) 2026-10-23 02:41 KST 병합, 같은 날 운영 적용**): `DATABASE_RUNTIME_ROLE_MODE=single-owner`를 명시하면 `isSchemaReady()`가 여섯 비교(`ROLE_SEPARATION_ACL_FLAGS`)만 건너뛰고 나머지 20개 플래그·필수 관계·마이그레이션 마커는 그대로 요구한다. 기본(`separated`)은 지금과 같이 엄격하고, 알 수 없는 값은 부팅이 실패하며, 켜면 시작 시 한국어 경고를 남긴다([production-environment.md](production-environment.md#단일-소유자-db-옵트인)). 런타임 비소유 보장이 약해지므로 이 환경(공식 운영 전, 의미 있는 데이터 없음)에서만 쓴다. 새 이미지 릴리스(PR·CI·`api-container-release`) 뒤 `toonstudio-api`에 환경변수를 넣어야 적용된다. 소유자 연결에서는 `creator_career_confirmation_*` 기능이 여전히 쓸 수 없다.
- **클라이언트 IP — 2026-10-23 운영 적용**([#2419](https://github.com/blue45f/toonstudio/pull/2419) 병합 → Worker `8d9e24ee` 릴리스 → API 이미지 `4df6d1692` → `AUTH_EDGE_CLIENT_IP_ENABLED=true`): 표준 전달 헤더로는 onpod 뒤에서 실제 사용자 IP를 알 수 없다. 실측(2026-10-23, 임시 Worker 미리보기 + 헤더 에코 앱 `ts-hdr-echo`, 둘 다 삭제): ① 브라우저가 직접 접속하면 앱은 `x-forwarded-for`=`접속자, 프록시`를 받고 위조한 `X-Forwarded-For: 203.0.113.7`은 사라진다. ② **Worker를 거치면** `x-forwarded-for`의 첫 값·`x-real-ip`·`cf-connecting-ip`·`x-onpod-client-ip`가 모두 Cloudflare 이그레스 주소 `2a06:98c0:3600::103`이고 Worker가 보낸 위조 `x-forwarded-for`·`x-real-ip`는 보이지 않으며 소켓 피어는 `172.18.0.x`(앱·호스트마다 다름, 다른 앱에서 `172.31.x.x`도 관측)다. ③ 커스텀 헤더 `x-toonstudio-client-ip`·`x-toonstudio-origin-secret`은 두 경로 모두 값 그대로 도착한다. 그래서 `AUTH_TRUSTED_PROXY_*`(정확한 피어 IP 목록)로는 풀리지 않고, 그대로 컷오버하면 인증 속도 제한이 사용자별이 아닌 하나의 공유 신원이 된다. 구현: Worker가 core 요청에 접속자 IP를 전용 헤더 `x-toonstudio-client-ip`로 싣고(클라이언트 값은 항상 먼저 지움), API는 `AUTH_EDGE_CLIENT_IP_ENABLED=true`일 때 같은 요청이 에지 출처 비밀을 증명한 경우에만 그 헤더를 신뢰한다(규칙: [production-environment.md](production-environment.md#클라이언트-ip-전달)). **적용 순서의 원칙**: 헤더를 신뢰하는 API가 위조 헤더를 지우지 않는 옛 Worker의 요청을 받으면 안 된다. 이번에는 옛 Worker가 onpod 출처 비밀을 몰랐으므로(Render 값을 가짐) 환경변수를 먼저 넣고 새 Worker를 컷오버와 같은 배포로 올렸다.
- **과거 무료 앱 메모리(2026-10-22 단일 측정)**: 컨테이너 한도 512 MiB, 부팅 VmHWM 약 482 MiB·안정 RSS 약 365 MiB였다. 당시의 작은 여유를 근거로 OOM 가능성을 기록했다. 이 값은 당시 Pro 및 현재 Standard 사양의 관측값이 아니다. 2026-12-02 OOM·플랜 상향 이력과 2026-12-03의 4 GB 구성·메모리 관측은 4.1절을 따른다. 512 MB Hobby는 무료 앱과 메모리가 같아 이 장애의 안전한 복귀안으로 확정하지 않는다.
- **과거 무료 앱 절전·콜드 스타트(2026-10-22~2026-10-29)**: 30분 무요청 뒤 절전, 재기동 시 Nest 시작까지 약 30초 이내와 그동안 ingress 503을 한 번 측정했다. 웹의 최대 90초 깨우기 처리는 [저장소] 근거다. 당시 Pro 앱은 2026-12-03 조회에서 always-on이었고, 현재 Standard 앱도 2026-12-08 전환 후 always-on을 확인했다. 과거 무료 앱의 절전 조건을 현재 가동 방식으로 쓰지 않는다.
- **속도 제한 모드**: 단일 인스턴스라 `AUTH_RATE_LIMIT_MODE=single-instance-local`을 쓴다. 인스턴스를 늘리면 분산 모드(Upstash)가 필요하다.
- **호스트 제한**: 기본 주소 게이트웨이 응답 95초, WebSocket은 약 100초 무트래픽이면 끊긴다 [벤더]. `STUDIO_LIVE_CLUSTER_ADAPTER=memory`로 두었다.

### 7.4 이전 운영(Render)의 최종 상태 — 삭제됨

2026-10-17 05:21 KST부터 DB 경로가 503 `DATABASE_UNAVAILABLE`이었고, 2026-10-22 19:21 KST부터는 부팅마다 `toonspectrum_app` 역할 인증 실패(28P01)로 재시작을 반복했다(교체 인스턴스 24개). 런타임 `DATABASE_URL`은 2026-10-22 15:15 KST에 삭제된 Neon `toonspectrum-production`을 가리켰다. 컷오버 직전 `www`의 `/api/*`는 Render 원점이 응답하지 않아 100초 동안 바이트 하나 없이 끊겼다 [직접]. 환경변수를 백업한 뒤 2026-10-23 05:22 KST에 서비스를 삭제했다.

### 7.5 무료 한도 보호 · 에지 캐시 및 Upstash 분산 조정 계층

- **Cloudflare Worker 2계층 에지 캐시 (`caches.default` · current 코드 구현)**: [`deploy/cloudflare-static/src/index.ts`](../../deploy/cloudflare-static/src/index.ts) 와 [`deploy/cloudflare-static/edge-cache-coalescer.mjs`](../../deploy/cloudflare-static/edge-cache-coalescer.mjs) · [`deploy/cloudflare-static/edge-api-lane-router.mjs`](../../deploy/cloudflare-static/edge-api-lane-router.mjs) 가 ① 공개 읽기 API(`/api/membership/catalog`, `/api/membership/growth-milestones`, `/api/membership/decorations/catalog`, `/api/commerce/config`, `/api/creator-resources/*`, `/api/fortune/characters`, `/api/production/operation-policy` 등)의 요청 병합·SWR 에지 캐싱, ② `isOgPagePath` 크롤러 응답의 `caches.default` 15분 캐싱(`s-maxage=900`, `stale-while-revalidate=86400`), ③ `immutable` R2 대형 정적 에셋의 Range 미포함 GET 응답 에지 캐시(`x-toonstudio-large-asset-source: edge-cache`)를 처리해 origin 호출과 R2 Class B 읽기를 줄인다.
- **무상태 읽기 미러 · 대용량 폴백 경계 (`current` 코드 지원 · `target` 운영 선택 적용)**: `PUBLIC_READ_API_ORIGINS`(쉼표 구분 복수 읽기 미러) 및 `LARGE_ASSET_ORIGIN`(Static Assets와 R2 이후 최후 대안, `core` API를 파일 서빙으로 깨우지 않음)을 Worker env 계약으로 지원한다.
- **Upstash Redis REST 분산 경계 (`apps/api/src/server/upstash-rest-cache.ts`, `current` 코드 구현)**: `isUpstashRestConfigured` 확인 시 `https://*.upstash.io` 전용 REST 클라이언트(`1.2s` 타임아웃, `15s` 서킷 브레이커, 장애 시 로컬 인메모리 soft-fail)로 `organization-sso-saml.ts` SAML `InResponseTo` 재생 방지 및 `session.ts` 사용자 캐시 무효화 워터마크(`invalidateSessionUser` · `getSessionUserCached`)를 인스턴스 간 공유한다. `UPSTASH_REDIS_REST_*` 비밀값이 없으면 기존 단일 인스턴스 인메모리 동작을 유지한다.
- **무과금 분산 엣지 쉴딩·서킷 브레이커·Workers AI 오프로드 (`2026-12-14` 코드 준비 · 운영 엣지 재배포/Onpod Free 전환 `target`):**
  - `deploy/cloudflare-static/src/public-read-circuit-breaker.ts`가 `PUBLIC_READ_API_ORIGINS`(최대 8개) + `CORE_API_ORIGIN`의 연속 실패(`429/502/503/504`/네트워크 오류)를 Isolate 단위로 추적해 정상 복제본을 우선 호출하고, 모든 원점 서킷이 열린 동안 익명 정적 JSON 스냅샷(`/data/home.json`, `/data/ranking/*.json`, `/data/catalog/*`, `/data/titles/*` 등, SPA HTML 거부)이 있는 경로를 원점 깨우기 없이 `0ms` 즉시 폴백 서빙한다(`COOKIE`/`Authorization` 및 민감 경로는 fail-closed로 원점 유지). `PUBLIC_READ_UPSTREAM_TIMEOUT_MS` 환경변수(기본 `7_000ms`, 허용 `1_000~15_000ms`)도 지원한다.
  - `deploy/cloudflare-static/src/edge-ai-free-assist.ts`가 Workers AI 바인딩(`env.AI`) 또는 `CLOUDFLARE_ACCOUNT_ID` + `CLOUDFLARE_AI_TOKEN` 환경에서 ₩0 무료 허용 모델 2종(`@cf/google/gemma-4-26b-a4b-it`, `@cf/zai-org/glm-4.7-flash`)으로 `/api/studio/ai/edge-assist` 및 무상태 `/api/studio/ai/creative-assist` 원점 장애 폴백을 처리한다(개인·민감 `dataClass` 차단, 기본 PII 마스킹, 일일·IP 쿼터 초과 시 유료 폴백 없이 `429` 차단, `/api/studio-ai/openai-assist` BYOK/인증 레인 불변).
  - **Core API 512 MiB 런타임 하드닝 (`2026-12-14` 코드 준비 · 이미지 재배포 `target`):** API 컨테이너 `Dockerfile`에 `NODE_OPTIONS=--max-old-space-size=320`·`MALLOC_ARENA_MAX=2`를 추가하고, `apps/api/src/server/catalog-file.ts`의 바이트 스캔 파서(51.4 MiB 전체 JSON 문자열 할당 회피)와 `packages/core/src/catalog/catalog-store.ts` 지연 보조 인덱스 + 단일 패스 정규화, 옵트인 `CATALOG_LOAD_MODE=lazy`(`CATALOG_EAGER_INIT=false`)를 구현했다. 로컬 320 MiB 힙 제한 실측과 실제 Onpod Free 512 MiB/30분 절전 왕복 시험은 별도 기록·검증 대상이다.

## 8. 열린 결정·승인 대기

| 항목 | 필요한 것 | 상태 |
| --- | --- | --- |
| 마켓플레이스 ACL 준비성(7.3절) | 선택지 B 채택·적용 | **완료**(2026-10-23) |
| 클라이언트 IP 전달(7.3절) | Worker 릴리스 → API 이미지 → 환경변수 | **완료**(2026-10-23) |
| 원격에만 있던 비밀값 확보(5.1절) | Render API로 백업 후 onpod 주입 | **완료**(2026-10-23) |
| 컷오버: Worker `CORE_API_ORIGIN`·`CORE_ORIGIN_SECRET` 전환 | 소유자 일괄 승인(2026-10-23 03:55 KST) | **완료**(05:14 KST) |
| Render 서비스 20개(Core API 1·검증용 정적 사이트 19) | 백업 후 삭제 | **완료**(2026-10-23) |
| `origin.toonstudio.cloud` CNAME(퇴역 Vercel, `DEPLOYMENT_NOT_FOUND`)과 Vercel 팀의 `toonstudio.cloud` 도메인 등록 | DNS 레코드 삭제의 명시 승인. 레코드를 먼저 지우고 Vercel 도메인을 지운다(순서가 바뀌면 남은 CNAME을 남이 가져갈 수 있다) | 대기 |
| Supabase `toonspectrum-collaboration` 정리 | 데이터 삭제라 소유자가 대시보드에서 직접 삭제(또는 일시정지) | 대기 |
| Neon `toonspectrum-production` | 소유자가 Neon 사용을 중단하며 2026-10-22에 삭제. 복구하지 않는다 | **완료** |
| 비소유 런타임 역할(선택지 A) | onpod 지원 문의(`support@onpod.ai`). 공식 운영 전 강화 과제 | 대기 |
| onpod 전권 토큰 → 범위·만료 키 | 2026-11-16 CI 위임 키 분리 후, 2026-12-08 새 canonical `toonstudio-api` 범위의 배포 키로 로컬 0600 저장소와 GitHub `production-deploy`의 `ONPOD_DEPLOY_TOKEN` 동기화. 로컬 CLI 전권 키(`ONPOD_TOKEN`)는 로컬 전용으로 유지 | **완료**(2026-12-08, 전환 대상 범위 재발급·동기화) |
| 클라우드 무(無)-로컬-env 배포용 Cloudflare 토큰 | GitHub `production-deploy` Environment에 `CLOUDFLARE_API_TOKEN`(Workers Scripts:Edit + Workers R2 Storage:Edit) 1회 등록(`pnpm run deploy:auth -- --set-cloudflare-token --sync-github`) | 대기(로컬은 Wrangler OAuth 사용 중, 부모 셸 옛 토큰은 401 확인) |
| API 메모리 장애 후 사양 | 2026-12-02 OOM 뒤 사용하던 Pro에서 2026-12-08 별도 Standard 앱으로 name·slug 인계. 기존 Pro는 pause로 보관 | **current** — Standard 초기 준비성·인증 확인, 장시간 용량 검증 미완료 |
| Standard 1 vCPU·2 GiB 비용 최적화 | 사전 오픈 상태에서 소유자의 우선 전환 지시로 2026-12-08 적용. 현재 Standard의 Pro 상향 옵션 확인, 실제 복귀와 장시간 부하 검증은 별도(4.1절) | **current** — 적용·초기 확인 완료, 300분·24시간·7일 검증 미완료 |
| 보관 Pro 보존 기한 | 4.2절의 데이터 디스크 부재·정지 시각을 기준으로 자동 삭제 적용·예외·실제 기한을 7일 관찰 종료 전에 확인한다 | 미확인 — 2026-12-15 12:06:19 KST는 정책상 7일 경과 시각이며 삭제 예약 확인값이 아님 |
| DB 백업 복원 검증 | PITR·스냅숏 설정 및 읽기 전용 원장 감사와 별개로 복원 성공·데이터 일치·DB RTO/RPO를 검증한다 | 미검증 |
| `AGENTS.md` 8절·`deploy/STANDING_APPROVAL.json`·`deploy/DEPLOY_MANIFEST.json`에 onpod 비파괴 운영 상시 승인 반영 | 2026-12-02 소유자 지시로 `onpod-core-api-image-deploy`·`onpod-core-api-plan-optimization`·`onpod-core-api-env-sync` 편입 및 퇴역 `render-core-api-image-deploy` 제거 | **완료**(2026-12-02) |
| 0093 마이그레이션의 비한정 CREATE(7.2절) 수정 | 소유자 승인된 새 forward 마이그레이션 또는 파일 수정. [음성 메모 백업·복원 복구 절차](studio-review-voice-note-backup-repair.md) 참조 | 대기 |
| 운영 DB 마이그레이션·진단 워크플로 대상 | 현역 `cloud-production-deploy.yml`·`scripts/cloud-deploy-onpod.mjs`의 onpod 추가형 적용과 `onpod-admin-readonly-audit.yml` 결과 확인. 과거 Neon·Supabase 대상 워크플로를 현재 DB에 실행하지 않는다 | **current** — 2026-12-04 적용·읽기 전용 감사 확인, 과거 경로 정리는 별도 |
| ₩0 Onpod Free(512 MiB · 30분 유휴 절전) 전환 준비성 | API 320 MiB 힙 상한 + 바이트 스캔·지연 카탈로그(`CATALOG_LOAD_MODE=lazy`) + Cloudflare 엣지 서킷 브레이커·정적 스냅샷 확장 + Workers AI 무료 오프로드 코드 반영 완료(`2026-12-14`). 격리 Free 팟 512 MiB 실측·엣지 재배포·승인은 별도 | **target** — 저장소 준비 완료, 운영 플랜 전환·실측 미적용 |

## 9. 변경 이력

- 2026-12-14: ₩0 Onpod Free(512 MiB RAM · 30분 유휴 절전) 대비를 위한 저장소 구현을 7.5절과 8절에 `target` 항목으로 추가했다(`NODE_OPTIONS=--max-old-space-size=320`, 바이트 스캔 카탈로그 로더·지연 보조 인덱스·옵트인 `CATALOG_LOAD_MODE=lazy`, Cloudflare Worker 서킷 브레이커·정적 스냅샷 확장·무료 Workers AI 오프로드). 운영 `toonstudio-api`는 여전히 Standard(always-on)이며 실제 플랜 변경·운영 배포는 수행하지 않았다.

- 2026-12-08: 17:00~17:01 KST 읽기 전용 Standard·DB·보관 Pro 관측을 4.2절에 추가했다. 약 5시간 표본과 장시간 검증을 구분하고 보관 Pro의 자동 삭제 정책 적용·기한, 디스크/비용 해석의 미확인을 기록했다. API 자원 복귀와 DB·데이터 복구를 분리했으며 운영 변경·부하 시험·복원은 수행하지 않았다.

- 2026-12-07: Cloudflare Worker 에지 캐시(공개 읽기 라우트 정책 확장·OG 크롤러 캐싱·immutable R2 `caches.default`), 읽기/대용량 미러 env 계약(`PUBLIC_READ_API_ORIGINS`·`LARGE_ASSET_ORIGIN`), `upstash-rest-cache.ts` 기반 SAML 재생 방지 및 세션 무효화 워터마크 분산 조정 계층을 코드 기준으로 7.5절에 기록했다 [저장소: 2026-12-07].
- 2026-12-04: 최신 메인 `1aa32026d922bf7ead8914059254a2f430b278ae`로 동기화하고, 이미 완료된 정본 CI·API 배포를 확인했다. 배포 기록의 추가형 마이그레이션 20건·환경변수 110개 동기화·이미지 교체와 웹·apex 미배포를 구분해 기록했다. 11:04 KST 직접 준비성·기능 상태·출처 인증 점검과 11:06 KST 읽기 전용 원장 감사를 수행했다. 미적용·드리프트·잠금 0 및 TLS 검증 한계를 반영했다. 이번 동기화·문서 갱신에서는 재배포·환경 동기화·플랜·결제·DB 쓰기를 수행하지 않았다 [직접·실행 기록: 4.1절].

- 2026-10-22: 소유자가 도메인만 유지하고 재구축하기로 결정. onpod `toonstudio-db` 생성, 스키마 113개 적용·검증, `toonstudio-api` 병렬 스테이징 배포(DB 준비성 미충족), 웹 셸 프로토타입 측정, 이 문서와 ADR-0030 작성. 컷오버는 하지 않았다.
- 2026-10-23 새벽: Worker→onpod 헤더 체인 실측(임시 Worker 미리보기·에코 앱, 둘 다 삭제)과 클라이언트 IP 전용 헤더 구현·시험, #2419 병합(기본 꺼짐). 단일 소유자 준비성 옵트인 #2420 병합(02:41 KST).
- 2026-10-23 05:14 KST 컷오버: 소유자 일괄 승인(03:55 KST) 뒤 Render 환경변수 백업(04:01), onpod에 설정 병합(04:06), 검증용 자원 정리(04:09: Render 정적 사이트 19개, onpod `ts-web-proto`·정지 팟 2개), main 적색 수리 PR #2426, API 이미지 `4df6d1692` 릴리스와 `toonstudio-api` 교체(준비성 200), Worker `CORE_ORIGIN_SECRET` 교체와 `8d9e24ee` 릴리스(`CORE_API_ORIGIN=https://toonstudio-api.onpod.ai`), 스모크 후 Render `toonspectrum-core-api` 삭제(05:22). API 이미지(`4df6d1692`)와 웹·Worker(`38847c624`)의 SHA가 다른 것은 이미지를 만든 뒤 main에 PR 두 개(#2427 웹 인증, #2425 CI 보안)가 더 병합됐기 때문이다. 두 SHA 사이와 녹색이던 `937d71b16` 이후로 `apps/api` 변경은 없다(`git diff --stat` 비어 있음). Worker 배포 SHA `38847c624`는 core·verify 녹색을 확인했다.
- 2026-10-23 컷오버 뒤 점검(05:15~): 공개 경로 live·ready 200, 능력 11개 모두 `available`, `edgeOriginAuth=enforced`(원점 직접 호출 403), OAuth 시작 4종(Google·GitHub·Kakao·Naver) 302와 www 콜백, DB 읽기·익명 쓰기(page-view 202)·표지 프록시 200, `/studio`의 `crossOriginIsolated=true`, 제품 투어 실재생 게이트(G5-1·G5-2) 전체 통과. 서버 오류 로그 0건, OOM 0건. Apple 로그인은 Render 때와 같이 자격 증명이 없어 꺼져 있다.
- 2026-10-23 05:18 KST: 소유자 요청으로 `blue45f@gmail.com`(새 DB의 첫 계정)을 첫 관리자로 지정했다(`user.role=admin`, `admin_audit_logs`에 `USER_ROLE_CHANGE` 기록). 이메일 기반 관리자 부여는 코드에서 제거됐고 DB 역할만 권한을 정한다.
- 2026-11-16: 로컬 `.env`가 없는 클라우드 환경에서도 수동 승인 배포가 가능하도록 GitHub Actions `production-deploy` Environment(main 브랜치 전용)와 수동 전용 `.github/workflows/cloud-production-deploy.yml`, 동기화·실행 도구(`scripts/setup-deploy-auth.mjs`, `scripts/dispatch-cloud-deploy.mjs`)를 구성했다. `onpod key add --app toonstudio-api --expires-days 90`으로 앱 전용 키(`ONPOD_DEPLOY_TOKEN`, 지문 `b1481287`)를 발급해 로컬 `.env.infrastructure.local`(0600)에 저장하고, 비비밀 Variables 8개(`CLOUDFLARE_ACCOUNT_ID`, `CORE_API_ORIGIN`, `ONPOD_APP_NAME`, 공개 `VITE_*` 5종)와 검증된 Secrets 7개(`ONPOD_DEPLOY_TOKEN`, `ONPOD_API_ENV_JSON` 104개 키·`DATABASE_URL` 제외, `VITE_KAKAO_JAVASCRIPT_KEY`, `CORE_ORIGIN_SECRET`, `NEIS_API_KEY`, `REALTIME_TICKET_SECRET`, `ANALYTICS_RPC_TOKEN`)를 `production-deploy` Environment에 주입했다 [직접: 2026-11-16]. 부모 셸(`~/.zshenv`)의 구 `CLOUDFLARE_API_TOKEN`은 HTTP 401 만료를 확인해 업로드에서 제외했으며, 정적 웹·R2 클라우드 배포만 신규 `CLOUDFLARE_API_TOKEN` 1회 등록을 남겨 두었다.
- 2026-11-22: 저장소의 CI·배포 안전 가드를 보강했다(`56b4c4104a`, `a8c63fa6cc`, `f61b730dbf`, `7341be2725`). 비필수 보조 워크플로 25개를 `push: main`에서 분리해 주간 분산 `schedule`·`workflow_dispatch`로 전환했고, `cloud-production-deploy.yml` 웹 빌드에 `typecheck-shards` 읽기 전용 체크포인트 캐시, `catalog:gen`·`i18n:builtins:gen`에 SHA-256 스킵 캐시(`scripts/lib/static-gen-cache.mjs`), `pnpm run deploy:cloud -- --smart` 변경 영역 자동 선별(`scripts/lib/deploy-change-scope.mjs`), 배포 전 드리프트 검증(`scripts/lib/deploy-preflight-drift.mjs`)과 배포 직후 스모크·안전 롤백 안내 가드(`scripts/verify-production-post-deploy-smoke.mjs`)를 추가했다. 저장소 SQL 마이그레이션 원장은 `0133_production_division_os.sql`까지 133개로 확장되었으며, 이 갱신에서는 운영 배포나 실시간 공급자 조회를 수행하지 않았다 [저장소: 2026-11-22].
- 2026-12-02: 저장소 소유자 지시로 `deploy/STANDING_APPROVAL.json`과 `deploy/DEPLOY_MANIFEST.json`, 배포 안내 정본을 갱신했다. 퇴역한 `render-core-api-image-deploy`를 제거하고 서울 onpod `toonstudio-api` 비파괴 이미지 교체(`onpod-core-api-image-deploy`), 안전 플랜·리소스 최적화(`onpod-core-api-plan-optimization`), 비파괴 추가형 환경변수 동기화(`onpod-core-api-env-sync`, `DATABASE_URL` 보존)를 상시 승인 범위에 편입했다. 치명적 파괴 명령(`--attach-db`·`onpod app rollback`·`onpod app rm`·`onpod db rm`·`--replace-env`·파괴적 DB 마이그레이션) 차단은 그대로 유지했다 [저장소: 2026-12-02].
- 2026-12-03: onpod 읽기 전용 조회로 `toonstudio-api` Pro 2 vCPU·4 GB·single·always-on과 이미지 SHA, Dev PG 17의 공급자 용량 표시 97 GB·연결 한도 30개·확장/백업 설정을 기록했다. 2026-12-02 OOM·상향 이력과 2026-12-03 16:06 KST 메모리 관측을 구분하고 Standard는 미적용 후보로 남겼다. 16:24 KST Cloudflare OAuth 조회 HTTP 200, 16:20~16:26 KST API 준비성 503·스키마 누락, 16:33:42 KST 원장 무결성·잠금 감사를 추가했다. Cloudflare 운영 버전·R2 객체 구성과 과거 DB 체크섬의 2026-10-29 이력은 그대로 보존했다. 무료 신규 배포·환경 세대 롤백 안내를 현행 이미지 지정 교체 절차로 고쳤다. 이 문서 수정과 읽기 전용 점검은 운영 배포·플랜 변경·결제·DB 변경·복원 검증을 뜻하지 않는다 [직접: 2026-12-03 / 저장소: 문서·수명주기 정합성].
