# 웹툰 3D 장면 편집과 원고 복원

상태 `current` · 확인일 2026-12-26 · 이 작업본의 편집기 기준

작업별 비교와 다음 설계 기준은 [한 공간에서 연속 컷 그리기](studio-3d-authoring-design.md)를 참고한다.

## 제작자가 확인할 일

두 사람이 정류장에서 이야기하는 컷을 그린 뒤 카메라를 바꾸고, 배경 일부만 바꾼 컷을 이어서 그린다. 인물을 따로 캡처해 평면 위에서 맞추면 소품과 앞뒤 관계가 달라지고 대화 방향도 바뀐다. 두 인물의 손 모양과 눈높이, 배경, 조명, 카메라를 구분해서 편집하고, 완성한 원고에서 같은 장면을 다시 열 수 있어야 한다.

1. **배경과 인물 고르기**. 원고에서 3D 배경을 열고 장면 도우미의 ‘막차를 기다리며’를 고른다. 휴대전화에서는 ‘장면 크게 보기’를 눌러 둘러본다. ‘출연 인물 바꾸기’에서 왼쪽 인물을 고르면 오른쪽 상대를 추천한다. ‘자리 바꾸기’로 역할을 맞바꾸고 ‘추천으로 복원’으로 원래 조합을 확인한다. ‘이 장면으로 시작’을 누르면 정류장, 자판기, 배역 두 명이 한 번에 들어오고 각각 움직인다. 원고에 캐릭터가 이미 있으면 ‘배경만’으로 시작한다. 얼굴·옷·머리를 먼저 만들 때는 3D 캐릭터 작업실에서 배경으로 보낸다.
2. **배치와 포즈**. 화면에서 겹친 물체는 이름으로 고른다. 같은 모델의 인스턴스도 따로 선택한다. 사람을 선택해 자세를 바꿀 수 있다. 원고에 연결된 인물은 발밑의 선택 표시로 구분한다. 인사 포즈로 바꿔 손끝까지 화면에 들어왔는지 확인하고 위치를 조정한다.
3. **인물 구도와 대화 컷**. 구도를 고정하면 시점을 실수로 움직이지 않고 구도 버튼으로 이동할 수 있다. 한 명이면 ‘얼굴’, ‘상반신’, ‘전신’으로 현재 시점에서 담는 범위를 바꾼다. 두 인물이 보일 때 이름을 선택하면 해당 인물의 가슴 위를, ‘두 사람’을 선택하면 둘을 담는다. 카메라는 두 사람을 잇는 선의 같은 쪽을 유지한다. ‘대화 3컷 저장’을 누르면 두 사람 컷과 각 인물 컷이 순서대로 생긴다. 열기 전에는 인물의 위치를 도해로 표시한다. 해당 구도를 열면 웹GL 주 화면에서 한 프레임을 복사해 저장 비율로 자른다. 이 미리보기는 편집기를 닫으면 사라진다. 조명과 안내선은 별도로 선택한다. 선택 표시와 이동 축, 안내선은 원고에 들어가지 않는다.
4. **구도와 배경 나누기**. ‘현재 구도 저장’을 누르고 대화 상대에게 카메라를 옮긴다. ‘하늘과 바닥’에서 여명을 고르고 저장한 구도를 누르면 처음 카메라로 돌아간다. 여명과 방금 조절한 배치는 유지된다. 정밀 편집의 컷 목록에서도 같은 구도를 볼 수 있다. 정밀 편집에서 물체의 표시 상태까지 저장한 컷은 해당 물체의 교체를 계속 제한한다.
5. **원고에서 다시 편집하기**. 적용한 3D 레이어를 열면 배치와 원본이 복원된다. 정류장 같은 독립된 배경 물체를 고르고 장면 선택으로 돌아가 ‘선택 교체’를 누르면 다른 인물과 소품을 남길 수 있다. 여러 물체, 연결된 원본, 잠금 상태 등 안전하게 교체할 수 없는 선택은 제외한다.
6. **손과 시선 참고하기**. 관절 포즈 화면에서 주인공과 상대를 구분한다. 손가락을 고정하고 쥐기 강도를 바꾸면 고정하지 않은 손가락만 움직인다. ‘서로 바라보기’는 두 사람의 목과 머리만 조정한다. 가능한 관절 범위를 벗어나면 자세를 그대로 둔다. 손가락 잠금은 편집 보조 상태다.

### 장면과 구도를 고르는 예

아래 그림은 장면 목록에서 보는 기본 구도다. 그림을 고르면 원고 안에서 카메라와 인물, 배경, 소품을 각각 움직일 수 있다.

| 아침 창가에서 | 유리 온실의 비밀 |
| --- | --- |
| ![창가에서 시안이 한쪽 다리에 무게를 둔 모습](../../apps/web/public/assets/3d/webtoon-scenes/window-call.webp) | ![장미 격자 사이 통로에 두 인물을 배치한 모습](../../apps/web/public/assets/3d/webtoon-scenes/rose-hall.webp) |
| 창틀이 얼굴과 겹치면 인물을 조금 옆으로 옮긴다. 첫 컷에는 창가와 발끝을 담고 다음 컷에는 표정과 휴대폰을 담는다. | 두 사람 사이로 보이는 통로를 남겨 장소를 소개한다. 대화로 넘어갈 때는 창 기둥이 눈을 가리지 않도록 카메라를 옆으로 옮긴다. |
| **다음 역에서** | **막차를 기다리며** |
| ![벚꽃이 보이는 전동차 출입문 앞에서 대화하는 두 인물](../../apps/web/public/assets/3d/webtoon-scenes/train-door.webp) | ![석양을 등진 정류장 앞의 두 인물과 자판기](../../apps/web/public/assets/3d/webtoon-scenes/last-bus.webp) |
| 노선 표지와 문이 보이는 전경을 저장한다. 이어서 말하는 인물의 손과 상대의 반응을 각각 한 컷에 담는다. | 두 사람 사이의 빈 공간으로 거리감을 보여 준다. 세로 컷에서 두 사람을 모두 담기 어렵다면 ‘두 사람 함께 담기’를 누른다. |

간편 편집에서 한 손가락으로 끌면 카메라가 돌고 두 손가락을 벌리면 확대된다. 지상에서 시작하면 카메라가 바닥 아래로 넘어가지 않는다. 구도를 잡은 뒤 **구도 고정**을 누르면 인물을 조정할 때 시점을 유지한다. 지면 아래에서 올려다보는 시점은 **정밀**에서 설정한다.

### 배경과 소품을 함께 놓기

| 창가 카페에서 작업하기 | 분수대의 작은 손님들 |
| --- | --- |
| ![창가의 카운터와 노트북, 테이블](../../apps/web/public/assets/3d/webtoon-scenes/catalog/modern-cafe-creator.webp) | ![분수대 앞에 나란히 앉은 고양이와 코기](../../apps/web/public/assets/3d/webtoon-scenes/catalog/palace-pets.webp) |

1. **장면 도우미**에서 **공간과 소품**을 연다. ‘카페’로 검색하면 장르별 묶음과 장소, 개별 소품을 구분해 볼 수 있다. **창가 카페에서 작업하기**를 미리 보고 **이 장면으로 시작**을 누르거나 카드의 추가 버튼을 누르면 카페와 테이블, 노트북, 음료가 같은 바닥과 카메라를 쓴다. **정밀 편집**에서도 같은 목록을 쓴다. 여러 결과가 있으면 작은 화면에서도 상단의 화살표로 앞뒤 장면을 비교한다. 제목 옆 확대 아이콘을 눌러 크게 볼 수 있다.
2. **장면 도우미**의 **배치**에서 물체를 하나씩 골라 움직인다. 가로로 긴 옥상은 카메라를 뒤로 보내지 않고 화각과 줌으로 구도를 맞춰, 세로 컷에서도 가까운 벤치와 먼 난간이 함께 보인다. 포장마차의 원형 테이블을 고르고 **상판 소품 함께 선택**을 누르면 탁자 위 랜턴까지 한 번에 고른다. **조금씩 이동**에서 10cm씩 옮기거나 15°씩 돌릴 수 있다. **바닥에 놓기**는 탁자가 내려간 만큼 랜턴도 내린다. 다른 물체를 고르면 묶음 선택이 풀린다.
3. **장면에 더하기**에서 **인물·포즈**를 열고 서윤을 고른다. 지정석이 없는 공간에서는 촬영 방향과 가구 경계를 살펴 가능한 한 화면 안에서 머리와 발이 모두 보이는 자리에 세운다. 인물만 빼고 싶다면 바로 실행 취소를 누른다. 빈 장면에 장소를 놓고 처음으로 한 명을 더할 때, 전신과 주변 소품이 모두 보이면 인물이 화면 안쪽으로 몸을 돌려 한쪽 다리에 무게를 싣는다. 이미 고른 포즈·자리와 여러 명을 동시에 배치할 때의 연출은 유지한다.
4. 같은 묶음을 다시 고르면 빠진 소재만 추가한다. 테이블 하나만 더 놓을 때는 소품 목록에서 테이블을 고른다. 한 세트를 통째로 더 놓으려면 **묶음에 이미 있는 소재도 추가**를 켜고 묶음을 누른다. 실행 취소 한 번으로 방금 추가한 물체를 모두 되돌린다.

카페에서 노트북을 지우고 카페 전체를 옮긴 뒤 같은 묶음을 다시 고르면 이동한 카운터 위에 노트북을 놓는다. 방향과 균등하게 바꾼 크기도 따라간다. 지하철 벤치의 휴대폰과 음료, 교실 책상의 도시락, 분수대 돌턱에 놓은 램프와 책도 같은 방법으로 복원한다. 같은 받침이 여러 개면 해당 받침 하나만 선택한다. 상판에 다른 물체가 있거나 가로·세로를 다르게 늘려 위치를 확인할 수 없으면 추가를 멈춘다. [받침 위치](../../apps/web/src/domains/creator/bg3d/studio-stage-bundle-layout.ts)와 [복원 규칙](../../apps/web/src/domains/creator/bg3d/studio-stage-bundle-recovery.ts)에서 각 소품이 따라가는 가구를 확인할 수 있다.

공간 19종, 소품 42종, 장르별 묶음 27종이 있다. 장소를 처음 놓으면 원경과 바닥이 함께 정해진다. 하늘색만 바꾸면 장소 깊이에 맞춘 안개 거리와 사용자가 지정한 안개 색이 남는다. 이미 편집한 배경과 조명, 투명 출력은 유지한다. 소품만 추가할 때는 장소를 바꾸지 않는다. 노트북은 펼친 높이 22cm, 가방은 44cm로 단독 배치와 묶음 배치에서 같은 크기다.

탐정 사무실 책상은 게시판에 입체 수사 메모를 덧붙여 보여 준다. 책상에 직접 색을 칠하거나 재질을 바꾸면 메모가 빠져 작가의 편집이 드러난다. 장면 그림과 미리보기에만 쓰는 소품이므로 내보내는 모델 파일에는 넣지 않는다.

### 장소를 먼저 고르고 그 안에 두 사람 세우기

