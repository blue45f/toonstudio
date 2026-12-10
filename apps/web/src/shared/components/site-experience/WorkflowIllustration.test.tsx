// @vitest-environment jsdom
/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { useI18n } from '@/shared/lib/i18n';
import { MANUSCRIPT_ART } from '@/shared/components/manuscript/art/manuscript-art-catalog.generated';
import { WorkflowIllustration } from './WorkflowIllustration';
import {
  WORKFLOW_MANUSCRIPT_ART, WORKFLOW_VISUALS, WORKFLOW_VISUAL_COPY,
  workflowIllustrationSource, workflowIllustrationSources, workflowManuscriptArtSource,
} from './workflow-illustration';
import { SiteArtwork } from './SiteArtwork';

const originalLanguage = useI18n.getState().lang;
beforeEach(() => useI18n.setState({ lang: 'ko' }));
afterEach(() => { cleanup(); useI18n.setState({ lang: originalLanguage }); });

/** 생성형 그림(OpenAI image_gen·gpt-image-2·Nano Banana)이 놓인 폴더. */
const GENERATED_ART = /\/brand\/(workflow|workflow-20260928|illustrated-20260928|site-art-v1)\//u;
/** 예전 진입 그림 8장(펜·붓·콘티)은 생성기의 기존 상한 60KB, 새 진입 그림은 40KB. */
const LEGACY_ART = new Set(['draw', 'create', 'story-board', 'panel-plan', 'character-turnaround', 'street-scene', 'motion-frames', 'sketch-to-ink']);

function publicFile(src: string): string {
  return join(process.cwd(), 'apps/web/public', src);
}

function altOf(kind: (typeof WORKFLOW_VISUALS)[number]) {
  return MANUSCRIPT_ART[WORKFLOW_MANUSCRIPT_ART[kind].file].alt;
}

