# 캐릭터 토크 음성 낭독과 접근성 있는 웹툰 만들기 안내

- 상태: 2~4절은 이 변경(`claude/swq-voice` 브랜치)이 구현하고 테스트한 기능(**current** — 병합 전에는 이 브랜치에만 있다)이다. 5절은 이 변경의 검증 기록(current), 6절은 자동으로 판정하지 못하는 것, 7절은 아직 하지 않은 일(**target**)과 알려진 공백(**legacy exception**)이다.
- 기준 커밋: `c02cd0641729a166df1ba00598e7896d32aadd7c`. 이 문서의 코드 사실은 작업 브랜치의 분기점(`22b9c5cb`)과 그 위의 커밋을 읽어 확인했다.
- 작성일: 2026-10-16
- 대상: `/character-chat`(캐릭터 토크), `/character-chat/manage`(작가용 관리), `/learn/accessibility`(새 학습 안내), `/accessibility`(안내 링크), 받아쓰기 버튼 컴포넌트 `StudioDictationMicButton`
- 함께 보기: [웹툰 제작 과정·직무·교육기관 안내](../learn/webtoon-process-education-directory.md)

두 가지 기능을 한 변경으로 묶었다. 하나는 캐릭터 토크의 답변을 **브라우저 내장 음성**으로 읽어 주는 기능이고, 다른 하나는 접근성을 고려해 웹툰을 만드는 방법을 한 쪽에 모은 학습 안내다. 두 기능은 학습 안내의 "소리로 듣기" 구간에서 서로 이어진다.

## 1. 한눈에 보기

| 항목 | 상태 | 위치 | 비고 |
| --- | --- | --- | --- |
| 캐릭터 답변 듣기·정지 | current | `/character-chat` 대화 화면 | 캐릭터 메시지마다 버튼이 붙고 Esc로도 멈춘다 |
| 낭독 도구줄 | current | 대화 화면의 입력란 위 | 자동 낭독(기본 꺼짐), 온라인 음성 허용(기본 꺼짐), 읽는 음성 안내, 상태 안내 |
| 작가용 낭독 선호 | current | `/character-chat/manage` 프로필 폼 | 음성·음색 힌트·속도·높낮이를 정하고 미리 듣는다 |
| 읽기 좋은 답변 규칙 | current | `character-chat-prompt.ts`, `character-chat-engine.ts` | 자동 낭독이 켜진 경우에만 시스템 프롬프트에 한 줄을 더한다 |
| 접근성 있는 웹툰 만들기 | current | `/learn/accessibility` | 다섯 구간, 단축키 표, 받아쓰기 안내 표, 게시 전 점검표, 한계, 참고 자료 |
| 받아쓰기 버튼(`StudioDictationMicButton`) | current | `StudioLocalizationPanel.tsx` 원문 음성 받아쓰기 입력 | 다국어 번역·대사 패널에 장착됨(3.4절) |
| 받아쓰기 버튼의 캔버스 인라인 대사 편집기 장착 | target | `StudioTextEditOverlay` | 인라인 포커스(`onBlur`) 설계 후 확장 예정(3.4절) |

이 변경이 **하지 않은 것**은 다음과 같다: 외부 TTS 서비스 호출, 음성 복제, 서버에 음성 저장, 새 런타임 의존성, DB 마이그레이션, 새 API 경로.

## 2. 캐릭터 토크 음성 낭독

### 2.1 설계 약속

- 소리는 브라우저의 `speechSynthesis`가 낸다. 한국어 음성 순위화와 문장 분절은 프로모 보이스 스튜디오(`creator/promo/promo-voice-studio.ts`)가 이미 쓰는 `shared/lib/natural-browser-speech.ts`를 그대로 재사용한다. 이 변경이 그 파일을 고치지는 않았다.
- 음성 파일·녹음·복제 음성을 만들거나 저장하지 않는다. 낭독 컨트롤러가 들고 있는 것은 읽고 있는 메시지 id와 안내용 사건뿐이고, 메시지 본문은 재생을 요청하는 동안에만 쓴다.
- 작가가 프로필에 저장하는 값은 "어떤 느낌으로 읽을지"(음성 식별자·음색 힌트·속도·높낮이)뿐이다. 실제 소리는 듣는 사람 기기의 브라우저가 그 자리에서 만든다.

