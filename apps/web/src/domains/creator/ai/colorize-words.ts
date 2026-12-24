/** 기기 채색과 AI 채색이 함께 쓰는 색·부위 낱말의 영어 짝. */
const WORDS_EN: Readonly<Record<string, string>> = {
  머리색: "Hair", 눈색: "Eyes", 피부: "Skin", 상의: "Top", "하의(치마)": "Skirt", 드레스: "Dress", 배경: "Background",
  검정: "Black", 갈색: "Brown", "밝은 갈색": "Light brown", 금발: "Blonde", 은색: "Silver", 백발: "White", 회색: "Gray",
  빨강: "Red", 주황: "Orange", 분홍: "Pink", 보라: "Purple", 라벤더: "Lavender", 파랑: "Blue", 하늘: "Sky blue",
  초록: "Green", 노랑: "Yellow", 흰색: "White", 베이지: "Beige", 그라데이션: "Gradient",
  "밝은 피부": "Light", "창백한 피부": "Pale", "어두운 피부": "Dark", "윤기 피부": "Shiny",
};

export function colorizeWord(bt: (ko: string, en: string) => string, word: string): string {
  return bt(word, WORDS_EN[word] ?? word);
}