1. ‘장면 도우미’에서 배경 검색창에 **물뿌리개**를 입력하고 ‘햇살 드는 유리온실’을 고른다. 화면에서 바닥을 누르고 ‘이 위치에 배치’를 선택한다.
2. ‘세부 구도’로 모종 작업대를 확인한다. 화면 위의 **2인 추가**를 누른다. 휴대전화에서 아래 패널을 펼치지 않아도 된다. ‘시작점 선택’에서 인물로 바꾸고 ‘2인 대화 투샷 바로 배치’를 눌러도 된다.
3. 두 사람이 설 수 없는 작업대 구도는 유지된다. 화면 위의 ‘인물 구도로 보기’를 누르면 온실 통로의 두 인물이 보인다. 구도를 고정했다면 먼저 고정을 푼다. ‘장면 실행 취소’로 작업대 시점으로 돌아가도 배치한 두 사람은 남는다. 다시 실행하면 인물 구도가 돌아온다.
4. ‘작화 적용’에서 원고에 넣은 뒤 저장한다. 원고의 해당 레이어를 선택해 3D 배경을 다시 열면 두 인물과 온실을 같은 카메라로 편집할 수 있다. ‘인물 구도로 보기’ 안내와 목록의 스크롤 위치는 저장하지 않는다.

편집기에서 제공하는 [33개 장소의 발 위치](../../apps/web/src/domains/creator/bg3d/studio-stage-actor-marks.ts)는 배경의 이동·회전·크기를 따른다. 장소가 여러 개면 직접 선택한 장소를 우선하고, 선택하지 않았으면 카메라가 바라보는 지점에 가까운 장소를 쓴다. 숨긴 장소는 건너뛴다. 한 명이나 두 명을 추가할 때 이미 선 인물과 겹치지 않는 후보를 찾고 승강장과 방파제에서는 발판 높이를 확인한다. 직접 지정한 배치, 기존 인물의 연기와 구도는 자동으로 옮기지 않는다.

장소마다 서 있을 수 있는 공간과 세부 구도의 범위가 다르다. 직접 올린 배경에는 지정석이 없다. 인물을 옮겼거나 물체를 추가했다면 선택한 자세에서 두 손과 얼굴이 가려지지 않는지 다시 확인한다. 소품만 화면에 담을 때는 ‘소품 전체 맞춤’을 쓴다.

### 같은 인물을 다른 장소에 세우기

1. **장면에서 편집할 물체**에서 ‘햇살 드는 유리온실’을 고른다. ‘시작점 선택’에서 배경으로 돌아가 **선택한 장소 바꾸기**를 누른다. 장면에서 추가한 인물이 한 명이면 새 촬영 위치로, 두 명이면 대화 위치로 옮긴다는 안내가 뜬다.
2. ‘붉은 등대’를 검색해 ‘붉은 등대와 방파제’를 누른다. 두 인물이 방파제 위에 서고 추천 구도가 열린다. 카메라를 잠갔다면 시점은 유지된다. **장면 실행 취소**를 한 번 누르면 온실과 두 인물의 자리, 카메라가 함께 돌아온다. 다시 실행하면 방파제 장면이 복원된다.
3. 배경만 남은 곳에 사람을 더할 때는 장소 바꾸기를 취소한 뒤 **2인 추가**를 쓴다. 이미 자리를 잡은 두 사람이 서로 바라보기만 하면 될 때는 배치 패널의 **제자리에서 마주 보기**를 누른다. 손과 얼굴이 겹치면 **비스듬히** 또는 **나란히**를 살펴본다.

이 단축 동작은 기본 제공 장소 하나와 지원하는 인물 최대 두 명으로 구성한 컷에서 쓴다. 잠금, 부모 연결, 손에 쥔 소품이나 개별 재질 편집이 있으면 장소 바꾸기가 표시되지 않을 수 있다. 인물의 자리를 직접 정한 장면에서 배경을 인물 쪽으로 옮기려면 장면 목록의 **장소 교체**에서 **인물에 배경 맞춤**을 선택한다. 발판이 맞지 않거나 얼굴이 가려져 교체에 실패하면 기존 장면이 남는다.

원고에서 연결한 인물이 한 명이고 기본 제공 장소가 하나면 **선택한 장소 바꾸기**에서 인물과 카메라를 고정한다. 새 장소의 바닥이 양발에 닿고 얼굴이 가려지지 않는 위치를 찾는다. 한 발을 든 자세나 앉은 자세처럼 서 있는 위치를 판단하기 어렵거나, 파일을 불러오는 사이에 인물이나 카메라가 바뀌면 교체를 중단한다. **장면 실행 취소**를 누르면 직전 장소로 돌아간다.

### 창가에서 통화하는 한 컷

![시안의 여덟 가지 연기 포즈](../../apps/web/public/assets/3d/webtoon-scenes/poses/sian.webp)

왼쪽부터 서기, 대화, 팔짱, 짝다리, 착석, 걷기, 놀람, 지목 순서다. 휴대폰에서는 네 가지씩 두 줄로 보인다.

1. 장면에서 **아침 창가에서**를 검색한다. 먼저 배경과 시안을 함께 불러온다. 목록에서 시안을 선택한다.
2. **손 모양**을 열어 왼손을 고르고 **가리키기**를 누른다. **손가락 미세 조절**에서 쥐기와 벌림, 엄지 맞섬을 다듬는다. 소품을 쥐고 있으면 비어 있는 쪽 손만 보인다.
3. **손에 소품 들기**에서 오른손을 선택한 뒤 휴대폰을 추가한다. 손 모양과 소품이 한 번에 취소된다. 이미 바닥에 놓인 소품은 **장면에 있는 소품 들기**에서 고른다.
4. **왼손으로 옮기기**로 휴대폰을 옮기고 오른손에 아이스 커피를 쥔다. 양손이 차 있으면 반대쪽으로 옮기기와 손가락 조절이 제한된다. 지원하는 연기 포즈를 고르면 두 손에 든 소품도 따라간다.
5. 구도에서 **삽입 비율**을 4:5로 바꾼다. 비율 변경만으로 수동 구도는 바뀌지 않는다. 처음에는 **인물 전신 맞추기**로 보이는 인물을 함께 담는다. 표정과 소품이 중요하면 **얼굴과 손 담기**로 전환한다. 이미 선택한 인물 구도를 새 비율로 다시 찍을 때는 **이 비율에 다시 맞추기**를 쓴다.
6. 삽입한 원고를 다시 연 뒤 **손에서 분리**를 누르면 해당 팔만 소품을 들기 전 자세로 돌아간다. 장면에 남은 휴대폰은 다시 들 수 있다. 소품만 복제하면 복사본은 독립 물체가 된다. 인물과 함께 복제하면 복제한 인물에 연결된다.

손 소품 자동 배치는 장면 카탈로그의 리그와 휴대폰·아이스 커피·작약 꽃다발·토끼 젤라토 조합을 확인한 뒤 제공한다. 잠긴 물체나 원본을 확인할 수 없는 경우에는 연결을 바꾸지 않는다. 사용자가 직접 바꾼 관절에 따라 소품의 위치를 다시 맞춰야 할 수 있다.

휴대폰을 쥔 뒤 소품 크기만 바꾸면 손가락은 저절로 움직이지 않는다. 세 축의 배율을 같게 하고 인물을 선택해 해당 손의 **다시 맞추기**를 누른다. 배율이 지원 범위를 벗어나거나 손가락과 안전하게 맞출 수 없으면 이전 상태를 유지한다. 손바닥과 마디의 면을 검사해 각도를 보정하지만 체형과 배율에 따라 작은 겹침이 남을 수 있다. 가까운 컷에서는 손의 앞뒤를 확인한다.

### 꽃다발을 든 손과 표정 확인하기

![리본으로 묶은 분홍 작약 꽃다발](../../apps/web/public/assets/3d/webtoon-scenes/catalog/webtoon-peony-bouquet.webp)

1. 교실 사진을 찍는 컷이라면 **졸업식 기념사진** 묶음에서 교실과 소품을 찾는다. 장면에 웹툰 배역을 세우고 **배치**에서 한 명을 고른다.
2. **손에 소품 들기**에서 왼손을 골라 **작약 꽃다발 들기**를 누른다. 이 동작으로 소품과 손 모양이 함께 바뀐다. 실행 취소나 다시 실행도 한 번씩 하면 된다.
3. 배치 패널의 **확대**를 눌러 **자세 살펴보기**로 이동한다. **왼손**을 누르면 손가락과 꽃다발을 함께 볼 수 있다. 왼쪽·오른쪽은 인물 기준이다. **얼굴**로 시선을 확인하고 **전신**으로 발끝과 다른 손까지 살펴본다. 구도를 고정했다면 먼저 고정을 푼다.
4. **원래 구도**를 누르면 첫 확대 직전의 카메라로 돌아간다. 그동안 바꾼 손 모양과 소품은 유지된다. 가로로 넓은 컷에서 두 사람을 잡은 뒤 한 사람의 손을 다듬을 때도 같은 방법을 쓴다.

확대 전 카메라는 편집 중인 장면에서만 기억한다. 다른 장면을 열거나 편집기를 닫은 뒤에도 쓸 구도는 **구도**에서 따로 저장한다. 인물과 소품이 다 보인 뒤에도 확대되지 않으면 한 명만 선택했는지, 카메라가 잠겼는지 확인한다.

### 표정과 손동작을 한 컷에서 다듬기

![왼쪽부터 평온한 시안, 밝게 웃는 시안, 단호한 시안, 시무룩한 시안](../../apps/web/public/assets/3d/webtoon-scenes/expressions/sian.webp)

장면에서 배역을 누르고 **표정**을 고르면 그 인물의 얼굴로 표정을 비교할 수 있다. 그림은 미리 촬영한 정면 예시다. 현재 카메라와 조명에서 보이는 표정은 왼쪽 화면이나 휴대폰 위쪽 화면에 나타난다. 그림을 불러오지 못해도 이름을 눌러 선택할 수 있다.

1. **아침 창가에서** 장면의 시안을 선택하고 **확대**에서 얼굴을 확인한다. **표정**을 눌러 평온한 얼굴에 밝은 미소를 입힌다. 단호한 표정과 시무룩한 표정은 입꼬리의 깊이와 눈썹 안쪽의 방향이 다르다.
2. **부위별 표정 조절**에서 눈썹은 둔 채 입꼬리만 올린다. 한 번에 잡고 움직인 범위는 실행 취소 한 번으로 되돌린다. **평온·기본**은 표정만 초기화한다.
3. **손**에서 왼손을 고르고 **가리키기**, **활짝 펴기**, **브이**를 차례로 비교한다. 왼손을 확대해 엄지가 약지를 지나치지 않는지, 다른 손에 들린 소품이 그대로인지 확인한다.
4. 편집을 마치면 원래 구도로 돌아가 얼굴과 손을 함께 담는다. 컷에 적용하고 원고를 다시 열면 배역별 표정과 손동작을 이어서 수정할 수 있다.

### 벚꽃길에서 손과 발의 접점 확인하기

![벚꽃길에서 반려동물과 함께 걷는 두 인물](../../apps/web/public/assets/3d/webtoon-scenes/river-friends.webp)

**벚꽃길 산책 친구들**에서 배역을 고른 뒤 **손에 소품 들기**로 토끼 젤라토를 쥐어 준다. 한 손을 확대해 손가락이 콘을 감싸는지 보고 반대편에서 엄지와 손목도 확인한다. 젤라토를 바닥에 세우면 받침이 생기고 손에 들면 받침이 사라진다. **별 리본 고양이**와 **빨간 스카프 코기**도 각각 선택해 옮길 수 있다. 동물과 소품은 별도 모델이므로 인물의 자세를 바꿔도 함께 변형되지 않는다.

