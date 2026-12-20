# 툰스튜디오 Google Flow 제작 명세

상태: 제작·시각 검수·코드 반영 완료 (`2026-12-20`) — 6장면 `16:9` 정지이미지·8초 영상 전체 통과, 중앙 `9:16` 세로 안전영역은 장면 1·2·6 3편만 파생 수록(장면 3·4·5는 인물 구도 보존을 위해 `16:9` 전용 유지). 상세 원장은 [Google Flow 아틀리에 미디어 원장](../asset-provenance/google-flow-atelier-media.md)을 참조한다.

이 문서는 공식 Antigravity CLI의 구독 기본 사용량으로 작성한 초안을 검토·보완한 제작 명세다. `useG1Credits:false`로 추가 크레딧 사용을 끈 상태에서 기획만 실행했다. 외부 모델에 저장소 소스나 계정 정보를 보내지 않았으며, 제작 프롬프트는 공개적인 제품 개념만 담는다. 이 문서의 예시는 브랜드 설명용 장면이며 실제 제품 화면의 검증 증거가 아니다.

## 실행 전 비용 확인

- Flow 이미지의 생성 설정에서 **0크레딧**과 해당 계정의 일일 이미지 한도 잔여량을 확인한다. 일일 잔여량이 미확인이거나 0이면 생성하지 않는다.
- 영상은 선택한 모델·해상도·8초 길이·출력 1개·표준 우선순위의 실제 표시 비용과 무료·구독 포함 잔액을 확인한다. 구매 크레딧, 자동 충전, 후불 과금은 사용하지 않는다.
- 장면 1개를 먼저 검수한 뒤 나머지 장면으로 확장한다. 후보 수·재시도 수는 확인한 한도 내에서 정하고, 품질 불량은 원인을 좁혀 수정한다. 무제한 재시도하지 않는다.
- 월 지급량을 현재 잔액으로 간주하지 않는다. 이미지·영상·음악·코딩·Cloud API 혜택은 서로 합산하지 않는다.
- 자세한 확인 경계는 [무료·구독 포함 크레딧 운영 지침](google-included-credit-workflow.md)을 따른다.

## 1. 기획 방향과 공통 아트 디렉션

본 기획은 **작은 웹툰 팀이 컷별 수정 지시, 승인본 확정, 다음 공정 인계를 한곳에서 관리하는 웹앱**을 소개하기 위한 6편 연작 이미지·8초 단일숏 영상 제작 가이드입니다.

### 공통 비주얼 규칙
- **빛과 색채:** 오전~오후 창가로 들어오는 따뜻한 자연광, 눈이 편안한 무광 크림 종이(`#F5EFE4` 톤), 차분한 소나무 그린(`#2C4C3E` 톤의 포인트 상태 표시·의상·소품), 결이 살아 있는 내추럴 오크 우드 책상과 선반.
- **작화 밀도:** 화면과 교정지 속 웹툰 그림은 펜선 강약과 세밀한 크로스해칭이 살아 있는 **정교한 흑백 잉크 선화**로 통일합니다.
- **무문자·무로고 원칙:** 모니터, 태블릿, 스마트폰 UI, 종이 시트, 머그컵, 헤드폰, 의상 어디에도 **글자, 숫자(시계·타임코드 포함), 말풍선 대사, 효과음 타이포, 브랜드 로고, 워터마크를 넣지 않습니다.** 웹앱 UI는 크림색 배경 카드, 잉크 선화 썸네일, 소나무 그린 상태 점(원형 배지·단순 체크 아이콘), 추상 파형 막대로만 표현합니다.
- **성인 오리지널 인물 고정 (캐릭터 동일성 유지):** 기존 작품 IP나 미성년 체형을 배제하고, 6개 장면 전체에서 동일한 **성인 오리지널 스튜디오 팀원 2인**과 **작중 성인 오리지널 웹툰 주인공 1인**의 외형 명세를 일관되게 고정합니다.
  - **팀원 A (선화 작가, 30대 초반 성인 동아시아 여성):** 오크 나무 비녀로 낮게 묶은 짙은 흑갈색 머리, 얇은 둥근 호피 안경, 크림색 코튼 셔츠 위에 겹쳐 입은 무광 소나무 그린 니트 베스트.
  - **팀원 B (배경·연출·사운드 담당, 30대 중반 성인 동아시아 남성):** 단정하게 정돈된 짧은 짙은 갈색 머리, 소매를 팔뚝 중간까지 걷어 올린 오트 크림색 노칼라 리넨 셔츠.
  - **작중 웹툰 캐릭터 (패널 속 성인 오리지널 인물):** 20대 후반 성인 남성 캐릭터, 날렵한 턱선과 짧은 흑발, 정교한 흑백 잉크 펜선과 해칭으로 그린 하이칼라 더블 롱코트 차림(말풍선·글자 없음).
