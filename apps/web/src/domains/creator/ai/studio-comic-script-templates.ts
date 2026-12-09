/** 작가가 복사하고 수정할 수 있는 독립 작성 원고 예시. 모델 응답이 아니다. */
export const STUDIO_COMIC_SCRIPT_TEMPLATES = Object.freeze([
  {
    id: "page", nameKo: "페이지 원고", nameEn: "Page script",
    text: "Page 1\nPanel 1\n배경: 해가 뜨기 전, 작은 등대 앞.\n대사: 하린: 불빛이 다시 돌아왔어.\n\nPanel 2\n구도: 주머니에서 오래된 편지를 꺼내는 손의 접사.\n대사: 하린: 오늘은 답장을 보낼 수 있겠지.\n\nPage 2\nPanel 1\n배경: 첫 배가 들어오는 부두.\n대사: 도윤: 오래 기다렸지?",
  },
  {
    id: "vertical", nameKo: "세로 웹툰", nameEn: "Vertical comic",
    text: "1페이지\n1컷\n배경: 비가 갠 골목, 문을 여는 작은 빵집.\n대사: 은서: 오늘 첫 손님은 누구일까?\n\n2컷\n구도: 문 앞에 놓인 종이봉투의 접사.\n내레이션: 봉투에는 어제 잃어버린 노트가 들어 있었다.\n\n3컷\n구도: 골목 끝에서 손을 흔드는 친구.\n대사: 지우: 다음 이야기도 들려줘!",
  },
  {
    id: "four-panel", nameKo: "네 컷 원고", nameEn: "Four-panel script",
    text: "Page 1\nPanel 1\n배경: 아침 책상.\n대사: 민재: 오늘은 계획대로 움직여야지.\n\nPanel 2\n구도: 빈 계획표를 바라보는 얼굴의 접사.\n대사: 민재: 먼저 계획을 세워야겠네.\n\nPanel 3\n구도: 항목이 가득 적힌 계획표.\n내레이션: 한 시간 뒤.\n\nPanel 4\n구도: 계획표 위에서 잠든 고양이.\n대사: 민재: 첫 번째는 같이 쉬기!",
  },
] as const);
