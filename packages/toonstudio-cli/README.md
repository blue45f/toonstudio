# ToonStudio CLI (`@toonstudio/cli`)

- 상태: **현재 구현 (`current`)**
- 런타임: **Node.js 24+ (외부 런타임 의존성 0개)**

웹툰 창작자와 개발자가 터미널에서 ToonStudio 프로젝트를 초기화하고, 국내·글로벌 플랫폼 규격 분할 계획과 Rights BOM 상업 권리 원장을 검증하며, MCP 클라이언트와 로컬 PC GPU/NPU를 간편하게 연결하는 공식 CLI 패키지입니다.

## 빠른 실행

```bash
node packages/toonstudio-cli/bin/toonstudio.mjs --help
node packages/toonstudio-cli/bin/toonstudio.mjs --version
```

## 제공 명령 (9종)

| 명령 | 역할 | 대표 예시 |
| --- | --- | --- |
| `init` | 웹·데스크톱 스튜디오(OPFS/ZIP) 호환 프로젝트 폴더 초기화 | `toonstudio init ./ep01 --title "첫 화" --template webtoon-vertical` |
| `slice` | 네이버·카카오·글로벌·리디 규격 프리플라이트 및 컷 안전 분할 계획 | `toonstudio slice ./episodes/ep01 --platform naver --dry-run --json` |
| `rights-check` | `rights-bom.json` 기반 상업 연재 출고 권리 검증 (차단 시 종료 코드 `2`) | `toonstudio rights-check . --json` |
| `mcp` | Claude·Codex·Gemini·Cursor·Antigravity·Blender 5.3·Tripo·Meshy용 `mcp_config.json` 및 읽기 전용 도구(`toonstudio_credit_cascade_status`) 출력 | `toonstudio mcp --client cursor --print-config` |
| `ai-credits` | 3단계 AI 크레딧 소진 워터폴(1단계 사용자 키 → 2단계 무료·크레딧 캐스케이드·CLI·워크플로 → 1·2단계 소진 후 3단계 로컬 GPU 폴백) 진단 | `toonstudio ai-credits --json` |
| `gpu-pair` | 로컬 GPU·Ollama 점검, `/devices` 페어링 코드 발급 및 `127.0.0.1` 루프백 브리지 데몬 실행 | `toonstudio gpu-pair --serve` / `--check-ollama` |
| `companion` | 올인원 로컬 컴패니언(ISA·GPU·Ollama·MCP·Native Bridge) 진단 및 번들 설정 생성 | `toonstudio companion --check --offline --json` |
| `stream-pack` | 초대형 3D(`.skp`/`.glb`)·장편 `.psd`/`.psb` 헤더 검사 및 로컬 스트리밍 분할 팩 생성 | `toonstudio stream-pack ./hall.glb --dry-run` |
| `doctor` | Node 버전·프로젝트·Rights BOM·MCP·3단계 AI 크레딧·API 연결 종합 진단 (`--offline` 지원) | `toonstudio doctor --offline --json` |

## 보안·무결성 원칙

- **시크릿 무출력**: `mcp`, `ai-credits`, `doctor`는 실제 API 키·토큰 값을 출력하거나 저장하지 않고 `${TOONSTUDIO_API_KEY}` 플레이스홀더와 `<SET>`/`<MISSING>` 마스킹 상태만 표시합니다.
- **원본 무변조**: `slice`는 순수 Node `Buffer`로 실제 PNG·JPEG·WebP 헤더 치수를 읽으며 원본 이미지 바이너리를 임의로 수정하거나 위조하지 않습니다.

## 검증

```bash
pnpm exec vitest run packages/toonstudio-cli/src/cli.test.mjs
```
