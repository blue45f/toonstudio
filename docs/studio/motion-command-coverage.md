# 영상 제작 기능 대조표

2026-12-11 기준 [공개 CLI 명령 명세](https://github.com/PixVerseAI/cli/blob/bf1d98b4152dfbf3128c1e13000467926c84e69b/capabilities.json)에서 경로 213개를 읽었다. 공통 접두사 `pixverse`와 하위 명령이 있는 상위 경로 29개를 분리하고 말단 경로 184개를 아래에 한 번씩 기록했다. 이 숫자로 기능 달성률을 계산하지 않는다. 실제 동작과 검증 범위는 [구현 문서](./motion-production.md)를 따른다.

분류는 제작자가 수행하는 작업을 기준으로 한다. ‘연결’은 자체 화면을 통해 공개 API를 사용하는 범위다. ‘기존 기능 일부’는 별도 제작실에서 같은 목적의 일부 작업을 수행한다는 뜻이다. 외부 계정과 결과 동기화, 모델의 출력 품질, 실제 비용은 이 표로 확인할 수 없다.

| 기능 | 명령 수 | 확인 범위 | 동작과 남은 차이 |
| --- | ---: | --- | --- |
| 생성·변환 | 12 | 부분 연결 | 워크벤치에서 영상·프레임 전환·참조·동작·템플릿·연장·확대. 이미지·음악·음성은 기존 제작실을 별도로 사용. 외부 modify와 seedance-final은 미연결. |
| 그림 작업 | 12 | 기존 기능 일부 | 이미지 제작실의 참조·조명·시점·수정·제거. 예약 콘티 작업과 일괄 실행은 별도 검증 필요. |
| 영상 작업 | 12 | 기존 기능 일부 | 클립 편집기의 트림·자막·오디오 혼합과 워크벤치의 업스케일. 깊이 지도·구간 재촬영·분석 연동은 미확인. |
| 캔버스 작품 | 12 | 기존 기능 일부 | 자체 제작 흐름의 불러오기·저장·복구만 대응. 외부 스냅샷과 멤버별 크레딧은 미연결. |
| 도구 보관함 | 19 | 미연결 | 외부 도구의 분류·태그·게시·일괄 명령과 동기화하지 않음. |
| 팀 | 4 | 미연결 | 자체 프로젝트 협업과 외부 멤버·잠금·갱신은 별도. |
| 일괄 처리 | 3 | 부분 연결 | 명시 승인한 영상 2~4단계 직렬 경로를 실행. 이후 전송 중지는 가능하고 이미 접수한 외부 작업 취소는 미지원. |
| 노드 이력 | 2 | 미확인 | 작업 참조와 저장 버전 검사 가능. 외부 이력 적용 동등성은 미확인. |
| 에이전트 | 6 | 미연결 | 외부 에이전트 세션·메시지·도구 대화를 연결하지 않음. |
| 기타 캔버스 명령 | 13 | 미연결 | 자체 원본 다운로드가 가능하다. 외부 게시·템플릿·3D·콘티 일괄 계약과 동등성 미확인. |
| 매체 편집 | 10 | 기존 기능 일부 | 이미지 제작실과 클립 편집기의 작업을 사용. 범위별 재촬영·예약 생성은 미확인. |
| 이미지 변환 | 3 | 미확인 | 해당 CLI 명령별 출력 비교가 필요함. |
| 그룹 복사·추출 | 6 | 미연결 | 외부 그룹·도구 보관함을 읽거나 붙여넣지 않음. |
| 노드 | 6 | 부분 연결 | 단계 준비·현재 원본 확인·작업 복구 지원. 외부 노드 버전 선택·적용은 미연결. |
| 그래프 | 4 | 부분 연결 | 자체 그래프의 포트·비순환 검사와 실행 계획. 외부 그래프 조정은 미연결. |
| 기타 캔버스 | 9 | 부분 연결 | 자체 흐름 문서의 저장과 검증. 외부 문서 수정·명령 재연결은 미지원. |
| 접수 작업 | 2 | 연결 | 기존 접수 ID로 단건 조회·대기·복구. 실행기와 보관소에서 원본을 확인. |
| 외부 자산 | 5 | 부분 연결 | 사용자가 명시한 파일의 업로드와 완료한 작업의 검증·보관·다운로드. 공급자 전체 자산 목록과 삭제는 미연결. |
| 계정·요금 | 3 | 부분 연결 | 공개 API 계정 잔액 조회. 웹 구독과 API 크레딧을 구분. 세부 사용량·동시 처리 한도 동기화 미지원. |
| 템플릿 | 4 | 부분 연결 | 목록 조회와 템플릿 적용. 검색·카테고리별 동일 결과 확인 필요. |
| 음악 | 1 | 기존 기능 일부 | 음악 제작실과 내 음악 보관함에서 영상으로 전달. 공급자의 전체 음악 모델 목록은 미연결. |
| 음성 | 2 | 부분 연결 | 공개 음성 목록·TTS 화자 선택. 별도 음성 모델 전체를 동기화하지 않음. |
| 저장 목록 | 7 | 미연결 | 자체 보관함과 별개인 외부 저장 목록을 읽거나 수정하지 않음. |
| 워크스페이스 | 4 | 미연결 | 자체 계정·작품 단위 분리. 외부 관리 권한 위임 없음. |
| 미니 앱 | 3 | 미연결 | 공개 OpenAPI 모션 어댑터에 없음. |
| 인증 | 8 | 별도 운영 | 사용자 API 키 방식으로 연결. 외부 로그인이나 기기 페어링 절차를 내장하지 않음. |
| CLI 설정 | 8 | 별도 운영 | CLI 환경 설정과 키 파일을 읽거나 수정하지 않음. |
| 지원 명령 조회 | 2 | 조사 자료 | 공개 명세의 명령 경로를 중복 없이 이 문서에서 대조. |
| 구독 | 1 | 별도 운영 | 외부 구독·결제를 대행하지 않음. |
| CLI 업데이트 | 1 | 별도 운영 | 외부 프로그램을 설치하거나 업데이트하지 않음. |

## 명령별 확인 경로

### 생성·변환

`create video` · `create image` · `create transition` · `create voice` · `create music` · `create extend` · `create modify` · `create upscale` · `create reference` · `create motion-control` · `create template` · `create seedance-final`

### 그림 작업

`canvas action image.batch-generate` · `canvas action image.multi-angle` · `canvas action image.lighting` · `canvas action image.smart-generate` · `canvas action image.mood-adjust` · `canvas action image.intell-erase` · `canvas action image.story-board` · `canvas action image.schedule-story-board` · `canvas action image.expand` · `canvas action image.redraw` · `canvas action image.media-enhancement` · `canvas action image.remove-background`

### 영상 작업

`canvas action video.batch-generate` · `canvas action video.compose` · `canvas action video.compose-to-node` · `canvas action video.clip` · `canvas action video.frame` · `canvas action video.crop` · `canvas action video.cut` · `canvas action video.upscale` · `canvas action video.depth-map` · `canvas action video.analyze` · `canvas action video.extract-audio` · `canvas action video.segment-reshoot`

### 캔버스 작품

`canvas action project.public.detail` · `canvas action project.share.copy` · `canvas action project.copy` · `canvas action project.detail` · `canvas action project.list` · `canvas action project.cover.update` · `canvas action project.credits.summary` · `canvas action project.credits.members` · `canvas action project.credits.records` · `canvas action project.update` · `canvas action project.delete` · `canvas action project.snapshot.save`

### 도구 보관함

`canvas action toolbox.list` · `canvas action toolbox.detail` · `canvas action toolbox.create` · `canvas action toolbox.publish` · `canvas action toolbox.update` · `canvas action toolbox.delete` · `canvas action toolbox.batch.move` · `canvas action toolbox.batch.delete` · `canvas action toolbox.batch.tag.update` · `canvas action toolbox.usage` · `canvas action toolbox.category.list` · `canvas action toolbox.category.create` · `canvas action toolbox.category.rename` · `canvas action toolbox.category.move` · `canvas action toolbox.category.delete` · `canvas action toolbox.tag.list` · `canvas action toolbox.tag.create` · `canvas action toolbox.tag.update` · `canvas action toolbox.tag.delete`

### 팀

`canvas action team.project.member.list` · `canvas action team.node.lock` · `canvas action team.node.renew` · `canvas action team.node.unlock`

### 일괄 처리

`canvas action group.execute` · `canvas action group.cancel` · `canvas action group.execute.cancel`

### 노드 이력

`canvas action node.history.list` · `canvas action node.history.apply`

### 에이전트

`canvas action agent.skills` · `canvas action agent.messages` · `canvas action agent.session` · `canvas action agent.message` · `canvas action agent.respond` · `canvas action agent.cancel`

### 기타 캔버스 명령

`canvas action publish.detail` · `canvas action publish.list` · `canvas action category.list` · `canvas action model.list` · `canvas action share.create` · `canvas action publish.create` · `canvas action template.validate` · `canvas action template.create` · `canvas action file.download` · `canvas action 3d.batch-generate` · `canvas action storyboard-table.batch-generate` · `canvas action skill.list` · `canvas action skill.detail`

### 매체 편집

`canvas media image.redraw` · `canvas media image.intell-erase` · `canvas media image.mood-adjust` · `canvas media video.crop` · `canvas media video.cut` · `canvas media video.analyze` · `canvas media video.segment-reshoot` · `canvas media image.smart-generate` · `canvas media image.story-board` · `canvas media image.schedule-story-board`

### 이미지 변환

`canvas image crop` · `canvas image rotate-mirror` · `canvas image quick-split`

### 그룹 복사·추출

`canvas clipboard group.copy` · `canvas clipboard group.download` · `canvas clipboard storyboard.images` · `canvas clipboard storyboard.videos` · `canvas clipboard toolbox.capture` · `canvas clipboard toolbox.apply`

### 노드

`canvas node get` · `canvas node schema` · `canvas node versions` · `canvas node version apply` · `canvas node rerun` · `canvas node extract-audio`

### 그래프

`canvas graph get` · `canvas graph status` · `canvas graph invalid-nodes` · `canvas graph reconcile`

### 기타 캔버스

`canvas project create` · `canvas tool run` · `canvas document get` · `canvas document save` · `canvas arrange` · `canvas patch dry-run` · `canvas patch apply` · `canvas patch status` · `canvas dispatch rebind`

### 접수 작업

`task status` · `task wait`

### 외부 자산

`asset list` · `asset info` · `asset download` · `asset upload` · `asset delete`

### 계정·요금

`account info` · `account usage` · `account slots`

### 템플릿

`template categories` · `template list` · `template search` · `template info`

### 음악

`music models`

### 음성

`voice models` · `voice presets`

### 저장 목록

`saved list` · `saved items` · `saved new` · `saved rename` · `saved add` · `saved remove` · `saved delete`

### 워크스페이스

`workspace list` · `workspace status` · `workspace switch` · `workspace manage`

### 미니 앱

`miniapps list` · `miniapps info` · `miniapps create`

### 인증

`auth login` · `auth status` · `auth logout` · `auth pair start` · `auth pair finish` · `auth pair cancel` · `auth pair status` · `auth pair logout`

### CLI 설정

`config list` · `config get` · `config set` · `config reset` · `config path` · `config defaults show` · `config defaults set` · `config defaults reset`

### 지원 명령 조회

`capabilities create` · `capabilities canvas`

### 구독

`subscribe`

### CLI 업데이트

`update`

## 대조 방법

- 명세에서 공백으로 구분된 다음 단어가 있는 경로를 상위 경로로 분류했다. 마침표로 연결된 단어는 원래 명령의 일부로 유지했다.
- 각 말단 경로는 위 분류에 한 번만 배정했다. 새 명세를 검토할 때는 명령 경로의 추가·삭제와 같은 경로의 입력 변경을 따로 확인한다.
- REA 정적 분석은 공개 CLI 전체 번들에서 시간 제한에 도달했다. 공개된 함수 중 캔버스·영상·작업 식별자 관련 문자열로 선별한 5개 함수에 대해서만 분석이 완료됐다. 이 결과로 비공개 앱의 구현이나 개별 명령의 실행 성공을 추정하지 않았다.