- **16:9 원본 내 중앙 9:16 세로 크롭 안전영역 원칙:** `16:9` 가로 프레임의 **정중앙 31.640625% 폭** 안에 인물 얼굴, 손, 작업 도구, 핵심 웹툰 컷 화면을 모두 모읍니다. 좌우 양끝 영역(각 34.1796875%)에는 오크 책상 여백, 빈 크림 종이 묶음, 소나무 그린 도자기 컵, 창가 커튼 같은 분위기 소품만 배치해 `9:16` 세로형으로 잘라도 손목·얼굴·도구·핵심 화면이 잘리지 않도록 구성합니다. 생성 결과의 실제 크롭을 별도로 확인합니다.

---

## 2. 장면별 핵심 동작 및 실패 예방 설계 요약

| 장면 | 주제 | 지정 단일 핵심 동작 (1장면 1동작) | 주요 실패 예방 설계 (손·눈·도구·원근·동일성) |
| :--- | :--- | :--- | :--- |
| **1** | **작화 공간** | 스타일러스로 코트 깃 잉크 선 **한 획 긋기** | 손날을 액정에 밀착 고정, 펜 회전·들림 금지, 시선은 펜 끝 고정 |
| **2** | **컷 검토** | 닫힌 오크 포인터 끝으로 수정 위치 **한 곳 가리키기** | 유리면 2cm 앞 허공 정지(반사·손가락 겹침 방지), 두 팀원 중앙 안전영역 밀착 배치 |
| **3** | **승인 인계** | 크림색 인계 폴더를 책상 매트 위로 **밀어 넘기기** | 손바닥을 평평한 폴더 위에 고정, 두 사람 손 접촉 원천 차단, 배경 모니터 UI 정지 |
| **4** | **배경 제작** | 책상 위 원형 컨트롤 다이얼 **30도 돌리기** | 정면 모니터 속 2점 투시 건축 선화 스크롤·회전 금지(소실점 왜곡 차단) |
| **5** | **오디오툰 편집** | 단일 슬라이드 페이더를 직선으로 **밀어 올리기** | 검지·중지 끝을 페이더 캡에 고정, 무문자 파형·패널 유지, 헤드폰 형태 고정 |
| **6** | **모바일 확인** | 스마트폰 하단 승인 버튼을 오른손 엄지로 **한 번 터치하기** | 화면 스크롤 배제(소형 액정 속 캐릭터 선화 뭉개짐 방지), 양손 파지로 폰 원근 고정 |

---

## 3. 6개 장면별 이미지·8초 단일숏 영상 제작 명세

### 장면 1. 작화 공간 (Drawing Workspace)

- **구도 및 안전영역 배분:** 중앙 `9:16` 안전영역 안에 비스듬히 세운 무로고 펜 디스플레이, 선화 작가(팀원 A)의 상반신과 얼굴, 액정에 손날을 고정한 오른손 스타일러스, 핵심 컷 그림을 수직으로 모읍니다. 좌측 확장 영역에는 햇살이 드는 리넨 창가와 빈 크림 종이 더미, 우측 확장 영역에는 오크 펜 트레이와 소나무 그린 머그컵을 배치합니다.
- **Google Flow Nano Banana 3 영어 제작 프롬프트 (16:9 + 9:16 세로 안전영역):**
  ```text
  16:9 widescreen editorial studio photograph engineered with a strict center 9:16 vertical crop safe zone. Inside the central 31.640625%-width vertical safe zone: an original 32-year-old East Asian adult woman webtoon artist with dark hair in a neat low bun secured by a plain oak pin, wearing thin round tortoiseshell glasses and a matte pine-green knit vest over a cream cotton shirt, sits at a natural oak wood desk leaning gently toward an angled unbranded matte-charcoal pen display. On the cream-paper digital canvas is an intricate black India-ink linework panel with fine cross-hatching depicting an original late-20s adult male character in a structured high-collar long coat, framed by a minimal pine-green icon-only toolbar. Her right palm edge rests firmly anchored on the tablet glass, five anatomically accurate fingers cleanly holding a rigid unbranded charcoal stylus with its nib touching the coat lapel ink line; her left hand rests flat and calm on the oak desk edge; her eyes focus steadily on the stylus tip. Left and right outer 16:9 wings hold only expendable studio atmosphere: warm morning sunlight through a sheer cream curtain and stacked blank cream bristol paper on the left, an oak pen tray and matte pine-green ceramic mug on the right, ensuring a clean 9:16 center crop cuts off no hands, face, stylus, or artwork. Warm natural daylight, authentic cream paper texture, calm pine green and oak wood palette, rectilinear perspective, 50mm lens. Strictly no text, no letters, no numbers, no logos, no watermarks, no speech bubbles, no sound-effect lettering, no existing IP characters.
  ```
