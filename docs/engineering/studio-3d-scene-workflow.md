# 웹툰 3D 장면 편집과 원고 복원

상태 `current` · 확인일 2026-12-12 · 이 작업본의 편집기 기준

## 제작자가 확인할 일

두 사람이 정류장에서 이야기하는 컷을 그린 뒤 카메라를 바꾸고, 배경 일부만 바꾼 컷을 이어서 그린다. 인물을 따로 캡처해 평면 위에서 맞추면 소품과 앞뒤 관계가 달라지고 대화 방향도 바뀐다. 두 인물의 손 모양과 눈높이, 배경, 조명, 카메라를 구분해서 편집하고, 완성한 원고에서 같은 장면을 다시 열 수 있어야 한다.

1. **배경과 인물 고르기**. 원고에서 3D 배경을 열고 장면 도우미의 ‘막차를 기다리며’를 고른다. 휴대전화에서는 ‘장면 크게 보기’를 눌러 둘러본다. ‘출연 인물 바꾸기’에서 왼쪽 인물을 고르면 오른쪽 상대를 추천한다. ‘자리 바꾸기’로 역할을 맞바꾸고 ‘추천으로 복원’으로 원래 조합을 확인한다. ‘이 장면으로 시작’을 누르면 정류장, 자판기, 배역 두 명이 한 번에 들어오고 각각 움직인다. 원고에 캐릭터가 이미 있으면 ‘배경만’으로 시작한다. 얼굴·옷·머리를 먼저 만들 때는 3D 캐릭터 작업실에서 배경으로 보낸다.
2. **배치와 포즈**. 화면에서 겹친 물체는 이름으로 고른다. 같은 모델의 인스턴스도 따로 선택한다. 사람을 선택해 자세를 바꿀 수 있다. 원고에 연결된 인물은 발밑의 선택 표시로 구분한다. 인사 포즈로 바꿔 손끝까지 화면에 들어왔는지 확인하고 위치를 조정한다.
3. **대화 컷**. 구도를 고정하면 시점을 실수로 움직이지 않고 구도 버튼으로 이동할 수 있다. 두 인물이 보일 때 이름을 선택하면 해당 인물의 가슴 위를, ‘두 사람’을 선택하면 둘을 담는다. 카메라는 두 사람을 잇는 선의 같은 쪽을 유지한다. 조명과 안내선은 별도로 선택한다. 선택 표시와 이동 축, 안내선은 원고에 들어가지 않는다.
4. **원고에서 다시 편집하기**. 적용한 3D 레이어를 열면 배치와 원본이 복원된다. 정류장 같은 독립된 배경 물체를 고르고 장면 선택으로 돌아가 ‘선택 교체’를 누르면 다른 인물과 소품을 남길 수 있다. 여러 물체, 연결된 원본, 잠금 상태 등 안전하게 교체할 수 없는 선택은 제외한다.
5. **손과 시선 참고하기**. 관절 포즈 화면에서 주인공과 상대를 구분한다. 손가락을 고정하고 쥐기 강도를 바꾸면 고정하지 않은 손가락만 움직인다. ‘서로 바라보기’는 두 사람의 목과 머리만 조정한다. 가능한 관절 범위를 벗어나면 자세를 그대로 둔다. 손가락 잠금은 편집 보조 상태다.

## 캐릭터의 연기 고르기

- 기본 캐릭터 16명은 같은 인물의 포즈 72개와 표정 28개를 비교할 수 있다. 현재 편집한 모습이 촬영된 항목에는 그 이미지를 우선 쓴다. 나머지 예시는 기본 의상과 머리로 촬영했다. 별도로 불러온 모델과 미리보기를 읽지 못한 항목은 기존 안내 그림을 쓴다.
- 구형 VRM 7명은 각각 표정 13개에서 일부 움직임을 지원하지 않는다. 지원하는 부분만 보인다. 자체 캐릭터 8명은 얼굴을 감싸는 윤곽선과 눈꺼풀이 겹치는 부분을 조정하고 크게 벌어진 턱의 움직임을 줄였다. 눈동자 변형이 비어 있으면 안구 관절로 시선을 표현한다. 원본 파일과 사용자의 표정 값은 보존한다.
- 작업실에서 회전과 확대를 멈추면 기기의 해상도와 그리기 예산 안에서 윤곽을 선명하게 표시한다. 저사양 설정과 방송 미리보기는 기존 한도를 유지한다. 작은 화면에서 배치값을 바꾸며 결과를 볼 때는 3D 화면을 위에 고정하거나 풀 수 있다.
- 원고에서 배경으로 연결한 캐릭터는 현재 자세에서 보이는 신발 밑면과 바닥의 간격을 점검한다. 발밑의 선택 표시는 편집 중에만 보인다.

## 적용 범위와 제한