### 2.2 저장 위치와 하위 호환

| 값 | 정하는 사람 | 저장 위치 | 기본값 |
| --- | --- | --- | --- |
| 낭독 선호 `voice` (`voiceURI`·`gender`·`rate`·`pitch`) | 작가 | 캐릭터 프로필의 선택 필드 `CharacterChatProfile.voice`. 프로필 저장소(브라우저 IndexedDB, 키 `toonstudio-character-chat-v1`)에 프로필과 함께 남는다 | 필드 없음 — 기본값이면 만들지 않는다 |
| 자동 낭독 `autoRead` | 듣는 사람 | 이 기기·브라우저의 localStorage, 키 `toonstudio-character-chat-voice-settings-v1` | 꺼짐 |
| 온라인 음성 허용 `allowOnlineVoices` | 듣는 사람 | 같은 키 | 꺼짐 |

- **하위 호환.** `voice`는 선택 필드다. 이 필드가 생기기 전에 저장된 프로필은 그대로 읽히고 기본 낭독 값으로 해석된다. 낭독을 설정하지 않은 프로필은 저장할 때 `voice`를 만들지 않으므로 JSON 모양이 이전과 같다. 프로필을 고칠 때 초안에 `voice`가 없으면 기존 값을 지우지 않고 유지한다. 저장소 스키마 버전(`version: 1`)과 마이그레이션은 바꾸지 않았다.
- **듣는 사람 설정은 서버로 가지 않는다.** 자동 낭독과 온라인 음성 허용은 이 기기의 localStorage에만 남는다. 정확히 `true`인 값만 켜진 것으로 읽으므로 깨진 값이 소리를 켜는 일은 없고, 저장소를 못 쓰는 환경(사생활 보호 창 등)에서는 메모리 값으로 동작하다가 새로고침하면 기본값으로 돌아간다.
- **서버 미러.** 프로필 저장소는 로그인 상태에서 프로필을 `/api/me/character-chat-profiles`로 보내 보는 write-through를 시도하고, 실패해도 로컬이 정본이다. `voice`가 있는 프로필은 그 본문에 `voice`가 포함된다. 이 저장소의 `apps`·`packages`에서는 이 경로 문자열을 검색해도 웹 저장소 코드 외에 받는 쪽 코드가 나오지 않는다. 이 변경은 서버를 바꾸지 않았다.

### 2.3 값의 범위

| 값 | 최솟값 | 최댓값 | 한 칸 | 기본 | 상수 |
| --- | ---: | ---: | ---: | ---: | --- |
| 말하는 속도 `rate` | 0.80 | 1.25 | 0.05 | 1.00 | `CHARACTER_CHAT_VOICE_RATE_MIN`·`_MAX` |
| 목소리 높낮이 `pitch` | 0.85 | 1.15 | 0.05 | 1.00 | `CHARACTER_CHAT_VOICE_PITCH_MIN`·`_MAX` |

- 음성 식별자 `voiceURI`는 제어 문자를 지우고 200자(`CHARACTER_CHAT_VOICE_URI_MAX`)로 자른다.
- 한 번에 브라우저에 맡기는 분절의 최대 글자 수는 60자(`CHARACTER_CHAT_SPEECH_SEGMENT_CHARS`)다. 글자나 숫자가 하나도 없는 분절("…"만 있는 조각 등)은 계획에서 뺀다.
- 범위는 알아듣기 어려운 극단값을 막으려고 공용 분절 계획이 받는 한계(속도 0.65~1.55, 높낮이 0.7~1.35)보다 좁게 잡았다. 저장 값은 **배율**이다. 공용 계획이 `dialogue` 스타일의 기본값(속도 0.97, 높낮이 1.00)에 이 배율을 곱하고 문장 끝 부호에 따른 작은 변화를 더하므로, 브라우저에 실제로 넘기는 값은 이 범위와 정확히 같지 않다.
- 숫자가 아니거나 범위 밖의 값, 알 수 없는 모양은 `normalizeCharacterChatVoicePreference`가 기본값으로 되돌리거나 범위로 자른다.

### 2.4 음성을 고르는 규칙

