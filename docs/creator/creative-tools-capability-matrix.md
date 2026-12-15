# 제작 도구 기능 대응표와 관찰 근거

- 상태: **migration** — 소스에 연결한 기능과 공개 서비스에서 관찰한 기능의 대응 기록. 운영 배포 또는 기능 동등성 완료 보고가 아니다.
- 공개 관찰 기준일은 **2026-12-10**, 후속 구현 점검일은 **2026-12-11**이다. 날짜는 Asia/Seoul 기준이다.
- 진입점: `/studio/generate?view=tools`.
- 공개 관찰 대상: [Dreamina 홈](https://dreamina.capcut.com/), [공개 도구 목록](https://dreamina.capcut.com/ai-tool/tools?lang=en).
- 최초 관찰 시점의 기록은 다음 파일에 보존한다. [creative-tools-observation.json](./creative-tools-observation.json).

## 1. 현재 연결 범위

공개 목록의 도구 31개를 카탈로그에 대응시켰다. 현재 분류는 **공급자 호출 카드 23개, 기기 내 처리 3개, 기존 경로 링크 5개**다. 공급자 카드 23개 중 10개는 다른 작업에 지시문을 덧붙이는 레시피다. 주 작업 원장에 등록한 공급자 실행 작업은 **14종**이며, 영상 만들기 카드 안에서 선택하는 첫·끝 프레임 실행을 포함한다. 카드 수와 실행기 수를 완료율이나 서로 다른 모델 수로 해석하지 않는다.

이 구현은 공개 기능을 참고한 툰스튜디오 작업 흐름과 공식 Fal API 통합이다. 대상 서비스의 비공개 서버 구현, 모델 가중치, 학습 데이터, 계정 체계 또는 결과 품질을 확보하거나 복제한 것은 아니다. 모델 이름과 버전도 일부 다르다. 공개 JavaScript·AST 원문을 제품 코드로 가져오지 않았다.

집계의 정본은 [도구 카탈로그](../../apps/web/src/domains/creator/generative/creative-tools/creative-tool-catalog.ts), [작업 스키마](../../apps/web/src/domains/creator/generative/creative-tools/creative-provider-schema.ts), [요청 구성](../../apps/web/src/domains/creator/generative/creative-tools/creative-tool-request.ts)이다. 화면 연결은 [제작 도구 작업대](../../apps/web/src/domains/creator/generative/creative-tools/CreativeMediaWorkbench.tsx)와 [생성형 제작 페이지](../../apps/web/src/domains/creator/generative/StudioGenerativePage.tsx)에서 확인한다.

| 분류 | 개수 | 이 문서에서 의미하는 상태 |
| --- | ---: | --- |
| 공급자 직접 호출 카드 | 13 | 입력·접수·조회·파일 회수 코드를 UI에 연결. 실제 유료 생성 품질은 미검증 |
| 공급자 레시피 카드 | 10 | 기존 실행 작업에 용도별 지시문과 일부 입력 조건을 추가. 전용 모델이나 독립 자동화 파이프라인이 아님 |
| 기기 내 도구 | 3 | 크기 변경, 구면 투영, 정적 GLB 렌더. 각각 PNG로 출력하고 클레이 회전은 WebM도 지원 |
| 기존 작업실 링크 | 5 | 기존 라우트 또는 하위 화면으로 이동. 대상 서비스의 같은 이름 기능 전체를 새로 구현한 상태가 아님 |
| 실행 operation | 14 | 위 카드와 별도로 센 공급자 작업 계약. 영상 만들기 카드의 두 실행 방식 포함 |

## 2. 공개 도구 31개의 대응

아래의 **연결**은 소스와 제한된 검증 환경에서 실행 경로가 구성됐다는 뜻이다. 모든 공급자 행은 개인 Fal 키, 매 실행의 비용 확인, 외부 파일 전송이 필요하며 실제 과금 실행은 아직 확인하지 않았다. **레시피**는 이미지·영상 생성 결과에 대한 요구를 전달하는 방식이므로 인물·제품·문구 보존을 확정적으로 보장하지 않는다. **기존 경로**는 부분 연결로 표기한다.

| 공개 도구명 | 툰스튜디오 카드 ID / 표시명 | 연결 방식 | 차이와 남은 범위 |
| --- | --- | --- | --- |
| Smart edit | `smart-edit` / 부분 편집 | 연결 · `image-inpaint` | 이미지에 직접 그린 흑백 마스크로 인페인팅. 공개 서비스의 선택·편집 동작 전체와 같다고 판정하지 않음 |
| Creative upscale | `creative-upscale` / 선명하게 | 연결 · `image-upscale` | Clarity Upscaler 호출. 원본 세부를 확정적으로 복원하는 기능은 아님 |
| Video recreator | `video-recreate` / 영상 재창작 | 레시피 · `video-reference` | 원본 영상을 참조로 새 클립 생성. 원본 프레임을 유지하는 결정적 편집은 아님 |
| Edit segment | `segment-edit` / 영상 영역 수정 | 연결 · `video-inpaint` | 원본 프레임에서 사각형·브러시 영역과 시간 구간을 정해 같은 크기·길이의 무음 WebM 마스크를 작성. 외부 마스크 업로드도 유지. 물체 추적과 공급자 결과의 구간 밖 영상·음성 보존은 별도 검증 |
| Visual to prompt | `visual-prompt` / 이미지 설명 추출 | 연결 · `visual-prompt` | Florence-2의 설명 추정 결과. 원래 생성에 사용한 프롬프트 복원은 아님 |
| Plugins & CLI | `plugins-cli` / MCP·CLI 연결 | 기존 경로 · `/studio/mcp` | 기존 툰스튜디오 연결 안내. 이번 14개 작업의 MCP·CLI 도구 등록을 추가한 것은 아님 |
| Create video | `video-create` / 영상 만들기 | 연결 · `video-reference` / `video-frames` | 참조 생성과 첫·끝 프레임 생성 선택. 공급자별 입력·해상도·길이 계약 적용 |
| Extend video | `video-extend` / 영상 연장 | 연결 · `video-extend` | LTX의 후속 장면 생성. 원본 뒤의 실제 사건을 복구하는 기능은 아님 |
| Reframe video | `video-reframe` / 영상 화면 맞추기 | 기존 경로 · `/studio/generate?view=media#creative-video-editor` | 기존 영상 편집기의 비율·여백·출력 크기 흐름. 새 생성형 영상 확장 엔진은 미연결 |
| Video dubbing | `video-dubbing` / 영상 더빙 | 음성 준비 후 `video-lipsync` | 업로드·직접 녹음·영상에서 음성 추출, 선택적 전사·번역·음성 합성, 미리 듣기와 적용 후 립싱크. 원본 화자 복제, 다화자 분리 및 구간별 자동 정렬은 미지원 |
| Create avatar | `avatar-create` / 말하는 캐릭터 | 연결 · `avatar` | 이미지와 제공 음성을 이용한 발화 영상. 실시간 아바타 세션은 미구현 |
| Create image | `image-create` / 이미지 만들기 | 연결 · `image-generate` | Seedream 4.5 이미지 생성. 공개 페이지의 Seedream 5.5와 동일 버전이 아님 |
| Remove BG | `background-remove` / 배경 제거 | 연결 · `image-remove-background` | Bria 배경 제거 결과 회수 |
| Image resizer | `image-resize` / 크기 변경 | 기기 내 · `resize` | contain/cover 방식과 PNG 출력. 결과는 현재 화면 상태에 있으며 자동으로 유료 작업 원장에 보관되지 않음 |
| Expand image | `image-expand` / 이미지 확장 | 연결 · `image-expand` | 상하좌우 확장값으로 새 장면 생성 |
| Separate layers | `layer-separate` / 레이어 분리 | 연결 · `image-layers` | Qwen 이미지 배열의 layerIndex를 검증하고 층 순서를 선택해 PSD 저장·기존 작화 원고에 새 폴더로 추가. 원본 파일은 보존. 생성된 배경층 의미·원래 제작 레이어 복원·벡터 편집성은 보장하지 않음 |
| Recreate image | `image-recreate` / 이미지 재창작 | 연결 · `image-edit` | 여러 참조를 사용하는 이미지 편집 |
| Look swap | `look-swap` / 의상·스타일 변경 | 레시피 · `image-edit` | 인물 보존과 의상 변경을 지시. 전용 가상 착용 모델은 미연결 |
| Localize image | `image-localize` / 이미지 문구 바꾸기 | 레시피 · `image-edit` | 사용자가 지정한 문구·언어로 편집 요청. OCR·번역 검수·정확한 글자 보존 자동화는 미연결 |
| Listing images | `listing-images` / 상품 소개 이미지 | 레시피 · `image-edit` | 상품 참조 기반 이미지 후보 생성. 판매 채널 게시·규격 검수는 별도 |
| Short drama ad | `short-drama` / 짧은 드라마 | 기존 경로 · `/studio/motion-webtoon#scenario-node-studio` | 기존 대본·장면 작업실 이동. 광고 드라마를 끝까지 자동 제작하는 새 파이프라인은 미연결 |
| Product shoot | `product-shoot` / 상품 촬영 | 레시피 · `image-edit` | 상품과 장면·조명 지시를 사용한 생성 |
| Product ads | `product-ad` / 상품 광고 영상 | 레시피 · `video-reference` | 제품 이미지가 필요한 짧은 영상 생성. 캠페인 관리·매체 집행 기능은 없음 |
| Recreate poster | `poster-recreate` / 포스터 재구성 | 레시피 · `image-edit` | 레이아웃 참조와 새 소재·문구를 사용. 편집 가능한 타이포그래피 객체 복원은 없음 |
| Product swap | `product-swap` / 상품 교체 | 레시피 · `image-edit` | 장면과 교체 상품 이미지 두 장 이상을 요구. 픽셀 단위 상품 정합 보장은 없음 |
| Angles | `camera-angles` / 시점 바꾸기 | 레시피 · `image-edit` | 새 시점을 텍스트로 요청. 보정된 3D 카메라나 일관된 다중 시점 출력은 미연결 |
| Relight | `relight` / 조명 바꾸기 | 레시피 · `image-edit` | 조명 변경 지시. 물리 조명 파라미터·법선 기반 재조명 엔진은 미연결 |
| Panorama | `panorama` / 파노라마 | 기기 내 처리 | 2:1 등거리 원통 투영 사진 또는 정사각형 여섯 면을 열고 시선 방향·화각을 조절한다. 전경과 선택 시점을 PNG로 내보낸다. 임의의 사진을 자동으로 잇거나 텍스트에서 전경을 생성하지 않는다 |
| 3D Director Console | `director-console` / 3D 연출 | 기존 경로 · `/studio/generate?view=media&mode=render-to-2d` | 기존 렌더 참조 흐름으로 이동. 대상 서비스의 전용 3D 연출 콘솔을 구현한 것은 아님 |
| Motion capture | `motion-capture` / 동작 캡처 | 기존 경로 · `/studio/poser` | 기존 포즈 작업실로 이동. 이번 변경에 캡처 엔진·장치 연동 추가 없음 |
| Clay renderer | `clay-renderer` / 클레이 렌더 | 기기 내 처리 | 단일 정적 GLB와 예제 조형물의 조명·재질·구도를 조절해 768×768 PNG 또는 회전 WebM을 만든다. 외부 DCC 플러그인, 스킨 및 모프 애니메이션은 지원하지 않는다 |

### 2026-12-11 후속 구현과 검증 경계

- **기기 내 처리**는 개인 키 없이 실행한다. [파노라마 투영](../../apps/web/src/domains/creator/generative/creative-tools/creative-panorama-projection.ts)은 큐브 맵 여섯 면과 구면 좌표를 변환한다. 각 면은 90° 화각을 전제로 한다. [클레이 렌더](../../apps/web/src/domains/creator/generative/creative-tools/CreativeClayRenderer.tsx)는 외부 파일을 참조하지 않는 32 MiB 이하의 정적 GLB를 사용한다. 회전 영상은 24 fps로 3·5·8초 중 하나를 고르며 오디오는 없다. WebGL 2와 호환되는 인코더가 필요하다. 회전 영상은 영상 편집기 또는 다중 참조 입력으로 보낸다.
- [음성 준비](../../apps/web/src/domains/creator/generative/creative-tools/CreativeDubbingSource.tsx)에서 마이크 녹음·영상 음성 추출·미리 듣기는 로컬에서 처리한다. 전사는 [Fal Wizper](https://fal.ai/models/fal-ai/wizper/api), 번역은 사용자가 설정한 텍스트 AI, 합성은 [Fal MiniMax](https://fal.ai/models/fal-ai/minimax/speech-2.8-turbo/api)를 쓴다. 각 외부 작업과 최종 립싱크를 별도로 확인한다. 새 음성을 적용하면 앞서 확인한 립싱크 비용 동의를 해제한다. [더빙 접수 기록](../../apps/web/src/domains/creator/generative/creative-tools/creative-dubbing.ts)은 주 작업 원장의 14종과 별개다. 접수를 확인할 수 없는 요청을 자동 재전송하지 않는다.
- [창작 보드](../../apps/web/src/domains/creator/generative/creative-workspace/StudioCreativeWorkspace.tsx)에서 이미지의 추가 또는 취소를 선택한다. 사용자·프로젝트·인증 세션에 맞는 보드에만 전달한다. 저장 실패 시 이전 보드가 유지되고, 추가를 확정하기 전의 대기는 페이지를 새로고침하면 사라진다. 이미지 한도는 12 MiB, 한 변 4,096 px, 전체 4,194,304 px이다. 초과한 결과는 제작 도구에서 먼저 줄인다.
- 구현 검사에서는 투영 좌표, GLB 형식, 회전 영상 조립, 녹음 중단과 비용 확인, 보드의 저장 충돌을 구분한다. 그래픽 드라이버·브라우저 코덱·마이크 권한·외부 유료 모델의 실환경 결과는 별도 확인 대상이다.

## 3. 실제 공급자 실행 계약 14종

아래 모델 ID는 현재 [공급자 요청 구성](../../apps/web/src/domains/creator/generative/creative-tools/creative-provider-request.ts)의 값이다. 문서 링크는 해당 Fal API의 계약을 확인하기 위한 것이다. 동일한 작업 이름이 대상 서비스와 동일한 모델·가중치·가격·품질을 의미하지 않는다. 구체적인 허용 옵션과 제한은 [공통 스키마](../../apps/web/src/domains/creator/generative/creative-tools/creative-provider-schema.ts) 및 작업별 입력 검증이 정본이다.

| operation | 입력 개요 | Fal 모델 / API 문서 | 결과 종류 |
| --- | --- | --- | --- |
| `image-generate` | 설명과 생성 옵션 | [Seedream 4.5](https://fal.ai/models/fal-ai/bytedance/seedream/v4.5/text-to-image/api) | 이미지 |
| `image-edit` | 이미지 참조와 설명 | [Seedream 4.5 Edit](https://fal.ai/models/fal-ai/bytedance/seedream/v4.5/edit/api) | 이미지 |
| `image-inpaint` | 원본 이미지·동일 크기 마스크·설명 | [FLUX.1 Fill Pro](https://fal.ai/models/fal-ai/flux-pro/v1/fill/api) | 이미지 |
| `image-expand` | 원본·확장 방향별 크기·설명 | [Image Outpaint](https://fal.ai/models/fal-ai/image-apps-v2/outpaint/api) | 이미지 |
| `image-remove-background` | 원본 이미지 | [Bria RMBG](https://fal.ai/models/fal-ai/bria/background/remove/api) | 이미지 |
| `image-upscale` | 원본 이미지·확대 옵션 | [Clarity Upscaler](https://fal.ai/models/fal-ai/clarity-upscaler/api) | 이미지 |
| `image-layers` | 원본 이미지·레이어 수 | [Qwen Image Layered](https://fal.ai/models/fal-ai/qwen-image-layered/api) | 이미지 배열 |
| `video-reference` | 설명·이미지/영상/음성 참조 | [Seedance 2.0 Fast](https://fal.ai/models/bytedance/seedance-2.0/fast/reference-to-video/api) | 영상 |
| `video-frames` | 첫 이미지·끝 이미지·설명 | [Veo 3.1 Fast](https://fal.ai/models/fal-ai/veo3.1/fast/first-last-frame-to-video/api) | 영상 |
| `video-extend` | 원본 영상·길이·선택 설명 | [LTX 2.3 Extend](https://fal.ai/models/fal-ai/ltx-2.3/extend-video/api) | 영상 |
| `avatar` | 캐릭터 이미지·음성 | [Kling Avatar Pro](https://fal.ai/models/fal-ai/kling-video/ai-avatar/v2/pro/api) | 영상 |
| `video-lipsync` | 원본 영상·음성 | [Sync LipSync Pro](https://fal.ai/models/fal-ai/sync-lipsync/v2/pro/api) | 영상 |
| `visual-prompt` | 원본 이미지 | [Florence-2 Detailed Caption](https://fal.ai/models/fal-ai/florence-2-large/more-detailed-caption/api) | 일반 텍스트 |
| `video-inpaint` | 원본 영상·동일 크기/길이 영상 마스크·설명 | [LTX 2.3 Video Inpaint](https://fal.ai/models/fal-ai/ltx-2.3-quality/inpaint/api) | 영상 |

주 작업 원장의 큐 작업은 공식 접수·상태·취소·결과 API를 사용한다. 음성 준비에서 대기를 중단해도 이미 접수된 외부 작업은 계속 처리될 수 있다. 산출물은 허용된 HTTPS 호스트에서 API 키·쿠키 없이 내려받는다. 원본 참조와 산출물에 파일 형식·실제 바이트·용량 검사를 적용한다. 설명 결과는 `text/plain`, 64 KiB 이하, 유효한 UTF-8, 공백 이외의 내용이 있는 경우에만 보관하며 HTML로 실행하지 않는다. 구현 근거는 [공급자](../../apps/web/src/domains/creator/generative/creative-tools/creative-provider.ts)와 [전송 경계](../../apps/web/src/domains/creator/generative/creative-tools/creative-provider-transport.ts)다.

## 4. 상위 작업실·모델·자산 기능과의 차이

이 표의 상위 기능은 31개 도구 카드 집계에 더하지 않는다. 공개 탐색에서 확인한 메뉴·기능 범주와 추가 연결 검토 항목을 툰스튜디오 기존 표면에 대응시킨다. AI Agent는 추가 연결 검토 항목이며, 이 영수증의 관찰 메뉴 집계에는 포함하지 않는다. 기존 라우트가 있다는 사실만으로 새 제작 도구와의 완전한 통합 또는 공개 서비스와의 동등성을 판정하지 않는다.

| 범주 | 현재 확인한 연결 | 부분 연결 또는 미구현 범위 |
| --- | --- | --- |
| Canvas | 제작 결과 이미지를 창작 보드·선화·채색에 전달. 분리 레이어를 PSD로 저장하거나 기존 작화 원고의 새 폴더에 추가 | 보드 추가와 레이어 적용은 각각 사용자 확인 후 처리한다. 외부 편집기 왕복과 대상 서비스의 전체 편집 동작은 별도 검증이 필요하다 |
| AI Agent·다단계 생성 | 기존 `/studio/compose/:sessionId`의 AI 코믹 디렉터 표면과 사용자 주도의 결과 참조 재사용 | 14개 작업을 에이전트가 자동 계획·권한 확인·순차 실행하도록 등록한 연결은 이번 변경에 없음 |
| Audio / Seed Audio 1.5 | 기존 오디오 소재 작업실과 로컬 녹음·음성 추출을 사용한다. 전사와 음성 합성은 개인 Fal 연결, 번역은 개인 텍스트 AI를 사용한다 | Seed Audio 1.5 자체 실행과 화자 보존형 자동 더빙은 지원하지 않는다 |
| Marketing Studio | 상품·포스터·광고용 생성 레시피 | 캠페인 프로젝트, 판매 채널 게시, 승인·검수, 성과 측정 전체 흐름은 새로 연결하지 않음 |
| Drama Studio | 기존 모션 웹툰·시나리오 노드 작업실 링크 | 새 작업 이력을 대본·장면·대사 전체 파이프라인으로 자동 동기화하지 않음 |
| AI Image / Seedream 5.5 | 이미지 생성·편집·마스크·확장·배경 제거·확대·레이어 작업 연결 | 모델별 대체 구현이며 이미지 생성·편집은 Seedream 4.5. Seedream 5.5를 내재화했다는 의미가 아님 |
| AI Video | 다중 참조·첫/끝 프레임·연장·구간 마스크와 추적·아바타·더빙 및 영상 편집기 전달 | 모델별 출력·동작 품질과 입 모양 동기화는 공급자에 의존한다. 화자를 보존하는 자동 더빙과 모든 모델의 동등성은 미확인이다 |
| Assets & Elements / Generative sessions | 계정·프로젝트·키 지문별 기기 내 원본·작업 이력, 결과 다운로드·참조 재사용·편집기 전달 | 대상 서비스의 클라우드 자산, 공유 라이브러리, 협업 세션, 기기 간 동기화는 새로 구현하지 않음 |
| MCP & CLI | 기존 안내 페이지와 `studio.creative.plan` 제작 도구 조회 및 입력 계획 | 프로젝트 카탈로그를 읽어 브라우저 경로와 다음 입력을 제시한다. 첫·끝 프레임 모드는 해당 화면을 직접 연다. 원격 생성 제출·과금·파일 업로드는 수행하지 않는다 |

기존 경로의 소스 근거는 [creator 라우트](../../apps/web/src/app/routes/groups/creator.routes.tsx), [Studio 라우트 명세](../../apps/web/src/domains/creator/studio-router/studio-route-manifest.ts), [경로 레지스트리](../../apps/web/src/domains/creator/workspace/route-registry.ts)다. 결과 전달은 [결과 갤러리](../../apps/web/src/domains/creator/generative/creative-tools/CreativeArtifactGallery.tsx)와 생성형 제작 페이지에서 확인한다.

## 5. 원본 보관과 유료 작업의 실패 경계

[작업 관리자](../../apps/web/src/domains/creator/generative/creative-tools/creative-job-manager.ts)와 [작업 저장소](../../apps/web/src/domains/creator/generative/creative-tools/creative-job-store.ts)의 현재 구현(`current`, 2026-12-10)은 다음 경계를 적용한다.

- 원본 입력을 먼저 저장하고 `submission-unknown` 기록까지 성공한 뒤 유료 접수를 한 번 호출한다. 저장한 비용 동의는 항상 `false`이며 재사용하지 않는다.
- 접수 응답을 잃으면 자동으로 다시 제출하지 않는다. 확인된 요청 ID로 복구하며, 접수 영수증 저장 실패도 새 유료 실행으로 해결하지 않는다.
- 계정·프로젝트·키 지문별로 범위를 나누고 키 원문을 작업 원장에 저장하지 않는다. 키 변경·화면 해제 뒤의 늦은 응답은 쓰기를 중단한다.
- 같은 범위의 활성·미확정 작업을 두 탭이 중복 제출하지 못하도록 Web Locks와 SQLite CAS로 현재 원장 포인터를 확정한다. 원본 입력과 결과 바이트는 해시·참조를 검증한 OPFS에 보관한다. 확정 종료 후에는 새 비용 동의로 다시 생성할 수 있다.
- 새 작업 접수 전에 사용자가 이전 작업을 확인해야 한다. 이전 기록이 없어도 확인 영수증을 저장하며, 이미 저장된 현재 작업과 이전 작업은 식별자·용량·원본 검증 뒤 함께 보존한다. 이관으로 회수한 활성 작업이 남아 있으면 새 접수를 허용하지 않는다.
- 준비 취소와 접수가 경합하면 저장소의 최신 상태로 판단한다. 접수가 시작됐다면 공급자 확인 전까지 `cancel-requested`로 남는다.
- 취소 요청 이후 상태 조회를 먼저 수행한다. 이미 완료·실패한 작업을 취소 API 오류 때문에 계속 미확정 상태에 가두지 않는다.
- 공급자의 완료 응답만으로 제품의 완료를 만들지 않는다. 결과 파일 검증과 원자 저장이 끝나야 `completed`가 된다. 확정 취소 뒤 도착한 결과는 저장하지 않는다.
- 결과와 원본의 손상을 발견하면 오류를 드러내고 기존 기록을 보존한다. 확정 종료 작업만 사용자가 명시적으로 삭제할 수 있다.
- 원본 재사용과 선화·채색 전달에는 취소 신호를 연결했다. 다른 탭·뒤로가기·앵커·도구 선택·프로젝트·키 변경 뒤의 이전 전달이 화면을 되돌리거나 다른 원고에 끼어들지 않도록 검사한다.
- 현재 저장 상한은 범위당 64개 작업과 512 MiB다. 자동 삭제하지 않으며 새 작업에는 완료 원본을 보관할 여유도 확인한다. 브라우저 자체 저장 공간 부족은 별도로 발생할 수 있다.

이전 IndexedDB는 사용자가 확인을 선택했을 때만 읽으며 생성·갱신·삭제하지 않는다. 가져오기 직전까지 원본 서명을 다시 확인한다. 구버전 탭은 SQLite CAS 잠금을 공유하지 않으므로, 확인 전 다른 ToonStudio 탭을 새로고침하거나 닫아야 한다. 서로 다른 버전의 탭 사이에서 두 저장소를 하나의 원자적 트랜잭션으로 묶는 기능은 없다.

## 6. REA MCP 실행 영수증

**REA를 실제 실행했다. 다만 실행기 재연결 뒤 원래 다운로드 파일과 내보낸 증거 묶음이 소실됐다.** 이 문서와 JSON은 대화에 남아 있는 실제 도구 실행 로그의 수치·식별자·해시를 재구성한 영수증이다. 원본 증거 묶음의 사본이나 새로 재실행한 분석 결과가 아니며, 소실된 파일을 열 수 있는 링크로 제시하지 않는다.

분석은 공개 HTML 두 페이지가 직접 참조한 JavaScript 여섯 파일에 한정했다. 로그인 이후의 비공개 기능, 인증이 필요한 API, 서버 소스, 네이티브 바이너리는 분석 대상이 아니었다. 공개 스크립트에서 발견한 문자열과 그래프만으로 내부 서버 동작이나 미노출 기능을 확정하지 않았다.

| 로그에 남은 항목 | 기록값 |
| --- | --- |
| REA 버전 | `7.0.0` |
| MCP protocolVersion | `2025-03-26` |
| tools/list 도구 수 | 274 |
| 분석 provider | `rea-javascript-application`, version `1` |
| 실행 요청 | initialize, tools/list, analyze_javascript_application, get_evidence_bundle, export_evidence_bundle, close_binary |
| JavaScript 입력 | 6개, 총 246,763 bytes |
| 보고된 module / AST node / finding | 149 / 55,213 / 1,100 |
| parse failure / invalid UTF-8 | 0 / 0 |
| 구문 분석 상태 | complete |
| 의미 그래프 상태 | **partial / truncated** |
| 의미 그래프 node / relation / unknown | 15,098 / 10,587 / 13,097 |
| 의미 그래프 예산 | 파일당 5,000, 전체 30,000 |
| 자동 추출 route 수 | 0 — 서비스에 라우트가 없다는 뜻이 아님 |
| export 기록 | 34,152,255 bytes, evidence record 2개. 현재 원본 파일 없음 |

finding 1,100개는 분석 도구의 관찰 항목 수이며 취약점 수 또는 독립 기능 수가 아니다. 구문 분석이 끝났다는 사실과 의미 그래프의 완전성은 구별한다. 그래프가 일부 잘렸으므로 전체 호출 관계·기능 목록·서버 계약을 완전하게 복원했다고 보고할 수 없다.

로그의 분석 대상 artifact SHA-256은 `f7603f57368d1b23cf93423f60773038f42f24e46a01cfea0b4566f32b840f56`, evidence ID는 `ev_17646bd314651e9836fdfe912db6f1e709b9242647ead8df9baa7851d2109968`다. 이 값은 대상 서비스 전체나 소실된 export 파일의 해시로 확대 해석하지 않는다. 개별 공개 HTML·JavaScript의 URL·크기·SHA-256은 동반 JSON에 보존했다. 스크립트 본문이나 AST 원문은 이 변경에 포함하지 않았다.

## 7. 검증 상태와 남은 확인

2026-12-10 제작 도구 8개 테스트 파일의 **최신 테스트 141개가 검증됐다**. 8개 파일 130개 전체 실행을 통과한 뒤, 화면 이동·키 변경 경계 수정과 회귀 11개를 추가한 Workbench 파일 17개를 다시 실행해 모두 통과했다. 최종 141개를 한 번에 재실행했다고 기록하지 않는다. 공유 실행기의 병렬 재검사는 worker 종료와 종료 코드 137로 중단됐으며, 한 worker로 순차 실행한 최종 결과는 exit 0이다. 앞선 중단을 통과로 집계하지 않았다.

- Vitest 4.1.12: 공급자 36개, 요청 구성 30개, 작업 관리자 20개, 저장소 14개, 입력 10개, 입력 화면 8개, 작업대 17개, 마스크 6개.
- focused strict TypeScript: 변경 폴더와 실제 의존성을 검사해 exit 0. 희소 checkout의 번역 런타임은 검사 전용 대역을 사용했으므로 전체 앱 타입 검사 결과로 확대하지 않는다.
- 격리된 제작 작업대 Vite 번들: 2,331개 모듈 변환과 빌드 성공. 전체 앱 빌드·Studio 진입 번들 예산 검사와는 별개다.
- 저장소 ESLint 설정으로 변경 파일 검사를 통과한 후, 최종 재검사 프로세스가 종료 코드 137로 반복 중단됐다. 마지막 UI 경계 수정 이후 전체 lint 성공은 확정하지 않았으며 원격 필수 게이트 확인이 남는다.
- 변경 파일 공백 검사 `git diff --check`: exit 0.
- 8개 테스트 파일을 기존 필수 목록을 보존한 채 `scripts/ci-required-vitest-targets.txt`에 추가한다. 원격 CI 결과는 PR의 해당 최종 SHA 실행에서 확인한다.

아래는 기능 분야별 검증 범위다.

| 분야 | 수행한 확인 | 이 확인만으로 주장하지 않는 것 |
| --- | --- | --- |
| 공급자 계약 | 요청 구성, 옵션·참조 제약, 상태·취소 응답, 다운로드 주소·크기·서명, 텍스트 결과의 mock 회귀 | 실제 유료 모델 생성 성공·품질·가격 |
| 보관·복구 | 실제 저장소 구현과 fake-indexeddb를 사용하는 실패·롤백·동시성 회귀 | 모든 실제 브라우저의 quota·퇴출·비공개 모드 동작 |
| 입력·마스크·크기 변경 | 파일 읽기, 취소 경계, Canvas 출력, 마스크 상호작용의 제한된 환경 검사 | 모든 장치·코덱·브라우저에서의 디코딩·입력 경험 |
| 폼·작업대 | 요청 경로, 비용 동의, 키·세션 변경, StrictMode, 결과 전달의 컴포넌트 검사 | 전체 앱의 모든 라우트·인증·런타임 연동 |
| 타입 | 해당 소스와 의존성의 focused strict TypeScript 검사 | 저장소 전체 CI·번들·아키텍처 게이트 통과 |

**남은 확인:** 실제 개인 계정의 유료 접수·완료·실패·취소와 결과 품질, 전체 CI와 하네스, 전체 앱의 데스크톱·모바일 실브라우저 검증, 실제 저장 용량·코덱·권한 차이, 운영 배포 후 스모크다. 카탈로그·mock 테스트·부분 렌더링만으로 이 확인들을 완료로 표시하지 않는다. 파노라마 투영과 클레이 렌더는 기기 내 도구이며 생성 모델과 외부 DCC 연동은 범위가 다르다.


## 레이어 인계와 영상 마스크의 추가 구현 경계

2026-12-10 후속 구현은 기존 공급자 실행기, 작화 문서, PSD 출력기와 영상 마스크 입력을 연결한다. 이 절의 코드 구현과 실제 공급자의 유료 결과 검증은 별개다.

- `CreativeLayerTransferActions`는 모든 분리 레이어의 인덱스·크기·파일 구조를 검증한다. PSD 저장과 작화 원고 전달을 구분하며 위/아래 층 순서를 명시적으로 선택한다. PNG는 Canvas를 통과시키지 않아 8비트 RGBA·반투명·완전투명 픽셀의 숨은 RGB를 보존한다. 16비트 PNG는 PSD 계약에 따라 8비트로 정규화한다. 저비트 PNG와 현재 디코더가 정확하게 처리하지 못하는 RGB/회색조 색상 키 투명도는 명확히 거절한다. JPEG·WebP는 네이티브 디코더를 사용하므로 PNG와 같은 픽셀 정확성을 포괄적으로 주장하지 않는다.
- `LayeredStageIncomingPsdBanner`는 전달 즉시 현재 원고를 교체하지 않는다. 사용자 적용 확인 뒤 새로운 폴더에 레이어를 추가하고, 현재 원고의 식별자·revision·계정 수명과 저장 ACK를 확인한다. 취소가 저장 전인지 저장 ACK 뒤인지, 또는 응답이 유실됐는지를 구분한다. 화면 미적용 또는 저장 결과 미확정이면 자동 덮어쓰기를 중지하고 재열기를 안내한다. 기존 복구 사본·레시피와 Undo 기록을 보존하며 수신 메모리 예산에는 유지 중인 원고·Undo·검증 사본을 포함한다.
- `CreativeVideoMaskEditor`는 선택한 원본 영상에서 한 프레임을 캡처해 공간 영역을 작성하고 시간 구간을 정한다. 마스크는 원본과 같은 크기·길이의 흑백 무음 WebM이며, 선택 시간 밖은 검정이다. 시간은 마이크로초 단위로 시작을 올림·끝을 내림하여 요청 범위를 넓히지 않는다. 원본 파일과 기존 음성은 수정하지 않는다. 물체를 따라가는 마스크, 공급자 산출물의 음성 유지, 구간 밖 프레임의 동일성은 이 마스크 작성기의 보장이 아니다.
- 작업량 상한은 기존 계약을 따른다. 레이어 출력은 최대 10층·원본 합계 64MiB·추정 작업 메모리 192MiB, 영상 마스크는 최대 20초·2.07MP·256MiB 추정 메모리·8MiB 출력이다. 상한 초과는 실패로 안내하고 개별 원본 다운로드 경로를 유지한다.

### 재현 가능한 검증

`scripts/creator-handoff-browser.mjs`는 실제 Vite 앱·Chrome의 PDF Worker, PNG→PSD, 네이티브 WebP, WebCodecs 마스크, 생성 페이지의 명시적 적용과 SQLite/OPFS 저장·새로고침을 검사한다. 기존 오프라인 guest fixture와 합성 입력을 사용하므로 실계정 인증·제공자 생성·유료 결제·운영 서버 검증을 대신하지 않는다. 보고서의 소스 SHA와 변경 유무, 환경, 개별 검사·원본 해시·화면 자료를 함께 확인한다.

```sh
PLAYWRIGHT_EXECUTABLE_PATH='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' node scripts/creator-handoff-browser.mjs
```

밝음·어두움·고대비와 데스크톱·모바일의 6개 조합을 모두 실행한다. `CREATOR_HANDOFF_BROWSER_PROFILE` 또는 `CREATOR_HANDOFF_BROWSER_THEME`로 좁힌 실행은 해당 조합의 결과로만 기록한다. `--check`는 소스 존재 확인이며 실제 브라우저 통과가 아니다. 외부 편집기에서 PSD를 여는 검증, 유음 원본의 공급자 결과 비교, 실계정 생성과 운영 적용은 별도 증거가 필요하다.
