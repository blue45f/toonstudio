# 3D 생성과 Blender 후처리

- 문서 상태: `current`
- 기준일: 2026-12-14
- 범위: Studio 개인 키 기반 3D 생성, 생성 GLB의 선택적 로컬 Blender 왕복
- 실행 경로: 통합 AI 설정 → Studio 고급 공동 창작·3D → GLB → `/studio/engines`

## 계정과 크레딧 경로

| 연결 | 사용하는 경로 | 결과 연결 |
| --- | --- | --- |
| Tripo Developer API | 개발자 API 키와 개발자 잔액 | ToonStudio 생성 작업에서 GLB 회수 |
| Tripo Studio MCP | OAuth로 연결한 Studio 구독 | Studio MCP에서 생성한 GLB를 가져오기 |
| Meshy API | API 키로 연결한 계정의 일반 API 잔액 | ToonStudio 생성 작업에서 GLB 회수 |
| Meshy Agent 전용 크레딧 | Meshy 웹·모바일 Agent 및 Desktop | 해당 제품에서 생성 후 GLB 가져오기 |
| Blender | 로컬 설치 프로그램 | 생성 크레딧 없이 편집본·렌더·선화 출력 |

API 잔액을 Studio 또는 Agent 잔액으로 간주하지 않는다. Meshy 공식 안내에서 외부 MCP/API가
Agent 전용 크레딧을 사용한다고 보장하지 않는다. 정확한 Agent 잔액은 계정의 My Credits,
초기화 시점은 구독 화면에서 확인한다. API와 MCP가 다른 잔액을 반환하면 합산하거나 어느 하나를
Agent 잔액으로 추정하지 않는다. API 키·OAuth 토큰을 이 문서나 저장소에 기록하지 않는다.

## ToonStudio 생성

1. 통합 AI 설정의 고급 설정에서 사용할 공급자의 개인 키를 연결한다.
2. Studio의 고급 공동 창작·3D에서 해당 공급자를 선택한다. 연결한 공급자만 선택할 수 있다.
3. 텍스트, 단일 이미지, 다각도 이미지 또는 지원되는 재질 편집 작업을 선택한다.
4. 완성된 GLB를 장면에 넣거나 소재함에 저장하거나 다운로드한다.
5. 작업 도중 연결 오류가 나면 기존 작업 상태를 다시 확인한다.

Meshy Agent 전용 크레딧은 API 키 없이도 AI 3D 탭의 **Meshy Agent 열기**에서 사용 경로로
이동할 수 있다. 생성은 Meshy 사이트에서 진행하고, 완성된 GLB를 **GLB 가져오기**로 연
기존 3D 배경 편집기의 모델 가져오기에 넣는다. **Blender 연동**은 기존 `/studio/engines`로
연결된다. 세 경로는 새 탭으로 열어 작업 중인 편집 문서를 유지한다.

키는 현재 탭 메모리에만 유지한다. 탭을 닫거나 로그아웃한 뒤 기존 작업을 재개하려면 그 작업에
사용한 공급자의 키를 다시 연결한다. 목록·결과 파일 조회에 공급자 키를 첨부하지 않는다.

Tripo와 Meshy는 참조 이미지를 최대 4장 받는다. Tripo 다각도 입력 순서는 정면·왼쪽·뒷면·오른쪽이다.
Tripo 기존 모델 재질 편집은 이 패널의 로컬 GLB 입력 계약과 달라 Studio에서 처리한다.
Meshy 재질 편집에서는 텍스트 설명과 참조 이미지 중 하나를 선택한다.

공급자 프리셋은 서로 다른 옵션을 사용한다. Rodin tier를 Meshy·Tripo에 보내지 않는다.
Tripo GLB 흐름은 FBX 출력을 강제하는 Quad 옵션을 사용하지 않는다. Meshy 초안 프리셋은
텍스처 생성을 요청하지 않으며, 완성 프리셋은 텍스처 생성을 명시한다.

동일한 생성 입력의 실패 재시도는 원래 요청 ID를 유지한다. 상태 조회 재시도는 새 생성 요청을
제출하지 않는다. 취소가 공급자에서 거절되면 원격 작업은 계속될 수 있으므로 작업 식별자를
보존하고 상태 조회를 재개한다. 화면의 앱 작업 예산은 공급자의 실제 차감 크레딧 견적이 아니다.

## Blender headless 왕복

macOS 공식 Blender 앱의 실행 파일에 `--background`를 전달하면 UI 없이 실행할 수 있다.
ToonBridge는 `--factory-startup --disable-autoexec --python-exit-code 42`도 함께 사용한다.
2026-12-14 공식 출시 안정판은 5.3.0이며, 개발 중인 일일 빌드는 운영 설치 기준으로 삼지 않는다.

`/studio/engines`에서 연결한 로컬 ToonBridge의 Blender 작업에 자체 포함 GLB를 하나 입력한다.

| 작업 | 생성 파일 |
| --- | --- |
| 장면 렌더 | 1024×1024 PNG |
| GLB 내보내기 | `scene.glb`와 텍스처를 포함한 `model.blend` |
| Line Art 패스 | 1024×1024 흰 배경·검정 선 PNG |

좌표·크기·재질·Shape Key·객체 애니메이션을 보존하고, 카메라가 없으면 모델 범위에 맞춰 추가한다.
외부 URI를 포함한 GLB, 허용 크기 초과, 복수 입력과 출력 덮어쓰기는 거부한다.
기존 `.blend` 입력의 장면·프레임 보존 계약은 [ToonBridge](../../tools/toonbridge/README.md)를 따른다.

## 검증과 공개 범위

Blender 5.3.0 arm64에서 GLB 왕복, 텍스처 포함 편집본 재열기, 원본 해시 유지,
Shape Key, 객체 이동 애니메이션, 컬러 PNG와 선화 픽셀을 실제로 검증했다.
이 검증이 스켈레톤 리깅·모든 임의 모델의 품질까지 입증하지는 않는다.

외부 생성물이 공개 카탈로그에 들어가려면 기존 GLBForge 예산·권리·시각 검증을 별도로 통과해야 한다.
이 변경은 공급자 계정의 로그인·잔액 조회를 자동 완료하거나 Tripo Studio MCP 후처리 전체를
실서비스에 연결했다고 주장하지 않는다. 운영 배포 여부는 PR의 정확한 커밋과 배포 기록에서 확인한다.

## 공식 근거

- [Tripo Studio MCP와 Developer 크레딧 구분](https://www.tripo3d.ai/product-doc/studio/mcp/mcp-guide)
- [Meshy General·Agent 크레딧 구분](https://help.meshy.ai/en/articles/9991981-how-do-meshy-credits-work)
- [Meshy 잔액 API](https://docs.meshy.ai/en/api/v2/balance)
- [Meshy v2 전환](https://docs.meshy.ai/en/api/migrate-to-v2)
- [Blender 공식 다운로드](https://www.blender.org/download/)
- [Blender 5.3 릴리스](https://www.blender.org/releases/5-3/)