- [기본 모델 목록](../../apps/web/public/assets/3d/webtoon-scenes/webtoon-scene-manifest.json)에 Meshy로 생성한 인물 6명, 배경·소품 11종의 기기별 파일과 출처가 있다. 기존에 보유한 Tripo 교실과 분수대는 원래의 출처를 유지한다. [장면 구성](../../apps/web/src/domains/creator/bg3d/studio-stage-webtoon-scenes.ts)에서 모델, 위치, 방향, 포즈, 조명을 조합한다.
- 미리보기에는 모델 대신 WebP 파일을 쓴다. 기본 장면과 배경 단독 구도는 화면 너비에 따라 480 × 306 또는 960 × 612 이미지를 읽는다. 배역을 직접 고른 경우 인물이 들어갈 구도로 렌더한 배경과 자리별 투명 이미지를 겹친다. 2인 장면 8개와 1인 장면 4개의 총 20자리에 각각 6명이 들어간다. 한 장면에서 같은 인물을 두 번 선택할 수 없다.
- 배역별 이미지는 같은 조명·카메라·배경을 사용해 인물 한 명을 배치한 뒤 배경과 다른 픽셀만 남긴 결과다. 배경과 인물의 가림 및 발밑 그림자를 포함한다. 완성된 장면은 실제 3D 모델로 렌더링하므로 두 사람 사이의 그림자와 사용자 설정은 미리보기와 다를 수 있다. 기본 배치나 모델을 바꾸면 해당 장면의 미리보기도 다시 확인한다.
- 장면용 인물은 24관절 몸 리그를 쓴다. 개별 손가락, 얼굴 표정, 머리카락 편집은 각 기능을 지원하는 인형 또는 VRM 캐릭터가 필요하다. 원고에 연결된 인물과 배경에 추가한 모델은 편집 가능한 속성이 다르다.
- 장면 도우미의 구도 고정과 안내선, 현재 작업 단계는 세션에만 남는다. 카메라 구도와 인물 배치, 하늘과 조명은 편집 가능한 원고의 장면에 저장한다. 취소·재실행은 작업별로 이전 상태를 복원한다.
- 원고 적용은 한 번에 한 장면을 다룬다. 여러 컷을 연달아 원고에 삽입하는 동작은 첫 번째 삽입이 창을 닫는 기존 흐름과 충돌할 수 있어 일괄 처리 대상으로 두지 않았다.

## 기능 검증에 참고한 문서

확인 목적은 편집 순서와 복원 기준을 정하는 것이다. 2026-12-12에 아래 공식 사용 안내와 공개 프로젝트 문서의 기능 설명을 확인했다. 외부 문구·화면·원본 파일·코드를 가져오지 않았다. 아래는 제품별 속도나 완성도 순위가 아니다. 동작 검증에는 자체 합성 원고와 사용 권한을 확인한 모델만 사용한다.