- **8초 단일숏 영상 프롬프트 (한국어):**
  > 따뜻한 창가 자연광이 비치는 오크 우드 작업대에서 30대 초반 성인 여성 웹툰 작가가 펜 디스플레이에 오른손 손날을 안정적으로 고정한 채, 스타일러스 끝으로 화면 속 성인 오리지널 남성 캐릭터의 코트 깃 잉크 외곽선 한 획을 위에서 아래로 5cm가량 천천히 그어 마무리하고 멈춘다. 왼손은 오크 책상 모서리에 그대로 멈춰 있고, 작가의 시선은 흔들림 없이 펜 끝을 따라가며 자연스럽게 한 번만 눈을 깜빡인다. 펜대의 직선 형태, 다섯 손가락 마디, 태블릿 직사각형 원근, 화면 속 흑백 잉크 선화와 무문자 소나무 그린 UI는 끝까지 변형 없이 선명하게 유지된다.
- **자연스러운 카메라 움직임:**
  - **50mm 표준 렌즈, 광축 고정 초저속 전진 돌리 인(8초 동안 약 4% 전진).** 좌우 패닝이나 회전 없이 중앙 축을 따라 아주 완만하게 다가가 펜 끝의 선화 밀도에 시선을 집중시키며, `9:16` 세로 크롭 시에도 인물과 손이 안전영역 밖으로 밀려나지 않고 액정 테두리 직선 원근이 반듯하게 유지됩니다.

---

### 장면 2. 컷 검토 (Panel Review)

- **구도 및 안전영역 배분:** 중앙 `9:16` 안전영역 안에 평면 모니터와 두 팀원(팀원 A·팀원 B)이 어깨를 가까이 맞댄 상반신 투샷, 그리고 화면 앞을 가리키는 팀원 B의 오크 포인터 손을 촘촘한 삼각 구도로 배치합니다. 좌우 양 날개에는 넓은 오크 테이블 여백, 빈 크림색 콘티 용지, 소나무 가지 화병만 두어 세로 크롭 시 두 사람 중 누구의 얼굴도 반으로 잘리지 않게 합니다.
- **Google Flow Nano Banana 3 영어 제작 프롬프트 (16:9 + 9:16 세로 안전영역):**
  ```text
  16:9 widescreen studio photograph designed with a strict center 9:16 vertical crop safe zone. Grouped tightly inside the central 31.640625%-width vertical safe zone: two original adult East Asian webtoon teammates sit closely shoulder-to-shoulder before a centered unbranded 27-inch flat matte monitor on a natural oak desk—on the center-left, the 32-year-old woman illustrator in her tortoiseshell glasses, cream shirt, and pine-green knit vest; on the center-right, an original 35-year-old man production lead with short dark brown hair wearing a rolled-sleeve oat-cream collarless linen shirt. The cream-paper web app interface on the monitor displays two stacked intricate black India-ink linework panels of the same original late-20s adult male long-coat character, marked only by two small solid pine-green circular pin dots and clean ink circle callouts with zero text. The male reviewer's right hand holds a rigid capped oak wooden pointer pen at a clear three-quarter angle, five distinct fingers visible, positioning the closed wooden tip steadily two centimeters in front of the lower panel's shoulder line while both teammates gaze calmly at that exact spot; the woman's hands rest still on the oak desk. Outer left and right 16:9 wings contain only blank cream paper stacks, a stoneware pot with a small pine branch, and warm sunlit oak wall slats. Warm natural daylight, cream paper, pine green and oak wood palette, 55mm lens, straight monitor geometry. Strictly no text, no numbers, no UI labels, no logos, no speech bubbles, adult original characters only.
  ```
- **8초 단일숏 영상 프롬프트 (한국어):**
  > 따뜻한 자연광이 드는 스튜디오 중앙 모니터 앞에서 두 성인 웹툰 팀원이 나란히 화면을 바라보는 가운데, 오른쪽 남성 담당자가 오른손에 쥔 닫힌 오크 우드 포인터 끝을 천천히 들어 올려 모니터 속 잉크 선화 컷의 코트 어깨선 앞 2cm 지점을 정확히 가리킨 채 멈춘다. 포인터 끝은 모니터 유리에 닿지 않아 반사나 자국이 생기지 않으며, 왼쪽 여성 작가는 책상 위에 손을 차분히 둔 채 가리킨 한 지점으로 시선만 고정한다. 두 인물의 이목구비, 다섯 손가락 윤곽, 직선 포인터 형태, 모니터 테두리 원근, 텍스트 없는 크림색 웹앱 화면과 소나무 그린 원형 핀은 8초 내내 흔들림 없이 유지된다.
