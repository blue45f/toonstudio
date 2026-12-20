---
name: toonstudio-creator
description: ToonStudio MCP 서버(49종 표준 툴 · AI 14모드 · Resources 4 · Prompts 4)와 통합 CLI로 웹툰 기획·콘티·3D/VRM·2D 작화·분업·글로벌 외주·6대 플랫폼 프리플라이트·C2PA 저작권 증빙·OSMU IP 확장을 ₩0 무과금 안전 가드레일 안에서 자동화하는 공식 스킬입니다.
version: 2.4.0
metadata:
  author: ToonStudio
  pluginId: toonstudio.official-mcp-pack
  mcpServer: toonstudio
  protocolVersion: "2024-11-05"
  zeroBillGuard: true
---

# ToonStudio 공식 에이전트 스킬 (`toonstudio-creator`)

이 스킬은 **Claude Code · Cursor · Gemini CLI · Codex · Antigravity** 등 외부 AI 에이전트가 ToonStudio MCP 서버(49종 표준 툴 · AI 14모드 · Resources 4 · Prompts 4)와 CLI를 일관된 표준 절차로 다루도록 설계된 공식 운영 가이드다.

## 1. 핵심 안전 원칙 (항상 준수)

1. **유료 과금 ₩0 Fail-Closed**: 모든 AI 조회·보조 도구는 `TOONSTUDIO_ZERO_BILL_GUARD=1`, 무료 안전 할당량(90% 차단선), 로컬 결정론 폴백 안에서만 동작한다. 유료 모델 자동 전환을 요구하지 않는다.
2. **시크릿 출력 금지**: API 키, 토큰, 계정 ID, 개인키를 명령 인자·로그·문서·매니페스트에 절대 출력하거나 저장하지 않는다.
3. **Rights BOM 우선 게이트**: 상업 연재 출고 전 `studio.export.preflight_check`, `toonstudio_preflight_6platforms`, `toonstudio_ai_qa_compliance_scan`으로 라이선스(`CC0` / 상업 허용)를 먼저 확인한다.
4. **3D/브러시 품질 기준**: 3D VRM 에셋은 `groundY = 0`, 비매니폴드 `0건`, 헤어 밀착 오차 `<= 2.5mm`를 확인하고 브러시는 100점 척도 `>= 90점`을 유지한다.

## 2. 초기 연결 및 환경 점검 (CLI)

작업 시작 전 환경 진단과 클라이언트 연동 JSON 생성은 다음 CLI 명령을 사용한다.

```sh
# 1) 환경·빌드 산출물·49종 MCP 툴·플러그인 무결성 진단
node tools/toonstudio-mcp/cli.mjs doctor

# 2) 클라이언트별 복붙 즉시 연동 JSON 생성 (TOONSTUDIO_ZERO_BILL_GUARD=1 포함)
node tools/toonstudio-mcp/cli.mjs mcp-config --client claude
node tools/toonstudio-mcp/cli.mjs mcp-config --client cursor
node tools/toonstudio-mcp/cli.mjs mcp-config --client gemini
node tools/toonstudio-mcp/cli.mjs mcp-config --client codex
node tools/toonstudio-mcp/cli.mjs mcp-config --client antigravity

# 3) 공식 스킬 스캐폴딩 설치 및 쉘 자동완성 등록
node tools/toonstudio-mcp/cli.mjs init-skill ./my-agent-skills
node tools/toonstudio-mcp/cli.mjs completion zsh

# 4) 플러그인·스킬 매니페스트 보안 샌드박스 검증
node tools/toonstudio-mcp/cli.mjs verify-plugin tools/toonstudio-mcp/plugin.json
```

제작 도구를 고를 때는 `studio.creative.plan`을 먼저 인자 없이 호출한다. 선택한 도구의 `toolId`, 종류별 개수 `inputs`, 설정 `options`로 다시 호출해 `nextInputs`와 `browser.path`를 확인한다. 이 단계에는 원본·주소·키·프롬프트를 넣지 않는다. 웹 제출은 별도이며 `browser.kind`가 `byok`이면 개인 BYOK 연결을 통한 전송과 과금 가능성을 안내한다.

## 3. 웹 UI 5단계 창작 공정 × 49종 MCP 툴 정합 매핑

웹 스튜디오의 5단계 공정(`01 기획·콘티 → 02 3D·소재·리서치 → 03 작화·채색·식자 → 04 검수·연재 협업 → 05 출고·독자 발견`)과 MCP 49종 툴을 1:1로 연결한다. 웹 진입점은 `/integrations`, `/studio/mcp`, `/studio`다.

### 단계 1 — 01 기획 · 콘티 (9종)
- `studio.creative.plan`: 웹 제작 도구 목록 조회, 입력 종류·개수·옵션 점검, 브라우저 진입 경로 안내(파일 전송·결제·AI 실행 없음).
- `studio.story.list_presets` / `studio.story.prepare_prompt`: 웹 집필 화면과 동일한 65개 도구·입력 항목·17개 출력 언어를 조회하고 비밀값을 가린 프롬프트를 준비한다(모델 실행이나 저장 완료로 보고하지 않음).
- `studio.comic.list_styles`: 만화 제작의 자체 작화 지침 23종과 원문 유지·17개 대사 언어를 조회한다.
- `toonstudio_hyper_automate_episode`: 한 줄 아이디어와 공정별 `0~99%` 자동화 비중(`stageAutonomy`)으로 3막 구조·컷 분할·레이어 구성을 산출한다. 인간 창작 제어권(`manualControlOpen: true`)은 항상 유지된다.
- `studio.ai.list_modes` / `studio.ai.free_quota_status` / `studio.ai.run_creative_assist`: 14종 무과금 웹툰 AI 보조 모드와 90% 안전 할당량을 조회·실행한다.
- `studio.modeler.compile_cut`: 화풍·카메라·조명·캐릭터 설정을 4패스 컷 프롬프트로 컴파일한다.