1. 후보는 한국어 음성뿐이다. `allowOnlineVoices`가 꺼져 있으면 브라우저가 기기 안에서 합성한다고 밝힌 음성(`localService`)만 남긴다. 켜면 "원격"으로 표시된 온라인 음성도 후보가 되고, 화면은 읽는 음성이 온라인(원격)인지 이 기기 안인지 함께 적는다.
2. 작가가 고른 음성(`voiceURI` 또는 이름이 같은 음성)이 후보에 있으면 그것을 쓴다. 없으면 음색 힌트(`gender`)를 반영해 순위를 매긴 1위를 쓴다. 팬의 기기에 같은 음성이 없는 것은 정상이며, 작가 폼이 이를 먼저 알린다.
3. 기기가 음성 목록을 아직 알려 주지 않았으면(빈 목록) 브라우저 기본 음성에 한국어(`ko-KR`)만 지정해 맡긴다. 기기는 목록을 늦게 채울 수 있어서 읽기 직전에 한 번 더 읽고, `voiceschanged` 이벤트도 듣는다.
4. 허용된 범위에 쓸 수 있는 한국어 음성이 없으면 읽지 않고 이유를 안내한다(2.8절).

### 2.5 컨트롤러와 수명 주기

- 한 번에 한 메시지만 읽는다. 같은 메시지를 다시 누르거나 다른 메시지를 누르면 읽던 것을 먼저 끊는다.
- 브라우저의 `speechSynthesis`는 문서에 하나뿐이다. 프로필 폼의 미리 듣기와 미리보기 대화처럼 컨트롤러가 둘 이상이어도, 새로 읽기 시작하는 컨트롤러가 앞서 읽던 컨트롤러를 먼저 놓게 해서 소리가 끊긴 쪽에 "읽는 중" 표시가 남지 않게 했다.
- 끊긴 재생의 늦은 콜백은 세대 번호로 무시한다. 어떤 메서드도 예외를 던지지 않고, 실패는 `failed` 사건으로 알린다.
- 긴 답변은 문장 단위로 끊어 한 분절씩 읽는다(2.3절).
- **멈추는 경우:** 정지 버튼, `Esc`(한글 조합 중의 `Esc`는 조합 취소이므로 건드리지 않는다), 화면을 떠남(언마운트), 다른 캐릭터로 바뀜, 탭을 닫거나 페이지를 떠나는 `pagehide`.
- **자동 낭독:** 듣는 사람이 켠 경우에만, 비동기로 도착한 답변이 도착한 시점에도 같은 캐릭터의 화면이 살아 있을 때만 읽는다. 그사이 화면을 떠났거나 캐릭터가 바뀌었으면 읽지 않는다. 일부 브라우저는 사용자가 직접 누르지 않은 낭독을 막을 수 있어서, 도구줄 설명에 이를 적었다.

### 2.6 화면과 접근성

**듣는 사람 화면(`CharacterChatThread`).**

- 캐릭터 메시지마다 `듣기` 버튼이 있고, 읽는 동안 같은 자리의 버튼이 `정지`로 바뀐다. 접근 가능한 이름은 `○○의 답변 듣기`·`○○의 답변 낭독 정지`로, 보이는 글자("듣기"·"정지")를 포함한다(WCAG 2.5.3 Label in Name). 같은 이름의 버튼이 메시지마다 생기므로 캐릭터 이름을 붙여 구분한다. 버튼 최소 높이는 `min-h-11`이다.
- 입력란 위의 낭독 도구줄에는 `음성 낭독 설정` 펼침 버튼(`aria-expanded`·`aria-controls`), 읽는 동안에만 나타나는 `낭독 멈추기` 버튼(`aria-keyshortcuts="Escape"`), 스위치 두 개(`새 답변을 자동으로 읽기`, `온라인 음성도 허용`), 지금 읽을 음성 한 줄, `Esc` 안내가 있다. 스위치는 왜 꺼져 있는지를 설명 문장으로 `aria-describedby`에 연결했다.
- 시작·종료·정지·오류는 하나의 `role="status"` `aria-live="polite"` 영역이 알린다. 오류일 때만 눈에 보이고 평소에는 화면 낭독기 전용이다.
- 브라우저가 음성 합성을 지원하지 않으면 듣기 버튼을 만들지 않고 `role="note"`로 이유 한 줄을 보인다. 대화는 글로 계속할 수 있다.