- **자연스러운 카메라 움직임:**
  - **55mm 준망원 렌즈, 초미세 수평 슬라이더 이동(8초 동안 우에서 좌로 2.5cm 패럴랙스 이동, 중앙 피사체 축 고정).** 전경 책상 모서리에만 은은한 공간 입체감을 더하고 중앙 피사체 이탈 폭을 최소화해, `9:16` 세로 안전영역 안에서 두 팀원과 모니터가 안정적으로 유지됩니다.

---

### 장면 3. 승인 인계 (Approval & Handoff)

- **구도 및 안전영역 배분:** 25도 하이앵글에서 중앙 `9:16` 안전영역 상단에는 소나무 그린 승인 점(체크 아이콘)이 켜진 3열 무문자 칸반 모니터를 두고, 바로 아래 오크 책상 중앙에는 소나무 그린 데스크 매트와 두 팀원의 상반신, 크림색 인계 폴더를 수직 축으로 정렬합니다. 좌우 날개에는 빈 크림 원고 트레이와 창가 햇살이 드는 오크 수납장을 배치합니다.
- **Google Flow Nano Banana 3 영어 제작 프롬프트 (16:9 + 9:16 세로 안전영역):**
  ```text
  16:9 widescreen elevated 25-degree studio photograph engineered with a strict center 9:16 vertical crop safe zone. Aligned vertically inside the central 31.640625%-width safe zone: at upper-center sits an unbranded matte studio monitor displaying a clean textless three-column cream-paper web app board filled with black-ink webtoon panel thumbnail cards, where cards in the right column show solid pine-green circular checkmark badges; directly below on the natural oak table lies a matte pine-green desk pad between the two closely positioned adult East Asian teammates—the 32-year-old woman in the pine-green knit vest on the center-left with her right palm and five aligned fingers resting flat atop a crisp blank cream heavyweight cotton handoff folio containing an ink-line panel print peeking slightly at the edge, and the 35-year-old man in the oat-cream linen shirt on the center-right looking down attentively at the folio with both of his hands resting still on the outer edge of the oak desk away from the folio. Outer left and right 16:9 wings feature sunlit oak tabletop space, blank cream paper trays, and wooden drawers for seamless vertical cropping. Warm natural daylight, cream paper, calm pine green and oak wood tones, 45mm rectilinear lens, crisp geometric lines. Strictly no text, no numbers, no folder labels, no logos, no speech bubbles, adult original characters only.
  ```
- **8초 단일숏 영상 프롬프트 (한국어):**
  > 소나무 그린 승인 체크 배지가 켜진 무문자 웹앱 모니터 아래 오크 테이블에서, 왼쪽 성인 여성 작가가 크림색 인계 폴더 윗면에 오른손 손바닥을 평평하게 얹은 채 소나무 그린 데스크 매트 면을 따라 오른쪽 동료 앞쪽으로 8cm가량 부드럽게 밀어 놓고 손바닥을 살짝 떼어 멈춘다. 오른쪽 남성 동료는 손을 뻗어 맞잡지 않고 책상 모서리에 손을 고정한 채 폴더로 시선을 내리며 가볍게 고개만 한 번 끄덕인다. 두 사람의 손이 서로 겹치지 않아 손가락 형태가 온전히 유지되며, 배경 모니터의 3열 카드 UI와 책상 직선 원근, 인물 외형은 끝까지 변형 없이 고정된다.
- **자연스러운 카메라 움직임:**
  - **45mm 표준 렌즈, 25도 하이앵글에서의 완만한 수직 페데스탈 다운(8초 동안 위에서 아래로 3cm 수직 하강).** 상단 모니터의 승인 완료 화면에서 하단 책상 위 실물 인계 동작으로 시선을 차분하게 연결하며, 광각 왜곡 없이 책상과 모니터의 수평선을 반듯하게 지킵니다.

---

### 장면 4. 배경 제작 (Background Production)