| 자료와 권리자 | 확인한 작업 | 자체 검증 기준 |
| --- | --- | --- |
| CELSYS, CLIP STUDIO PAINT [장면에 가져오기](https://help.clip-studio.com/en-us/manual_en/660_3d/Importing_3D_Files.htm), [손](https://help.clip-studio.com/en-us/manual_en/660_3d/3D_Hand_Models.htm), [인형](https://help.clip-studio.com/en-us/manual_en/660_3d/Posing_3D_drawing_figures.htm), [시점](https://help.clip-studio.com/en-us/manual_en/660_3d/Set_camera_angle.htm) · 공식 사용 안내 | 같은 공간에 여러 모델을 놓고 손가락별로 움직임을 제한 | 양손 굽힘과 벌림을 한 번에 복원하고 다른 인물의 손은 그대로 둔다. |
| pixiv, VRoid Studio [헤어 편집](https://vroid.pixiv.help/hc/en-us/articles/900005678786-How-do-I-customize-hairstyles), [개별 아이템](https://vroid.pixiv.help/hc/en-us/articles/900005583186-How-to-Use-Custom-Items) · 공식 사용 안내 | 머리 그룹과 개별 항목 변경 | 헤어 프리셋을 다시 열었을 때 가닥별 길이와 색이 유지된다. 염색만으로 형태를 다시 만들지 않는다. |
| Trimble, SketchUp [장면 속성](https://help.sketchup.com/en/sketchup/creating-scenes) · 공식 사용 안내 | 장면별 카메라와 표시 속성 관리 | 배경만 바꿨을 때 조명과 카메라가 바뀌지 않는다. |
| Blender 문서팀 [카메라 보기](https://docs.blender.org/manual/en/5.3/editors/3dview/navigate/camera_view.html), [카메라 고정](https://docs.blender.org/manual/en/5.3/editors/3dview/sidebar.html#bpy-types-spaceview3d-lock-camera) · CC BY-SA 4.0 | 카메라 범위 확인과 조작 제한 | 출력 종횡비를 기준으로 구도를 잡고 고정된 상태에서도 의도한 컷으로 전환한다. |
| Krita 문서 기여자 [안내 도구](https://docs.krita.org/en/user_manual/painting_with_assistants.html), [레이어와 마스크](https://docs.krita.org/en/user_manual/layers_and_masks.html) · GNU FDL 1.3 이상 | 가이드와 작화 레이어 구분 | 격자와 조작 도구가 선화·색상 결과에 섞이지 않는다. |
| Juan Linietsky, Ariel Manzur 및 Godot 문서 기여자 [부분 애니메이션](https://docs.godotengine.org/en/stable/tutorials/animation/animation_tree.html), [골격 대응](https://docs.godotengine.org/en/stable/tutorials/assets_pipeline/retargeting_3d_skeletons.html) · CC BY 3.0 | 신체 일부 적용과 서로 다른 골격 | 키가 다른 두 사람의 현재 머리 위치를 측정하고 팔과 골반의 값은 유지한다. |
| Fernando Tsuda [WebPoser](https://github.com/ftsuda/web-poser/blob/main/README.md), statsu [ComfyUI VRM Pose Studio](https://github.com/ketle-man/ComfyUI-VRM-Pose-Studio/blob/main/README.md), Terry Jia [pose-three](https://github.com/jtydhr88/pose-three/blob/master/README.md) · 각 저장소 MIT | 부분 포즈 재사용, 상대를 목표로 한 시선, 손 포즈 적용 | 저장한 두 인물을 다시 불러와 한쪽 손과 두 사람의 시선을 각각 변경·복원한다. |
| FreeCAD 문서 기여자 [시점 복원](https://github.com/FreeCAD/FreeCAD-documentation/blob/main/wiki/Std_FreezeViews.md) · CC BY 3.0, Pixar Animation Studios [OpenUSD](https://github.com/PixarAnimationStudios/OpenUSD/blob/dev/docs/intro.rst) · TOST 1.0 | 구도 복귀, 공통 원본에 대한 개별 편집 | 컷 전환 시 원본을 복제하지 않고 연결된 인물과 선택한 장면을 식별한다. |
| Natron 문서 기여자 [합성 채널](https://github.com/NatronGitHub/Natron/blob/RB-2.6/Documentation/source/guide/compositing-channels.rst), Annew 등 Kdenlive 문서 기여자 [구간 출력](https://github.com/KDE/documentation-docs-kdenlive-org/blob/master/exporting/render.rst) · CC BY-SA 4.0 | 알파 및 레이어 확인, 여러 출력의 구별 | 여섯 레이어와 장면 연결을 함께 복원하고 이전 삽입 요청이 다음 편집 창을 닫지 않게 한다. |

## 재현

저장소 루트에 의존성과 Chromium을 준비한다. 로컬 테스트용 원고와 파일만 사용한다. 테스트 중 생성한 다운로드·화면 기록은 원고 외부의 Playwright 결과 디렉터리에 남는다. 첫 터미널에서 로컬 개발 서버를 실행하고, 두 번째 터미널에서 아래 검사를 실행한다.

```sh
pnpm exec vite --config apps/web/vite.config.ts --host 127.0.0.1 --port 5199 --strictPort
```

```sh
pnpm exec playwright test --project=chromium --workers=1 \
  e2e/studio-webtoon-scene.spec.ts e2e/studio-character-stage.spec.ts \
  e2e/studio-perspective-hand-reference.spec.ts e2e/studio-bg3d-manuscript-persistence.spec.ts
```

기본 캐릭터의 예시를 다시 확인할 때는 아래 명령을 쓴다. 원본 해시와 배포 조건을 확인한 모델만 촬영한다. 기본 실행은 파일을 쓰지 않는다. 촬영 결과를 검토한 뒤 예시를 교체할 때만 `--write`를 추가한다.

```sh
pnpm exec tsx scripts/generate-character-performance-gallery.mts http://127.0.0.1:5199 --model sample-vrm --json
```

- [웹툰 장면](../../e2e/studio-webtoon-scene.spec.ts)에서 실제로 요청한 모델 파일의 해시와 원고에 든 첨부 목록을 비교한다. PC에서는 기본 배역, 휴대전화에서는 하준과 은하로 바꾼 배역이 들어가는지 확인한다. 편집 화면의 세 구도가 다른지 확인하고 한 단계씩 되돌린 뒤 원고 카메라와 배치를 확인한다.
- [캐릭터 전달](../../e2e/studio-character-stage.spec.ts)에서 손을 든 캐릭터의 인사 포즈와 관절을 확인한다. 인물과 도형을 옮겨 원고에 반영하고, 다른 탭에서 같은 원본을 열어 각각의 위치를 확인한다.
- [손과 시선](../../e2e/studio-perspective-hand-reference.spec.ts)에서 내려받은 포즈 파일을 읽어 양쪽 인물의 값과 실행 취소 범위를 확인한다.
- [6패스 저장](../../e2e/studio-bg3d-manuscript-persistence.spec.ts)에서 묶음과 개별 이미지, 원본 장면이 같은지 확인한다.