**작가 화면(`CharacterChatVoiceFields`, `/character-chat/manage`).**

- 프로필 폼의 "음성 낭독 (선택)" 묶음(`fieldset`·`legend`)이다. 읽는 음성 선택, 음색 힌트(자동 선택·여성 음색 우선·남성 음색 우선), 속도·높낮이 슬라이더(`aria-valuetext`로 값을 읽어 준다), `미리 듣기`(첫 인사말이 있으면 그것을 읽고 없으면 기본 문장을 읽는다), `온라인 음성도 보기` 스위치, 상태 안내로 이루어진다.
- 저장된 음성이 이 기기에 없으면 "저장된 음성 (이 기기에는 없음)" 항목을 따로 보여, 선택이 조용히 바뀌지 않는다. 온라인 음성이라 목록에서 숨겨졌을 때는 "저장된 음성 (온라인 음성이라 숨겨 둠)"으로 가른다.
- 브라우저가 지원하지 않으면 음성 선택은 비활성화하고 미리 듣기를 숨기며, 아래 값은 그대로 저장된다는 안내를 보인다.

### 2.7 답변 생성과의 연결

`CharacterChatEngineInput.readAloud`(선택)가 `true`이면 시스템 프롬프트에 규칙 한 줄(`CHARACTER_CHAT_READ_ALOUD_RULE`)이 더해진다.

> - 이 답변은 소리 내어 읽힐 수 있다. 이모지·마크다운·괄호 속 행동 묘사 없이, 입으로 말하는 대사만 짧은 문장으로 쓴다.

- 대화 화면은 낭독이 지원되고 자동 낭독이 켜져 있을 때만 `readAloud: true`를 넘긴다. 생략하거나 `false`이면 프롬프트가 이 옵션이 생기기 전과 글자 단위로 같다(프롬프트 시험이 고정한다).
- 공용 분절기는 이모지·마크다운 기호·링크를 정리하지만 **괄호 속 행동 묘사는 걸러내지 않는다.** 듣기 버튼을 직접 눌러 읽는 답변은 위 규칙 없이 만들어진 글이라, 괄호 지문이 있으면 소리로도 그대로 읽힌다(7절).

### 2.8 읽지 못할 때의 안내

| 사유 | 안내 문구 |
| --- | --- |
| `no-korean-voice` | 이 기기에서 한국어 음성을 찾지 못했어요. 기기 설정에서 한국어 음성을 설치하면 읽어 줄 수 있어요. |
| `no-local-korean-voice` | 기기 안에서 합성하는 한국어 음성이 없어요. ‘온라인 음성도 허용’을 켜면 브라우저의 온라인 음성으로 읽을 수 있어요. |
| `nothing-to-read` | 읽을 수 있는 글자가 없는 메시지예요. |
| `unsupported` | 이 브라우저는 음성 낭독을 지원하지 않아요. |
| `playback-failed` | 음성 낭독을 시작하지 못했어요. 듣기를 다시 눌러 주세요. |

듣는 쪽 도구줄과 작가의 미리 듣기가 같은 문구(`character-chat-speech-copy.ts`)를 쓴다. 영어 문구도 쌍으로 있다.

## 3. 접근성 있는 웹툰 만들기 안내

### 3.1 위치와 연결

- 경로는 `/learn/accessibility`다. `/learn/process`·`/learn/careers`·`/learn/education`과 같은 방식으로 `LearnPage`의 정확한 경로 분기에서 `AccessibleWebtoonGuidePage`를 렌더링하고, 학습 내비(`LearnSectionShell`)에서 `교육 안내` 다음 목적지 `접근성 있는 웹툰 만들기`로 둔다. 학습 기록·강좌 계약(레슨 수, 실습 요구)은 건드리지 않았다.
- 공개 사이트 크롬 분류(`shared/components/site-public-routes.ts`), 라우트 제목 표(`app/routes/creator-resource-titles.ts`), 사이트맵 디렉터리의 "학습·기획" 묶음(`domains/legal/site-directory-data.ts`)에 등록했다. 사이트맵과 사이트 검색에서도 찾을 수 있다.
- 접근성 안내(`/accessibility`)의 행동 줄에 "접근성 있는 웹툰 만들기" 링크를 더했다. 링크는 경로 문자열뿐이라 legal 도메인이 learn 도메인을 가져오지 않는다.
- 내용은 `accessible-webtoon-guide.ts`의 정적 데이터(ko/en 쌍)이고, 화면은 활성 로케일로 문구를 고르기만 한다.

