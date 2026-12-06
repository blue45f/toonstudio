---
name: toonstudio-google-flow-media
description: Google Flow CLI/MCP(gflow-cli)와 Google GenMedia MCP·내장 이미지 생성 파이프라인을 활용해 ToonStudio의 16:9 에디토리얼 비주얼·브랜드 클립·무료 크레딧 기반 미디어 자산을 안전하게 생성·최적화·통합하는 스킬.
---

# ToonStudio Google Flow & 에디토리얼 미디어 고도화 스킬

이 스킬은 **Google Flow(`flow.google.com`) 무료 크레딧(CLI/MCP)**, **Google Cloud 공식 GenMedia MCP**, 그리고 **에디토리얼 이미지 생성 + WebP 최적화 파이프라인**으로 ToonStudio의 시각 자산 완성도를 끌어올릴 때 사용한다.

## 1. 도구 선택 및 설치 기준

### A. `gflow-cli` (비공식 오픈소스 Google Flow CLI + MCP 서버, MIT)
- 사용자 본인의 `flow.google.com` 무료/구독 크레딧으로 Veo 3.1·Imagen·Nano Banana 생성을 CLI/MCP로 자동화한다.
- 설치 명령(로컬 Linux/macOS/Windows):
  ```bash
  uv tool install gflow-cli
  uv tool update-shell
  ```
- 주요 명령:
  - `gflow auth login` — 사용자 로컬 Chrome 프로필로 `flow.google.com` 로그인 세션 연결(에이전트가 로그인·reCAPTCHA를 우회하지 않고 사용자가 직접 로그인)
  - `gflow credits` — 무료/보유 크레딧 잔액 사전 확인 (**무료 크레딧 한도 엄수, 유료 업그레이드 금지**)
  - `gflow image` / `gflow download` / `gflow character` — 이미지·영상 생성 및 다운로드
  - `gflow mcp run` / `gflow mcp setup --target cursor|vscode|claude-desktop` — IDE·에이전트용 MCP 서버 실행 및 자동 등록
- MCP 클라이언트 등록 예시(`~/.claude.json`, `.mcp.json` 등):
  ```json
  {
    "mcpServers": {
      "google-flow": {
        "command": "gflow",
        "args": ["mcp", "run"]
      }
    }
  }
  ```

### B. Google Cloud 공식 GenMedia MCP (API 키 / Vertex AI 기반)
- 저장소: `GoogleCloudPlatform/genmedia-creative-studio` (`experiments/mcp-genmedia`)
- 지원 모델: Veo 3, Imagen 4, Lyria, Chirp TTS, ffmpeg 합성.
- 공식 API 키·GCP 프로젝트가 설정된 환경에서 사용한다(실제 키는 Git-ignored `.env.infrastructure.local`에만 보관).

### C. 에디토리얼 정적 이미지 즉각 생성 파이프라인 (인증 불필요)
- 로그인 세션이 없는 원격 VM에서는 내장 `generate_image` 도구와 `apps/web/public/brand/atelier-editorial/hero-sunlit-atelier.webp` 스타일 레퍼런스를 사용해 즉시 일관된 16:9 이미지를 생성하고 Python Pillow(`PIL`)로 경량 WebP로 변환한다.

## 2. ToonStudio 공식 아트 디렉션 규율 (필수)

1. **일관된 아틀리에 톤**: 따뜻한 자연광 + 크림 종이(Paper) + 차분한 소나무 그린·오크 우드 + 정교한 잉크 펜 선화(`hero-sunlit-atelier.webp` 기준).
2. **금지 요소**: 어두운 고딕/던전 배경, 보라/시안 네온 글로우, 수정구·화염구·치비 캐릭터 슬롭, 이미지 내부 가짜 텍스트/문자/워터마크.
3. **비율·용량 규격**:
   - 배너·섹션 키비주얼: **16:9 가로(`1280×720`)** 또는 **3:2(`1280×854`)** 고정(컨테이너 대비 크롭 비율 `<= 1.6×` 유지).
   - 포맷: `WebP` (`quality=84, method=6`), 단일 파일 `<= 150KB` 목표(히어로 2K 제외).
   - 컴포넌트 연결: `width`/`height` 명시 + `object-cover` + 주제 초점 `objectPosition` + `onError` 시맨틱 폴백 필수.

## 3. WebP 변환 및 검증 명령

```bash
python3 -c '
from PIL import Image
im = Image.open("input.png").convert("RGB").resize((1280, 720), Image.Resampling.LANCZOS)
im.save("apps/web/public/images/target.webp", "WEBP", quality=84, method=6)
'
```

반영 후 필수 검증:
1. `view_file`로 실제 생성·변환된 `.webp` 이미지를 육안 검수(문자 깨짐·비율 왜곡·톤 튐 확인).
2. 관련 단위 테스트(`section-art.test.tsx`, `RoutePurposeScene.test.tsx` 등) 및 `node scripts/check-anti-ai-slop.mjs` 통과.
3. Playwright 실브라우저에서 라이트·다크·고대비 3테마 및 데스크톱(`1440×900`)·모바일(`375×812`) 기준 `naturalWidth > 0`, 크롭 `<= 1.6×`, 텍스트 대비 `>= 4.5:1` 확인.
