// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { useI18n } from '@/shared/lib/i18n';
import { WorkflowIllustration } from './WorkflowIllustration';
import { WORKFLOW_VISUAL_COPY } from './workflow-illustration';

const originalLanguage = useI18n.getState().lang;
beforeEach(() => useI18n.setState({ lang: 'ko' }));
afterEach(() => { cleanup(); useI18n.setState({ lang: originalLanguage }); });

describe('설명 이미지의 최종 실패 상태', () => {
  it('원고 그림이 실패하면 깨진 이미지를 숨기고 의미와 작업 링크를 보존한다', () => {
    render(<a href="/studio/publish" aria-label="게시 시작"><WorkflowIllustration kind="publish" /></a>);
    fireEvent.error(screen.getByRole('img'));
    expect(document.querySelector('.workflow-illustration img')).toBeNull();
    expect(screen.getByRole('img', { name: WORKFLOW_VISUAL_COPY.publish.ko }).tagName).toBe('SPAN');
    expect(screen.getByText('이미지 없음')).toBeTruthy();
    const action = screen.getByRole('link', { name: '게시 시작' });
    expect(action.getAttribute('href')).toBe('/studio/publish');
    action.focus();
    expect(document.activeElement).toBe(action);
  });
  it('이미지 종류를 바꾸고 돌아와도 이미 실패한 주소를 다시 요청하지 않는다', () => {
    const view = render(<WorkflowIllustration kind="review" />);
    fireEvent.error(screen.getByRole('img'));
    view.rerender(<WorkflowIllustration kind="publish" />);
    const publish = screen.getByRole<HTMLImageElement>('img', { name: WORKFLOW_VISUAL_COPY.publish.ko });
    expect(publish.getAttribute('src')).toBe('/brand/manuscript-cards/release-slices-wide.svg');
    view.rerender(<WorkflowIllustration kind="review" />);
    expect(view.container.querySelector('img')).toBeNull();
    expect(screen.getByText('이미지 없음')).toBeTruthy();
  });
  it('실패 후에도 생성형 그림 주소를 요청하지 않는다', () => {
    const view = render(<WorkflowIllustration kind="plan" />);
    const image = screen.getByRole<HTMLImageElement>('img');
    expect(image.getAttribute('src')).toBe('/brand/manuscript-cards/story-board-wide.svg');
    fireEvent.error(image);
    expect([...view.container.querySelectorAll('img')].map((img) => img.getAttribute('src'))).toEqual([]);
  });
  it('최종 실패 안내는 언어 변경을 반영하고 장식 이미지의 접근성 이름을 추가하지 않는다', () => {
    const view = render(<WorkflowIllustration kind="assets" />);
    fireEvent.error(screen.getByRole('img'));
    act(() => useI18n.setState({ lang: 'en' }));
    expect(screen.getByRole('img', { name: WORKFLOW_VISUAL_COPY.assets.en })).toBeTruthy();
    expect(screen.getByText('Image unavailable')).toBeTruthy();
    view.rerender(<WorkflowIllustration kind="assets" decorative />);
    expect(screen.queryByRole('img')).toBeNull();
    expect(view.container.querySelector('.workflow-illustration__unavailable')?.getAttribute('aria-hidden')).toBe('true');
  });
});