### 3.2 구성

| 구간 id | 제목 | 상태 | 다루는 것 | 기능 링크 |
| --- | --- | --- | --- | --- |
| `keyboard` | 키보드로 작업하기 | 일부 | 기능·설정 찾기(Ctrl+K·⌘K·F1), 단축키 도움말(?), 단축키 설정 탭, 대사 편집 중 키 동작, 마우스·키보드 프로필 | `/studio/manual/shortcuts` `/studio/manual/lettering` `/studio/new` |
| `dictation` | 말로 대사 입력하기 | 일부 | 다국어 번역·대사 패널 장착 동작, 지금 쓸 수 있는 대안, 지원 브라우저, 소리가 가는 곳, 정확도의 한계 | `/studio/environment` `/studio/manual/lettering` |
| `display` | 보기 편한 화면 고르기 | 일부 | 고대비 테마, 움직임 줄이기, 큰 조작 영역, 집중·접근성 프로필 | `/settings` `/accessibility` |
| `readers` | 독자를 위한 대체 텍스트와 읽기 순서 | 일부 | 작품 대체 텍스트 칸, 쓰는 법, 읽기 순서, 내보내기 사전 점검의 확인 칸, 글자 크기와 대비 | `/studio/publish` `/studio/manual/export` `/learn/lessons/lettering` `/learn/lessons/character-silhouette` |
| `listen` | 소리로 듣기: 캐릭터 토크 낭독 | 일부 | 듣기·정지, 자동 낭독과 온라인 음성의 기본 꺼짐, 읽지 못할 때, 작가의 목소리 설정 | `/character-chat` `/character-chat/manage` `/studio/environment` |

구간 밖의 블록은 다음과 같다.

| 블록 | 개수 | 내용 |
| --- | --- | --- |
| 단축키 표 | 13행 | 캡션·행 머리글·`<kbd>`. 11행은 `STUDIO_MANUAL.md` 부록 표와 같은 키이고, 대사 편집 적용·취소 2행은 대사 편집기의 `aria-keyshortcuts`와 같다 |
| 받아쓰기 안내 표 | 6행 | 화면에 나오는 한국어 문장 그대로, 뜻, 할 일 |
| 게시 전 점검표 | 7개 | 체크 진행을 `aria-live`로 알린다. 체크 표시는 저장하지 않는다 |
| 알아 둘 한계 | 7개 | 3.3절의 정직성 규칙을 화면에도 드러낸다 |
| 참고 자료 | 4개 | W3C WAI·WCAG 2.2·MDN. 새 창으로 열림을 접근 가능한 이름에 적는다 |

### 3.3 근거 없는 주장 금지

이 안내는 화면과 코드에서 직접 확인한 내용만 적는다. 시험이 다음을 고정한다.

- 단축키는 `STUDIO_MANUAL.md` 부록 표와 같은 키를 쓴다. 기능 찾기·단축키 도움말·대사 편집 키는 구현 소스에 실제로 있다.
- 받아쓰기 안내문 여섯 개는 `studio-speech-dictation.ts`가 보여 주는 한국어 문장과 같다.
- 설정 화면 이름(애플리케이션 설정, 작업 환경 빠른 맞춤, 동작 줄이기, 고대비 등), 작품 대체 텍스트 칸(최대 1,000자), 독자 화면의 대체 텍스트 규칙, 내보내기 사전 점검의 대상별 요구는 구현과 같다.
- 낭독 속도·높낮이 범위와 자동 낭독·온라인 음성의 기본 꺼짐은 구현 상수와 같다.
- 본문에 나온 모든 수치는 근거 목록에 있어야 한다. 근거 없는 수치(정확도, 지원 브라우저 비율 등)가 생기면 시험이 실패한다.
- 화면에는 확인일(`2026-10-16`)과 기능별 상태(지금 쓸 수 있어요 / 일부만 / 준비 중)를 아이콘과 글자로 함께 보인다.

### 3.4 받아쓰기 장착 범위와 "일부" 상태 기준

