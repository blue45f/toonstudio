/** 오류 화면은 받을 것이 적을수록 좋다. 움직이는 장면 부품 대신 그림 파일 한 장만 쓴다. 뜻은 곁의 제목이 전한다. */
export function LostArt({ className }: { readonly className?: string }) {
  return (
    <picture>
      <source media="(min-width: 48rem)" srcSet="/brand/ink-tide/scenes/lost.webp" />
      <img src="/brand/ink-tide/scenes/lost-tall-small.webp" alt="" className={className} data-scene="lost" decoding="async" />
    </picture>
  );
}
