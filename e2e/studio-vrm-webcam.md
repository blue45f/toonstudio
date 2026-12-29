# 포저 웹캠 회귀 검사

저장소 루트에서 의존성과 Playwright 브라우저를 설치한 뒤 실행한다. 전용 설정은 127.0.0.1의 5349번 포트에서 현재 작업본의 Vite를 구동한다. 테스트 도중 소스를 바꾸면 개발 서버가 화면을 다시 불러오면서 세션이 초기화될 수 있다.

```sh
pnpm exec playwright install chromium firefox webkit
pnpm exec playwright test --config config/playwright/playwright.studio-webcam.config.ts
```

## 브라우저에서 확인하는 범위

- Chromium·Firefox·WebKit에서 캔버스 영상을 `captureStream`으로 재생한다. 검출기 대역은 비디오 픽셀을 읽어 팔 위치를 바꾼다. 세션 훅, 권한 관찰 훅, 영상 재생, 포즈와 손가락 회전 계산, 관절 잠금 필터는 제품 코드를 사용한다.
- 375×812와 812×375 사이에서 화면 크기를 바꾼다. 탭 가시성과 권한 변경 이벤트는 모의 입력이다. 편집기에서 잠근 왼팔과 원고에서 고정한 왼손 검지가 추적 결과에서 빠지는 동안 반대쪽 팔과 중지는 계속 추적해야 한다. 잠금을 풀면 두 관절이 다시 들어와야 한다.
- 탭을 숨기거나 정지하거나 컴포넌트를 닫으면 기존 트랙이 모두 `ended`가 되어야 한다. 복귀 시 권한이 거부되면 오류를 보여 주고, 다시 허용해도 사용자가 시작하기 전에는 영상을 요청하지 않아야 한다.
- 연속 검사는 기본 60초 동안 5초마다 새 프레임, 몸 검출, 유한한 팔 각도, 잠금, 단일 스트림을 확인한다. 시간은 `STUDIO_WEBCAM_SECONDS`로 늘린다. 30분 검사는 아래와 같이 실행한다.

```sh
STUDIO_WEBCAM_SECONDS=1800 pnpm exec playwright test --config config/playwright/playwright.studio-webcam.config.ts --grep @soak
```

## Chromium 내장 가상 장치와 실제 브라우저 권한

`--project chromium-native-camera`는 브라우저 내장 가상 카메라를 사용하고, 독립 컨텍스트의 실제 카메라 권한을 거부·허용한다. 자동 권한 허용 플래그나 `navigator.permissions`·`getUserMedia` 대역을 사용하지 않는다. 검출기만 대체하므로 사람 자세 인식 정확도는 검증하지 않는다. 제품 세션/권한/모델 소유권 훅을 사용하는 검사 화면에서 권한 오류, 명시적 재시작, 영상 전용 실제 트랙, 새 프레임, 모델 교체·닫기 후 기존 트랙 종료를 확인한다. 실제 편집기 동의 창 또는 물리 장치 검사는 아니다.

```sh
pnpm exec playwright test --config config/playwright/playwright.studio-webcam.config.ts --project chromium-native-camera
```

별도 네이티브 가상 장치 검사에서는 실제 캐릭터 참고 도구 컴포넌트를 제품 웹캠 세션·권한 훅과 연결한다. 브라우저 권한이 이미 허용돼도 앱 동의 취소 시 영상이 시작되지 않는지, 동의 후 새 영상이 나오는지, 사진 탭에서 기존 트랙이 종료되고 사진 선택기가 열리는지, 웹캠 복귀 시 수동 재시작 및 닫기 후 트랙 해제를 확인한다. 최소 검사 호스트이며 실제 3D 모델 또는 전체 편집기는 불러오지 않는다. 사진 선택기를 열기만 하고 파일 읽기나 모델 추론은 하지 않는다.

CI는 기존 3개 엔진의 합성 영상 6개와 네이티브 가상 장치 검사 2개를 실행한다. 장시간/실제 MediaPipe/실기기 검사는 별도다.

## Chromium 파일 카메라와 실제 MediaPipe

전신과 양팔이 계속 보이는 Y4M의 절대 경로를 주면 별도 프로젝트가 추가된다. Chromium 가상 장치에만 카메라 권한을 자동 허용한다. 실제 모델을 불러오므로 Google 모델 저장소에 연결할 수 있어야 한다. 아래 예시는 공개 샘플 한 장에 회전을 준 반복 영상이다. 움직이는 사람의 추적 정확도는 별도로 확인한다. 입력 파일은 임시 폴더에 두고 커밋하지 않는다.

```sh
sample=$(mktemp -d)
curl -fsSL https://storage.googleapis.com/mediapipe-assets/pose.jpg -o "$sample/pose.jpg"
ffmpeg -loglevel error -loop 1 -framerate 12 -i "$sample/pose.jpg" \
  -vf "scale=600:400,pad=640:480:20:40:color=white,rotate='0.08*sin(2*PI*t/4)':c=white,setsar=1,format=yuv420p" \
  -t 4 "$sample/pose.y4m"
STUDIO_WEBCAM_Y4M="$sample/pose.y4m" pnpm exec playwright test \
  --config config/playwright/playwright.studio-webcam.config.ts --project chromium-mediapipe
```

## 실기기 수동 확인

iOS Safari와 Android Chrome 각각에서 기종, OS, 브라우저 버전, 커밋, 실제 경과 시간을 기록한다. HTTPS 테스트 환경의 캐릭터 편집기에서 동의한 사람의 전면 카메라로 진행한다. 원본 영상을 저장하지 않는다.

1. 카메라 동의를 취소하고 촬영 표시가 없는지 확인한다. 다시 시작해 사이트 권한을 거부하고, 설정에서 허용한 뒤 직접 재시작한다.
2. 왼팔과 검지를 잠그고 양팔과 손가락을 움직인다. 세로·가로·세로로 회전하면서 잠근 관절의 기존 각도와 다른 관절의 움직임, 미리보기 방향을 확인한다.
3. 홈 이동과 화면 잠금으로 각각 30초 이상 숨긴 뒤 돌아온다. 촬영 표시가 꺼졌다가 복귀 시 영상 하나만 재생되는지 확인한다. 숨긴 동안 권한을 철회한 경우와 앱을 운영체제가 종료한 경우는 따로 기록한다.
4. 30분 이상 추적하면서 5분마다 지연, 멈춤, 발열 경고, 잠금 유지를 기록한다. 잠금을 풀고 다시 움직여 본다. 정지, 모델 교체, 편집기 닫기 후 촬영 표시가 사라지는지 확인한다.
