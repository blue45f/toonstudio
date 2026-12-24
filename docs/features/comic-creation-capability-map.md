# 만화 제작 기능 대조 및 내재화 범위

- 상태: `migration` — 공개 기능 조사·집필 도구·MCP 준비 도구 구현, 만화 작업대 통합·제품 검증 진행 중
- 조사일: 2026-12-09 (Asia/Seoul)
- 비교 대상: [ComiStitch](https://comistitch.com/)
- 기준 코드: 조사 시작 시 main `386be59055a6ee236aaccf84e87a9e24efeb2ee6`
- 목적: 작가가 기획 도구의 결과를 캐릭터·세계관·컷 원고·생성·내보내기로 이어서 사용할 수 있도록 툰스튜디오의 기존 엔진에 통합한다.

## 1. 증거와 완료 상태를 읽는 기준

| 표기 | 의미 |
| --- | --- |
| `current/source` | 저장소 source를 읽어 확인한 기존 기능. 운영 화면이나 원격 API 검증을 뜻하지 않는다. |
| `partial/source` | 대응하는 기존 화면·저장·API가 있지만 비교 기능의 일부만 제공한다. 남은 차이를 같은 행에 적는다. |
| `migration` | 이번 변경에서 구현·연결·검증하는 범위. 해당 테스트와 실제 경로의 증거가 필요하다. |
| `target` | 공개 제품의 기능 중 대응 구현 또는 실제 연결이 남아 있는 구체적 범위. 기존 기능의 운영 검증 부족과 구분한다. |
| 공개 화면 확인 | 공개 HTML의 입력·옵션·링크 또는 공개 MCP의 실제 응답을 확인했다. |
| 공식 설명 확인 | 도움말·출시 공지의 설명을 읽었다. 로그인 후 동작이나 생성 품질을 직접 검증한 것은 아니다. |

공개 사이트·공식 도움말·출시 기록·공개 MCP만 조사했다. 계정용 MCP의 도구 목록 요청은 `unauthorized`를 반환했으므로 입력 계약을 추정하여 확정하지 않는다. 로그인한 Studio의 생성·과금·공개 게시 동작은 실행하지 않았다. 65개 도구의 이름과 URL을 공개 목록에서 대조했으며 기본 8개 기능군과 계절 카드의 폼 9종을 실제 HTML로 확인했다. 변형별 폼의 모든 기본값을 전수 검증한 것은 아니다.

설명·이미지·캐릭터·샘플 원고·브랜드 자산은 재사용하지 않는다. 아래 이름은 대조용 식별자이며 제품 UI와 생성 지시는 툰스튜디오의 기능 중심 언어로 작성한다. 공개 기능의 존재와 내재화 구현의 완료를 구분한다.

## 2. 핵심 제작 흐름

공식 도움말은 캐릭터 선택 → 이야기 작성 → 페이지·컷 검토 → 이미지 생성의 네 단계와 프로젝트 간 캐릭터 재사용을 설명한다. 이야기에 `@이름`을 입력하고 대사·장면 설명을 편집한다. 페이지 전체를 다시 생성하고 이전 결과로 돌아갈 수 있으며, 표지는 최대 3명의 캐릭터를 참조한다. 단일 컷 이미지 재생성은 현재 FAQ에서 지원하지 않는다고 명시한다. [공식 도움말](https://comistitch.com/help/)

구조화한 원고는 `Page`·`Panel` 표식을 기준으로 페이지·컷·대사를 보존하고 부족한 연출 지시를 보완한다. 한국어 `컷`, 일본어 `コマ`, 베트남어 `Khung`도 공식 안내에 있다. 산문 각색과 원문 대사 보존은 다른 모드다. 공개 안내의 생성 묶음은 최대 5페이지, 페이지당 최대 6컷이며 대사 언어를 자동 감지하거나 지정할 수 있다. [원고 보존 안내](https://comistitch.com/blog/novel-to-webtoon-ai/)

| 동작 | 내재화 상태 | 완료 판단에 필요한 증거 |
| --- | --- | --- |
| 기획 도구 → 원고용 초안 | `current/source` | 65개 도구, 입력 검증, 기존 텍스트 생성 클라이언트 호출, 복사·다운로드·로컬 기록 복원. 도구 결과는 읽기 전용이며 작업대 대본에 반영한 뒤 편집한다. 실제 로그인 공급자의 생성 품질은 별도 검증 |
| 기획 초안 → 만화 작업대의 원고 | `migration` | 기존 `/studio/compose/:sessionId` 화면 통합 중. 초안 전달과 페이지 적용을 실제 흐름에서 확인 |
| 캐릭터 참조 → 컷 생성 | `current/source` 기반 확장 | 기존 참조 생성 클라이언트와 프로젝트의 캐릭터를 연결하고 실제 이미지 생성 확인 |
| 세계관·장소 → 장면 생성 문맥 | `migration` | 장소 선택·별칭 해석·수동 지정·저장/복원·프롬프트 전달 검증 |
| 명시한 컷과 대사 보존 | `migration` | 한국어·영어 표식, 다중 화자, 빈 대사, 페이지 경계 보존 회귀 검증 |
| 작화 스타일·대사 언어 | 공용 카탈로그 `current/source`, 생성 화면 연결 `migration` | 네이티브 스타일 23개와 대사 언어가 실제 생성 설정에 전달되는지 확인. 공개 제품의 판형 지원과는 별개 |
| 페이지 재생성·이전 버전 복귀 | 기존 컷 후보 경로 `current/source`, 페이지 단위 동등 동작 `target` | 단순 기록 저장, 컷 후보 교체와 전체 페이지 이미지 복귀를 구분하여 검증 |
| 표지 생성·챕터 계속 제작 | 작품·시리즈·회차와 글자 표지는 `current/source`; AI 표지·전 회차 문맥 자동 승계는 `target` | `CreateSeriesPage.tsx`의 회차 목록·표지와 `studio-book-cover.ts`의 인쇄 글자 표지를 재사용. 전용 AI 표지 생성과 생성 세션에서 다음 회차로의 캐릭터·World 문맥 승계를 별도 확인 |

## 3. 공개 기획 도구 65개

2026-12-09 공개 목록은 65개다. 초기 검색 캐시의 64개 표기는 계절 카드가 추가되기 전의 값이다. 8개 기능군을 공통 스키마와 장르·출력 형식 프리셋으로 구현한다. [도구 목록](https://comistitch.com/tools/)

| 기능군 | 수 | 공개 표시 이름 |
| --- | ---: | --- |
| 이야기 | 14 | Story Idea, Romance Story Idea, Action Story Idea, Isekai Story Idea, Revenge Story Idea, Teach-a-Lesson Story Idea, Fantasy Story Idea, Horror Story Idea, Mystery Story Idea, School Life Story Idea, Plot Twist Story Idea, Random Story Idea, Sci-Fi Story Idea, Kids Story Idea |
| 제목 | 7 | Webtoon Title, Manga Title, Manhwa Title, Romance Webtoon Title, Isekai Title, Action Webtoon Title, Horror Webtoon Title |
| 이름 | 11 | Character Name, Manhwa Character Name, Anime Character Name, Fantasy Character Name, Villain Name, Webtoon Character Name, Isekai Character Name, OC Name, Hero Name, Random Character Name, Elf Name |
| 인물 설정 | 8 | OC, Anime OC, Manhwa OC, Isekai OC, Fantasy OC, Villain OC, Webtoon OC, Romance OC |
| 능력 | 5 | Isekai Power, Isekai Ability, Isekai Skill, Cheat Skill, Isekai Class |
| 장소 | 1 | Fantasy Location |
| 원고 | 12 | Comic Script, Manga Script, Webtoon Script, 4-Koma Script, Manhwa Script, Anime Script, Comic Strip, One-Shot Script, Action Scene Script, Horror Comic Script, Romance Comic Script, Christmas Comic Card Ideas |
| 대사 | 7 | Comic Dialogue, Webtoon Dialogue, Manga Dialogue, Manhwa Dialogue, Romance Dialogue, Villain Dialogue, Argument Dialogue |

표의 대부분 이름에는 공개 화면에서 `Generator`가 붙는다. 이름·개수는 대조용이며 독립적인 65개 모델이 있다는 의미는 아니다.

### 공개 입력 계약

`?`는 선택 필드다. 길이는 공개 HTML의 `maxlength` 값이다. 이 값은 비교 대상의 폼 제한이며 툰스튜디오의 플랫폼 제한으로 그대로 고정할 필요는 없다.

| 기능군 | 확인한 입력 | 출력 구조에 필요한 의미 |
| --- | --- | --- |
| 이야기 | `genre?: string(100)`, `theme?: string(200)` | 발단·주인공·갈등·전환 |
| 제목 | `premise: string(400)` | 제목 후보 10개 |
| 이름 | `vibe: string(200)`, `gender?: any/male/female` | 이름 후보와 적합한 이유. 최근 변형 안내는 8개, 일부 오래된 샘플은 5개 |
| 인물 설정 | `concept: string(400)` | 외형·배경·결함·동기 |
| 능력 | `character: string(300)`, `world?: string(150)` | 이름·효과·대가·한계·성장. 스킬은 등급/비용/재사용 대기, 직업은 역할/능력 2개/약점 |
| 장소 | `concept: string(300)`, `setting?: string(120)` | 이름·별칭·시점·좌/우/정면/바닥·고정 사실 5개 |
| 원고 | `premise: string(500)`, `genre`, `length` | 컷별 장면·샷·대사·캡션. 애니메이션은 카메라 이동·타이밍이 있는 컷 |
| 대사 | `scene: string(500)`, `tone?: string(100)` | 화자가 구분된 대사·캡션 |
| 계절 카드 | `recipient: string(80)`, `memory?: string(300)` | 한 페이지의 4컷 원고와 마지막 인사 |

원고의 공개 `genre` 값은 `fantasy`, `romance`, `action`, `comedy`, `horror`, `slice-of-life`, `sci-fi`다. `length` 값은 `oneshot`(1페이지), `short`(3–5페이지), `chapter`(8–12페이지)다. 카드 도구는 하루 1회 무료 체험과 영어 원고 출력을 안내하며, 작화 단계에서 대사 언어를 바꿀 수 있다.

출력은 공개 화면에서 텍스트로 제시된다. 위 구조는 내재화 데이터 모델의 요구사항이며, 경쟁 제품이 이 JSON 스키마를 반환한다고 해석하지 않는다. 근거: [이야기](https://comistitch.com/tools/story-idea-generator/), [제목](https://comistitch.com/tools/webtoon-title-generator/), [이름](https://comistitch.com/tools/character-name-generator/), [인물](https://comistitch.com/tools/oc-generator/), [능력](https://comistitch.com/tools/isekai-power-generator/), [장소](https://comistitch.com/tools/fantasy-location-generator/), [원고](https://comistitch.com/tools/comic-script-generator/), [대사](https://comistitch.com/tools/comic-dialogue-generator/), [계절 카드](https://comistitch.com/tools/christmas-comic-card-ideas/).

### 프리셋 입력과 결과 처리 원칙

- 생성기에 선택한 장르·어조·형식이 실제 지시로 전달되어야 한다. 라벨만 바꾼 같은 결과를 기능 동등성으로 세지 않는다.
- 필수 입력이 없는 도구는 임의로 필수화하지 않는다. 무작위 이야기 생성은 빈 입력도 정상 사용이다.
- 대사와 구조화 원고를 적용할 때 사용자가 작성한 내용을 조용히 지우거나 덮어쓰지 않는다.
- 실제 공급자 오류·취소·시간 초과는 명시적인 실패 상태로 표시한다. 고정 샘플을 AI 성공 결과로 표시하지 않는다.
- 결과를 복사하는 것뿐 아니라 프로젝트 원고·인물·장소로 연결하는 동작을 검증한다.
- 개인정보·시크릿을 포함한 원고는 기존 AI 클라이언트의 정제·전송 정책을 유지한다.

## 4. 공개 MCP에서 확인한 스타일 23개

FAQ의 21개 표기와 현재 API가 다르다. 2026-12-09 공개 MCP `list_comic_styles({"limit":40})`는 다음 23개를 반환했다. 모두 `accessTier: free`, `isPremium: false`였다. 2026-10-13 출시 공지도 마지막 두 스타일을 설명한다. [공개 MCP 안내](https://comistitch.com/docs/mcp/), [출시 기록](https://comistitch.com/whats-new/)

| 이름 | 공개 slug | 공개 비율/방향 |
| --- | --- | --- |
| Manga Classic | `manga-classic` | `null` / `null` |
| Webtoon | `webtoon-color` | 9:16 / vertical-scroll |
| Manhwa | `manhwa` | 9:16 / vertical-scroll |
| Chibi | `chibi-cute` | 2:3 / page |
| Manhua | `manhua-chinese` | 9:16 / vertical-scroll |
| Webtoon Romance | `webtoon-romance` | 9:16 / vertical-scroll |
| Romance Manga | `romance-manga` | 2:3 / page |
| Slice-of-Life | `slice-of-life` | 2:3 / page |
| 4Koma | `four-koma` | 2:3 / page |
| Comic Noir | `noir-detective` | 2:3 / page |
| Sci-Fi | `sci-fi` | 2:3 / page |
| Fantasy | `watercolor-fantasy` | 2:3 / page |
| Superhero | `american-comic` | 2:3 / page |
| Horror | `horror` | 2:3 / page |
| Isekai | `isekai` | 2:3 / page |
| Educational | `educational` | 2:3 / page |
| Kids | `kids` | 2:3 / page |
| Semi-Realistic Comic | `semi-realistic-comic` | 2:3 / page |
| Storybook Oil Painting | `storybook-oil-painting` | 2:3 / page |
| Graphic Novel Painted | `graphic-novel-painted` | 2:3 / page |
| Hyperreal Painted | `hyperreal-painted` | 2:3 / page |
| Newspaper Comic Strip | `newspaper-comic-strip` | 3:2 / page |
| Indie Flat Webcomic | `indie-flat-webcomic` | 2:3 / page |

스타일 설명·샘플을 복사하지 않고 선·명암·색·판형을 독립적인 프리셋으로 작성한다. 스타일 선택 후에도 기존 이미지는 재생성 전까지 원래 상태를 유지해야 한다.

이번 구현의 네이티브 정본은 `packages/contracts/src/studio-comic-art-styles.ts`다. 툰스튜디오용 이름과 생성 지시를 가진 23개 스타일, 원문 유지와 17개 대사 언어를 제공한다. 위 비교 표의 비율·방향을 네이티브 지원 판형으로 복제하지 않았다. MCP와 웹은 이 정본을 공유하며, 실제 생성 요청의 스타일·언어 전달은 만화 작업대 통합에서 검증한다.

## 5. 세계관과 장소 일관성

공식 2026-11-17 안내에 따르면 장소는 이름·별칭·600자 이내 설명을 저장한다. 세계 규칙은 최대 5줄이며 공간 배치가 충돌하면 장소 설명을 우선한다. 장소 이미지는 식별용 썸네일이다. 페이지 일관성은 저장된 설명과 이전 페이지 문맥으로 유도하며, 사진 자체를 모든 컷에 복사한다는 기능은 아니다. [World 안내](https://comistitch.com/blog/world-places-launch/)

| 영역 | 확인한 동작 | 내재화 요구 |
| --- | --- | --- |
| 장소 추가 | 직접 설명, 이미지 업로드, 완성 페이지에서 저장, 공용 목록에서 사본 추가, AI 생성, 이미지 설명 | 원본 출처를 유지하고 프로젝트에서 재사용 |
| 장소 선택 | 이야기 단계에서 후보 장소를 선택하고 이름 언급을 표시 | 선택한 모든 장소를 모든 컷에 강제하지 않기 |
| 페이지 장소 | 생성 전 페이지의 장소를 직접 바꾸기 | 자동 해석과 명시적인 선택을 구분 |
| 수정 | 설명을 고친 뒤 재생성 시 새 설명 적용 선택 | 완료 이미지와 당시 설정의 스냅숏 유지 |
| 보관 | 잠금, 활성/휴식 상태, 슬롯 확장 | 사용하지 않는 장소를 삭제하지 않고 휴식 처리 |
| 재사용 | 후속 페이지와 챕터에도 장소 유지 | 세션 복원과 생성 요청에 모두 포함 |

공개 수치: 프로젝트 활성 5개, 확장 최대 15개, 개인 장소 200개, 공용 장소 보유 20개. 공용 목록은 120개/11분류다. 분류는 School, Home, City, Work, Nature, Fantasy, Sci-fi, Historical, Horror, Seasonal, Real world. AI 장소 생성과 이미지 설명은 각각 20크레딧이며 일반 장소 추가는 무료라고 안내한다. 이 수치는 비교 근거이며 툰스튜디오의 과금·인위적 제한 도입을 뜻하지 않는다.

구현 상태는 `migration`이다. 필수 검증은 별칭 중복·한글 이름 경계·비활성 장소·빈 규칙·오래된 세션·삭제된 ID·사용자가 직접 선택한 장소·프롬프트 길이·생성 취소 시 설정 보존이다.

## 6. 내보내기와 템플릿

| 공개 기능 | 증거 | 툰스튜디오 상태 |
| --- | --- | --- |
| 전체 세로 PNG | 폭 800px, 30페이지 초과 시 ZIP 권장 | 기존 이미지 export 코어 `current/source`; 생성 결과에서 긴 스트립 연결은 감사 필요 |
| 페이지 PNG ZIP | 각 페이지를 개별 PNG로 제공 | 기존 ZIP 묶음 모듈 `current/source`; 생성 화면 연결은 감사 필요 |
| 선택 페이지 PDF | 브라우저에서 이미지로 PDF 생성 | PDF 코어·기존 편집기의 페이지 범위 선택은 `current/source`; 새 생성 화면에서의 연결은 별도 검증 필요 |
| 텍스트 원고 템플릿 | 페이지·세로 웹툰·4컷의 복사와 `.txt` 다운로드 | `target` |
| 빈 컷 템플릿 | 4가로, 2×2, 3가로, 3×2; PDF/PNG 3300×2550 | 기존 컷 분할 엔진과 연결 가능한 `target` |

근거: [내보내기 도움말](https://comistitch.com/help/), [원고 템플릿](https://comistitch.com/templates/comic-script-template/), [빈 컷 템플릿](https://comistitch.com/templates/comic-strip-template/).

비교 대상의 Studio 안내는 출력이 자동으로 인쇄 규격이나 업로드 플랫폼의 요건을 충족한다고 보장하지 않는다. 툰스튜디오의 기존 인쇄 PDF·CMYK·단행본 기능은 별도 보유 기능으로 유지하며 웹용 이미지 PDF와 혼동하지 않는다. [Studio 출력 설명](https://comistitch.com/studio/)

기존 `StudioExportMenuPanel.tsx`의 `captureMultiPageExportCanvases`는 선택한 `packagePreflight.pageIndices`를 캡처하고 PDF·CBZ·규격 스트립·콘택트시트에 전달한다. 지정 페이지 캡처를 우선하며, 미지원 호스트에서는 전체 캡처의 누락 여부를 검사한 뒤 선택 범위를 추린다. `studio-pdf-export.ts`는 실제 PDF 바이트 생성, 투명 배경의 흰색 합성, 워터마크, 진행률·취소 및 인쇄 경로를 이미 제공한다. 이번 source 감사에서 별도 PDF 코어 수정이 필요한 결함은 확인하지 않았다.

`StudioAiComicDirectorPanel.tsx`는 생성한 컷을 기존 편집기의 현재/새 페이지에 적용하는 경로가 있지만 직접 PDF·ZIP을 생성하는 패널은 아니다. 따라서 새 작업대에서 페이지 적용 → 기존 내보내기로 이어지는 사용자 흐름을 입증해야 한다. 긴 스트립은 비교 제품의 30페이지 기준을 그대로 적용하지 않고 기존 `MAX_CANVAS_DIM = 16384`, 실제 확대 배율과 높이, `splitPagesForExport`의 분할 계약을 재사용한다. 이 문단은 source 감사이며 브라우저 다운로드 성공 증거를 대신하지 않는다.

## 7. 라이브러리·공개 읽기·커뮤니티·계정

2026-12-09에 조사 기준 코드의 실제 화면·클라이언트·컨트롤러·서비스를 대조했다. 아래의 기존 기능은 이번 변경에서 새로 만든 기능이 아니며, 운영 계정·결제·데이터베이스로 실행한 증거도 아니다. API 주소는 외부 요청 기준 `/api` 접두사를 포함한다.

| 기능군 | 공개 확인 범위 | 기존 툰스튜디오 대응과 상태 | 구체적으로 남은 차이 |
| --- | --- | --- | --- |
| 캐릭터 자료실 | 186개/10분류, 초상·소개·특성·이야기 씨앗·태그, 소유 사본 편집 | `partial/source`: 만화 감독 안의 캐릭터 캐논 등록·편집·삭제, 외모·의상·태그·참조 이미지, 생성 컷 갤러리, 선택 컷 프롬프트 반영. 3D 캐릭터는 별도 로컬 문서 사본을 저장·다시 열고 컷에 연결 | 공개 기획 캐릭터 카탈로그 → 소유 사본 → 생성 연결은 `target`. 경쟁 제품의 186개 자료·초상·개수 제한은 이식하지 않음. 캐논 계정 동기화의 실제 API는 아래 제한 참조 |
| 표지·연재 회차 | 캐릭터 최대 3명 참조 표지, 챕터 계속 제작 | `partial/source`: 작품·시리즈 표지, 회차 번호·첫화/최신화 이동·소유자 관리, 제목·저자명으로 만드는 인쇄 글자 표지 | 전용 AI 표지 제작 및 앞 회차의 세계관·인물을 자동 승계하는 새 생성 작업은 `target`. 시리즈의 `episodeNo`가 AI 문맥 승계를 뜻하지 않음 |
| 공개 작품·읽기 | 갤러리·작가·페이지·챕터·반응·조회·공유 | `current/source`: `/showcase`, `/showcase/work/:id`, `/showcase/series/:id`; 공개 작품·시리즈 조회, 페이지·표지 미디어, 좋아요·북마크·댓글·신고, 조회수, 공개 공유 링크 | 이번 생성 결과의 프로젝트 저장 → 릴리스 → 공개 읽기 전체 흐름은 통합 검증 필요. 기존 공개 읽기 전체를 새 구현 대상으로 세지 않음 |
| 커뮤니티 게시 | 작품/챕터·페이지 1–4장·소유 캐릭터·사진 중 한 첨부 유형 | `partial/source`: `/community`, `/community/post/:id`; 보드/카페 글, 제목·본문·태그·이미지 첨부, 공개 글 공유, 본인 삭제, 카페 접근 정책 | 작품·회차·선택 페이지·소유 캐릭터를 고유 ID로 선택하는 전용 첨부와 유형 간 배타 규칙은 `target`. 일반 이미지 업로드와 구분 |
| 반응·관계·신고 | 반응·댓글·대댓글·멘션·팔로우·추천/팔로잉·숨김·신고·차단·알림 | `partial/source`: 공개 게시글 좋아요·답글 트리·신고, 작품 댓글·좋아요·신고, `/u/:userId` 팔로우 및 창작자 팔로잉 피드. 메시지 차단·알림 설정도 별도 경로로 존재 | 메시지 차단을 공개 피드의 사용자 숨김과 동일하게 세지 않음. 공개 댓글의 `@멘션`·추천 피드 동등 동작·게시글 차단 연동은 이번 대표 경로에서 연결 근거가 없어 완료 범위에 포함하지 않음 |
| 성장·보상·초대 | 출석·미션·XP·레벨 500·티어 10·상자·배지·선물·초대 | `partial/source`: 서버 회원 창작/신뢰/판매 등급, 활동 포인트, 작품·댓글 등의 활동 크레딧, 첫 공개 작품 등 마일스톤, 초대 보너스, 사용량 화면 | 등급은 툰스튜디오의 별도 정책이다. XP 500레벨·10티어, 일일 출석, 선물상자, 사용자가 창작자에게 주는 크레딧 선물과 동일한 연결은 `target`. 운영 정책을 새로 활성화하지 않음 |
| 계정·연결·탈퇴 | 로그인·설정·연결 앱 해제·계정 삭제 | `current/source`: `/settings`의 계정 영역에서 프로필·연결 로그인 수단·탈퇴; OAuth 로그인/연결·연결 해제 API, 마지막 로그인 수단 보호, 탈퇴 시 프로필 익명화·세션 무효화 | 외부 에이전트에게 권한을 주는 계정 MCP OAuth/앱 권한 목록은 별도 `target`. 로그인 제공자 연결 해제와 구분 |
| 도움말·지원 | 도움말 검색·지원·업데이트 알림 | `current/source`: `/help` 도움말, `/support` 검색 및 로그인 지원 대화; 문의 생성·메시지·AI 재시도·담당자 전환·종료, 소유자/운영자 접근 구분 | 지원 AI의 실제 공급자 가용성과 응답 품질·운영 응대는 검증하지 않음. 비교 제품의 업데이트 구독 동등 동작은 이번 감사 범위에서 확정하지 않음 |
| 요금·서버 지갑 | 구독/일회성 지갑·이용 내역·환급·체험·Writer Pass | `partial/source`: `/membership`, `/membership/usage`; 서버 멤버십·자산별 잔액/원장·월 포함 크레딧·활동 지급, 지출·충전·초대 API와 유료 운영 게이트 | 제품별 가격·Writer Pass·환불 정책은 복제 대상이 아님. 현재 운영 스위치 값·실제 결제·실패 환급 흐름은 실행하지 않았으며 구매 가능하다고 보고하지 않음 |

### 기존 화면에서 서버까지 확인한 대표 경로

전체 경로가 아닌 웹·API 파일 표기는 각각 `apps/web/src/`, `apps/api/src/` 기준이며 같은 행의 반복 디렉터리는 생략했다. 연결 여부를 확인하기 위해 이름뿐 아니라 호출부와 서비스 본문도 읽었다.

| 대상 | 화면·클라이언트 근거 | 저장·서버 근거 |
| --- | --- | --- |
| 캐릭터 캐논 | `apps/web/src/domains/creator/ai/StudioAiComicDirectorPanel.tsx` → `canon/StudioCharacterCanonDirectorSection.tsx`, `StudioCharacterCanonManager.tsx`, `StudioCharacterCanonEditor.tsx`, `StudioCharacterCanonGallery.tsx` | `canon/useStudioCharacterCanon.ts`의 IndexedDB 로드·저장·구 localStorage 이관, `studio-character-canon.ts`의 시트 검증·컷 사용 기록. 감독 패널의 `applyCanonToSelected`가 실제 컷 프롬프트를 갱신 |
| 3D 캐릭터 보관 | `/studio/assets/characters/new` → `CharacterShaperLandingPage.tsx`; `character-platform/sculpt-workspace/StudioCharacterShaper.tsx`가 `use-studio-character-assets.ts` 사용 | `character-platform/sculpt-workspace/studio-character-asset-library.ts`의 로컬 DB 색인·새 문서 ID 복사·이름 충돌 처리·실패 롤백, `character-document-v3-repository.ts` 저장과 `linkStudioVrmCapturedScene`의 컷 연결 |
| 공개 작품·회차 | `app/routes/groups/creator-showcase-routes.tsx` → `CreateWorkPage.tsx`, `CreateSeriesPage.tsx`; `apps/web/src/platform/creator-client.ts`와 `creator-self-publishing-client.ts` | `apps/api/src/modules/creator/creator.controller.ts`·`creator.service.ts`: `GET /api/creator/works`, `/works/:id`, `/series/:id`, 표지/페이지 미디어, 작품·시리즈 변경. `series.ts`는 공개 회차 집계·회차 정렬·첫화 표지 폴백, 릴리스의 `/publish`·`/unpublish`는 `creator-self-publishing.service.ts`에 위임 |
| 커뮤니티 글·답글 | `domains/community/CommunityPostPage.tsx`, `components/fan-cafe-panel.tsx`, `fan-cafe-composer.tsx`, `fan-cafe-reply-section.tsx` | `apps/api/src/modules/community/community.controller.ts`·`community.service.ts` → `apps/api/src/server/community.ts`; `/api/community/posts`, `/:id/like`, `/:id/replies`, `/:id/reports`. 본문·첨부 검증, 로그인/카페 접근 검사, DB 저장과 부모 답글의 소속·순환·깊이 검증 |
| 팔로우·차단·알림 | `domains/account/UserProfilePage.tsx` → `platform/creator-client.ts`의 `toggleFollow`; `/messages`의 `MessagingSettingsPanel.tsx`; `/settings/notifications`의 `NotificationSettingsPage.tsx` | `creator.controller.ts`·`creator.service.ts`의 `/api/creator/users/:id/follow`, `/api/creator/feed/following`; `modules/messaging/messaging.controller.ts`·`messaging.service.ts`·`messaging.repository.ts`의 `/api/messages/blocks/:userId`. 알림 분류는 `engagement-store.ts`에 저장하며 직군 설정은 기본 워크스페이스 문서를 참조 |
| 계정·탈퇴 | `domains/account/SettingsPage.tsx`, `ConnectedAccountsSettings.tsx`, `DeleteAccountSection.tsx` → `platform/me-client.ts` | `modules/auth/auth.controller.ts`의 `GET /api/auth/accounts`, `DELETE /api/auth/accounts/:provider`; `modules/me/me.controller.ts`·`me.service.ts`의 `DELETE /api/me/account` → `server/me.ts` → `server/user-lifecycle.ts`. 마지막 로그인 수단 해제 거부, 탈퇴 시 개인정보 익명화·`sessionVersion` 증가·연결 계정/세션 정리 |
| 지원 대화 | `domains/legal/SupportPage.tsx` → `CustomerSupportChat.tsx`, `customer-support-api.ts` | `modules/customer-support/customer-support.controller.ts`·`customer-support.service.ts`·`customer-support.repository.ts`; `/api/support/conversations` 생성/조회, `/:id/messages`, `/retry`, `/escalate`, `/close`. 로그인 및 문의 소유권/운영자 검증 후 DB 접근 |
| 회원 지갑·활동 보상 | `domains/marketing/MembershipPolicyPage.tsx`, `membership/use-membership-data.ts`, `MembershipCreditGatePanel.tsx`, `MembershipMilestoneReferralStrip.tsx`; `domains/account/MembershipUsagePage.tsx` → `platform/membership-wallet-client.ts`·`membership-operations-client.ts` | `modules/membership-wallet/membership-wallet.controller.ts`·`membership-wallet.service.ts`: `/api/membership/overview`, `/activity/claim`, `/growth-milestones`; `credit-billing-mode.controller.ts`·`credit-billing-mode.service.ts`: `/billing-mode`, `/referral-claim`, `/credit-packs/purchase`; `credit-spend.controller.ts`: `/wallet/spend` |

### 저장 방식과 동등성의 경계

- 캐릭터 캐논은 기존 감독 화면에서 로컬로 재사용할 수 있다. `syncCharacterCanonToServer`가 호출하는 `/api/me/canon-characters`에 대응하는 컨트롤러·서버 구현은 조사 기준 `apps/api/src`에서 찾지 못했다. 해당 호출은 실패해도 로컬 상태를 유지하는 방식이다. 계정 간 캐논 동기화를 완료 기능으로 세지 않으며, 실제 API·충돌 처리·복원 검증을 `target`으로 남긴다.
- 공개 작품 API는 소유자에게만 보이는 초안과 일반 공개 읽기를 구분한다. 작품 상세 서비스는 소유자의 새로고침을 공개 조회수에서 제외한다. 공개 작품과 시리즈는 이미 존재하므로 별도의 복제 갤러리를 만들기보다 새 생성 결과를 기존 저장·릴리스 계약으로 넘겨야 한다.
- 커뮤니티 일반 이미지 첨부와 소유 작품/캐릭터를 가리키는 첨부 계약은 다르다. 답글 트리는 서버에 저장되며 부모 답글의 다른 글 소속·순환·깊이 초과를 거부한다. 카페 운영자의 숨김·가입/차단 정책과 개인의 공개 피드 숨김도 구분한다.
- 회원 등급 정본은 `packages/core/src/membership-wallet.ts`의 창작 등급 6종·신뢰 등급 4종·판매 등급 4종이다. 서버 지갑은 `wallet_account`·`wallet_lot`·`wallet_ledger_entry`를 읽고 포함 크레딧·예약/사용량을 처리한다. 활동/마일스톤의 `MembershipRewardDispatcherService`가 기존 포인트 지급과 `activity-credit-wallet-adapter.ts`의 크레딧 지급을 연결하고, `CommunityService.createPost` 같은 실제 쓰기 경로에서 호출된다. 오래된 보상 모듈 주석의 “어댑터 없음”만으로 미구현 처리하지 않는다.
- `/account/points`의 `asset-points-api.ts`는 여전히 `localAssetPointsApi`를 기본으로 사용한다. 브라우저 에셋 포인트 적립·사용·환급 기록을 서버 회원 지갑과 동기화된 것으로 세지 않는다. 이 파일의 오래된 “서버 지출 API 없음” 주석과 달리 `CreditSpendController`의 `/api/membership/wallet/spend`는 존재하지만, 로컬 어댑터가 이를 호출하지 않는다.
- 서버 크레딧 지출·충전은 `paid-operations-gate.ts` 및 각 서비스의 가드를 거친다. `membership-wallet.module.ts`는 현재 `AppSettingPaidOperationsStore`와 보상 dispatcher를 주입한다. 기본 거부 정책과 운영 설정은 이번 변경에서 수정하지 않았다. 실제 결제·타인에게 선물·상자 보상까지 제공한다고 확대하지 않는다.

근거: [캐릭터 안내](https://comistitch.com/blog/character-library-launch/), [갤러리](https://comistitch.com/comics/), [커뮤니티 안내](https://comistitch.com/blog/community-introduction/), [최신 출시 기록](https://comistitch.com/whats-new/), [요금](https://comistitch.com/pricing/), [크레딧 정책](https://comistitch.com/credit-policy/).

출시 기록의 최신 상태를 우선한다. 오래된 글의 “선물·출석·레벨 출시 예정” 표현은 이후 출시 기록과 다르다. 캐릭터 일관성은 참조가 돕는다는 기능 설명이며 모든 장면에서 동일한 얼굴·옷을 보장하는 품질 검증으로 간주하지 않는다.

## 8. MCP 범위

### 공개 서버: 실제 읽기 응답 확인

주소는 `https://api.comistitch.com/api/mcp`, 전송은 Streamable HTTP, 인증은 없다. 공개 [server card](https://comistitch.com/.well-known/mcp/server-card.json)의 프로토콜 버전은 `2025-06-18`이다. `tools/list`와 스타일 조회를 실제 요청했다.

| 도구 | 실제 `inputSchema` |
| --- | --- |
| `list_comic_styles` | `limit?: integer`, 1–40, 기본 20 |
| `get_pricing` | 빈 object |
| `list_public_comics` | `limit?: integer`, 1–20, 기본 10; `cursor?: string` |
| `search_blog` | `query: string`, 필수, 길이 1–100; `limit?: integer`, 1–20, 기본 5 |

모두 `readOnlyHint: true`다. `search_blog`만 `openWorldHint: true`이며 나머지는 false다. 이 도구들은 경쟁 제품 조사용이고 툰스튜디오 런타임 의존성으로 연결하지 않는다.

### 계정 서버: 공식 문서만 확인

`https://mcp.comistitch.com/mcp`와 `/mcp/standard`는 OAuth 2.1/PKCE/동적 클라이언트 등록을 사용한다고 안내한다. 문서상 도구는 `get_account`, `list_styles`, `list_characters`, `create_character`, `create_comic`, `get_comic`, `list_my_comics` 7개다. 최근 작품 조회는 10개, 만화 생성은 1–5페이지다. 입력 JSON 스키마는 문서에 공개되지 않았고 인증 없는 요청은 거절되었다. [MCP 문서](https://comistitch.com/docs/mcp/)

계정 MCP는 생성과 읽기를 지원하고, 구매·구독 변경·삭제·공개 게시·내보내기·페이지 수정·페이지 재생성은 Studio에서 하도록 안내한다. 외부 서비스의 비용·동의 정책을 툰스튜디오 정책으로 복제하지 않는다.

### 툰스튜디오의 기존 경로

`tools/toonstudio-mcp/server.mjs`에는 STDIO JSON-RPC의 도구·리소스·프롬프트 처리기가 있다. `creative-assist.mjs`는 로컬 원고 검토와 기존 `/api/studio/ai/creative-assist` 응답의 무과금 계약 검증을 제공한다. 계정 OAuth 원격 서버나 이미지 페이지 생성까지 동등하게 연결되었다는 의미는 아니다.

기존 `studio.ai.run_creative_assist`의 입력은 필수 `mode`·`inputText`, 선택 `projectTitle`·`remote`·`dryRun`이다. 원고 길이는 2–6,000자이며 현재 카탈로그의 14개 모드를 검증한다. `remoteStatus: completed`일 때만 실제 원격 결과가 포함되고, 원격 미요청·미설정·실패·드라이런은 별도 상태로 반환된다. 이 14개 모드가 신규 65개 기획 프리셋이나 이미지 만화 생성 도구를 자동으로 제공한다고 세지 않는다.

### 이번 변경의 MCP 등록: `current/source`

| 도구 | 구현한 범위 | 실행 상태 |
| --- | --- | --- |
| `studio.story.list_presets` | 웹과 같은 65개 프리셋·8개 분류·입력 스키마·기본값·17개 출력 언어 | 읽기 전용 조회 |
| `studio.story.prepare_prompt` | 프리셋별 검증·민감정보 정제·웹과 동일한 프롬프트 구성 | `prepared`, `aiExecuted: false` |
| `studio.comic.list_styles` | 네이티브 작화 스타일 23개·원문 유지/17개 대사 언어 | 읽기 전용 조회 |

세 도구를 실제 STDIO 서버·CLI에 등록했고 기존 도구를 포함해 총 47개다. 공용 계약이 없는 단독 복사본은 `contract-unavailable`을 반환한다. 네트워크 요청·프로젝트 저장·이미지 생성은 수행하지 않는다. 원격 AI 생성·World 읽기/변경·계정 OAuth 연결·프로젝트 원격 저장은 `target`이다. 기존 14개 모드의 비용·오류 가드는 변경하지 않았다. 구현과 검증: `tools/toonstudio-mcp/tools-story.mjs`, `story-tools.test.mjs`, 공용 `studio-story-tool-catalog.ts`·`studio-story-tool-prompts.ts`.

## 9. 기존 모듈 재사용 지도

아래 경로는 조사 기준 코드 또는 담당 트랙의 source 조회로 확인한 재사용 지점이다. 새 파일의 존재만으로 실제 제품 연결을 완료 처리하지 않는다.

| 역할 | 기존 경로 | 상태 |
| --- | --- | --- |
| 장면 계획·참조 이미지 생성 | `apps/web/src/domains/creator/ai/studio-ai-client.ts` | `current/source` |
| 무료 텍스트·이미지 요청 | `apps/web/src/domains/creator/workspace/server-ai-client.ts` | `current/source` |
| 무료 이미지 생성·다중 참조 | `apps/web/src/domains/creator/ai/studio-ai-free-image.ts` | `current/source` |
| 원고 후보 관리 | `apps/web/src/domains/creator/ai/studio-scenario-candidate-workflow.ts` | `current/source` |
| 만화 감독 세션·API | `apps/web/src/domains/creator/ai/studio-ai-comic-director-session.ts`, `studio-ai-comic-director-api.ts` | `current/source` |
| 집필 도구·입력 계약 | `packages/contracts/src/studio-story-tool-catalog.ts`, `studio-story-tool-prompts.ts` | 이번 변경 `current/source`, 웹·MCP 공유 |
| 작화 스타일·대사 언어 | `packages/contracts/src/studio-comic-art-styles.ts` | 이번 변경 `current/source`, 웹·MCP 공유 |
| 집필 초안 화면 | `apps/web/src/domains/creator/story-tools/StudioStoryToolsPage.tsx`, `StudioStoryToolsPanel.tsx` | 이번 변경 `current/source`, 기존 텍스트 생성 클라이언트 연결 |
| 이미지 인코딩·다운로드 | `apps/web/src/domains/creator/export/studio-export.ts` | `current/source` |
| PDF 바이트 생성·렌더링·다운로드 | `apps/web/src/domains/creator/export/studio-pdf-export.ts` | `current/source` |
| 인쇄·단행본 PDF | `apps/web/src/domains/creator/export/studio-pdf-print-export.ts`, `studio-book-pdf-export.ts` | `current/source` |
| 납품 목록(소재 목록·나눌 계획, 그림은 없음) | `apps/web/src/domains/creator/publishing/delivery-archive/delivery-pack-bundler.ts` | `current/source` |
| MCP STDIO 서버 | `tools/toonstudio-mcp/server.mjs` | `current/source` |
| MCP 원고 보조 | `tools/toonstudio-mcp/creative-assist.mjs` | `current/source` |
| MCP 기획 조회·프롬프트 준비 | `tools/toonstudio-mcp/tools-story.mjs` | 이번 변경 `current/source`, AI 실행은 하지 않음 |

## 10. 이번 구현과 남은 검증

주요 구현 범위는 65개 기획 도구, 세계관·장소 문맥, 생성 화면 연결, 스타일 확장, 원고 보존과 내보내기 연결 감사다. 7절의 공개 읽기·시리즈·커뮤니티·회원 지갑·보상·계정·지원은 상당 부분 기존 코드에 있으며 이번 기능 추가의 실적으로 세지 않는다. 구체적으로 남은 차이와 운영 검증 범위를 포함해 서비스 전체의 동등 구현 완료를 의미하지 않는다.

현재 연결 경로는 `/studio/ai-lab`의 집필/만화 작업대 링크, 지연 로딩되는 `/studio/story-tools`, 기존 만화 감독 경로 `/studio/compose/new`다. 집필 경로는 `studio-route-registry.ts`의 정식 등록·전문 도구 discovery 목록과 같은 주소를 사용한다. 새 경로를 만들 때 기존 만화 감독의 세션·프로젝트 경로는 유지한다.

World의 장소 저장·별칭·규칙, 구조화 원고 보존, 스타일 전달, 만화 작업대의 생성·페이지 적용은 루트 통합 브랜치에서 `migration` 중이다. 집필 화면의 생성 클라이언트 연결과 단위 테스트는 실제 로그인 공급자에서 작품을 생성하고 다운로드한 운영 증거를 대신하지 않는다. 결제·구독·크레딧 지갑, 커뮤니티·보상 경제, 계정 OAuth 원격 MCP, MCP를 통한 만화 생성까지 이번 변경에서 새로 완성했다고 보고하지 않는다.

- [x] 공개 도구 이름·분류·URL 65개 대조
- [x] 기본 폼 9종의 공개 입력 계약 확인
- [x] 공개 MCP 도구 4종 스키마와 스타일 23개 실제 조회
- [x] 세계관·원고 보존·내보내기·라이브러리·커뮤니티·계정 문서 대조
- [x] 기존 캐릭터·표지/회차·공개 읽기·댓글/팔로우/신고·회원 보상/지갑·계정 삭제/지원의 화면·클라이언트·API·서비스 대응 감사 (`current/source`와 `partial/source` 구분)
- [x] 집필 기능을 정식 지연 로딩 경로·AI 허브 링크·전문 도구 목록에 연결 (`current/source`)
- [x] 집필·스타일 정본을 웹과 MCP가 공유하고 읽기 전용 준비 도구 3개 등록 (`current/source`)
- [ ] 만화 작업대에서 집필 결과·World·스타일·페이지 생성·프로젝트 저장의 전체 흐름 통합 검증
- [ ] 입력·취소·실패·오래된 저장 데이터·출력 전달 회귀 검증
- [ ] 데스크톱/모바일 렌더링·사용 흐름 검증
- [ ] 해당 변경 SHA의 원격 병합·운영 반영과 스모크 확인

검증을 마친 항목만 실제 테스트·브라우저·배포 증거에 근거해 갱신한다. 기존 코드의 존재, 공개 문서의 설명, 로컬 테스트의 통과, 운영 반영을 각각 별도로 기록한다.

### 현재 확보한 로컬 검증과 한계

- 집필 도구 트랙의 기존 UI·프롬프트·기록 테스트 16개 통과. 생성 API 호출은 테스트 응답을 사용한 클라이언트 검증이다.
- 경로 연결 후 정식 Vitest 설정으로 관련 8개 파일의 115개 테스트 통과. 위 집필 16개를 포함하며, 실제 앱 경로 매칭·기존 compose 진입 유지·registry/discovery·시각 분류·AI 허브 링크를 검증했다. 초기 실행에서 기존 테스트가 읽는 source 1개가 sparse 범위에 없어 실패했고 필요한 추적 파일을 추가한 뒤 해당 14개 테스트가 모두 통과했다.
- MCP 테스트 38개(새 기획 도구 8개와 기존 30개) 통과. 실제 CLI·STDIO 호출, 민감정보 정제, 네트워크·파일 저장 미실행, 계약이 없는 설치의 실패 상태를 확인했다.
- 공유 계약 3개와 웹 wrapper 2개의 strict TypeScript, 변경 코드 ESLint, 변경 파일 Secretlint 통과.
- 경로 연결의 변경 코드 10개 ESLint, 문서를 포함한 11개 파일 Secretlint, 앱 경계 검사 통과. 브라우저 렌더링 검증과 구분한다.
- 경로 변경의 `typecheck-shards.mjs --changed-only --base=HEAD`는 앱 라우트가 가리키는 화면의 의존성이 sparse 범위에 없어 누락 모듈 및 연쇄 타입 진단으로 실패했다. 타입검사 통과로 기록하지 않으며 전체 checkout에서 재검증한다.
- `node scripts/agent-harness.mjs check`: MCP worktree에서 필요한 추적 파일을 sparse 범위에 추가한 뒤 통과했다.
- 전체 `harness verify`와 architecture 검사는 sparse 범위에 없는 기존 앱·테스트·모바일 경로 때문에 차단되었다. 전체 게이트 성공으로 기록하지 않으며 통합 브랜치에서 재검증한다.
- 실제 브라우저의 데스크톱/모바일 화면, 로그인 공급자 생성 품질, 파일 다운로드, 원격 병합·운영 배포는 이 원장 작성 작업에서 수행하지 않았다. 해당 구현 트랙의 실제 증거로 별도 갱신한다.

## 11. 통합된 작업 흐름 사용법

아래는 이번 통합 브랜치의 동작 안내다. 해당 소스의 운영 배포 여부와는 별개다.

1. `/studio/ai-lab`에서 **집필 도구 열기** 또는 **만화 작업대 열기**를 누른다. 집필 도구 전용 주소는 `/studio/story-tools`, 새 기기 제작 세션은 `/studio/compose/new`다.
2. 독립 집필 화면에서 결과의 **대본에 사용**을 누르면 새 기기 세션에 저장한 뒤 만화 작업대로 이동한다. 작업대에서는 제목과 인물 설명을 적고 **집필 도구 65종**을 펼쳐 같은 도구를 사용할 수 있다. 작업대 안의 집필 결과를 **대본에 사용**할 때 기존 원고가 있으면 교체·뒤에 추가·취소 중 하나를 고른다. 긴 결과를 12,000자로 조용히 자르지 않으며 나누어 넣도록 안내한다.
3. 화풍과 새 대사의 언어를 고르고, 반복해서 등장할 장소의 이름·별칭·설명·고정 요소를 저장한다. 작품 전체 규칙은 장소를 선택하지 않은 컷에도 전달된다. 장소를 지정한 컷은 당시 장소와 세계 규칙을 복사해 보관한다.
4. 산문은 기존 텍스트 AI 경로에 요청한다. 번호 원고는 AI를 호출하지 않고 가져온다. 다음 예시는 직접 작성한 시험 원고이며 모델이 생성한 결과가 아니다.

```text
Page 1
Panel 1
배경: 달빛 서점. 왼쪽 창문으로 빛이 들어온다.
다온: 이 책에는 우리 이야기가 적혀 있어.

Panel 2
구도: 책장을 넘기는 손의 접사.
유리: 마지막 장은 아직 비어 있네.
```

5. 컷 미리보기에서 원문 대사와 장소를 검토한다. 새 구성은 기존 컷 뒤에 추가하며 기존 그림과 후보를 보존한다. 장소 원본을 수정해도 이전 컷은 바뀌지 않는다. 해당 컷의 **최신 설정 적용**을 누르면 새 기준을 적용하고 승인을 해제한다.
6. **그림 생성·편집·내보내기로 이어가기**로 기존 편집기에 넘긴다. 원본 기기 세션의 ID와 사용자 범위를 함께 전달해 장소 기준을 복원한다. 게스트 기기 세션은 이 연결 때문에 서버 승인이나 로그인 세션으로 바뀌지 않는다.
7. 그림 제작·후보 선택·네이티브 말풍선·내보내기는 기존 편집기 기능을 이용한다. 실제 공급자 요청 성공과 파일 출력 품질은 별도의 실행 검증이 필요하다.

### 저장과 복구

- 집필 기록은 계정마다 분리하고 최근 10건의 입력·결과를 복원한다. 게스트 기록을 로그인 계정으로 자동 이관하지 않는다. 생성 중 계정을 바꾸면 기존 요청을 취소하고 늦은 응답을 적용하지 않는다.
- 독립 집필 화면은 저장이 끝나기 전에 이동하지 않는다. 저장 실패 시 결과·기록을 유지하고 같은 버튼으로 다시 시도한다. 저장 큐 대기 중 계정이나 화면이 바뀌면 새 초안 쓰기를 취소하며, 이미 시작한 저장의 늦은 완료는 다른 계정의 화면을 이동시키지 않는다.
- 작업대의 저장 실패는 화면의 원고·컷을 유지한다. **기기 저장 다시 시도**는 AI 생성을 다시 요청하지 않는다.
- 편집기 검수 저장은 원래 작품의 저장 큐를 사용한다. 입력 직후 패널을 닫아도 이미 입력한 변경은 원래 작품에 저장하며, 완료 결과를 다른 작품의 화면에 반영하지 않는다.
- 기기 저장과 서버 동기화는 구분한다. 기기 저장 성공만으로 다른 기기나 계정에서 복원됨을 보장하지 않는다.

### 범위와 제한

- 한 번에 12,000자, 명시적 번호 원고는 24컷까지 가져온다. 중복 번호·빈 컷·상한 초과는 오류로 알리고 기존 원고를 보존한다.
- 원본 페이지·컷 번호는 출처 정보로 보존한다. 미리보기는 기존 세로 컷 배치를 사용하므로 원본의 인쇄 지면 배치나 여러 편집기 페이지가 자동으로 재현됐다는 의미는 아니다.
- 장소는 64개, 장소별 별칭은 8개, 고정 요소와 작품 규칙은 각각 5개까지다. 잠금·휴식은 기존 컷의 설정을 바꾸지 않는다. 사용 권한이 확인되지 않은 장소는 새 생성 문맥에 보내지 않는다.
- MCP의 신규 세 도구는 조회와 프롬프트 준비까지 제공한다. `prepared` 응답을 AI 실행·이미지 생성·원격 저장 성공으로 해석하지 않는다.