데생 인형에서는 손 프리셋을 바꾸고 실행 취소하면 손목과 손가락 굽힘, 벌림이 함께 돌아온다. 그래픽 연결이 끊기면 **다시 연결 시도**를 누른다. 같은 원고에서 작업하던 인형과 불러온 모델의 자세, 화각과 가이드를 확인한 뒤 이어서 편집한다.

### 다른 기기로 옮기기

‘파일 → 아카이브 백업’으로 소재를 포함한 `.toonproject.zip`을 저장한다. 빈 원고에서 ‘파일 → 프로젝트 센터 → 아카이브 복구’를 선택하고 ZIP을 그대로 연다. 레이어에서 장면을 선택한 뒤 3D 배경을 열면 카메라와 물체를 계속 편집할 수 있다. 연결 인물은 로딩이 끝난 뒤 ‘원고 인물’을 선택한다. 완성한 PNG만 전달하면 레이어와 3D 편집 정보는 빠진다.

## 캐릭터의 연기 고르기

- 손을 내린 자세를 저장해 두었다가 인사하는 인물의 상체에 적용해 본다. 손목 방향을 자동으로 둔 자세라면 팔을 내릴 때 손바닥이 다시 몸을 향한다. 손목을 직접 돌려 저장했다면 그 각도를 쓴다. 손가락만 바꾸고 싶을 때는 손 포즈를 고른다.
- 기본 인물을 원고 파일에 담아 옮겨도 같은 모델이라면 손목 윤곽과 머리카락 안쪽, 의상 안감에 같은 보정이 적용된다. 직접 가져온 다른 모델에 기본 인물의 이름을 붙여도 그 인물 전용 보정은 적용되지 않는다.

- 얼굴을 잠깐 확대하면 정면과 왼쪽·오른쪽 35° 사선을 오가며 눈과 앞머리를 볼 수 있다. 헤어와 표정을 바꾸는 동안에도 고른 각도를 유지한다. ‘원래 구도로 돌아가기’를 누르면 확대 전 카메라로 돌아간다.

- 세로 화면에서는 얼굴·헤어·의상·포즈 아래에 후보를 세 개씩 배치한다. 검색 아이콘을 누르면 입력란이 넓어진다. 손 포즈는 카드 위에서 왼손·오른손·양손을 고른다. 의상 목록에서는 체형에 따라 겹침이 생길 수 있는 옷을 ‘실험 의상 표시’로 따로 열어 본다.
- 헤어에서 정면·측면·후면을 바꾸면 카드도 같은 방향을 보여 준다. 옆모습은 82°에서 촬영했다. 기본 모델 16명은 원래 머리와 머리 없는 모습을 포함해 18종을 비교한다. 쉼표 가르마·크롭·리젠트는 앞머리를 올린 높이와 가르마, 뒤통수 모양을 함께 확인한다. 사용자가 불러온 모델, 염색과 형태를 바꾼 헤어, 사진을 읽지 못한 카드는 화면에 보이는 항목부터 현재 두상에 맞춰 그리거나 도해로 표시한다. 일부 카드만 도해로 바뀌면 **3D 미리보기 다시 시도**를 누른다. 선택한 방향과 정상 사진은 그대로 두고 실패한 카드를 다시 그린다.
- [동백·별달·교복 리본핀](../../apps/web/public/assets/3d/hair-accessory-manifest.json)은 왼쪽과 오른쪽 관자놀이에 하나씩 꽂는다. 정밀 조절에서 위치와 크기를 바꾼다. 색을 고르면 꽃잎, 초승달 유약, 리본 천만 바뀐다. 다른 쪽에 꽂은 핀과 손에 든 소품은 남는다. 같은 쪽 장식을 바꾼 뒤 실행 취소하면 이전 장식의 색과 위치가 돌아온다.
- ‘변형 저장’으로 평상복과 교복을 따로 보관한 뒤 ‘헤어만’ 또는 ‘의상만’을 고르면 필요한 부위만 가져올 수 있다. 휴대전화에서는 ‘더 보기’에서 연다. 팝업 바깥을 누르면 열린 창만 닫히고 아래에 가려진 버튼은 눌리지 않는다.
- 포즈를 열면 첫 아홉 칸에 일상·감정·앉기·액션·리액션을 섞어서 보여 준다. ‘모든 포즈’에서 동작 종류를 고른 뒤 이름이나 초성으로 좁힌다. 세로 휴대전화에서는 ‘필터’를 열어 동작 종류를 고른다. 검색 순서와 즐겨찾기는 유지한다.
- 정밀 조절의 ‘포즈 다듬기’에서 강도를 0%로 내리면 편하게 선 자세, 100%로 올리면 고른 자세가 된다. 조절 중에는 고정한 관절을 유지한다. ‘내 포즈’에서 ‘현재 포즈 저장’을 누르고 이름을 입력해 이 기기에 저장한다. Esc를 누르면 이름 입력만 취소한다. 다른 캐릭터로 바꾸고 저장한 이름을 찾아 왼손만 적용하면 오른손과 몸통은 바뀌지 않는다.
- 전신·상체·하체·왼손·오른손·시선과 턱을 따로 가져올 수 있다. 전신을 가져올 때는 현재 표정을 유지할지 고른다. 기본 편집에서 기록할 수 없는 골반이나 척추 이동까지 필요하면 같은 이름으로 정밀 편집을 연다. 포즈 복사와 붙여넣기도 부위를 고르며 브라우저가 클립보드 접근을 제한하면 기기 내 임시 저장을 시도한다.
- 참고 이미지를 쓸 때는 체형·헤어·의상 제안 중 필요한 항목만 골라 적용한다. 선택한 조합을 한 번에 되돌리면 작업 전 색도 함께 복원된다.
- 기본 캐릭터 16명은 같은 인물의 전신 포즈 72개, 표정 28개, 손 모양 16개를 비교할 수 있다. 표정과 손은 비교할 부위를 확대해 보여 준다. 왼손과 오른손은 각 모델에서 따로 촬영했다. ‘양손’에서는 왼손 예시를 보여 주고 같은 동작을 양쪽에 적용한다. 사용자가 불러온 모델이나 이미지를 읽을 수 없는 경우에는 방향에 맞춰 도해를 그린다.
- 손목과 15개 손가락 관절의 영향을 받는 표면을 측정해 손톱까지 촬영 범위에 넣는다. 소매나 팔찌 때문에 주먹이 작아지지 않도록 손가락과 소매를 구분한다. 쥐는 손은 손가락 사이가 보이는 각도, 브이는 손가락이 겹치지 않는 각도를 쓴다. 손가락이 닿는 동작은 작업실과 같은 접촉 보정을 거친다. 소품을 자동으로 붙이거나 손가락 표면끼리의 충돌을 모두 없애지는 않는다.
- 기본 모델 예시는 원래 의상·헤어로 촬영했다. 전신 포즈와 의상에서 선택한 항목, 내 캐릭터, 프로젝트 사진에는 현재 조합을 쓴다. 편집 카메라로 손을 확대하거나 뒷모습을 봐도 저장 사진은 정면에서 보이는 전신을 담는다.
- 신체 일부 보정을 확정해도 원고에 기록한 손가락은 그대로 둔다. 같은 모델의 다른 인물로 바꾸면 직전 인물의 손가락 조절값과 편집 중의 관절 잠금을 이어받지 않는다. 각 원고에 저장된 고정점은 유지한다.
- 세부 편집에서는 표정과 눈 모양, 발음을 따로 조절한다. 예를 들어 눈을 감고 웃는 얼굴에서 감정을 바꾸면 눈 모양은 유지된다. 한 번의 선택으로 여러 값이 바뀌어도 실행 취소 한 번으로 되돌린다.
- 구형 VRM 7명은 각각 표정 13개에서 일부 움직임을 지원하지 않는다. 지원하는 부분만 보인다. 자체 캐릭터 8명은 얼굴을 감싸는 윤곽선과 눈꺼풀이 겹치는 부분을 조정하고 크게 벌어진 턱의 움직임을 줄였다. 눈동자 변형이 비어 있으면 안구 관절로 시선을 표현한다. 원본 파일과 사용자의 표정 값은 보존한다.
- 기본 헤어의 안쪽 선을 옅게 표시할 때는 원본 선폭을 유지하고 머리색이 윤곽선에 섞이는 양을 줄인다. 사용자가 선색을 지정했거나 외곽선을 끈 경우에는 그 설정을 유지한다.
- 작업실에서 회전과 확대를 멈추면 기기의 해상도와 그리기 예산 안에서 윤곽을 선명하게 표시한다. 저사양 설정과 방송 미리보기는 기존 한도를 유지한다. 작은 화면에서 배치값을 바꾸며 결과를 볼 때는 3D 화면을 위에 고정하거나 풀 수 있다.
- 원고에서 배경으로 연결한 캐릭터는 현재 자세에서 보이는 신발 밑면과 바닥의 간격을 점검한다. 발밑의 선택 표시는 편집 중에만 보인다.

## 작업실 인물과 장소 합치기

작업실에서 인물을 꾸미고 상단의 **장면에 배치** 또는 하단의 **3D 배경에 배치**를 누른다. 작은 화면의 하단에는 **3D 배치**로 표시된다. 두 버튼 모두 현재 페이지에 인물을 저장하고 배경 작업실을 연다. 배치할 수 있는 기존 장면이 있으면 먼저 목적지를 고른다. 미리보기나 비교를 마쳐야 배치할 수 있다.

- 인물을 한 명만 새 장면에 보냈다면 **원고 인물 유지**가 먼저 선택된다. ‘막차를 기다리며’를 고르면 정류장과 자판기를 추가하고 인물의 포즈는 유지한다. 예시에 쓰인 인물을 함께 놓으려면 **예시 인물 추가**를 고른다.
- 배치 단계에서 배경을 선택한 뒤 **내 인물 조정**을 누르면 다시 원고 인물을 조절할 수 있다. 움직일 수 있는 원고 인물이 한 명일 때 쓸 수 있다. 중앙에서 시작하는 한 명에게만 장소별 시작 구도를 적용하며 이미 조절한 시점과 배치는 유지한다.

- 원고에서 3D 캐릭터를 열고 ‘상대역 추가’를 누른다. ‘출연진과 배치’에서 두 명 또는 세 명을 고른다. 배역 이름이나 얼굴을 눌러 인물을 바꾼다. 번호는 배역을, 화살표는 바라보는 방향을 뜻한다. 휴대전화에서는 ‘배치 맞추기’를 눌러 배치도를 연다. ‘자리 바꾸기’로 좌우를 바꾸고 ‘3인 구성 적용’을 누른다. ‘3인 새 장면 만들기’를 누르면 주연의 현재 모습을 유지하고 나머지 배역을 불러온다. 불러오기가 끝난 뒤 ‘배경만’으로 장소를 고른다. 일부 파일을 읽지 못하면 ‘출연진 배치’에서 다시 시도한다.
- ‘장면에서 편집할 물체’에서 이름 옆에 ‘원고 인물’이 붙은 항목을 고른다. 가로·깊이는 10cm, 방향은 15°씩 조절한다. 이 배경에서 인물을 움직여도 캐릭터 원본에 저장된 포즈는 달라지지 않는다. 배치와 조명은 작업한 순서대로 되돌린다. 각 인물을 따로 옮기면 인물별로 기록한다. ‘마주 보기’처럼 한 번에 두 사람을 움직인 경우에는 두 사람 모두 한 번에 돌아간다.
- 얼굴과 상반신은 현재 자세의 머리와 골반을 기준으로 잡는다. 관절 정보가 부족하면 보이는 몸의 크기로 추정한다. 전신은 손과 머리카락을 포함해 실제 화면과 원고 출력 비율에 맞춘다. 낮은 시점에서는 카메라가 발아래로 내려가는 것을 막기 위해 기울기를 줄일 수 있다.
- 편집 가능한 원고를 저장하면 연결된 인물과 배경이 따로 남는다. 합성한 컷 위에 같은 인물을 겹쳐 그리지 않도록 원래 인물 레이어는 숨겨진다. 배경을 다시 열고 같은 목록에서 인물을 선택하면 계속 편집할 수 있다.