### 단계 2 — 02 3D · 소재 · 리서치 (7종)
- `studio.bg3d.compose_scene`: 3D 배경 카메라 렌즈·좌표·조명·바닥 접지(`Y=0`) 장면을 구성한다.
- `studio.vrm.apply_pose_expression`: VRM 휴머노이드 캐릭터 포즈 프리셋과 표정 블렌드셰이프를 적용한다.
- `studio.blender.compile_npr_recipe`, `studio.sketchup.toggle_dynamic_component`: Blender 5.3 NPR 레시피 컴파일과 SketchUp Dynamic Component 상태 전환을 수행한다.
- `toonstudio_brush_100_audit`: Krita/CSP 기준 100점 브러시 품질(필압·기울기·스페이싱·AA·지연·질감)을 점검한다.
- `toonstudio_vrm_3d_fit_audit`: 호출자 실측값으로 헤어 두피 밀착, 손 포즈 관절, 아이템 그립 소켓, 바닥 접지(`Y=0`), 매니폴드 무결성을 점검한다.
- `toonstudio_search_materials`: 3D 배경·브러시·텍스처·VRM 포즈·스크린톤·효과음을 `category`와 `licenseFilter: "cc0"` 조건으로 검색한다.

### 단계 3 — 03 작화 · 채색 · 식자 (10종)
- `studio.canvas.create`, `studio.canvas.add_layer`, `studio.canvas.draw_stroke`, `studio.canvas.add_speech_balloon`, `studio.canvas.apply_scene_fx`, `studio.canvas.export_svg`: 세로 스크롤·컷 캔버스 생성, 레이어·스트로크·말풍선·VFX 연출, SVG 내보내기.
- `studio.photoshop.apply_layer_fx`, `studio.photoshop.apply_camera_raw`, `studio.photoshop.frequency_separate`, `studio.photoshop.run_action_batch`: 비파괴 레이어 FX·ACR 보정·주파수 분리·액션 배치 4종.

### 단계 4 — 04 검수 · 연재 협업 (9종)
- `studio.division.split_episode_cuts`, `studio.division.run_ad_qa`, `studio.division.lock_asset`, `studio.division.estimate_royalty`: 컷 분업 패킷 분배, AD 품질 검수, 낙관적 잠금, 직군별 정산 계산.
- `toonstudio_hiatus_sos_match`: 결원 발생 시 10분 SLA 긴급 대타 후보 랭킹과 화풍 락 작화 인계 키트를 생성한다.
- `toonstudio_global_plaza_quote`: 동남아(VN·TH·ID·PH)·JP·US 대상 6통화(`KRW·USD·VND·THB·IDR·JPY`) 단가·KST 시차 겹침·3단계 에스크로 견적을 산출한다.
- `studio.plaza.list_roles`, `studio.plaza.create_party`, `studio.cafe.create_post`: 구인 광장 직군 조회·모집 개설, 작품/팀/스튜디오 카페 게시글 등록.

### 단계 5 — 05 출고 · 독자 발견 · OSMU & 보안 (13종)
- `studio.localization.translate_episode`, `studio.export.preflight_check`: 다국어(en/ja/zh-TW/es) 번역·말풍선 폭 검수 및 출고 전 Rights BOM 최종 점검.
- `toonstudio_preflight_6platforms`: 네이버·카카오·레진·리디·픽코마·WEBTOON Global 6대 플랫폼 규격(폭·슬라이스·용량·sRGB·금칙어·Rights BOM)을 한 번에 점검한다.
- `toonstudio_ai_qa_compliance_scan`: 국가별 심의 등급, 캐릭터 말투 일관성, 180도 시선 축 법칙, 상업 라이선스 게이트를 일괄 검수한다.
- `toonstudio_c2pa_provenance_pack`: C2PA 2.1 호환 SHA-256 해시 체인과 제작 타임랩스 체크포인트로 인간 창작 비중을 증빙한다.
- `toonstudio_osmu_adapt_ip`, `studio.ip.evaluate_readiness`: 웹소설 각색·웹드라마 OTT 피칭 덱·애니 24fps X-Sheet 변환과 2차 IP 준비도 진단.
- `toonstudio_bep_crossborder_tax`: 회차별 손익분기(BEP)와 7개국(`KR·US·JP·VN·TH·ID·PH`) 원천징수 정산표를 계산한다.
- `studio.rbac.check_permission`, `studio.rbac.assign_role`, `toonstudio_plugin_sandbox_verify`, `studio.session.snapshot`, `studio.support.triage`: RBAC 최소 권한·감사 로그, 플러그인 샌드박스 검증, 세션 스냅샷, 고객센터 문의 분류.

## 4. MCP Resources & Prompts 활용

- **Resources (`resources/list`, `resources/read`)**:
  - `toonstudio://state/snapshot`: 현재 세션 상태 스냅샷
  - `toonstudio://catalog/platforms`: 6대 플랫폼 출고 규격 정본
  - `toonstudio://policy/zero-bill-ai`: ₩0 Fail-Closed 할당량 상태
  - `toonstudio://catalog/materials`: 통합 소재 카탈로그
- **Prompts (`prompts/list`, `prompts/get`)**:
  - `episode-preflight-audit`
  - `hyper-auto-episode-kickoff`
  - `hiatus-sos-rescue-handoff`
  - `osmu-ip-expansion-pack`