- **구도 및 안전영역 배분:** 원근 왜곡에 가장 민감한 건축 배경 장면이므로 모니터를 카메라 광축과 **정면 수직(0도)**으로 세웁니다. 중앙 `9:16` 안전영역 안에 정교한 2점 투시 목조 서점 거리 잉크 선화가 띄워진 중앙 모니터와, 그 앞 오크 책상에서 원형 컨트롤 다이얼을 쥔 배경 담당자(팀원 B)의 어깨·머리·왼손을 모읍니다. 좌측 날개에는 눈금 숫자 없는 황동 자와 빈 크림 러프 스케치북, 우측 날개에는 따뜻한 창틀과 소나무 그린 보관함을 배치합니다.
- **Google Flow Nano Banana 3 영어 제작 프롬프트 (16:9 + 9:16 세로 안전영역):**
  ```text
  16:9 widescreen studio photograph composed with a strict center 9:16 vertical crop safe zone. Centered squarely inside the central 31.640625%-width vertical safe zone: an unbranded flat matte studio monitor positioned strictly perpendicular to the camera lens displays a cream-paper web app canvas featuring a razor-sharp two-point perspective black India-ink architectural background illustration of a quiet wooden bookshop corner and stone alley with intricate cross-hatching and straight vanishing lines, bordered by a thin pine-green icon-only bar. Seated just in front in a clean three-quarter back-shoulder view inside the safe zone is the original 35-year-old East Asian adult male background artist in his rolled-sleeve oat-cream linen shirt, gazing steadily at the architectural focal point; his left thumb and index finger cleanly grip a solid unbranded oak-and-brushed-metal cylindrical rotary control dial on the oak desk while his right hand rests still beside it. Left and right outer 16:9 wings hold blank cream sketchpads, an unnumbered plain wooden ruler, pine-green storage boxes, and warm window daylight so a 9:16 crop preserves the artist, dial hand, and architectural drawing intact. 50mm zero-distortion rectilinear lens, warm natural daylight, cream paper, pine green and oak wood palette. Strictly no text, no ruler numbers, no UI letters, no logos, no signage text on buildings, adult original character only.
  ```
- **8초 단일숏 영상 프롬프트 (한국어):**
  > 정교한 2점 투시 목조 거리 흑백 잉크 배경화가 띄워진 정면 모니터 앞에서, 성인 남성 배경 작가가 왼손 엄지와 검지로 오크 책상 위 원형 컨트롤 다이얼을 시계 방향으로 약 30도만 천천히 돌리고 멈춘다. 모니터 속 건축 배경 선화는 스크롤되거나 회전하지 않고 모든 직선 소실점과 창틀 비례를 그대로 유지한 채, 화면 속 골목 창가 영역의 잉크 해칭 음영 농도만 아주 은은하게 정돈된다. 작가의 오른손은 정지 상태를 유지하고 시선은 화면 중앙 소실점에 차분히 머물며, 다이얼의 원통 형태와 손가락 관절, 모니터 직각 테두리는 끝까지 일그러지지 않는다.
- **자연스러운 카메라 움직임:**
  - **50mm 무왜곡 표준 렌즈, 정면 광축 고정 저속 돌리 아웃(8초 동안 약 4% 후진).** 카메라 오빗(회전)이나 틸트를 완전히 배제해 화면 속 2점 투시 건축 선화의 직선이 휘거나 울렁이는 현상을 줄이도록 설계합니다. 최종 결과에서 확인해야 합니다.

---

### 장면 5. 오디오툰 편집 (Audiotoon Editing)

- **구도 및 안전영역 배분:** 중앙 `9:16` 안전영역 상단~중단에는 상단에 성인 오리지널 캐릭터 잉크 선화 컷, 하단에 소나무 그린·차콜색 그래픽 오디오 파형 막대(타임코드 숫자 없음)가 배치된 웹앱 모니터를 두고, 하단 전경에는 무로고 소나무 그린·오크 헤드폰을 착용한 편집자(팀원 B)의 3/4 측면 얼굴과 단일 슬라이드 페이더를 조작하는 오른손을 밀도 있게 배치합니다. 좌우 날개에는 오크 우드 어쿠스틱 슬랫 벽면과 빈 크림색 큐시트 카드를 배치합니다.
- **Google Flow Nano Banana 3 영어 제작 프롬프트 (16:9 + 9:16 세로 안전영역):**
  ```text
  16:9 widescreen studio photograph engineered with a strict center 9:16 vertical crop safe zone. Framed tightly inside the central 31.640625%-width vertical safe zone: the original 35-year-old East Asian adult male editor in his oat-cream linen shirt wears unbranded matte pine-green and natural oak over-ear studio headphones in a three-quarter profile view before a centered unbranded matte monitor on an oak desk. The cream-paper web app screen displays an upper preview frame with the black India-ink linework panel of the original late-20s adult male long-coat character, and a lower timeline composed purely of clean pine-green and charcoal vertical audio waveform bars with a single thin vertical cursor line and zero numbers or labels. On the oak desk inside the safe zone sits a compact unbranded oak-and-charcoal single-fader desktop controller; the editor's right index and middle fingertips rest cleanly on the rectangular fader cap with wrist anchored on the oak surface, left hand resting calm, eyes focused steadily on the waveform cursor. Outer left and right 16:9 wings show warm sunlit oak acoustic wood slats, stacked blank cream cards, and soft-focus studio desk space. Warm natural daylight, cream paper, pine green and oak wood palette, 65mm lens. Strictly no text, no timecode digits, no track names, no brand logos on headphones or gear, no speech bubbles, adult original characters only.
  ```