### 인물에 맞춰 첫 장소 고르기

1. 작업실에서 한 사람을 새 장면으로 보낸다. 인물을 처음 불러오면 화면과 원고에 전신이 들어오도록 구도를 잡는다. 이미 움직인 카메라나 다시 연 초안은 그대로 둔다.
2. **장소 찾기**를 누르고 **인물에 맞춤**에서 ‘유리온실’을 검색한다. 장소를 누르면 지금 자세의 양발에 온실 바닥을 맞춘다. 발을 딛기 어려운 자세이거나 원하는 장소가 목록에 없으면 **직접 놓기**로 바꿔 원하는 위치를 고른다.
3. 온실을 선택하고 시작점 선택으로 돌아가 **장소 찾기 → 선택한 장소 바꾸기**를 누른다. ‘붉은 등대’를 골라 인물과 카메라는 유지하고 발밑의 장소만 바꾼다. **장면 실행 취소**를 한 번 누르면 온실로 돌아간다.
4. 야간 편의점은 두 사람의 표정과 옷깃이 창밖의 푸른 밤과 구분되도록 조명을 맞춘다. 직접 바꾼 조명은 유지한다.

### 카메라를 그대로 두고 자리 조정하기

1. **배치 → 위에서 배치**를 연다. 평면도 아래가 카메라 쪽이다. 둥근 번호는 인물, 네모난 번호는 장소와 소품이다. 인물 옆의 삼각형은 바라보는 방향이다. 번호가 겹치면 실제 위치를 점으로 남기고 번호까지 선으로 연결한다.
2. 번호나 아래 이름을 눌러 대상을 고른다. 평면도는 위치가 확인된 물체를 한 번에 여섯 개까지 표시한다. 원하는 물체가 보이지 않으면 위쪽 목록에서 선택한다. 잠근 물체는 먼저 잠금을 풀어야 한다.
3. **왼쪽**과 **오른쪽**은 화면을 기준으로 움직인다. **멀리**와 **가까이**는 카메라에서 멀어지거나 가까워진다. 한 번 누르면 바닥을 따라 10 cm 움직인다. 인물 한 명을 선택한 뒤 번호를 끌면 발이 닿을 위치와 거리를 확인할 수 있다. 가구나 벽에 걸리면 도착점에 ×가 나타나고 손을 놓아도 움직이지 않는다. 바로 위나 아래를 보는 구도에서는 시점을 조금 기울인 뒤 조절한다.
4. 선택한 인물과 가장 가까운 인물 사이의 거리와 누가 몇 cm 앞에 있는지 확인한다. 겹친 손과 어깨가 보이게 자리를 바꾸고 **장면 실행 취소**로 한 번씩 되돌려 본다. 평면도나 선택 표시는 원고에 찍히지 않는다.

- 촬영 화면에서 바로 정하려면 **화면에서 발 위치 찍기**를 누른 뒤 바닥을 짚는다. 누른 채로 움직여 도착점을 정하고 손을 뗀다. 방향키로도 한 칸씩 이동할 수 있다.
- 발이 바닥에 붙어 있으면 평면도와 **가로·깊이** 버튼에서도 도착한 바닥의 작은 높이 차이를 따라간다. 한쪽 발을 든 포즈는 디딘 발을 기준으로 삼는다. 공중에 띄운 인물이나 서로 독립된 여러 물체를 함께 옮기면 기존 높이가 유지된다.
- 장면의 좌표를 직접 조절할 때 **높이를 유지하고 인물만 이동**을 켜면 **가로·깊이** 버튼으로 지면 맞춤 없이 움직일 수 있다. 의자를 그 자리에 남기거나 살짝 떠 있는 연출이 필요할 때 쓴다. 배치가 끝나면 사선에서도 발과 주변 사물이 겹치지 않는지 확인한다.
- 여러 사람이나 소품을 같이 옮기려면 **여러 개 선택**에서 먼저 고른 뒤 **위에서 배치**를 연다. 선택한 물체가 평면도에 모두 표시될 때만 함께 움직일 수 있다. 원고 인물은 따로 선택해 움직인다.
- 손에 쥔 소품은 인물을 선택해 함께 옮긴다. 인물 한 명과 그 손에 든 소품을 함께 선택해도 같은 방식으로 바닥과 의자에 맞춘다. 소품만 옮기려면 인물을 선택하고 **손에서 분리**를 누른다.
- 카메라를 옆으로 90° 기울이면 바닥의 좌우가 화면의 위아래로 보인다. 기울기를 바꿔 좌우를 구분할 수 있을 때 다시 움직인다.

### 주연에게 시선 모으기

- 처음부터 세 명을 배치할 때는 **출연진과 배치 → 세 사람 → 주연 보기**를 고른다. 주연의 포즈는 유지하고 양옆 인물은 몸과 고개를 주연 쪽으로 돌린다. **3인 삼각**으로 바꿔 같은 간격에서 나란히 선 모습과 비교한다.
- 배치한 뒤에는 대화 인물로 원고 인물과 장면 인물을 고른다. 예를 들어 **지후가 루미 보기**를 누르면 지후의 목과 머리만 돌아간다. 둘의 발 위치와 손동작, 카메라는 그대로다. 시선은 설정할 때 한 번 맞춘다. 키 차이가 크거나 뒤로 고개를 돌려야 하면 몸이나 자리를 먼저 조절한다.

### 장면에 놓은 캐릭터의 헤어만 바꾸기

1. 장면에서 ‘원고 인물’을 선택한다. 장면을 원고에 적용한 뒤 다시 열면 작업실에서 직접 만든 캐릭터 문서에 연결된 인물을 편집할 수 있다. 원본과 연결된 인물을 선택하고 **원본 캐릭터 편집**을 누른다. 같은 장면에 여러 명이 있으면 이름을 먼저 확인한다.
2. 작업실에서 **헤어**를 고른다. 세부 편집을 처음 열면 머리가 크게 보인다. **헤어 정면**, **헤어 측면**, **헤어 후면**을 번갈아 눌러 앞머리가 눈을 가리는지, 뒷머리가 어깨를 뚫는지 살핀다. 이때 원고 배경과 투시선은 잠시 가려진다. **원래 구도**를 누르면 배경 표시 설정과 화면 구도가 돌아온다.
3. 프리셋을 선택하고 **정밀 조절** 안의 **앞머리 모양과 길이**를 펼친다. 마우스로는 모델을 왼쪽이나 오른쪽 버튼으로 끌어 돌릴 수 있다. 관절이나 그리기 도구를 쓸 때는 도구 조작이 우선한다. 휴대폰에서는 한 손가락으로 회전하고 두 손가락으로 확대한다.
4. **저장하고 장면으로 돌아가기**를 누른다. 작은 화면에서는 **저장**으로 보인다. 헤어를 확대하고 있던 각도는 촬영 카메라에 적용되지 않는다.
5. **원본 캐릭터가 바뀌었어요** 안내가 보이면 화면의 인물을 확인하고 **현재 컷에 다시 적용**을 누른다. 원고를 다시 열어 캐릭터의 외형과 장면 속 자리, 다른 소품의 위치를 확인한다.

기본 외형과 포즈는 원본을 공유한다. 원고에 넣은 컷 이미지는 해당 장면을 다시 적용할 때 갱신된다. 장면의 위치나 카메라를 바꾼 경우에는 먼저 원고에 적용한다. 이 컷에서만 다른 외형이 필요하면 독립된 캐릭터를 먼저 만든다. 원본과 연결되지 않은 모델에는 이 버튼이 없다. 편집 중 다른 원고로 옮겨 갔거나 대상이 바뀌면 기존 장면으로 덮어쓰지 않는다.

### 직접 그린 머리카락과 펜선, 눈 하이라이트 유지하기

1. 캐릭터 작업실에서 **캐릭터 세부 편집**의 **헤어 가닥**에서 앞머리 가이드를 추가하고 **3D 펜선**으로 볼에 짧은 선을 긋는다. 캐릭터를 원고에 넣고 장소와 함께 불러온 뒤, 상체 구도에서 머리를 돌려 선이 표면을 따라오는지 본다.
2. 컷에 확정한 가닥과 획은 원고에 함께 남는다. 마지막 선을 지우고 적용하면 비어 있는 상태도 저장한다. 이후 같은 인물의 다른 컷에 선을 그려도 지운 선이 되살아나지 않는다.
3. 보관함과 이전 컷에서 서로 다른 획을 수정한 경우 각각의 변경을 남긴다. 같은 획이나 가이드를 다르게 바꿨을 때는 원본을 덮지 않는다. 두 결과를 모두 남기려면 편집 중인 인물을 다른 이름으로 저장한다.
4. **얼굴 → 눈동자 → 정밀 조절 → 눈 하이라이트**에서 그리기를 켜고 모양, 크기, 양쪽 눈의 위치를 맞춘다. 원래 눈빛이 별도 재질인 모델은 **모델 기본 하이라이트 숨기기**로 겹침을 줄일 수 있다. 눈 텍스처에 그린 원래 반사광은 남는다. 조절을 끄면 위치와 모양은 기억하고 새 하이라이트는 렌더링하지 않는다.
5. 한 컷의 가이드와 펜선에는 [크기 및 점 개수 제한](../../packages/contracts/src/studio-vrm-character-drawing.ts)이 함께 적용된다. 한도에 걸리면 선을 줄이거나 여러 컷으로 나눠 작업한다. 자동으로 선을 잘라서 저장하지 않는다.

### 찻상을 사이에 두고 대화하기

1. 신발과 의자에 닿는 위치를 확인할 수 있는 기본 인물을 고른다. ‘출연진과 배치’에서 두 사람의 ‘마주 앉기’를 선택한다. ‘주연도 의자에 앉히기’가 켜졌는지 확인한 뒤 구성을 적용한다. 의자에 앉는 자세를 고르면 팔이 닿는 범위 안에서 손을 허벅지에 얹는다. 직접 편집한 손가락, 잠근 관절과 소품을 든 손은 유지한다.
2. ‘2인 새 장면 만들기’로 배경 작업실을 연다. ‘배경만’에서 장소를 선택한다. ‘장면 검색’에는 공간이나 배역, 소품의 한글·영문 이름을 입력할 수 있다. 원하는 장면이 보이지 않으면 검색어와 공간 필터를 지운다.
3. 배치 단계에서 ‘앉은 인물에 가구 맞추기’를 열고 ‘의자와 찻상’을 누른다. 두 사람의 신발 밑면과 골반을 기준으로 의자를 맞춘다. 한 사람만 앉은 장면은 ‘의자만 놓기’를 쓴다. 이미 맞춰 둔 가구는 남기고 빈 자리만 채운다. 한 번에 놓은 가구는 함께 되돌린다.
4. 앉은 사람을 한 명씩 옮겨 본다. 발 위치 찍기, 평면도, 좌표 버튼 모두 골반을 받치는 의자 하나를 함께 옮긴다. 다른 사람과 찻상은 그대로 남는다. **장면 실행 취소** 한 번으로 인물과 의자가 함께 돌아간다. 의자가 잠겼거나 옮길 자리에 가구가 있으면 위치와 잠금을 먼저 확인한다.
5. 거리와 높이를 유지하면서 방향만 바꿀 때는 ‘제자리에서 마주 보기’를 쓴다. 앉은 인물은 좌판 위에서 몸을 돌린다. ‘마주 보기’에서 간격도 바꾸면 인물과 의자를 함께 옮긴다. 의자가 찻상이나 다른 의자에 걸리면 간격을 넓힌다. 배치를 한 번 취소하면 두 사람과 의자가 함께 돌아간다.
6. 컷을 저장하기 전에 발이 바닥에 닿고 손이 가구와 겹치지 않는지 사선에서도 확인한다. 손과 소품의 접촉까지 자동으로 맞추지는 않는다.

