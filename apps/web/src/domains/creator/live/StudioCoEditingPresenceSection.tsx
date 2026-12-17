/**
 * 동시 편집 충돌 해결 방식 안내. 원고 충돌은 자동으로 덮어쓰지 않고
 * 양쪽 버전을 남긴 뒤 사람이 고른다. 실제 정책 선택 UI는 아직 연결되지
 * 않았으므로 가짜 설정 버튼을 보여주지 않는다.
 */
export function StudioCoEditingPresenceSection() {
  return (
    <section aria-label="동시 편집 충돌 해결" className="border-t border-line p-3">
      <h3 className="text-xs font-bold text-fg">같은 컷을 동시에 고치면</h3>
      <p className="mt-1 text-xs leading-relaxed text-fg-3 break-keep">
        원고는 자동으로 덮어쓰지 않아요. 양쪽을 버전으로 남기고 직접 골라요.
        제목 같은 정보만 마지막 저장을 써요.
      </p>
    </section>
  );
}