- **8초 단일숏 영상 프롬프트 (한국어):**
  > 무로고 소나무 그린·오크 헤드폰을 착용한 성인 남성 편집자가 오크 책상에 오른손 손목을 고정한 채, 검지와 중지 끝으로 단일 슬라이드 페이더 캡을 직선 레일을 따라 앞쪽으로 2.5cm만 일정한 속도로 부드럽게 밀어 올리고 멈춘다. 모니터 상단의 성인 오리지널 캐릭터 흑백 잉크 선화 컷은 형태 변화 없이 선명하게 유지되고, 하단 크림색 타임라인 위의 텍스트 없는 소나무 그린 파형 막대 위로 얇은 수직 재생선 하나만 왼쪽에서 오른쪽으로 짧고 일정하게 이동한다. 편집자의 시선은 화면 파형에 고정되고 헤드폰 밴드와 손가락 형태, 장비 직선 원근은 끝까지 흔들리지 않는다.
- **자연스러운 카메라 움직임:**
  - **65mm 준망원 렌즈, 얕은 심도 고정 마이크로 푸시인(8초 동안 약 3% 전진).** 사선 3/4 구도에서 흔들림 없는 슬라이더 감각으로 미세하게 다가가 페이더를 밀어 올리는 손끝의 정교한 감각과 차분한 작업 몰입도를 살립니다.

---

### 장면 6. 모바일 확인 (Mobile Check)

- **구도 및 안전영역 배분:** 창가 벤치 옆에서 스마트폰을 확인하는 장면으로, 중앙 `9:16` 안전영역 안에 선화 작가(팀원 A)의 부드러운 반측면 얼굴, 스마트폰을 안정적으로 감싸 쥔 양손, 그리고 화면 속 세로형 크림·잉크 웹툰 컷과 하단 소나무 그린 원형 체크 버튼을 모두 모읍니다. 좌측 날개에는 따뜻한 자연광이 스미는 창틀과 리넨 커튼, 우측 날개에는 빈 크림 스케치북이 놓인 오크 사이드 테이블을 배치합니다.
- **Google Flow Nano Banana 3 영어 제작 프롬프트 (16:9 + 9:16 세로 안전영역):**
  ```text
  16:9 widescreen sunlit studio photograph engineered with a strict center 9:16 vertical crop safe zone. Positioned entirely inside the central 31.640625%-width vertical safe zone: the original 32-year-old East Asian adult woman webtoon creator with her oak-pinned low bun, thin round tortoiseshell glasses, and matte pine-green knit vest over a cream cotton shirt stands calmly beside a sunlit oak window ledge, seen from an angled over-the-shoulder three-quarter front view so both her attentive face and the vertical smartphone screen she holds at chest height are clearly visible. Her left hand cradles the unbranded slim matte-black smartphone securely along its left edge with four neat anatomically correct fingers, while her right hand supports the lower right corner with her right thumb poised one centimeter above the bottom center of the screen. The bright matte cream-paper mobile screen displays a crisp black India-ink linework panel of the original late-20s adult male long-coat character and a single solid pine-green circular checkmark button at the bottom center, with zero status-bar clock digits, zero icons, and zero text. Outer left and right 16:9 wings hold sheer cream window curtains bathed in warm daylight and an oak side table with blank cream notebooks and a pine-green ceramic saucer. 50mm lens, rectilinear phone edges, warm natural daylight. Strictly no text, no numbers, no phone brand logos, no speech bubbles, adult original characters only.
  ```
- **8초 단일숏 영상 프롬프트 (한국어):**
  > 따뜻한 창가 자연광 아래 성인 여성 작가가 양손으로 스마트폰을 흔들림 없이 감싸 쥔 상태에서, 오른손 엄지손가락만 1cm 아래로 천천히 내려 화면 하단 중앙의 소나무 그린 원형 체크 버튼을 한 번 가볍게 터치한 뒤 원래 위치로 살짝 들어 올려 멈춘다. 터치 직후 원형 버튼 둘레에 얇은 소나무 그린 확인 링만 은은하게 점등되며, 화면 속 성인 오리지널 남성 캐릭터의 흑백 잉크 선화 컷은 스크롤 없이 또렷하게 고정된다. 작가의 시선은 스마트폰 화면 중앙에 머물고, 양손 손가락 마디와 스마트폰 직사각형 테두리 원근은 끝까지 변형 없이 유지된다.
