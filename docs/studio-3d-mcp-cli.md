# Studio 3D MCP·CLI 운영 가이드

## 디자인 소재를 준비할 때

상태는 `current`이며 공식 문서 확인일은 2026-12-12이다. 이 절은 저장소에 설정한 도구와 실행 범위를 설명한다. 개인 계정의 연결과 잔액은 실행하는 환경에서 확인해야 한다.

툰스튜디오 설정의 **서비스 연결 → 연결 안내**에서 예시를 선택하면 아래 세 경로로 다시 열 수 있다. 장면을 바꿔도 원고나 계정 정보를 Google로 전송하지 않는다. 외부 서비스에서 로그인할 때는 새 탭에서 주소를 확인한다.

| 작업 | 안내 주소 | 확인할 내용 |
| --- | --- | --- |
| 배경 그림 | `/settings/integrations?view=guide` | Flow의 모델별 이미지 한도와 해상도 |
| 콘티 | `/settings/integrations?view=guide&scene=board` | AI Studio 계정에서 선택한 웹 구독 한도와 API 요금 |
| 영상 | `/settings/integrations?view=guide&scene=motion` | Flow 프로필의 크레딧과 영상 설정에 표시되는 차감량 |

### Codex 프로젝트 설정

Codex가 [신뢰한 프로젝트](https://developers.openai.com/codex/mcp)의 [설정](../.codex/config.toml)을 읽으면 기존 OpenWiki와 함께 다음 서버가 등록된다. 생성, 파일 전송, 다운로드는 이 세 서버에서 허용하지 않는다. 별도 사용자 설정이나 예전 `toonstudio mcp --print-config` 템플릿의 권한은 이 설정과 독립적이다. 같은 제공자의 전체 도구를 중복 등록하지 않는다.

| 등록 이름 | 사용 범위 | 계정 확인 |
| --- | --- | --- |
| `geminiDocs` | [Gemini API 공식 문서](https://ai.google.dev/gemini-api/docs/coding-agents)의 `gemini_search_docs`와 `gemini_get_doc` | 공개 서버이며 검색어에 원고나 개인정보를 포함하지 않는다. |
| `meshy_balance` | [Meshy 원격 MCP](https://docs.meshy.ai/en/api/remote-mcp)의 무료 `get_balance`만 허용 | 본인 계정으로 `codex mcp login meshy_balance`를 마친 뒤 잔액 조회만 승인한다. |
| `tripo_studio` | [Tripo Studio MCP](https://github.com/Tripo-Developer/Tripo-Studio-MCP/blob/main/INSTALL.md) 연결 상태 확인 | 본인 계정으로 `codex mcp login tripo_studio`를 진행한다. 문서로 확인한 무료 잔액 도구가 없어 허용 목록을 비웠다. 잔액은 [Studio](https://studio.tripo3d.ai/)에서 확인한다. |

저장소를 연 새 Codex 세션에서 `/mcp`로 서버와 허용 도구를 확인한다. 현재 계정의 OAuth 승인이 필요하면 해당 서비스에서 직접 진행한다. 기존 연결을 해제하거나 키를 만들 필요가 없다. 설정을 되돌리려면 이 세 서버 항목만 제거하고 OpenWiki 구역을 보존한다.

### 오프라인 작업

저장소 루트에서 Node.js 24로 실행한다. 명령은 외부 도구를 설치하지 않는다. 첫 줄은 실행 파일을 찾고 둘째 줄은 항구에서 원고를 문 갈매기와 주황 바람막이 작가를 소재로 그림, 움직임, 소품, 검토 지시문을 보여 준다.

```sh
node packages/toonstudio-cli/bin/toonstudio.mjs design-tools
node packages/toonstudio-cli/bin/toonstudio.mjs design-tools --brief
node packages/toonstudio-cli/bin/toonstudio.mjs design-tools --image-dry-run --model gemini-nano-banana-3
node packages/toonstudio-cli/bin/toonstudio.mjs design-tools --video-dry-run --model gemini-omni-1.2-flash
pnpm run tripo3d -- plan --prompt "A painted low-poly fishing boat with an orange lifebuoy"
```

세 번째 명령은 설치된 [공식 Gemini API CLI](https://ai.google.dev/gemini-api/docs/cli)의 `gemini-api image`를 사용한다. [Nano Banana 3](https://ai.google.dev/gemini-api/docs/image-generation)의 [API 무료 구간](https://ai.google.dev/gemini-api/docs/pricing#gemini-nano-banana-3)은 없다. `--dry-run`을 고정하고 요청 대상을 예약 도메인 `preview.invalid`로 지정한다. 빈 홈 디렉터리에서 계정 키를 전달하지 않고 합성 장면, 모델 ID, 가로세로 비율 16:9, 크기 1K가 요청에 남는지만 검사한다. 성공해도 이미지 파일이 생기지 않으며 계정 권한이나 모델의 실제 응답을 검증하지 않는다.

네 번째 명령은 같은 도구의 [영상 요청 규격](https://github.com/google-gemini/gemini-api-cli/blob/7e617922ddb7ffad82b7d272f94967b4dc08b437/internal/cli/agent/intent_video.go)에 맞춰 16:9, 720p에서 갈매기와 종이가 움직이는 장면을 연습한다. 모델, 합성 예시, 영상 형식과 비동기 처리 설정을 대조한 뒤 끝낸다. 그림과 같은 방식으로 `--dry-run`과 예약 주소를 고정한다. [동영상 API는 결제 계정이 필요하다](https://github.com/google-gemini/gemini-api-cli/blob/7e617922ddb7ffad82b7d272f94967b4dc08b437/README.md). 이 점검에서는 영상 생성, 결과 조회, 다운로드를 실행하지 않는다. Flow에서 쓸 수 있는 크레딧도 확인하거나 차감하지 않는다.

마지막 줄은 저장소 의존성이 준비된 환경에서 Tripo 제작 계획과 추정 비용만 계산한다. 이 `plan` 명령은 계정이나 원고 파일을 열지 않는다. 예상 비용은 무료 사용 증빙으로 쓸 수 없다. 실제로 배포할 소재는 제공자의 출력물 라이선스와 상업적 사용 권리도 따로 확인한다.

### 계정 없이 연결 방식 검증하기

[연동 검사](../.github/workflows/integration-runtime-connectors.yml)는 [공식 배포본 v0.7.0](https://github.com/google-gemini/gemini-api-cli/releases/tag/v0.7.0)의 해시를 대조한 뒤 임시 폴더에서 실행한다. 빈 홈 폴더에 인증 설정이 없는지 확인하고 위 예시 두 개의 요청 형식을 검사한다. 이 결과로 개인 계정의 로그인 상태나 잔액을 판단할 수 없다. 별도로 공식 문서 MCP에 공개 도구 목록을 요청한다. 문서 서버에 닿지 않으면 경고를 표시하고 계정과 생성 서비스는 호출하지 않는다.

[툰스튜디오의 Google 연결 안내 화면](design/ink-tide-20261212/google-guide.webp)에서 배경·콘티·영상을 선택하면 작업에 맞는 확인 위치가 바뀐다.

### Google 구독 범위 확인

저장소 루트에서 Node.js 24로 실행한다. 아래 두 명령은 인터넷 연결 없이 쓸 수 있다. 브라우저를 열거나 로그인하지 않으며, 링크는 본인 계정에서 직접 확인할 때 사용한다.

```sh
node packages/toonstudio-cli/bin/toonstudio.mjs design-tools --check flow
node packages/toonstudio-cli/bin/toonstudio.mjs design-tools --check ai-studio
```

**Flow** 명령은 공개 한도표만 보여 준다. [2026-12-12 공식 이미지 안내](https://support.google.com/flow/answer/16729550?hl=ko#imagequotas)에 따르면 이미지 생성과 업스케일은 0크레딧이며 해당 모델로 처음 생성한 뒤 24시간마다 한도가 갱신된다. 아래는 Nano Banana 3의 일일 최대 생성 수다.

| 해상도 | 미구독 | Plus·Pro | Ultra |
| --- | --- | --- | --- |
| 기본 1K | 20장 | 150장 | 600장 |
| 기본 2K | 사용 불가 | 75장 | 300장 |

[동영상에 쓰는 Flow 크레딧](https://support.google.com/flow/answer/16526234?hl=ko)은 매일 50개이며, 월 추가분은 Plus 200개, Pro 1,000개, Ultra 5x 10,000개, Ultra 20x 25,000개다. [Flow](https://labs.google/fx/tools/flow) 오른쪽 위 프로필에서 잔액을 확인한다. 구독자는 [활동 내역](https://one.google.com/ai/activity)에서 갱신일도 볼 수 있다. 생성 전 입력창 설정에서 모델과 현재 비용을 확인한다. 이 문서 확인일 기준으로 Flow 웹 계정의 로그인과 잔액을 조회하는 공식 MCP나 CLI는 확인되지 않았다.

**AI Studio** 명령은 설치된 [공식 Gemini API CLI](https://ai.google.dev/gemini-api/docs/cli)의 [`whoami`](https://github.com/google-gemini/gemini-api-cli/blob/main/internal/cli/whoami.go)를 오프라인으로 실행한다. `localCredentialConfigured`는 기존 로컬 설정 파일에 인증 정보가 있는지만 나타낸다. 환경 변수의 키와 운영체제의 키 저장소를 제외하므로 `false`여도 웹에서는 로그인된 상태일 수 있다. 설치 누락이나 확인 실패 시 결과는 `null`이고 확인 링크는 남는다.

[AI Studio](https://aistudio.google.com/) 계정 메뉴에서 [구독 혜택](https://ai.google.dev/gemini-api/docs/google-ai-plans)을 확인한다. 개인 AI Pro에는 웹에서 Nano Banana 3 사용이 포함된다. 추가 비용 없이 그림을 만들려면 구독 한도가 선택됐는지 확인하고 유료 키 전환이나 충전을 요구하면 중단한다. [API 크레딧·만료일](https://aistudio.google.com/billing)과 [프로젝트별 요청 한도](https://aistudio.google.com/rate-limit?timeRange=last-28-days)는 웹 구독 및 Flow 잔액과 별개다.

두 명령에서 `ok`는 안내 출력이나 설정 점검 성공 여부다. 실제 웹 로그인, 개인 한도와 잔액은 미확인으로 남긴다. `ai-credits`의 Flow `ready`도 로컬 도구나 환경 설정 유무만 나타낸다. Gemini 문서 MCP는 문서만 검색·열람한다.

### 연결 및 잔액 확인

확인하고자 하는 항목만 실행한다. 문서 서버에는 초기화와 도구 목록 요청만 보낸다. 나머지는 각 도구에 저장된 기존 로그인을 사용한다. API 키 환경변수, 명령 출력 원문과 공급자의 오류 원문은 전달하거나 기록하지 않는다.

```sh
node packages/toonstudio-cli/bin/toonstudio.mjs design-tools --check gemini-docs
node packages/toonstudio-cli/bin/toonstudio.mjs design-tools --check flow-credits
node packages/toonstudio-cli/bin/toonstudio.mjs design-tools --check claude
node packages/toonstudio-cli/bin/toonstudio.mjs design-tools --check meshy
node packages/toonstudio-cli/bin/toonstudio.mjs design-tools --check tripo
```

**Flow 영상 잔액**은 [독립 도구 gflow](https://github.com/ffroliva/gflow-cli/blob/v0.115.0/docs/USAGE.md#gflow-credits)를 이미 신뢰하고 기본 프로필에 로그인한 환경에서 조회한다. 일반 Chrome의 Google 로그인과 gflow의 프로필은 서로 다를 수 있다.

- `--check flow`는 오프라인 안내다. `--check flow-credits`만 기본 프로필에서 `gflow credits user --json`을 실행한다. 잔액이 0이어도 정상 응답이면 확인된 값이다. 구독 여부, 무료분, 이미지 잔여량은 알 수 없다. gflow가 직접 조회할 수 없으면 해당 프로필의 브라우저를 열 수 있다. 로그인 갱신, 다른 계정 조회, 생성은 요청하지 않는다.
- [.codex/config.toml](../.codex/config.toml)의 선택 연결은 [gflow MCP](https://github.com/ffroliva/gflow-cli/blob/v0.115.0/docs/MCP.md)를 `--no-spend`로 시작하고 `gflow_auth_status`와 `gflow_get_credits`만 노출한다. 승인 전 기본 프로필 이외의 계정이나 갱신 인자가 없는지 확인한다. MCP 원본 응답에는 계정 이름이나 이메일이 포함될 수 있다. 숫자만 필요한 경우 위 툰스튜디오 명령을 쓰면 개인 식별자는 출력하지 않는다.
- 예고편에서 복사하는 명령 묶음은 툰스튜디오 CLI의 잔액 조회만 실행한다. 생성과 다운로드는 주석으로 제공한다. 캐릭터 생성은 참조 이미지를 두 번 만들 수 있다. 잔액이 보이더라도 각 요청이 무료라는 보장은 없다.
- [Claude Code](https://code.claude.com/docs/en/cli-reference)는 `claude auth status`로 로그인 상태만 확인한다. [Anthropic API 프로모션 크레딧](engineering/claude-api-experiments.md)은 Console 조직별로 지급·만료 여부를 확인한다.
- [Meshy CLI](https://docs.meshy.ai/en/api/cli)는 `meshy balance get`으로 [현재 잔액](https://docs.meshy.ai/en/api/v2/balance)을 조회한다. 잔액에는 선불 구매분도 포함될 수 있다.
- [Tripo CLI](https://www.npmjs.com/package/tripo-cli)는 `tripo balance`로 개발자 지갑만 조회한다. [Studio와 개발자 지갑의 구분](https://www.tripo3d.ai/help/mcp/how-do-credits-work-with-tripo-studio-mcp)에 따라 이 숫자를 Studio의 무료 잔액으로 합산하지 않는다.

`generationAllowed`는 항상 `false`다. 잔액 `0`은 조회된 값이고 `null`은 미확인이다. 요청한 확인에 성공하면 종료 코드 0, 실행 파일 누락·인증 실패·응답 오류는 1, 지원하지 않는 인자는 2를 반환한다. 실패하면 기존 로그인과 도구 버전을 확인한다. 다른 제공자로 재시도하지 않는다.

저장소 테스트는 `pnpm exec vitest run packages/toonstudio-cli/src/cli.test.mjs scripts/tripo3d-cli.test.ts`로 실행한다. 문서 서버와 계정 응답을 대체해 실제 잔액에 영향을 주지 않는다.

## 이전 Codex 연결 기록

아래는 `legacy exception`으로 보존한 2026-12-03 기준의 개인 설정 예시다. 위의 조회 전용 프로젝트 설정에서는 실행하지 않는다.

### Tripo Studio

Codex를 실행할 환경의 터미널에서 공식 원격 MCP를 등록한 뒤 브라우저에서 본인의 Studio 계정으로 승인한다. API 키와 고정 콜백 포트는 필요하지 않다.

```sh
codex mcp add tripo --url https://msapi.tripo3d.ai/mcp
codex mcp login tripo
```

이미 같은 주소가 등록돼 있으면 로그인부터 진행한다. 원격 터미널에서는 `codex mcp login tripo --no-browser`가 표시하는 안내를 따른다. 승인이 끝나면 같은 환경에서 Studio의 도구 목록을 조회해 연결을 확인한다. 모델 생성에는 Studio 계정의 크레딧이 적용된다. [공식 Codex 설치 안내](https://github.com/Tripo-Developer/Tripo-Studio-MCP/blob/main/INSTALL.md) · [Tripo Studio MCP 가이드](https://www.tripo3d.ai/help/mcp/getting-started-with-tripo-studio-mcp)

별도로 설치한 개발자용 stdio 서버 `tripo-api`(tripo-cli 0.11.4)에서는 26개 도구와 `tripo_plan`, 생성 요청의 `dry_run`까지 확인했다. 이 개발자 서버에서 실제 지갑 조회에는 별도 인증이 필요했다.

### Meshy

공식 stdio 서버에 기존 `MESHY_API_KEY`를 로컬 비밀 설정에서 주입한다. Codex 사용자 설정의 예시는 아래와 같다.

```toml
[mcp_servers.meshy]
command = "npx"
args = ["--yes", "@meshy-ai/meshy-mcp-server@0.6.13"]
env_vars = ["MESHY_API_KEY"]
```

2026-12-03 공식 MCP 도구 28개를 조회하고 계정 잔액 및 소품 콘셉트 이미지 1건 생성을 확인했다. 이 호출은 3크레딧을 사용했다. 콘셉트 이미지를 3D 배포 자산으로 채택하지 않았다. [Meshy 공식 MCP](https://github.com/meshy-dev/meshy-mcp-server)

#### 2026-12-07 V2 전환 상태

상태는 `migration`이다. `toonstudio mcp --print-config`는 위와 같은 공식 패키지 `@meshy-ai/meshy-mcp-server@0.6.13`을 고정하고 `MESHY_API_KEY` 환경변수 자리표시자만 출력한다. 이 명령은 설정 템플릿을 만들며 기존 클라이언트 설정을 수정하거나 MCP 서버를 실행하지 않는다.

패키지 설정을 맞춘 것만으로 MCP의 V2 전환이 완료되지는 않는다. 공식 `0.6.13` 소스에는 Text-to-3D의 `mode: preview/refine`, Image-to-3D와 Multi-Image-to-3D의 V1 경로, 종류별 기존 작업 조회 경로가 남아 있다. ToonStudio API 프로바이더의 V2 전환과 별도로 추적한다. [고정 버전의 생성 코드](https://github.com/meshy-dev/meshy-mcp-server/blob/v0.6.13/src/tools/generation.ts) · [고정 버전의 조회 경로](https://github.com/meshy-dev/meshy-mcp-server/blob/v0.6.13/src/utils/endpoints.ts)

2027-03-15 기존 API 종료 전 완료 기준은 공식 MCP의 V2 지원 릴리스 확인, 고정 버전 갱신, 각 클라이언트의 실제 설정 반영, 도구 목록과 생성·통합 작업 조회의 검증 증거 확보다. 현재 수정은 설정 출력의 패키지 불일치만 해소하며, 실제 MCP 재연결과 유료 생성 검증은 수행하지 않는다. [Meshy 공식 V2 전환 안내](https://docs.meshy.ai/en/api/migrate-to-v2)

## 2026-10-26 로컬 제작 환경 기록

상태는 `legacy exception`이다. 표의 잔액과 도구 수는 당시 환경에서 관찰한 값이다.

| 공급자 | 공식 자동화 경로 | 로컬 연결 | 무료 생성 판단 | ToonStudio 반영 |
|---|---|---|---|---|
| Tripo | 공식 `tripo-cli` (`tripo` / `tripo mcp`), 공식 Blender MCP (`tripo-mcp`), 공식 Blender add-on, Python SDK/API | `tripo-cli` v0.7.3 + `tripo3d`/`tripo-cli` MCP (Codex·Claude·Gemini·Cursor) + Blender 5.2 add-on 연결 | 결제수단 없는 600-credit API wallet에서 가능 (2026-10-26 기준 잔액 0 확인) | 당시 환경 에셋 10종을 검수했다. 해당 팩은 이후 공개 번들에서 퇴역했다. |
| Meshy | 공식 `meshy-cli`, 공식 MCP/API | CLI OAuth + 잔액 180 확인, MCP launcher·서버 등록(키 대기) | free plan API task 거부가 보고된 바 있음. 생성 전 balance/cost 확인 | MCP 키 등록 후 도구 목록으로 연결 확인 예정 |
| Hyper3D/Rodin | API + Blender 내장 연동 | CLI 생성·self-test 통과, MCP는 Blender 내장 경로(키 대기) | 공개 API는 유료 Business 경로라 zero-cost 보장 불가 | 키 등록 전까지 생성 없음. `--confirm` 없이 전송 불가 |
| Sloyd | API | 연결하지 않음 | 결제수단과 선불 크레딧이 필요하고 auto-recharge 경로가 있음 | 제외 |
| 3D AI Studio | API | 연결하지 않음 | API 사용 전 선불 구매가 필요함 | 제외 |
| Womp, Masterpiece X | 웹 생성 | 공식 MCP/CLI를 확인하지 못함 | 웹 무료 범위만 존재 | 자동화 연결 제외 |

유료 업그레이드, 카드 등록, 선불 구매, 자동 충전은 수행하지 않는다. 무료 한도가 서버 측에서 거부되면 생성 작업을 중단하고 웹 무료 이용과 API 자동화를 혼동하지 않는다.

## Tripo MCP·CLI

공식 소스는 사용자 로컬 도구 디렉터리에 설치하고, 저장소에는 공급자 코드를 복제하지 않는다.

- 공식 CLI (`tripo-cli` v0.7.3): `~/.local/bin/tripo` (`~/.local/bin/toonspectrum-tripo` 래퍼 → Node 24 전역 `tripo-cli`)
- 공식 CLI 내장 MCP (`tripo mcp`): `~/.local/bin/toonspectrum-tripo-cli-mcp` (`tripo_make`, `tripo_task_get`, `tripo_task_wait`, `tripo_balance`, `tripo_history` 5개 도구)
- 공식 Blender MCP (`tripo-mcp` v0.1.2): `~/.local/bin/tripo-mcp` (source: `~/.local/share/toonstudio-tools/tripo-mcp`)
- Blender add-on source: `~/.local/share/toonstudio-tools/tripo-blender-addon`
- Blender MCP credential-safe launcher: `~/.local/bin/toonspectrum-tripo-mcp` (구 문서명의 `toonstudio-tripo-mcp`는 오기)
- ignored credential: `~/WebstormProjects/toonstudio/.env.infrastructure.local` 및 `~/WebstormProjects/toonstudio/.env.local`의 `TRIPO_API_KEY`, `~/.tripo/config.json` (mode `0600`)
- Blender encrypted credential: Blender 5.2 add-on의 `api_key.enc`

Codex·Claude Desktop·Claude Code·Gemini·Cursor에 `tripo3d`(Blender MCP 16개 도구)와 `tripo-cli`(단독 V3 API MCP 5개 도구) stdio 서버가 등록되어 있다. 설정 파일에는 키를 직접 넣지 않고 launcher가 mode `0600`인 `.env.infrastructure.local`(또는 `.env.local`)을 읽는다. launcher 자체는 mode `0700`이다.

연결 확인은 모델을 생성하지 않는 `tripo doctor --json`, `tripo balance --json`, 저장소 내장 `pnpm run tripo3d:check` 및 MCP 도구 목록 조회(`tools/list`)로 수행한다. 2026-10-26 기준 `tripo3d` 16개 도구와 `tripo-cli` 5개 도구 응답 및 `openapi.tripo3d.ai` 연결을 확인했다. 실제 생성 전에는 공급자 balance를 읽고, 예상 credit cost가 남은 wallet을 넘으면 요청을 보내지 않는다.

### 저장소 내재화 CLI · API 프로바이더 · 3D 워크벤치 (2026-10-26 ~ 2026-10-27 REA 역공학 반영)

- **저장소 전용 CLI**: `pnpm run tripo3d` (`scripts/tripo3d-cli.mts`, `scripts/lib/tripo3d-catalog.mts`, `scripts/lib/tripo3d-ecosystem-catalog.mts`, `scripts/lib/tripo3d-runtime.mts`)
  - `doctor --check`: 로컬 `.env.infrastructure.local` / `~/.tripo/config.json` / MCP 런처 점검(비밀값 비노출)
  - `catalog` / `ecosystem`: 8종 생성 엔드포인트(`/v3/generation/*`), 12종 후처리 체인(`/v3/postprocess/*`, `/v3/mesh/edit`, `/v3/scene/smartsegment`), `studio.tripo3d.ai` 12개 웹 워크스페이스(`H3.1` ~1.75M Tri HD, `Smart Mesh P2.0`, `Smart UV` 80k Tri / 40k Quad 상한, `Magic Brush` 국소 텍스처 인페인팅, `Text-to-Motion`), 오류 코드 카탈로그(`2000`~`2018`), 경쟁사 REA 벤치마크 출력
  - `plan` / `make`: `H3.1-20260901` / `v3.1-20260211` / `P1-20260311`(네이티브 삼각 로우폴리) / `P2-20260801`(쿼드 로우폴리 + 로컬 BBox 리두) 자동 라우팅, P1 비호환 파라미터 자동 제거, `segment -> complete` 및 `rig -> retarget` 체인 검증, 비-바이페드 골격(`quadruped`, `hexapod`, `octopod`, `serpentine`, `aquatic`) 모션 프리셋 자동 스왑, Blender 5비율 T/A-Pose 접미사 생성
  - `lint-glb` / `extrude-plan` / `validate-vrm` / `bang-plan`: GLBForge 17-Rule 성능 예산(`mobile-hero`, `desktop-hero`, `product-configurator`, `webtoon-scene-cluster`) 진단, 2D→3D EDT 부조/간판/굿즈 압출 플래너(`enamel`, `chrome`, `rubber`, `neon`, `acrylic`), VRM 0.x(17본)/1.0(15본) 검증기, Hyper3D Rodin Deemos BANG 파츠 분해 플래너
  - `balance` / `status` / `wait`: 지갑 잔액 조회 및 2초→5초→10초 적응형 폴링
- **Core API 프로바이더**: `apps/api/src/modules/studio-ai/studio-tripo3d-provider.ts` (`providerId: "tripo-3d"`, `H3.1-20260901`/`v3.1-20260211`/`P1-20260311`/`P2-20260801` 지원, `Studio3dGenerationService` 통합, STS 이미지 업로드 토큰 발급, 크레딧 소진 코드 `2010`/HTTP `402` 감지, GLB 바이너리 검증)
- **프론트엔드 3D 워크벤치 · 3D 데생인형 · 캐릭터 랩**:
  - `apps/web/src/domains/creator/scene-3d/StudioGen3dFeatureWorkbench.tsx` 및 `studio-gen3d-feature-engine.ts`: Tripo Studio 12-Workspace 허브(`H3.1`, `Smart Mesh P2.0`, `Smart UV`, `Magic Brush`, `Text-to-Motion`), GLBForge 17-Rule 린터 & 2D→3D 웹툰 간판/아크릴/네온 부조 압출기, Meshy 7(`meshy-t2` Smart Topology) & 7종 크리에이티브 랩 굿즈 빌더, Hyper3D Rodin 7-Tool MCP & Deemos BANG 파츠 분해기
  - `apps/web/src/domains/creator/scene-3d/StudioMannequinPoserPanel.tsx`: Tripo 5비율 T/A-Pose 보정, Text-to-Motion 액션 프리셋, VRM 4-View 카메라 프레이밍(`front`, `three_quarter`, `side`, `face`) + 웹툰 앵글, Blend-AI 실측 스케일 기준선(성인 1.75m / 눈높이 1.6m / 방문 2.1m / 책상 0.75m) 및 3점 조명 비율(`3:1:1.5`) 원클릭 동기화
  - `apps/character-lab`: VRM 0.x/1.0 & VRMA 패키지 진단, 4-View 카메라 프레이밍, 포즈/표정 빠른 검색·필터 및 턴어라운드 시트 익스포트 편의성 강화

## Meshy · GLBForge · VRM Toolkit · Blend-AI MCP·CLI

- **Meshy CLI & MCP**: `meshy`/`meshy-cli` (`meshy auth status`, `meshy api GET /balance`). 2026-10-27 기준 잔액 160(`monthly_credits: 100`, `permanent_credits: 60`)을 확인했으나 무료 플랜 API 태스크 생성이 서버 측에서 `402 NoMorePendingTasks`로 차단되어 있어 정책에 따라 즉시 중단했다. 공식 MCP(`@meshy-ai/meshy-mcp-server@0.5.2`)는 `meshy-7`, `meshy-t1`/`meshy-t2`(Smart Topology), 7종 크리에이티브 랩 상품, 8종 멀티컬러 슬라이서를 제공한다.
- **GLBForge MCP (`@glbforge/mcp@0.4.1` / `@glbforge/core@0.4.0`)**: 11개 도구(`list_profiles`, `analyze_glb`, `audit_directory`, `optimize_glb`, `extrude_image`, `export_stl` 등). 3종 성능 프로파일, 17개 린트 규칙, 8단계 Meshopt+WebP 최적화, 2D→3D EDT 부조 압출을 지원한다.
- **VRM Toolkit MCP (`vrm-toolkit-mcp@0.1.1`)**: `vrm_inspect`, `vrm_validate`, `vrm_compare`, `vrm_render_preview` 4개 도구. VRM 0.x(17 필수 본) / VRM 1.0(15 필수 본) 및 VRMA 애니메이션 트랙·표정·메타데이터·예산 검증을 수행한다.
- **Blend-AI MCP (`blend-ai`)**: 175개 Blender 제어 도구(`analyze_mesh_quality`, `create_light_rig`, `smart_uv_project` 등). 실측 미터 스케일 및 3점 조명(`Key:Fill:Rim = 3:1:1.5`) 기준을 제공한다.
- **Hyper3D Rodin CLI·MCP (`@hyper3d/cli`)**: 공식 원격 MCP 엔드포인트(`https://api.hyper3d.com/api/mcp`, 7개 도구: `rodin_create_uploads`, `rodin_import_images`, `rodin_generate`, `rodin_generate_bang`, `rodin_get_status`, `rodin_wait`, `rodin_get_result`) 및 로컬 `~/.local/bin/toonspectrum-hyper3d` 래퍼를 지원한다.

## 생성 프로필

MCP Free Environment Pack v1은 다음 프로필을 사용했다.

- provider model: `v3.0-20250812`
- geometry quality: `detailed`
- texture quality: `detailed`
- PBR: enabled
- face ceiling: 40,000
- auto size: enabled
- cost: 50 promotional credits per model
- batch: 12 models, 600 promotional credits total
- payment method: none

생성 결과는 원격 만료 URL에 의존하지 않도록 즉시 로컬 GLB로 내려받는다. 배포 전에 Blender 5.2에서 실제 미터 스케일, 원점, 바닥, 텍스처 크기, 카메라 프리뷰를 정규화하고 glTF-Transform으로 Meshopt와 WebP를 적용한다.

## 퇴역한 배경 팩의 구성

과거 경로는 다음과 같다. `apps/web/public/assets/3d/environments/mcp-free-v1/`

- 동네 버스 정류장
- 한국 학교 정문
- 학교 옥상 계단실
- 골목 포장마차 카트
- 원룸 가구 클러스터
- 아파트 공동현관
- 한옥 안마당 대문
- 편의점 집기 클러스터
- 동네 지구대 외관
- 한강 공원 쉼터

각 GLB는 자체 포함 파일이며 외부 runtime URI가 없다. 최종 파일은 약 0.4–0.6 MiB, 3개의 1024px PBR WebP 텍스처, 40,000개 이하 삼각형, 단일 draw call을 목표로 한다. 960×720 대표 썸네일과 로컬 전·후면 검수 렌더를 사용한다.

## 권리 경계

무료 지갑으로 생성한 배경 팩은 비상업용 출력의 권리 제한 때문에 공개 번들에서 제거했다. 기존 원고의 배경 참조는 자체 제작한 CC0 팩 `authored-v1`로 해석한다. 현재 회귀 검사는 구형 바이너리의 부재와 대체 에셋의 출처를 확인한다. [현재 배경 팩 검증](../apps/web/src/domains/creator/bg3d/studio-bg3d-environment-mcp-free-v1.test.ts)

- Terms: https://www.tripo3d.ai/terms
- Official MCP: https://github.com/VAST-AI-Research/tripo-mcp
- Official Blender add-on: https://github.com/VAST-AI-Research/tripo-3d-for-blender

## 재현·검증

- Blender normalization and QA: `scripts/blender/process_tripo_mcp_environment_pack_v1.py`
- Manifest builder: `scripts/build_tripo_mcp_environment_manifest_v1.py`
- Runtime and rights regression: `studio-bg3d-environment-mcp-free-v1.test.ts`

검증 항목은 실제 SHA-256, 파일 크기, glTF 2.0 구조, Meshopt/WebP extension topology, embedded image dimensions, mobile budget, 외부 URI 부재, root provenance, billing receipt, rights projection, thumbnail hash를 포함한다.