`StudioDictationMicButton`과 순수 로직(`studio-speech-dictation.ts`)은 Studio 다국어 번역·대사 패널(`StudioLocalizationPanel.tsx`)의 원문 음성 받아쓰기 입력에 장착되어 있다(`current`). 다만 캔버스 위 대사 인라인 편집기(`StudioTextEditOverlay`)는 입력란이 포커스를 잃으면 대사를 적용(`onBlur`)하므로, 인라인 장착은 별도 포커스·키보드 설계(`target`)로 남아 있다. 이에 따라 안내는 구간 상태를 `일부(partial)`로 표시한다.

버튼 장착 화면 목록이 바뀌면 `accessible-webtoon-guide.test.ts`의 장착 감지 시험이 실패해, 가이드의 `dictation` 구간 상태와 이 문서를 함께 갱신하게 한다.

### 3.5 받아쓰기 버튼의 발견성 개선

버튼의 보이는 글자("말로 입력")만으로는 알 수 없는 조건을 미리 알리도록 최소한으로 고쳤다.

- 전역 툴팁이 읽는 `data-tooltip`(제목)과 `data-tooltip-description`(설명)을 더했고, 같은 설명을 `aria-describedby`로 연결한 화면 낭독기 전용 문장으로도 둔다. 듣는 동안에는 "다시 누르면 듣기를 멈춰요…" 설명으로 바뀐다.
- 설명 문구(`DICTATION_HINT_IDLE`·`DICTATION_HINT_LISTENING`)는 `studio-speech-dictation.ts`에 둔다. 지원 브라우저(Chrome·Edge), 마이크 권한, 결과가 틀릴 수 있으니 확인하라는 점만 적고 정확도 같은 수치는 약속하지 않는다.
- 이 컴포넌트의 첫 화면 시험을 더했다: 툴팁·설명 연결, 한국어(`ko-KR`)로 듣기 시작·중지, 중간 전사는 미리보기만·확정 전사만 삽입, 권한 거부 경고와 재시도 안내, 미지원 안내, 언마운트 시 `abort`. 시험은 가짜 `SpeechRecognition`을 `window`에 심으므로 마이크도 네트워크도 쓰지 않는다.

## 4. 공통 접근성·품질 기준

컴포넌트 시험으로 고정한 것과 아직 확인하지 않은 것을 나눠 적는다.

| 기준 | 고정한 것 (시험) | 아직 아닌 것 |
| --- | --- | --- |
| 키보드·포커스 | 조작은 네이티브 `button`·`input`·`select`와 공용 `Switch`라서 Tab으로 닿는다. 가로로 넘칠 수 있는 표 영역은 `tabIndex=0`과 이름(`role="region"`·`aria-label`)을 갖는다. `Esc`로 낭독을 멈춘다 | 실제 브라우저·화면 낭독기에서의 탐색 순서 |
| 이름·상태 | 버튼 이름에 보이는 글자를 포함한다. 스위치는 레이블과 설명을 연결한다. 시작·종료·오류와 점검표 진행은 `aria-live` 영역이 알린다 | 화면 낭독기별 낭독 결과 |
| 오류·빈 상태 | 읽지 못할 때 사유별 문구와 다음 행동, 미지원 브라우저 안내, 목록이 비었을 때의 안내 | — |
| 정지·정리 | 언마운트·캐릭터 전환·`pagehide`·`Esc`에서 소리를 끊는다. 마이크 듣기도 언마운트 시 중단한다 | — |
| 색·대비·반응형 | 색은 선언된 디자인 토큰만 쓰고 상태는 색뿐 아니라 아이콘과 글자로도 구분한다. 버튼·선택 상자·슬라이더의 최소 높이는 `min-h-11` | 밝은·어두운·고대비 화면과 모바일·데스크톱의 실제 모습 (별도 UI/UX 단계) |
| 이중 언어 | 모든 문구가 ko/en 쌍이고 영어 쪽에 한글이 섞이지 않는다 | 영어 화면의 시각 검증 |

## 5. 검증

실행한 명령과 결과만 적는다. 작업 위치는 이 변경의 워크트리다. 린트와 타입 검사는 `heavy` 잠금 래퍼로 하나씩 실행했다. 워크트리는 sparse checkout(`apps/web/public/assets|audio|vrm|brand`는 작업 트리에 없음)이라, 그 파일을 읽는 검사는 5.3절처럼 따로 가려 적었다.