- **자연스러운 카메라 움직임:**
  - **50mm 표준 렌즈, 광축 각도 고정 미세 수직 상승(페데스탈 업, 8초 동안 아래에서 위로 2cm 상승).** 카메라 회전 없이 수직으로만 살짝 올라가 창가 자연광의 깊이감을 더하면서, 작은 스마트폰 액정의 직사각형 비례와 화면 속 캐릭터 선화가 찌그러지지 않게 보호합니다.

---

## 4. 원본 정지이미지 및 8초 영상 검수 기준 (QA 체크리스트)

영상 변환은 정지이미지의 결함을 그대로 증폭시키므로 **1차 정지이미지 검수를 통과한 컷만 8초 영상으로 변환**합니다. 아래 항목 중 하나라도 어긋나면 결과를 보류하고 원인을 확인합니다. 이미지 편집으로 고칠 수 있으면 먼저 수정하고, 재생성은 잔여 무료·구독 한도와 비용을 다시 확인한 뒤 수행합니다.

### A. 원본 정지이미지(Nano Banana 3) 필수 검수 기준
1. **16:9 전체 균형 및 중앙 9:16 세로 안전영역:** 이미지 가로 폭의 정중앙 31.640625%(`9:16` 크롭 영역) 안에 **인물 얼굴, 작업하는 손, 도구 전체, 핵심 웹툰 컷 화면**이 여유 있게 들어와 있는가? 세로로 잘랐을 때 팔꿈치·손가락 끝·턱·포인터 끝이 프레임 경계에 걸리지 않는가? 크롭 경계 안쪽에 추가 여유를 두었는가?
2. **무문자·무로고 완전성:** 화면 상단 메뉴바, 상태 표시줄 시계 숫자, 배터리 아이콘, 자의 눈금 숫자, 말풍선, 효과음 글자, 종이 메모의 가짜 영문/한글 기호, 하드웨어·헤드폰 브랜드 로고가 **단 1개도 없는가?**
3. **손·눈·도구 해부학 및 물리 정합성:** 손가락 개수가 정확히 5개이며 관절 방향이 자연스러운가? 스타일러스·포인터·페이더·다이얼이 휘거나 공중에 떠 있지 않고 손가락 사이에 단단히 잡혀 있는가? 두 눈의 시선 초점이 가리키는 작업 지점 한 곳에 정확히 모여 있는가?
4. **원근 및 잉크 선화 품질:** 모니터·태블릿·스마트폰의 테두리가 직선이며 장면의 투시와 일관되는가? 특히 장면 4의 건축 배경 선화에서 건물 기둥과 창틀 투시선이 휘지 않고 흑백 펜선·크로스해칭 질감이 선명한가?
5. **아트 디렉션 및 성인 오리지널 인물 동일성:** 보라·파랑 네온 조명이나 차가운 형광등 색감 없이 **따뜻한 자연광·크림 종이·소나무 그린·오크 우드** 톤이 일관적인가? 스튜디오 인물과 그림 속 인물 모두 기존 만화·웹툰 IP와 닮지 않은 **성인 체형 오리지널 인물**이며 장면 간 의상·안경·헤어스타일이 일치하는가?

### B. 8초 단일숏 영상 필수 검수 기준
1. **단일 동작 준수:** 지정한 핵심 동작 1개 외에 갑자기 고개를 크게 돌리거나, 다른 손이 불쑥 들어오거나, 도구를 고쳐 쥐는 불필요한 부가 동작이 섞이지 않았는가?
2. **손·도구 강체(Rigid Body) 유지:** 8초 동안 스타일러스나 오크 포인터가 고무처럼 휘지 않고, 펜 끝이 둘로 갈라지거나 손가락이 서로 녹아 합쳐지는 구간이 없는가?
3. **화면·원근 고정(수영 현상 방지):** 카메라가 미세하게 움직일 때 모니터·스마트폰 속 2D 잉크 선화가 물결치듯 울렁이거나 건축 소실점이 틀어지지 않는가? 가짜 글자나 알 수 없는 기호가 중간 프레임에서 새로 생겨나지 않는가?
4. **얼굴·시선 일관성:** 눈을 깜빡인 직후 눈동자 방향이나 안경테 모양이 바뀌지 않고, 처음부터 8초 끝 프레임까지 동일 인물의 인상이 유지되는가?
5. **세로 9:16 크롭 후 이탈 확인:** 완성된 8초 영상을 정중앙 `9:16` 비율로 잘라 처음부터 끝까지 재생했을 때, 6~8초 후반부에서도 손·도구·핵심 화면이 안전영역 안에 온전히 머무는가?

---

## 5. 초보 제작자의 3단계 사용 동선

추가 유료 결제나 외부 유료 API 연동 없이, 기본 작업 환경에서 처음 제작하는 사용자도 실패를 줄이며 완성본을 뽑을 수 있는 3단계 순서입니다.