## 같은 배경에서 대화 세 컷 만들기

1. 장면 도우미에서 대화할 두 인물을 고른다. ‘마주 보기’는 1.3m, ‘비스듬히’는 1.05m, ‘나란히’는 0.92m 간격으로 세운다. 현재 카메라를 기준으로 좌우를 유지하며 선택한 두 사람만 움직인다. 장면의 ‘상대 인물 바라보기’는 선택한 인물만 움직인다. 손가락이나 상대의 몸은 바뀌지 않는다. 두 명 모두 기본 장면 배역일 때는 **두 사람 시선 맞추기**를 누를 수 있다. 서 있는 자리나 의자, 손동작은 유지하며 목과 머리를 상대 얼굴 쪽으로 돌린다. 눈동자 위치를 개별 조절하지는 않는다. 두 사람이 고개를 돌린 동작은 한 번에 취소한다.
2. ‘두 사람 함께 담기’로 두 배우를 확인하고 원고 비율을 고른다. 비율을 바꾼 뒤 ‘이 비율에 다시 맞추기’를 누르면 같은 인물을 새 비율에 맞춰 담는다. 원래 시점을 그대로 쓰려면 이 단계를 건너뛴다.
3. ‘대화 3컷 저장’을 누르면 두 사람, 첫 인물, 두 번째 인물 순으로 구도를 기록한다. 이름이 같으면 화면 좌우로 구별한다. 현재 시점과 배치는 유지한다. 저장 공간이 세 칸 미만이면 일부만 저장하지 않는다. 한 번의 실행 취소와 다시 실행으로 세 구도를 함께 복원한다.
4. 저장한 컷에서 발화자와 비율을 확인하고 원하는 컷을 한 장씩 원고에 넣는다. 원고에서 컷을 고르고 3D 배경을 열면 그 컷의 비율로 시작하고, 넣은 그림은 컷을 채우며 컷 안의 그림과 말풍선 뒤에 놓인다. 컷을 고르지 않았으면 화면에 보이는 곳에 놓인다. 구도 세 개를 기록해도 원고 레이어가 세 개 생기지는 않는다. 상대역이 교체되면 저장한 카메라를 불러오되 바뀐 인물에게 자동으로 초점을 옮기지 않는다.

### 컷 연결과 납품용 이미지 확인

구도를 표시한 뒤 배치 단계에서 인물의 방향이나 위치를 고쳐도 같은 장면의 구도 목록으로 돌아오면 표시와 선택이 남는다. 고른 컷의 **사진 다시 찍기**를 누르면 해당 구도의 미리보기만 현재 장면으로 교체한다. 저장한 카메라나 다른 컷의 사진은 바뀌지 않는다. 촬영을 취소하거나 실패하면 이전 사진을 계속 쓴다.

1. ‘구도 사진 만들기’를 누르면 사진이 비어 있는 구도를 현재 장면에서 촬영한다. 작업 중인 카메라는 움직이지 않는다. 중단한 뒤 다시 누르면 남은 사진부터 채운다. ‘구도 겹쳐 보기’에서 비교할 컷을 고르면 그 사진이 현재 원고 비율의 테두리 안에 26% 농도로 남는다. 비교하는 동안에도 현재 장면을 움직일 수 있다.
2. 말풍선이 놓일 두 칸을 고르고 순서를 정한다. 시선 기준선의 높이도 조절한다. ‘흑백으로 확인’으로 인물과 배경의 밝기가 분리되는지 살핀다. 위치 안내와 흑백 확인은 원고 이미지에 남지 않는다.
3. ‘구도 표시 · PNG’에서 필요한 구도를 표시하고 ‘표시 완료’를 누른다. 화살표로 표시한 구도만 넘길 수 있다. 3번, 1번 순으로 눌러도 1번이 첫 번째 파일이다.
4. ‘표시한 2컷 PNG 저장 (ZIP)’으로 촬영한다. 압축 안의 `shots/001/beauty.png`, `shots/002/beauty.png`에는 출력한 색상 컷이 들어 있다. 두 컷 이상을 표시하면 ‘컷 모아보기 PNG 포함’을 고를 수 있다. `contact/contact-sheet-001.png`에서 표정과 대화 순서를 확인한다. 용량이나 기기 제한으로 모아보기를 만들지 못하면 개별 컷만 든 ZIP을 안내한다. 세로는 최대 2160픽셀이며 기기 제한에 따라 줄어들 수 있다. 촬영용 카메라의 세로 구도는 화면을 다시 그릴 때도 유지해야 한다.
5. 방향과 비율만 불러오고 배치·조명은 현재 장면에서 가져온다. 편집 가능한 원고를 옮길 때는 별도로 아카이브 백업을 한다. 6패스 장면은 ‘원고에 넣기’를 사용한다.

### 현재 화면을 작화 파일로 가져가기

1. **구도**에서 컷 비율을 맞추고 **적용**에서 작화 스타일과 투명 배경 여부를 정한다. **현재 장면을 파일로 저장**에 표시된 최대 높이와 원고 인물의 포함 여부를 확인한다.
2. 선·톤 효과를 적용하기 전의 화면은 **원본 PNG**, 효과가 들어간 한 장의 그림은 **작화 합성 PNG**, 선과 톤을 따로 조절할 때는 **레이어 PSD**를 선택한다. 예를 들어 **톤 배경**을 고르면 PSD에 톤과 주선 두 장이 들어간다. 인물과 배경은 각 레이어에 함께 찍힌다.
3. **파일 저장**을 누른다. 저장하는 동안 상단의 **파일 저장 취소**로 중단할 수 있다. 다시 시도할 때도 선택한 형식과 구도가 남는다. 저장한 구도 목록과 원고는 파일을 내려받아도 바뀌지 않는다.

PNG는 높이 2,160px, PSD는 1,080px까지 요청한다. 기기와 컷 비율에 따라 결과가 더 작을 수 있다. 다운로드를 요청하면 **파일 저장** 아래에 실제 가로·세로 픽셀 수와 파일 이름이 표시된다. 파일을 내려받은 뒤에도 인물과 배치를 다시 편집하려면 3D 장면을 원고에 적용하고 프로젝트 파일을 보관한다.

## 한 공간에서 풍경 바꾸기

| 선택 | 인물 주변에 보이는 것 |
| --- | --- |
| 기본 | 원경을 비우고 단색 바닥 유지 |
| 거리 | 가로등, 건물, 나무와 보도 |
| 공원 | 꽃나무와 화단 |
| 창가 | 창과 들보, 나무 마루 |
| 도심 | 여러 거리의 빌딩과 옥상 |
| 강변 | 건너편 둔치와 다리, 물가 산책로 |
| 해안 | 수평선, 섬과 돛단배 |
| 산수 | 겹쳐 보이는 산과 소나무, 두 갈래 돌길과 판석 마당 |

하늘 다섯 가지와 풍경을 따로 고를 수 있다. 흰 배경에서 처음 풍경을 고르면 어울리는 하늘과 바닥도 표시한다. 같은 장소의 시간을 바꿀 때는 창과 가로등이 이동하지 않는다. 구도와 풍경은 각각 한 번에 실행 취소할 수 있다.

원경의 창과 나무는 카메라를 움직일 때 서로 다른 깊이에서 보인다. 가까운 정류장·자판기 등은 선택해서 이동할 수 있다. 원경은 장면 전체의 색상 출력용이며 개별 선택이나 깊이·법선용 작화 보조 대상에서 제외한다. 바닥은 발을 맞추고 그림자를 받는다. 투명 출력, 선화 미리보기, 이미지 배경에서는 풍경을 그리지 않는다. 기존 원고에는 주변 풍경을 자동으로 추가하지 않는다.

## 적용 범위와 제한

배치 조합과 가로·세로 구도, 3D 소품 파일을 점검한 범위는 [인물과 소품 배치 검수](./studio-3d-set-inspection.md)에 정리했다.

