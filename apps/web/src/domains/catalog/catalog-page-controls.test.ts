// @vitest-environment jsdom
import {existsSync,readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {describe,it,expect} from 'vitest';

const cssPath=['apps/web/src/domains/catalog/catalog-page-controls.css','src/domains/catalog/catalog-page-controls.css','catalog-page-controls.css'].map(p=>resolve(process.cwd(),p)).find(p=>existsSync(p));
const css=readFileSync(cssPath!, 'utf8');
describe('locale-independent rank row target',()=>{
 it.each(['합성 작품','Synthetic story'])('selects the single stretched work link for %s',label=>{
  document.body.innerHTML=`<div class="ranking-page-layout"><div id="ranking-board"><div class="group/row"><div class="grid"><div>rank</div><span>cover</span><a href="/title/fixture">${label}</a><div><button>why</button></div></div></div></div></div>`;
  const selector='.ranking-page-layout #ranking-board .group\\/row > .grid > a';
  const targets=document.querySelectorAll(selector);
  expect(targets).toHaveLength(1);expect(targets[0].textContent).toBe(label);
  expect(css).toContain(`${selector} {`);expect(css).toMatch(/> a \{[^}]*min-block-size: 44px/);expect(css).not.toContain('aria-label');
 });
});