### 1단계: Nano Banana 3에서 16:9 원본 정지이미지 생성 및 1차 선별
1. 화면 비율을 **`16:9` 가로형**으로 설정한 뒤, 장면 1부터 순서대로 위의 **영어 제작 프롬프트**를 그대로 붙여 넣어 먼저 장면 1의 후보 1장을 만듭니다. 품질과 무료 일일 한도를 확인한 뒤 필요할 때만 장면별 후보를 추가합니다.
2. 생성된 이미지를 화면에서 정중앙 31.640625% 폭의 크롭 가이드로 확인해 **중앙 `9:16` 영역 안에 얼굴·손·도구·핵심 화면이 모두 들어왔는지**, 그리고 **모니터 구석이나 휴대폰 상단에 작은 숫자·글자·로고가 섞이지 않았는지** 먼저 살핍니다.
3. 손가락 마디와 도구의 직선이 가장 반듯하고 크림 종이·소나무 그린·오크 우드 색감이 자연스러운 최종 정지이미지 1장씩(총 6장)을 확정합니다.

### 2단계: 확정된 정지이미지로 8초 단일숏 영상 변환
1. Google Flow의 이미지 기반 영상 생성 화면에 1단계에서 통과한 정지이미지를 첫 프레임 원본으로 불러오고 길이를 **8초**로 맞춥니다.
2. 각 장면의 **한국어 8초 단일숏 영상 프롬프트**와 **카메라 움직임 설명**을 함께 입력합니다. 이때 동작을 더 화려하게 만들려고 여러 행동을 한 문장에 추가하지 말고, 기획안에 적힌 **단 하나의 핵심 동작**만 그대로 유지합니다.
3. 생성된 8초 영상을 전체 재생해 펜이나 포인터가 휘는지, 중간에 불필요한 글자 얼룩이 피어오르는지 확인하고, 이상이 보이면 프롬프트를 늘리지 말고 문제가 생긴 동작이나 카메라 조건을 단순화합니다. 재시도 비용과 잔여 한도를 확인한 뒤 필요한 테이크만 다시 생성합니다.

### 3단계: 최종 검수 및 16:9 가로본 · 9:16 세로본 동시 활용
1. 6개 장면의 8초 영상이 모두 검수 기준을 통과하면 원본 **`16:9` 마스터 파일**(웹앱 소개 페이지 히어로·데스크톱 발표용)로 먼저 저장합니다.
2. 모바일 릴스·쇼츠·세로형 안내 화면이 필요할 때는 별도 재생성 없이, 기본 내장 영상 자르기(크롭) 기능에서 **정중앙 기준 `9:16` 비율**로 좌우 여백만 잘라 저장합니다. 처음부터 중앙 안전영역에 인물·손·도구·핵심 컷을 모아 두었기 때문에 별도 생성 없이 세로본을 만들 수 있는지 검수합니다. 얼굴·손·핵심 화면이 잘리면 무리하게 크롭하지 않고 구도를 수정합니다.

---

## 6. 2026-12-20 실행 및 시각 검수 결과

- **정지이미지 6종 (`Nano Banana 3`, `2K`, `0` 크레딧):** `apps/web/public/brand/atelier-editorial/flow-team-01-drawing.webp` ~ `flow-team-06-mobile.webp` 6종을 생성·시각 검수한 뒤 `PromoGoogleAiProPackSection.tsx`의 6장면 프리뷰 카드에 연결했다.
- **8초 단일숏 영상 6종 + 세로 파생 3종 (`Omni 1.2 Flash`, `720p`, `8초`, `x4`, `576` 크레딧):** `apps/web/public/brand/brand-clips/atelier-team-01-drawing.mp4` ~ `atelier-team-06-mobile.mp4` 6편(16:9)을 전량 통과시켰으며, 중앙 `31.640625%` 안전영역 오버레이 시각 검수 결과 얼굴·손·도구·핵심 화면이 모두 안전하게 남는 **장면 1(`drawing`)·장면 2(`review`)·장면 6(`mobile`)** 3편만 `-vertical.mp4`(9:16) 파생본을 제작해 `/promo-library` 브랜드 클립 레지스트리에 함께 수록했다. 장면 3·4·5는 두 인물 얼굴이나 좌측 작업자 배치가 좁은 중앙 크롭 경계에 걸려 `16:9` 전용으로 정직하게 유지했다.
- **권리·표시 원칙:** 수록된 6장면 정지이미지·9편 영상은 모두 생성형 AI 개념 아트워크·영상이며 실제 제품 화면 캡처나 기능 검증 증거로 사용하지 않는다. 상세 크레딧 원장과 전체 파일 목록은 [Google Flow 아틀리에 미디어 원장](../asset-provenance/google-flow-atelier-media.md)에 기록한다.