describe('역할별 설명 일러스트', () => {
  it('모든 종류가 직접 만든 원고 그림을 가지고, 생성형 아틀라스를 가리키는 표가 남지 않는다', () => {
    for (const kind of WORKFLOW_VISUALS) {
      const art = WORKFLOW_MANUSCRIPT_ART[kind];
      expect(MANUSCRIPT_ART[art.file], kind).toBeDefined();
      expect(workflowManuscriptArtSource(kind), kind).toMatch(/^\/brand\/manuscript-cards\/[a-z-]+-wide\.svg$/u);
    }
    const source = readFileSync(join(process.cwd(), 'apps/web/src/shared/components/site-experience/workflow-illustration.ts'), 'utf8');
    expect(source).not.toMatch(/atelier-guidance|atelier-workflow|atelier-creation-tools|atelier-outcomes|workflow-20260928/u);
  });
  it.each(WORKFLOW_VISUALS)('%s는 생성형 그림 대신 원고 SVG 하나와 이름표 층을 그린다', (kind) => {
    const art = WORKFLOW_MANUSCRIPT_ART[kind];
    const view = render(<WorkflowIllustration kind={kind} />);
    const image = screen.getByRole('img', { name: altOf(kind).ko });
    expect(image.getAttribute('src')).toBe(`/brand/manuscript-cards/${art.file}-wide.svg`);
    expect(image.getAttribute('src')).not.toMatch(GENERATED_ART);
    expect(image.hasAttribute('srcset')).toBe(false);
    expect(image.hasAttribute('sizes')).toBe(false);
    expect([image.getAttribute('width'), image.getAttribute('height')]).toEqual(['960', '720']);
    expect(image.getAttribute('loading')).toBe('lazy');
    const wrapper = view.container.querySelector('.workflow-illustration');
    expect(wrapper?.getAttribute('data-visual-purpose')).toBe(kind);
    expect(wrapper?.getAttribute('data-artwork-manuscript')).toBe('true');
    expect(view.container.querySelector('.workflow-illustration__viewport img')).toBe(image);
    view.rerender(<WorkflowIllustration kind={kind} orientation="tall" />);
    const tall = screen.getByRole('img', { name: altOf(kind).ko });
    expect(tall.getAttribute('src')).toBe(`/brand/manuscript-cards/${art.file}-tall.svg`);
    expect([tall.getAttribute('width'), tall.getAttribute('height')]).toEqual(['720', '960']);
  });
  it('래스터 자리의 설명 문구는 원고 그림 대체 글과 같고, 영어에 한글이 남지 않는다', () => {
    for (const kind of WORKFLOW_VISUALS) {
      expect(WORKFLOW_VISUAL_COPY[kind].ko, kind).toBe(altOf(kind).ko);
      expect(WORKFLOW_VISUAL_COPY[kind].en, kind).toBe(altOf(kind).en);
      expect(altOf(kind).en, kind).not.toMatch(/[가-힣]/u);
    }
  });
  it('그림 속 낱말은 굽지 않고 이름표 층(HTML)으로 두 언어를 바꾼다', () => {
    const view = render(<WorkflowIllustration kind="comic-preview" />);
    expect(view.container.querySelector('.ms-labels')?.textContent).toBe('좋아!');
    act(() => useI18n.setState({ lang: 'en' }));
    expect(view.container.querySelector('.ms-labels')?.textContent).toBe('Nice!');
    expect(screen.getByRole('img').getAttribute('alt')).toBe(altOf('comic-preview').en);
    view.rerender(<WorkflowIllustration kind="comic-preview" decorative />);
    expect(screen.queryByRole('img')).toBeNull();
    expect(view.container.querySelector('img')?.getAttribute('alt')).toBe('');
  });
  it('원고 그림이 실패하면 생성형 그림으로 돌아가지 않고 같은 크기 자리만 지킨다', () => {
    const view = render(<WorkflowIllustration kind="review" />);
    fireEvent.error(screen.getByRole('img'));
    expect(view.container.querySelector('.workflow-illustration img')).toBeNull();
    expect(view.container.querySelector('.workflow-illustration__viewport')?.hasAttribute('hidden')).toBe(true);
    expect(screen.getByRole('img', { name: WORKFLOW_VISUAL_COPY.review.ko }).tagName).toBe('SPAN');
    expect(screen.getByText('이미지 없음')).toBeTruthy();
  });
  it.each(['wide', 'tall'] as const)('원고 그림 파일(%s)은 상한 이하이고 외부 참조·글꼴 파일·스크립트·구운 한글이 없다', (orientation) => {
    const files = new Map(WORKFLOW_VISUALS.map((kind) => [WORKFLOW_MANUSCRIPT_ART[kind].file, workflowManuscriptArtSource(kind, orientation)]));
    expect(files.size).toBe(18);
    for (const [art, src] of files) {
      const svg = readFileSync(publicFile(src), 'utf8');
      expect(Buffer.byteLength(svg), src).toBeLessThanOrEqual((LEGACY_ART.has(art) ? 60 : 40) * 1024);
      expect(svg, src).toMatch(orientation === 'wide' ? /viewBox="0 0 960 720"/u : /viewBox="0 0 720 960"/u);
      expect(svg, src).not.toMatch(/<image\b|<script\b|<foreignObject|\bhref=|@import|@font-face|url\((?!#)/iu);
      expect(svg, src).not.toMatch(/<text[^>]*>[^<]*[가-힣]/u);
    }
  });
  it('예전 폭별 래스터 자리도 원고 SVG 한 장을 받는다', () => {
    expect(workflowIllustrationSource('learn', 960)).toBe('/brand/manuscript-cards/sketch-to-ink-wide.svg');
    expect(workflowIllustrationSources('learn')).toBeUndefined();
    const view = render(<SiteArtwork image="world" purpose="learn" alt="학습" view="composition" />);
    const image = screen.getByRole('img');
    expect(image.getAttribute('src')).toBe(workflowIllustrationSource('learn'));
    expect(image.hasAttribute('srcset')).toBe(false);
    expect(view.container.querySelector('[data-artwork-view="composition"]')).not.toBeNull();
    fireEvent.error(image);
    expect(image.getAttribute('src')).not.toBe(workflowIllustrationSource('learn'));
  });
});