### 5.1 테스트 (`pnpm exec vitest run <경로>`, 영향 영역만)

| 범위 | 결과 |
| --- | --- |
| 통합 실행: `apps/web/src/domains/{character-chat,character-interview,learn,legal,creator/lettering}` 전체, `shared/lib/natural-browser-speech.test.ts`, 운세·프로모 낭독 시험 5개, 라우트·내비·메타 계약 시험 34개, i18n 계약 시험 25개 | 246개 파일, 2813개 시험 중 2810개 통과, 3개 실패. 실패 3개는 모두 `legal/technology/engineering-seminar-lessons.test.ts`이고 원인은 5.3절의 sparse checkout이다 |
| 라우트·내비·메타 계약 시험만(`site-route*`, `site-navigation*`, `route-*`, `seo-route-policy`, `public-site-*`, `sitemap-routes`, `SitemapPage`, `site-directory-search`, `workspace-navigation-model`, `hardcoded-link-integrity`, `i18n-route-completeness`, `app-routes` 등) | 34개 파일, 515개 시험 모두 통과 |
| i18n 계약·소스 스캔 시험(`i18n-source-coverage`, `app-shell-skip-link-i18n`, `shared/lib/__tests__/i18n-*`, `shared/language`) | 25개 파일, 135개 시험 모두 통과 |

### 5.2 정적 검증

| 명령 | 결과 |
| --- | --- |
| `heavy node scripts/lint-changed.mjs --base=c02cd0641729a166df1ba00598e7896d32aadd7c .` | 통과. 변경 파일 244개를 검사했다(기준 커밋 이후 다른 작업이 바꾼 파일을 포함한 상위 집합) |
| `heavy pnpm exec tsc -p tsconfig.swq.json` | 통과(종료 코드 0). 변경한 `.ts`·`.tsx` 41개(이 문서의 시험 포함)와 보조 선언 파일 2개를 담은 임시 구성(커밋하지 않음)으로 범위를 좁혀 실행했다 |
| `pnpm run verify:i18n-builtins` | 통과(생성물 어긋남 없음) |
| `pnpm harness:check` | 통과 |
| `node --test scripts/agent-harness.test.mjs` | 5개 모두 통과 |
| `node scripts/verify-pnpm-lockfile.mjs` | 통과(importer 20개) |
| `node scripts/secretlint-files.mjs --base=c02cd0641729a166df1ba00598e7896d32aadd7c` | 통과 |
| `node scripts/validate-architecture.mjs`, `pnpm run validate:source-layout`, `pnpm run validate:app-boundaries`, `pnpm run check:source-file-size`, `pnpm run check:studio-eager-graph` | 모두 통과 |
| `pnpm run validate:documentation` | 15건 지적. 모두 sparse checkout 때문에 작업 트리에 없는 `apps/web/public/...` 파일이다(5.3절). 이 변경이 더하거나 고친 문서는 지적되지 않았다. 이어서 실행하는 `node --test scripts/validate-documentation.test.mjs`는 15개 모두 통과했다 |

### 5.3 환경 때문에 실패한 것 (이 변경과 무관)

- `engineering-seminar-lessons.test.ts` 3개: 시험이 읽는 `apps/web/public/brand/product-tour-manifest.json`이 기준 커밋에 추적되어 있지만(`git ls-files -v`가 `S`, skip-worktree) 이 워크트리의 sparse checkout 때문에 디스크에 없다. 기준 커밋의 같은 파일을 임시로 두고 실행하자 그 파일의 시험 51개가 모두 통과했고, 파일은 곧바로 지웠다. 이 변경은 `legal/technology/`와 `public/brand/`를 건드리지 않았다.
- `validate:documentation` 15건: 같은 원인(`public/assets`·`audio`·`vrm`·`brand` 아래 추적 파일이 디스크에 없음)이다.

### 5.4 실행하지 않은 것

- `pnpm harness:verify`: 이 변경이 TypeScript를 포함해 전체 `pnpm run typecheck`를 호출하므로, 전체 타입 검사·린트·빌드와 저장소 전체 vitest를 금지한 이 작업에서는 실행하지 않았다. 구성 단계(하네스 검사, 하네스 시험, 잠금 파일 검증, 변경 파일 린트, 비밀 검사, 아키텍처 검증)는 위에서 개별로 실행했다.
- 실제 브라우저·화면 낭독기 검증: 별도 UI/UX 단계에서 한다(7절).