- [기본 모델 목록](../../apps/web/public/assets/3d/webtoon-scenes/webtoon-scene-manifest.json)에 인물 22명(Meshy 6명·Tripo 16명), 배경·가구 28종의 기기별 파일과 공통으로 쓰는 반려동물 2종의 출처가 있다. [작업실·열차·창가·온실](studio-3d-set-inspection.md)은 원고에 쓰는 구도와 배역별 시야를 함께 검수한다. 기존에 보유한 Tripo 교실과 분수대는 원래의 출처를 유지한다. [장면 구성](../../apps/web/src/domains/creator/bg3d/studio-stage-webtoon-scenes.ts)에서 모델, 위치, 방향, 포즈, 조명을 조합한다.
- 미리보기에는 모델 대신 WebP 파일을 쓴다. 기본 장면과 장소 19종, 장르 묶음 27종은 화면 너비에 따라 480 × 306 또는 960 × 612 이미지를 읽는다. 배역을 직접 고른 경우 인물이 들어갈 구도로 렌더한 배경과 자리별 투명 이미지를 겹친다. 28개 장면 중 23개는 두 사람, 5개는 한 사람을 세운다. 51자리에 인물 22명을 각각 그린 투명 이미지는 총 1,122장이다. 한 장면에서 같은 인물을 두 번 선택할 수 없다.
- 배역별 투명 이미지는 같은 조명과 카메라에서 각 인물의 실루엣을 보여 준다. 배경 전체나 다른 좌석의 인물은 배역 레이어에 넣지 않는다. 완성된 장면은 실제 3D 모델로 렌더링하므로 두 사람 사이의 그림자와 사용자 설정은 미리보기와 다를 수 있다. 기본 배치나 모델을 바꾸면 해당 장면의 미리보기도 다시 확인한다.
- 장면용 인물 22명은 두 기기용 모델 모두 손가락을 포함한 65관절 리그를 쓴다. 원본을 확인한 뒤 장면을 열 때 입꼬리 변형을 계산한다. 눈썹이 앞머리에 가린 교한·현·태경·민준 네 명은 입꼬리만 지원한다. 나머지 18명은 노출된 눈썹도 움직인다. 그래서 교한·현·태경·민준은 세 가지 표정을, 나머지 인물은 네 가지 표정을 비교할 수 있다. 머리 모양·의상을 고르거나 얼굴에 직접 선을 그리려면 캐릭터 작업실의 인물을 장면으로 보낸다.
- 장면 도우미의 구도 고정과 안내선, 현재 작업 단계는 세션에만 남는다. WebGPU와 WebGL에서 저장한 구도를 편집 중 작은 사진으로 구분한다. 화면을 복사할 수 없거나 원고를 다시 열었을 때는 카메라 방향 그림이 보인다. 사진은 원고에 저장하지 않는다. 저장한 구도와 현재 카메라, 인물 배치, 하늘, 풍경과 조명은 편집 가능한 원고의 장면에 저장한다. 취소·재실행은 작업별로 이전 상태를 복원한다.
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
| Stride Contributors [Game Studio 장면 탐색](https://github.com/stride3d/stride-docs/blob/master/en/manual/game-studio/navigate-in-the-scene-editor.md#L51-L65) · MIT | 선택 목록과 시점 이동 | 배경과 인물이 겹쳐 있는 상태에서도 목록에서 의도한 대상만 이동한다. |
| Open 3D Engine 문서 기여자 [시점 저장과 호출](https://github.com/o3de/o3de.org/blob/development/content/docs/welcome-guide/tours/editor-tour.md#L117-L122) · CC BY 4.0 | 시점 저장과 불러오기 명령 분리 | 장면의 조명과 배치를 바꾼 뒤에도 저장한 시점만 불러온다. |
| QGIS Development Team [3D 카메라 제어](https://github.com/qgis/QGIS-Documentation/blob/master/docs/user_manual/map_views/3d_map_view.rst#L59-L129) · GNU FDL 1.3 이상 | 기준점과 방향, 거리 제어 | 같은 각도에서 얼굴·상반신·전신을 전환하고 세로 출력 범위와 평행 투영을 확인한다. |
| OLI & CECE INC., [VRM Stance Editor](https://github.com/Wedelia-AI/vrm-stance-editor/blob/main/README.md#L11-L14) · [MIT](https://github.com/Wedelia-AI/vrm-stance-editor/blob/main/LICENSE) | 손가락별 굽힘, 손 중심 카메라 | 작은 화면에서도 펴진 손가락과 엄지 방향을 실제 모델과 대조한다. |
| BlackStartx, [Gesture Manager](https://github.com/BlackStartx/VRC-Gesture-Manager/blob/master/README.md#L46-L52) · [MIT](https://github.com/BlackStartx/VRC-Gesture-Manager/blob/master/LICENSE.md) | 양손의 동작을 따로 미리 보기 | 한쪽을 선택해 손 모양을 바꾸거나 취소할 때 반대쪽 손가락은 유지한다. |
| SophieBlue, [AvatarDresser](https://github.com/SophieBlueVR/AvatarDresser/blob/main/README.md#L12-L26) · [MIT](https://github.com/SophieBlueVR/AvatarDresser/blob/main/LICENSE.txt) | 의상과 액세서리 장착·전환 | 머리 장식, 머리, 의상을 조합하고 한 가지를 해제할 때 다른 선택을 보존하는지 살핀다. |
| Ali Chehade Farhat, [ShotRef](https://github.com/alistotleLB/ShotRef/blob/main/README.md#L98-L110) · [MIT](https://github.com/alistotleLB/ShotRef/blob/main/LICENSE) | 같은 장소의 여러 카메라와 장면 버전 구분 | 구도와 장소를 따로 바꾸고, 프로젝트를 새 저장소에 가져와도 구도를 불러올 수 있다. |
| mangerik, [Blocking Room](https://github.com/mangerik/Blocking-Room/blob/main/README.md#L53-L86) · [MIT](https://github.com/mangerik/Blocking-Room/blob/main/LICENSE) | 카메라 안에서 인물의 이동과 방향을 개별 조절 | 같은 인물을 한쪽으로 옮기고 고개를 돌려도 다른 인물의 배치와 시점이 바뀌지 않는다. |
| Christophe Bruchansky, [Shotblockr](https://github.com/bruchansky/shotblockr/blob/main/README.md#L20-L32) · [MIT](https://github.com/bruchansky/shotblockr/blob/main/LICENSE) | 인물의 배치와 포즈, 카메라와 배경 참고 자료를 개별 선택 | 연결한 캐릭터의 의상과 손 포즈를 보존한 채 배경을 바꾼다. |
| Blender 문서팀 [포즈 라이브러리](https://docs.blender.org/manual/en/latest/animation/armatures/posing/editing/pose_library.html) · CC BY-SA 4.0 | 저장한 동작에서 쓸 부위와 강도를 선택 | 한 손만 바꾸고 반대편 손, 표정과 루트 이동을 유지한다. |
| Juan Linietsky, Ariel Manzur 및 Godot 문서 기여자 [장면 인스턴스](https://docs.godotengine.org/en/stable/getting_started/step_by_step/instancing.html), [실행 취소 묶음](https://docs.godotengine.org/en/stable/classes/class_undoredo.html) · CC BY 3.0 | 같은 자원의 개별 배치와 묶음 명령 | 같은 모델의 배역을 구분하고 두 인물을 함께 돌린 뒤 한 번에 되돌린다. |
| Godot Engine 기여자 [Camera3D](https://github.com/godotengine/godot-docs/blob/master/classes/class_camera3d.rst#L170-L184) · [MIT](https://github.com/godotengine/godot-docs/blob/master/README.md#L47-L52) | 화면 비율 변경 시 카메라 축 결정 | 두 사람이 있는 가로 컷을 세로로 바꾸고 선택한 인물을 다시 담는다. |
| Krita 문서 기여자 [실행 취소 이력](https://docs.krita.org/en/reference_manual/dockers/undo_history.html) · GNU FDL 1.3 이상 | 연속 편집 전후를 구분 | 포즈 강도를 여러 번 미리 본 뒤 확정한 변화만 한 번에 되돌린다. |
| Saurabh Kumar, Emmet O’Neill, Krita [콘티](https://github.com/KDE/documentation-docs-krita-org/blob/master/reference_manual/dockers/storyboard_docker.rst#L61-L80) · GNU FDL 1.3 이상 | 장면 안에서 이어지는 컷의 순서 | 대화 구도 세 개를 저장하고 다시 열었을 때 양쪽 화자와 순서를 확인한다. |
| Academy Software Foundation, OpenTimelineIO 기여자 [파일 묶음](https://github.com/AcademySoftwareFoundation/OpenTimelineIO/blob/main/docs/tutorials/otio-filebundles.md#L5-L19) · [Apache 2.0](https://github.com/AcademySoftwareFoundation/OpenTimelineIO/blob/main/LICENSE.txt) | 편집 정보와 함께 옮겨야 하는 파일 구분 | 다른 브라우저에서 백업 원고를 열어 배역과 장소, 편집 가능한 레이어를 확인한다. |
| Chenlei Hu, [Openpose Editor](https://github.com/huchenlei/sd-webui-openpose-editor/blob/main/README.md#L62-L81) · [MIT](https://github.com/huchenlei/sd-webui-openpose-editor/blob/main/LICENSE) | 몸과 손을 구분해 자세 조절 | 선택하지 않은 손과 고정한 관절을 보존한다. |
| oephi, [Figure Flow](https://github.com/oephi/figure_flow/blob/main/README.md#L45-L60) · [MIT](https://github.com/oephi/figure_flow/blob/main/LICENSE) | 인물 자세를 고르고 그림에 활용 | 자세가 비슷한 인물도 다른 방향·거리에서 확인하고 정한 비율로 원고에 넣는다. |

### 캐릭터 조합과 연속 컷 확인

2026-12-12에 다음 자료의 공개 사용 설명과 라이선스를 확인했다. 외부 표현과 예시를 가져오지 않고, 작가가 부위별 수정과 컷 이동을 반복할 때 보존할 항목을 정했다.

| 자료와 이용 범위 | 공식 문서에서 확인한 작업 | 자체 검증 기준 |
| --- | --- | --- |
| Academy Software Foundation, OpenRV · [Apache 2.0](https://github.com/AcademySoftwareFoundation/OpenRV/blob/main/LICENSE#L1-L6) | [표시한 프레임 탐색](https://github.com/AcademySoftwareFoundation/OpenRV/blob/main/docs/rv-manuals/rv-user-manual/rv-user-manual-chapter-one.md#L53-L55) | 1, 3번을 표시하면 가운데 컷을 건너뛰어 양방향으로 이동한다. |
| Orama Interactive와 기여자, Pixelorama · [MIT](https://github.com/Orama-Interactive/Pixelorama/blob/master/LICENSE#L1-L9) | [앞뒤 프레임 겹치기](https://github.com/Orama-Interactive/Pixelorama/blob/master/README.md#L61) | 카메라를 바꿔도 지정한 비교 사진을 유지하고 클릭은 현재 장면에 전달한다. |
| TsiYuki, YukiWardrobe · [MIT](https://github.com/tsiyukino/YukiWardrobe/blob/main/LICENSE#L1-L13) | [부위별 의상 조합](https://github.com/tsiyukino/YukiWardrobe/blob/main/README.md#L19-L36) | 머리만 바꾸면 옷과 액세서리가 유지된다. |
| Amari Noa, Avatar Modular Assistant · [MIT](https://github.com/AmariNoa/Avatar-Modular-Assistant-for-Refinement-Integration/blob/main/LICENSE#L1-L13) | [미리보기와 확정 구분](https://github.com/AmariNoa/Avatar-Modular-Assistant-for-Refinement-Integration/blob/main/README.md#L37-L50) | 핀을 잠깐 착용하고 미리보기를 끝내면 직전 색과 위치가 돌아온다. |
| tuma, FXFacialAssistant · [MIT](https://github.com/tumayouzyo/FXFacialAssistant/blob/main/LICENSE#L1-L13) | [얼굴 표정 불러오기](https://github.com/tumayouzyo/FXFacialAssistant/blob/main/README.md#L34-L56) | 가까이 보면서 감정을 바꿔도 정한 눈 모양이 남는다. |
| naoya-sakai-dev, VTuberKitPoseEditor · [MIT](https://github.com/naoya-sakai-dev/VTuberKitPoseEditor/blob/main/LICENSE#L1-L13) | [포즈·표정·카메라 구분](https://github.com/naoya-sakai-dev/VTuberKitPoseEditor/blob/main/README.md#L25-L29) | 저장한 상체 자세를 가져올 때 얼굴과 카메라 위치를 지킨다. |
| hakoniwa, KAGEE · [MIT](https://github.com/852wa/KAGEE/blob/main/LICENSE#L1-L13) | [레이어 배치와 시점 구분](https://github.com/852wa/KAGEE/blob/main/README.md#L60-L74) | 구도만 불러오면 바꾼 배경과 캐릭터 위치가 남는다. |
| Corporación Universitaria Politécnico Costa Atlántica, Lighting Studio 3D · [MIT](https://github.com/nestorfernando3/lighting-studio-3d/blob/main/LICENSE#L1-L13) | [조명 위치 파악](https://github.com/nestorfernando3/lighting-studio-3d/blob/main/README.md#L14-L23) | 조명과 배우 셋의 상대 위치를 위에서 확인한다. |

2026-12-13에는 손·시선과 작업 중에만 보일 안내를 나누는 기준을 확인했다. 아래 문서의 동작 설명을 대조했으며 제시한 검증 기준은 자체 모델과 합성 장면에 적용한다.

| 자료와 이용 범위 | 공식 문서에서 확인한 작업 | 자체 검증 기준 |
| --- | --- | --- |
| Andreas Schallwig, Fingerpose · [MIT](https://github.com/andypotato/fingerpose/blob/master/LICENSE#L1-L8) | [굽힘과 방향](https://github.com/andypotato/fingerpose/blob/master/README.md#L98-L112) · [손가락별 조합](https://github.com/andypotato/fingerpose/blob/master/README.md#L154-L165) | 왼손 한 손가락의 굽힘·벌림을 바꾼 뒤 두 값과 잠긴 관절을 확인한다. |
| VantAI, koma-gacha · [MIT](https://github.com/vantaloomin/koma-gacha/blob/main/LICENSE#L1-L8) | [포즈 겹치기](https://github.com/vantaloomin/koma-gacha/blob/main/README.md#L12-L15) | 세로 컷의 경계에만 비교 사진을 맞추고 내보낸 PNG에서는 뺀다. |
| Kjakubzak과 기여자, Character Testbed · [MIT](https://github.com/Kjakubzak/khr_character_testbed/blob/main/LICENSE#L1-L8) | [시선과 화면 방향](https://github.com/Kjakubzak/khr_character_testbed/blob/main/README.md#L74-L76) | 정면·측면을 비교하고 눈을 움직여도 촬영 카메라를 유지한다. |
| Victor Meunier, HandPose · [MIT](https://github.com/MrEliptik/HandPose/blob/master/LICENSE#L1-L8) | [손의 각도와 거리](https://github.com/MrEliptik/HandPose/blob/master/README.md#L77-L85) | 손을 확대해도 손끝이 잘리지 않고 손목 회전이 남는다. |
| KadenZombie8, BIMOS · [MIT](https://github.com/KadenZombie8/BIMOS/blob/main/LICENSE.md#L1-L8) | [물체 쥐기](https://github.com/KadenZombie8/BIMOS/blob/main/README.md#L66-L70) | 머리 장식을 바꿔도 손에 들던 물체의 위치가 달라지지 않는다. |
| OpenShot Studios LLC, OpenShot · [GPL 3.0](https://github.com/OpenShot/openshot-qt/blob/develop/COPYING#L1-L10) | [글자 배치](https://github.com/OpenShot/openshot-qt/blob/develop/doc/titles.rst#L42-L51) | 말풍선 두 칸의 순서를 바꿔도 배역이나 원고가 이동하지 않는다. |
| GIMP 문서팀 · [GNU FDL 1.2 이상](https://github.com/GNOME/gimp-help/blob/master/src/gimp.xml#L32-L47) | [표시 필터](https://github.com/GNOME/gimp-help/blob/master/src/menus/view/display-filters.xml#L20-L26) · [백분율 안내선](https://github.com/GNOME/gimp-help/blob/master/src/menus/image/guides-new-percent.xml#L18-L26) | 시선 기준선과 말풍선은 흑백 필터의 영향을 받지 않는다. |
| darktable 문서 기여자 · [GPL 3.0](https://github.com/darktable-org/dtdocs/blob/master/content/_index.md#L10-L16) | [색 평가](https://github.com/darktable-org/dtdocs/blob/master/content/module-reference/utility-modules/darkroom/color-assessment.md#L6-L18) · [초점 확인](https://github.com/darktable-org/dtdocs/blob/master/content/module-reference/utility-modules/shared/focus-peaking.md#L6-L18) | 흑백 확인을 끄면 기존 화면의 색과 필터가 돌아온다. |
| LibreOffice 기여자, Sun과 Apache Software Foundation · [MPL 2.0·Apache 2.0](https://github.com/LibreOffice/help/blob/master/source/text/simpress/01/03180000.xhp#L4-L27) | [화면에서 색을 확인하는 방법](https://github.com/LibreOffice/help/blob/master/source/text/simpress/01/03180000.xhp#L37-L53) · [위치 안내선](https://github.com/LibreOffice/help/blob/master/source/text/simpress/01/04030000.xhp#L37-L54) | 색이 있는 원고에서 흑백 확인 상태를 저장 파일과 분리한다. |
| Marcus Skov, Phantom Camera · [MIT](https://github.com/ramokz/phantom-camera-docs/blob/28d54674e429bc8a7d48bdfc5b01bed122ce915f/LICENSE#L1-L13) | [인물 간격과 촬영 거리](https://github.com/ramokz/phantom-camera-docs/blob/28d54674e429bc8a7d48bdfc5b01bed122ce915f/docs/follow-modes/group.md#L303-L310) · [장애물 여백](https://github.com/ramokz/phantom-camera-docs/blob/28d54674e429bc8a7d48bdfc5b01bed122ce915f/docs/follow-modes/third-person.md#L3-L9) | 세로 화면에 두 사람을 넣으며 화자 앞에 가림이 있는지 확인한다. |
| UPBGE·Blender 문서팀 · [CC BY-SA 4.0 이상](https://github.com/UPBGE/UPBGE-Docs/blob/192f329e36ab9638c2a079347d8e9f6c1d90d9f3/source/manual/contribute/license.rst#L10-L22) | [피사체의 높이와 거리](https://github.com/UPBGE/UPBGE-Docs/blob/192f329e36ab9638c2a079347d8e9f6c1d90d9f3/source/manual/logic_bricks/actuators/types/camera.rst#L19-L30) | 배우가 서로 다른 높이에 서 있어도 각자의 눈 위치를 확인한다. |
| Juan Linietsky, Ariel Manzur와 Godot 기여자 · [CC BY 3.0](https://github.com/godotengine/godot-docs/blob/master/README.md#L47-L52) | [카메라 근처의 가림](https://github.com/godotengine/godot-docs/blob/master/tutorials/3d/spring_arm.rst#L22-L53) | 얼굴 중앙이 보여도 눈 주변이 기둥에 가리는 장면으로 검증한다. |
| Jonathan Capes, chanmosq 등 Open 3D Engine 문서 기여자 · [CC BY 4.0](https://github.com/o3de/o3de.org/blob/development/LICENSE.txt#L3-L6) | [좌표와 대상 구분](https://github.com/o3de/o3de.org/blob/development/content/docs/user-guide/components/reference/gameplay/look-at.md#L13-L34) | 배역이 셋일 때 이름이 같아도 고른 상대를 구별한다. |
| Raanan Weber 등 Babylon.js 문서 기여자 · [Apache 2.0](https://github.com/BabylonJS/Documentation/blob/master/license.md#L1-L7) | [머리 관절의 기준 방향](https://github.com/BabylonJS/Documentation/blob/master/content/features/featuresDeepDive/mesh/bonesSkeletons.md#L455-L459) | 눈높이가 다른 두 모델에서 실제 관절의 방향과 목표를 대조한다. |
| Juan Linietsky, Ariel Manzur와 Godot 기여자 · [MIT](https://github.com/godotengine/godot-docs/blob/master/README.md#L47-L52) | [목과 머리의 순서](https://github.com/godotengine/godot-docs/blob/master/classes/class_lookatmodifier3d.rst#L22-L24) · [각도 한계](https://github.com/godotengine/godot-docs/blob/master/classes/class_lookatmodifier3d.rst#L355-L372) | 상대가 너무 가깝거나 뒤쪽일 때 무리하게 고개를 돌리지 않는다. |

### 손 연기와 얼굴 각도, 배치와 컷 검토

아래 항목은 손동작·카메라 편집에 관한 공개 문서에서 확인한 조작과 작업실에서 확인할 조건이다. 구현과 검증에는 자체 모델, 직접 만든 포즈와 독립된 테스트를 쓴다.

| 자료와 이용 범위 | 공식 문서에서 확인한 작업 | 자체 검증 기준 |
| --- | --- | --- |
| tenonno, VrmHandJoyController · [MIT](https://github.com/tenonno/VrmHandJoyController/blob/master/LICENSE) | [손을 바꿔도 유지할 설정](https://github.com/tenonno/VrmHandJoyController/blob/master/README.md#L22-L38) | 왼손의 손가락을 고정한 상태에서 오른손 굽힘과 벌림을 바꿔도 왼손이 돌아가지 않아야 한다. |
| hihima-vrc, BlendShapeLimiter · [MIT](https://github.com/hihima-vrc/BlendShapeLimiter/blob/master/LICENSE.txt) | [표정 변화량 확인](https://github.com/hihima-vrc/BlendShapeLimiter/blob/master/README.md#L10-L25) | 입과 눈을 0%, 50%, 100%로 놓고 최종 컷과 차이가 없는지 확인한다. |
| Patrick W. Crawford, Pose Tools · [MIT](https://github.com/TheDuckCow/pose-tools/blob/master/LICENSE) | [포즈 섞어 붙이기](https://github.com/TheDuckCow/pose-tools/blob/master/README.md#L10-L13) | 어깨를 움직인 뒤 저장한 자세의 상체를 50%만 섞는다. 돌린 각도와 반대쪽 손 고정, 실행 취소를 확인한다. |
| Amazon.com, Pose Library Template for Blender · [MIT](https://github.com/aws-samples/pose-library-template-for-blender/blob/main/LICENSE) | [포즈별 카메라](https://github.com/aws-samples/pose-library-template-for-blender/blob/main/README.md#L15-L43) | 얼굴과 손을 임시로 확대해도 작업자가 정한 최종 컷 구도를 지킨다. |
| bluewind555, VRM Poser · [MIT](https://github.com/bluewind555/vrm-poser/blob/main/LICENSE) | [눈을 따로 감기](https://github.com/bluewind555/vrm-poser/blob/main/README.md#L137-L182) | 고개 각도를 맞춘 채 좌우 윙크와 홍채 가림을 살핀다. |
| yuzuka4573, ModelPoseFixer · [MIT](https://github.com/yuzuka4573/ModelPoseFixer/blob/master/LICENSE) | [소품과 자세의 관계](https://github.com/yuzuka4573/ModelPoseFixer/blob/master/README.md#L1-L10) | 머리 양쪽에 핀을 꽂고 고개를 돌리거나 손을 들어도 착용 지점을 유지한다. |
| Feicai Club, Previz · [MIT](https://github.com/feicaiclub/previz/blob/main/LICENSE) | [인물 번호와 색](https://github.com/feicaiclub/previz/blob/main/README.md#L35-L39) | 위에서 본 배치도와 얼굴 목록의 같은 번호로 배역을 구분한다. |
| Steven Van, 3D Storyboard Blocker · [MIT](https://github.com/steven-van-opus/3d-storyboard-blocker/blob/main/LICENSE) | [평면 배치와 원근 확인](https://github.com/steven-van-opus/3d-storyboard-blocker/blob/main/README.md#L15-L22) | 자리 바꾸기 후 왼쪽 인물과 카메라 기준 방향이 실제 컷에 일치한다. |
| Abdurrahman Fakhrul, Camera Angle Guide Pro · [MIT](https://github.com/rahmanef63/framepilot/blob/main/LICENSE) | [촬영 구도 한눈에 보기](https://github.com/rahmanef63/framepilot/blob/main/README.md#L44-L46) | 다른 비율의 컷을 한 장에 모아도 잘리지 않고 개별 PNG와 순서가 같다. |
| PrevisForge 기여자 · [MIT](https://github.com/Pluviobyte/previsforge/blob/main/LICENSE) | [배치 경고](https://github.com/Pluviobyte/previsforge/blob/main/README.md#L20-L29) | 두 인물의 높이나 방향 때문에 찻상을 놓지 못할 때 원인을 알려 준다. |
| Nicolas Liautaud, Storynator · [MIT](https://github.com/nliautaud/storynator/blob/master/LICENSE) | [컷 번호와 작업 순서](https://github.com/nliautaud/storynator/blob/master/README.md#L42-L56) | 촬영 목록 중 일부를 표시했다가 지워도 남은 컷의 표시와 순서를 혼동하지 않는다. |
| Jean-Yves Chasle, ShotBoard · [MIT](https://github.com/madjyc/ShotBoard/blob/main/LICENSE) | [흑백으로 확인하기](https://github.com/madjyc/ShotBoard/blob/main/README.md#L108-L120) | 흑백으로 밝기 차를 판단한 뒤에도 원본 채색 컷을 내보낸다. |
| Ryo Sato, ShigureShader · [MIT](https://github.com/mizuamedesu/ShigureShader/blob/cefae0ea6bf486de847e5dc34ed7b0d2cc91ed71/LICENSE) | [시점에 따른 눈썹과 머리카락 가림](https://github.com/mizuamedesu/ShigureShader/blob/cefae0ea6bf486de847e5dc34ed7b0d2cc91ed71/README.md#L114-L117) | 정면과 양쪽 사선에서 눈의 가림을 비교한다. 다른 인물이나 소품을 통해 눈이 보이는 연출은 적용하지 않는다. |
| hakoniwa, Anime2.5DRig · [MIT](https://github.com/852wa/Anime2.5DRig/blob/7ddbd9943ea3152561b3dc8348fd752c850f3e95/LICENSE) | [눈 기준점과 미리보기](https://github.com/852wa/Anime2.5DRig/blob/7ddbd9943ea3152561b3dc8348fd752c850f3e95/README.md#L60-L66) | 헤어와 표정을 오갈 때 같은 눈높이로 얼굴을 확인한다. |
| yukijames25, kamigata · [MIT](https://github.com/yukijames25/kamigata/blob/5ca15f63a6aa0f96261efa945cdc2f9d9fed1949/LICENSE) | [앞머리 길이의 얼굴 기준](https://github.com/yukijames25/kamigata/blob/5ca15f63a6aa0f96261efa945cdc2f9d9fed1949/README.md#L18-L24) | 사진 편집에서 쓰는 기준을 참고해 앞머리가 눈을 덮는지 작가가 직접 각도를 바꿔 확인한다. |
| Kevin Ngo, Superframe · [MIT](https://github.com/supermedium/superframe/blob/a46f0a4f1e2bb36ce3157272ce0bcc678bec2422/LICENSE#L1-L13) | [대상과 고정점 바라보기](https://github.com/supermedium/superframe/blob/a46f0a4f1e2bb36ce3157272ce0bcc678bec2422/components/look-at/README.md#L7-L17) | 발 위치와 높이를 유지한 채 두 사람의 몸 방향만 돌린다. |
| A-Frame 기여자 · [MIT](https://github.com/aframevr/aframe/blob/022bcc5f6eef09ff60d3f2110604c78cae0cd5b1/LICENSE#L1-L13) | [부모와 자식의 회전](https://github.com/aframevr/aframe/blob/022bcc5f6eef09ff60d3f2110604c78cae0cd5b1/docs/components/rotation.md#L28-L51) · [모델 준비 시점](https://github.com/aframevr/aframe/blob/022bcc5f6eef09ff60d3f2110604c78cae0cd5b1/docs/components/gltf-model.md#L94-L103) | 다른 물체에 속한 인물을 발견하면 두 배역 모두 자동 회전하지 않는다. |
| react-spring과 drei 기여자 · [MIT](https://github.com/pmndrs/drei/blob/cde4f6aedb2a8a2cc22ea6b6b5209ce4dca3d823/LICENSE#L1-L13) | [선택과 변환](https://github.com/pmndrs/drei/blob/cde4f6aedb2a8a2cc22ea6b6b5209ce4dca3d823/docs/gizmos/transform-controls.mdx#L24-L31) | 자리를 고정한 대화 상대를 옮기지 않고 가구를 추가·선택하고 되돌릴 수 있다. |

## 재현

장면 정의나 배역을 변경하면 저장소 루트에서 `pnpm exec tsx scripts/verify-studio-cast-framing.mts`를 실행한다. 두 프로필의 공개 GLB를 읽어 일곱 가지 화면 비율에서 전신 여백과 두 인물 사이 간격을 검사한다. `--json`으로 가장 좁은 구도의 배역과 수치를 확인할 수 있다. 이 검사는 모델이나 원고를 수정하지 않는다. 배경이 인물을 가리는지와 발이 바닥에 닿는지는 별도로 렌더링해 확인한다.

저장소 루트에 의존성과 Chromium을 준비한다. 로컬 테스트용 원고와 파일만 사용한다. 테스트 중 생성한 다운로드·화면 기록은 원고 외부의 Playwright 결과 디렉터리에 남는다. 첫 터미널에서 로컬 개발 서버를 실행하고, 두 번째 터미널에서 아래 검사를 실행한다.

```sh
pnpm exec vite --config apps/web/vite.config.ts --host 127.0.0.1 --port 5199 --strictPort
```

```sh
pnpm exec playwright test --project=chromium --workers=1 \
  e2e/studio-webtoon-scene.spec.ts e2e/studio-stage-hand-props.spec.ts e2e/studio-character-stage.spec.ts \
  e2e/studio-stage-sets.spec.ts e2e/studio-stage-seating.spec.ts e2e/studio-mapped-humanoid-import.spec.ts \
  e2e/studio-character-accessory.spec.ts e2e/studio-character-detail-view.spec.ts \
  e2e/studio-stage-ensemble.spec.ts e2e/studio-character-pose-library.spec.ts \
  e2e/studio-character-drawing-stage.spec.ts e2e/studio-stage-shot-file.spec.ts \
  e2e/studio-stage-tabletop.spec.ts e2e/studio-stage-pair-gaze.spec.ts e2e/studio-bg3d-inspector.spec.ts \
  e2e/studio-bg3d-simple-environment-search.spec.ts \
  e2e/studio-linked-cast.spec.ts e2e/studio-character-shelf.spec.ts \
  e2e/studio-perspective-hand-reference.spec.ts e2e/studio-bg3d-manuscript-persistence.spec.ts
```

기본 캐릭터의 예시를 다시 확인할 때는 아래 명령을 쓴다. 원본 해시와 배포 조건을 확인한 모델만 촬영한다. 기본 실행은 파일을 쓰지 않는다. 촬영 결과를 검토한 뒤 예시를 교체할 때만 `--write`를 추가한다.

```sh
pnpm exec tsx scripts/generate-character-performance-gallery.mts http://127.0.0.1:5199 --model sample-vrm --json
pnpm exec tsx scripts/generate-character-performance-gallery.mts http://127.0.0.1:5199 --model sample-vrm --hands --json
pnpm exec tsx scripts/generate-character-performance-gallery.mts http://127.0.0.1:5199 --model sample-vrm --hair --json
```

포즈는 서 있을 때 옷에 가려지는 살갗이 드러나지 않는 방향에서만 찍는다. 정면에 가까운 방향을 먼저 보고, 드러나면 옆모습 가까이까지 돌거나 위에서 내려다본다. 치마와 반바지는 속옷 자리가 한 점도 보이지 않고 허벅지 위쪽이 카드에서 서너 점까지만 보여야 한다. 바지는 천을 뚫고 나온 살갗이 작은 얼룩에 그치면 된다. 비타의 옷처럼 몸에 그려져 서 있어도 보이는 곳은 세지 않는다. 그래도 가릴 수 없는 자세는 반바지를 입은 루미의 그림으로 대신하므로, 여러 캐릭터를 다시 찍을 때는 `sample-vrm`을 먼저 찍는다.

그림을 바꾸면 `character-performance-sheets.ts`의 `PERFORMANCE_SHEETS_REVISION`도 바꾼다. 이 값이 그림 주소에 붙어야, 전에 받아 둔 그림 대신 새 그림이 보인다. 바꾼 그림을 `git add`하고 `vrm-rights-derived-assets.test.ts`를 돌리면 새 값을 알려 준다.

장면과 배역의 미리보기를 다시 촬영하려면 다음 명령을 사용한다. 장면 하나의 두 기기용 모델 크기, 해시, 삼각형 수 및 사용 범위를 검사한 뒤 로컬 파일로 촬영한다. 2인 장면은 양쪽에 같은 인물을 놓는 검사까지 포함해 484개 조합의 겹침을 확인한다. 기본 실행은 쓰지 않으며 이미지나 그림자가 겹치면 교체를 중단한다. 검토 후 교체할 때만 `--write`를 붙인다.

```sh
pnpm exec tsx scripts/generate-studio-scene-illustrations.mts http://127.0.0.1:5199 --scene last-bus --json
pnpm exec tsx scripts/generate-studio-scene-illustrations.mts http://127.0.0.1:5199 --bundle palace-pets --json
pnpm exec tsx scripts/generate-studio-scene-illustrations.mts http://127.0.0.1:5199 --location tripo-stage-detective-office --json
```

- [포즈 저장과 재사용](../../e2e/studio-character-pose-library.spec.ts)에서 인사와 손 모양을 저장하고 다른 자세의 상체와 왼손에 따로 적용해 실행 취소와 다시 실행을 확인한다.
- [머리와 장식 조합](../../e2e/studio-character-accessory.spec.ts)에서 머리핀의 좌우 교체, 채색, 크기와 실행 취소를 점검한다. [세부 보기](../../e2e/studio-character-detail-view.spec.ts)에서 서로 다른 손가락 값을 확인한다.
- [세 사람의 장면](../../e2e/studio-stage-ensemble.spec.ts)에서 작업실의 주연과 상대역 두 명을 배경에 넣고, 두 명을 골라 세로 대화 컷을 저장한다. 표시한 두 장의 ZIP을 내려받아 PNG의 순서와 비율, 색상, 서로 다른 시점을 확인한다.
- [휴대전화에서 후보 고르기](../../e2e/studio-character-shelf.spec.ts)에서 작은 화면의 첫 줄, 즐겨찾기와 필터, 손 선택과 실험 의상 표시를 확인한다.
- [웹툰 장면](../../e2e/studio-webtoon-scene.spec.ts)에서 실제로 요청한 모델 파일의 해시와 원고에 든 첨부 목록을 비교한다. PC에서는 기본 배역, 휴대전화에서는 하준과 은하로 바꾼 배역이 들어가는지 확인한다. 편집 화면의 세 구도가 다른지 확인하고 한 단계씩 되돌린 뒤 원고 카메라와 배치를 확인한다. 여명으로 하늘을 바꾸고 저녁에 저장한 카메라를 다시 불러와 여명과 풍경이 유지되는지 확인한다. 원고를 다시 열어 배경 일부를 교체한 뒤에도 저장한 구도는 같아야 한다.
- [작업실 인물과 장소](../../e2e/studio-linked-cast.spec.ts)에서 원고 인물과 장소를 합쳐 이동과 회전을 확인하고 세 구도를 차례로 적용한 후 되돌린다. 다시 연 파일의 포즈, 얼굴형, 위치, 배경 및 카메라를 대조한다.
- [캐릭터 전달](../../e2e/studio-character-stage.spec.ts)에서 손을 든 캐릭터의 인사 포즈와 관절을 확인한다. 인물과 도형을 옮겨 원고에 반영하고, 다른 탭에서 같은 원본을 열어 각각의 위치를 확인한다.
- [장면에서 표정 연출](../../e2e/studio-stage-expressions.spec.ts)은 인물 도구 여섯 개의 위치와 크기, 표정 그림의 로딩, 얼굴의 실제 픽셀 변화, 한 번의 입꼬리 드래그와 실행 취소, 저장한 원고의 눈썹·입꼬리 복원을 확인한다.
- [손과 시선](../../e2e/studio-perspective-hand-reference.spec.ts)에서 내려받은 포즈 파일을 읽어 양쪽 인물의 값과 실행 취소 범위를 확인한다.
- [6패스 저장](../../e2e/studio-bg3d-manuscript-persistence.spec.ts)에서 묶음과 개별 이미지, 원본 장면이 같은지 확인한다.