## 6. 자동으로 판정하지 못하는 것 (한계)

1. 브라우저 내장 음성의 품질과 지원 범위. 소리는 브라우저와 운영체제가 만들고, 어떤 음성이 있는지는 기기마다 다르다. 이 변경은 지원 비율이나 음질 같은 수치를 약속하지 않는다.
2. 음성 인식(받아쓰기)의 정확도. 마이크·소음·말투·브라우저에 따라 다르며 수치로 약속할 수 없다. 넣은 대사는 사람이 다시 읽어야 한다.
3. 온라인(원격) 음성이 읽을 문장을 어디로 보내는지. 브라우저가 "원격"으로 표시한 음성은 외부 서버로 문장을 보낼 수 있다. 그래서 기본을 꺼 두었고 켜기 전에 이유를 설명한다.
4. 대체 텍스트와 읽기 순서의 품질. 점검표와 내보내기 사전 점검 칸은 작가가 확인하고 표시하는 칸이며, 표시했다고 독자가 작품을 잘 따라갈 수 있다는 뜻은 아니다.
5. 접근성 인증. 이 안내는 WCAG 같은 기준을 참고할 뿐 ToonStudio나 어떤 작품이 특정 기준을 충족한다고 보증하지 않는다.
6. 화면 낭독기와 자동 낭독의 겹침. 화면 낭독기를 쓰면 두 소리가 겹칠 수 있어 자동 낭독을 기본 꺼짐으로 두었고, 겹침 자체를 막지는 못한다.

## 7. 아직 하지 않은 일과 알려진 공백 (target / legacy exception)

| 항목 | 상태 |
| --- | --- |
| 받아쓰기 버튼의 캔버스 인라인 대사 편집기 장착 | 미구현(3.4절). 다국어 번역·대사 패널(`StudioLocalizationPanel.tsx`)에는 장착되어 `일부(partial)` 상태이며, 캔버스 인라인 편집기(`StudioTextEditOverlay`) 배치는 포커스·키보드 설계 후 확장 예정 |
| 괄호 속 행동 묘사 | 공용 분절기가 걸러내지 않는다. 자동 낭독이 꺼진 상태에서 듣기 버튼으로 읽는 답변은 "읽기 좋은 대사" 규칙 없이 만들어져 괄호 지문이 소리로 읽힐 수 있다. 낭독 직전 정리는 공용 `shared/lib/natural-browser-speech.ts`를 고치는 일이라 이 변경에서 하지 않았다 |
| 감정·말투 반영 | 하지 않음. 캐릭터별 높낮이·속도 외에 감정에 따라 소리를 바꾸지 않는다 |
| 낭독 진행 위치 표시 | 하지 않음. 지금 읽는 문장을 화면에 강조하지 않는다 |
| 서버 미러의 `voice` 처리 | `/api/me/character-chat-profiles`를 받는 쪽 코드는 검색으로 찾지 못했다(2.2절). 서버 쪽이 알 수 없는 필드를 어떻게 다루는지는 확인하지 못했다. 로컬 저장이 정본이라 서버가 필드를 버려도 낭독 선호는 이 기기에서 유지된다 |
| 학습 안내 홈 카드·빵부스러기 | 하지 않음. 학습 내비, 공개 경로, 사이트맵, 접근성 안내 링크로만 연결했다 |
| Studio 도움말 지식(`inspector/help-knowledge.ts`) 연동 | 하지 않음. 링크를 담지 못하는 구조라 문구를 복제하면 어긋날 위험이 있어 학습 안내를 정본으로 둔다 |
| 브라우저 화면 검증·E2E | 이 변경은 컴포넌트·순수 로직 테스트로 상태·키보드·접근 가능한 이름을 고정했다. 실제 브라우저의 시각·모바일·밝은/어두운/고대비 화면 검증과 화면 낭독기 확인은 별도 UI/UX 단계에서 한다 |
| 영어·기타 로케일 | 이중 언어 쌍(ko/en)만 있다. 그 밖의 로케일은 기존 기계 번역 경로를 따른다 |
