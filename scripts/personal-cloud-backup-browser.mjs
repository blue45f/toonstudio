/** 실제 패널·제품 connect-src·SQLite/OPFS 원본 왕복. OAuth와 공급자 HTTP만 명시적 fixture다. */
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { cloudBackupFixtureModule, measureCloudBackupLayout } from './personal-cloud-backup-browser-fixture.mjs';
import { createCloudProviderFixture, CLOUD_FIXTURE_TOKEN } from './personal-cloud-backup-browser-provider-fixture.mjs';
import { createNativeCloudFixture } from './personal-cloud-backup-native-fixture.mjs';

const flags = new Map(process.argv.slice(2).map(value => { const at=value.indexOf('=');return[value.slice(0,at<0?undefined:at),at<0?'1':value.slice(at+1)]; }));
const root=process.env.CLOUD_BACKUP_REPO_ROOT??path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const phase=flags.get('--phase')??'media';const largeSource=flags.get('--large-source')==='1';const onlyProvider=flags.get('--provider');const screen=flags.get('--screen');const condition=screen?.match(/^(375|1440)-(light|dark|contrast)$/u);
function check(value,message,details){if(!value)throw new Error(message+(details===undefined?'':': '+JSON.stringify(details)));}
check(['media','screen'].includes(phase)&&(phase==='screen'?condition:!screen),'media 또는 screen(375-light 등 한 조건) phase를 지정해 주세요.');
check(onlyProvider===undefined||(phase==='media'&&['google-drive','dropbox','onedrive'].includes(onlyProvider)),'독립 media 검증은 --provider에 실제 지원 공급자를 지정해 주세요.');
const selectedProviders=phase==='media'?(onlyProvider?[onlyProvider]:['google-drive','dropbox','onedrive']):['google-drive'];
const directory=path.resolve(process.env.CLOUD_BACKUP_ARTIFACTS??path.join(root,'../personal-cloud-backup-evidence'),phase==='screen'?screen:'media');
const port=Number(process.env.CLOUD_BACKUP_PORT??4217);const origin='http://127.0.0.1:'+port;const routePath='/__personal-cloud-backup';const virtualId='\0personal-cloud-backup-fixture';
const width=Number(condition?.[1]??1440);const theme=condition?.[2]??'light';
const require=createRequire(path.join(root,'package.json'));const dependency=name=>import(pathToFileURL(require.resolve(name)).href);
const [playwright,{createServer},{default:AxeBuilder},{Image,encodePng},{measureStoryPixelContrast},{installMediaObservation}]=await Promise.all([
  dependency('playwright'),dependency('vite'),dependency('@axe-core/playwright'),dependency('image-js'),
  import(pathToFileURL(path.join(root,'scripts/story-image-export-contrast.mjs')).href),
  import(pathToFileURL(path.join(root,'scripts/generated-video-production-browser-fixtures.mjs')).href),
]);
const chromium=playwright.chromium??playwright.default?.chromium;const digest=value=>createHash('sha256').update(value).digest('hex');
const names=['personal-cloud-backup-model.ts','personal-cloud-backup-remote.ts','personal-cloud-backup-transfer.ts','studio-production-backup-codec.ts','studio-production-backup-device.ts','studio-production-backup-metadata.ts','use-personal-cloud-backup.ts','StudioPersonalCloudBackupPanel.tsx','personal-cloud-upload.ts','studio-project-package-import.ts'];
const sources=names.map(name=>'apps/web/src/domains/creator/save-first/'+name).concat(['apps/web/src/domains/creator/planning/story-beats/story-beat-device-store.ts','apps/web/src/domains/creator/generative/generated-video-project-storage.ts','apps/web/src/domains/creator/generative/generated-video-project.ts','config/http-response-headers.json',...['story-color-archive-model.ts','story-color-archive.ts','story-color-storage.ts','story-color-model.ts','story-color-source.ts','story-color-source-origin.ts','story-color-worker-client.ts','story-color-worker-runtime.ts','story-color-worker-protocol.ts','story-color-local.ts','story-color-ai.ts'].map(name=>'apps/web/src/domains/creator/planning/story-beats/'+name),'apps/web/src/app/styles/globals.css','apps/web/src/app/styles/design-themes.css','apps/web/src/app/styles/unified-theme-contract.css']);
const sourceHashes=async()=>Object.fromEntries(await Promise.all(sources.map(async name=>[name,digest(await fs.readFile(path.join(root,name)))])));
const report={phase,largeSource,selectedProviders,screen:screen??null,scope:'실제 개인 클라우드 패널·제품 connect-src·원고/영상/오디오/완료 채색·레이어/기존 canvas JSON의 SQLite·OPFS 저장과 새 프로젝트 복원. 실제 OAuth, 실제 개인 계정 전송, 자동 동기화 및 전체 앱 라우트는 이 시험 범위가 아님.',
  paidProviderCalls:0,realOAuthCalls:0,realCloudWrites:0,stages:[],layouts:[],requests:[],chunks:[],transfers:[],published:[],errors:[],consoleErrors:[],httpFailures:[],failedRequests:[],expectedHttpMisses:[],expectedConsoleMisses:[],expectedLocalMediaAborts:[],intentionalRequestAborts:[],blockedExternal:[],targetCrashes:[],cspViolations:[]};
const stage=(name,details={})=>{report.stages.push({name,passed:true,...details});console.log('개인 클라우드 시험: '+name+' PASS');};
const providers=new Map(['google-drive','dropbox','onedrive'].map(provider=>[provider,createCloudProviderFixture(provider,report)]));
const expectedMisses=new Set();const intentionalAbortUrls=new Set();const observations=[];const contexts=[];const holds=[];let nextHold=null;let server;let browser;let nativeFixture;let closing=false;
function holdNext(predicate){let release;const held={predicate,url:null,promise:new Promise(resolve=>{release=resolve;}),release:()=>release()};nextHold=held;holds.push(held);return held;}
await fs.mkdir(directory,{recursive:true});
process.env.TOONSPECTRUM_VITE_DISABLE_OPTIMIZE_DEPS='1';process.env.TOONSTUDIO_VITE_DISABLE_WATCH='1';
function wave(){const sampleRate=48000;const frames=48000;const padding=largeSource?8*1024*1024:0;const pcmEnd=44+frames*4;const bytes=Buffer.alloc(pcmEnd+(padding?padding+8:0));bytes.write('RIFF',0);bytes.writeUInt32LE(bytes.length-8,4);bytes.write('WAVEfmt ',8);bytes.writeUInt32LE(16,16);bytes.writeUInt16LE(1,20);bytes.writeUInt16LE(2,22);bytes.writeUInt32LE(sampleRate,24);bytes.writeUInt32LE(sampleRate*4,28);bytes.writeUInt16LE(4,32);bytes.writeUInt16LE(16,34);bytes.write('data',36);bytes.writeUInt32LE(frames*4,40);for(let i=0;i<frames;i++){bytes.writeInt16LE(Math.round(Math.sin(i*2*Math.PI*440/sampleRate)*6000),44+i*4);bytes.writeInt16LE(Math.round(Math.sin(i*2*Math.PI*660/sampleRate)*4000),46+i*4);}if(padding){bytes.write('JUNK',pcmEnd);bytes.writeUInt32LE(padding,pcmEnd+4);bytes.fill(71,pcmEnd+8);}return bytes;}
try {
  report.sourceSha256Before=await sourceHashes();report.head=execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).trim();
  report.executedHarness={path:fileURLToPath(import.meta.url),sha256:digest(await fs.readFile(fileURLToPath(import.meta.url))),fixtureSha256:digest(await fs.readFile(new URL('./personal-cloud-backup-browser-fixture.mjs',import.meta.url))),providerFixtureSha256:digest(await fs.readFile(new URL('./personal-cloud-backup-browser-provider-fixture.mjs',import.meta.url))),nativeFixtureSha256:digest(await fs.readFile(new URL('./personal-cloud-backup-native-fixture.mjs',import.meta.url))),colorFixtureSha256:digest(await fs.readFile(new URL('./personal-cloud-backup-color-browser-fixture.mjs',import.meta.url)))};
  const headers=JSON.parse(await fs.readFile(path.join(root,'config/http-response-headers.json'),'utf8'));
  const policy=headers.headers.find(entry=>entry.source==='/(.*)').headers.find(entry=>entry.key==='Content-Security-Policy').value;
  const connect=policy.split(';').map(value=>value.trim()).find(value=>value.startsWith('connect-src '));check(connect,'제품 connect-src가 없습니다.');
  report.enforcedContentSecurityPolicy=connect+';';report.cspScope='제품 connect-src를 변경 없이 HTTP 응답에 적용. 개발용 Vite의 script/style 정책은 이 시험 범위가 아님.';
  const pixels=new Image(160,96,{colorModel:'RGBA'});for(let y=0;y<96;y++)for(let x=0;x<160;x++)pixels.setPixel(x,y,[36,85,142,255]);
  const pngBytes=Buffer.from(encodePng(pixels));const png={dataUrl:'data:image/png;base64,'+pngBytes.toString('base64'),sha256:digest(pngBytes)};
  const videoPath=path.join(directory,'source.webm');execFileSync('ffmpeg',['-hide_banner','-loglevel','error','-nostdin','-y','-f','lavfi','-i','color=c=0x24558e:s=160x96:r=12:d=2','-an','-c:v','libvpx-vp9','-threads','1','-pix_fmt','yuv420p',videoPath],{timeout:30000});
  const video=await fs.readFile(videoPath);const dialogue=wave();await fs.writeFile(path.join(directory,'dialogue.wav'),dialogue);
  report.fixtureHashes={png:png.sha256,video:digest(video),audio:digest(dialogue),videoBytes:video.length,audioBytes:dialogue.length};
  const dependencies=await fs.realpath(path.join(root,'node_modules/.pnpm'));
  server=await createServer({root:path.join(root,'apps/web'),configFile:path.join(root,'apps/web/vite.config.ts'),cacheDir:path.join(directory,'vite-cache'),logLevel:'warn',server:{host:'127.0.0.1',port,strictPort:true,watch:null,hmr:false,fs:{allow:[root,dependencies]}},plugins:[{
    name:'personal-cloud-backup-browser-fixture',
    config(config){config.optimizeDeps={...config.optimizeDeps,noDiscovery:true,include:['react','react-dom','react-dom/client','react/jsx-runtime','react/jsx-dev-runtime','react-router-dom','lucide-react','@toonstudio/react-compiler-runtime-cjs']};},
    resolveId(id){if(id===virtualId)return virtualId;},load(id){if(id===virtualId)return cloudBackupFixtureModule(png,CLOUD_FIXTURE_TOKEN);},
    configureServer(vite){vite.middlewares.use('/__personal-cloud-fixtures',(req,res)=>{const isVideo=req.url==='/video.webm';const bytes=isVideo?video:dialogue;res.setHeader('Content-Type',isVideo?'video/webm':'audio/wav');res.setHeader('Content-Length',bytes.length);res.end(bytes);});vite.middlewares.use(routePath,async(_req,res,next)=>{try{const html=await vite.transformIndexHtml(routePath,'<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>개인 클라우드 실제 저장소 시험</title></head><body class="bg-surface text-fg"><div id="root"></div><script type="module" src="/@id/__x00__personal-cloud-backup-fixture"></script></body></html>');res.setHeader('Content-Type','text/html');res.setHeader('Content-Security-Policy',report.enforcedContentSecurityPolicy);res.end(html);}catch(cause){next(cause);}});},
  }]});await server.listen();
  nativeFixture=await createNativeCloudFixture({directory,origin,providers,report,
    beforeReply:async(url,request)=>{if(nextHold?.predicate(url,request)){const held=nextHold;nextHold=null;held.url=request.url();await held.promise;}},
    onExpectedMissing:(url,provider,status)=>{expectedMisses.add(url);report.expectedHttpMisses.push({provider,url,status});},
    isIntentionalAbort:url=>intentionalAbortUrls.has(url),
  });
  browser=await chromium.launch({executablePath:process.env.STORYBOARD_CHROMIUM_PATH??'/tmp/chromium',headless:true,proxy:nativeFixture.proxy,ignoreDefaultArgs:['--disable-dev-shm-usage'],args:['--no-sandbox','--disable-gpu','--enable-automation','--ignore-certificate-errors-spki-list='+nativeFixture.spkiSha256]});
  const diagnostic=await browser.newBrowserCDPSession();report.chromiumArguments=(await diagnostic.send('Browser.getBrowserCommandLine')).arguments;
  check(!report.chromiumArguments.includes('--disable-dev-shm-usage'),'실제 공유 메모리를 사용해야 합니다.');diagnostic.on('Target.targetCrashed',event=>report.targetCrashes.push(event));await diagnostic.send('Target.setDiscoverTargets',{discover:true});
  async function newPage(mode){
    const context=await browser.newContext({viewport:{width,height:width===375?812:900},deviceScaleFactor:1,reducedMotion:'reduce',locale:'ko-KR',timezoneId:'Asia/Seoul'});contexts.push(context);
    await context.addInitScript(installMediaObservation,origin);await context.addInitScript(()=>{window.cloudCspViolations=[];document.addEventListener('securitypolicyviolation',event=>window.cloudCspViolations.push({directive:event.effectiveDirective,blockedURI:event.blockedURI}));});
    const page=await context.newPage();page.on('pageerror',cause=>report.errors.push(cause.message));
    page.on('console',message=>{if(message.type()!=='error')return;const entry={text:message.text(),location:message.location()};if(expectedMisses.has(entry.location.url)&&/^Failed to load resource: the server responded with a status of (404|409)/u.test(entry.text))report.expectedConsoleMisses.push(entry);else report.consoleErrors.push(entry);});
    page.on('response',response=>{if(response.status()>=400&&!expectedMisses.has(response.url()))report.httpFailures.push({url:response.url(),status:response.status()});});
    page.on('requestfailed',request=>{const failed={url:request.url(),error:request.failure()?.errorText};observations.push((async()=>{
      if(intentionalAbortUrls.has(failed.url)&&failed.error==='net::ERR_ABORTED'){report.intentionalRequestAborts.push({...failed,reason:'시험에서 명시적으로 중단한 fetch'});return;}
      if(failed.url.startsWith('blob:')&&failed.error==='net::ERR_ABORTED'){
        if(closing){report.expectedLocalMediaAborts.push({...failed,reason:'정리 중 로컬 미디어 중단'});return;}
        const observed=await page.evaluate(async url=>{const state=window.videoProductionMedia;const until=performance.now()+2000;const snapshot=()=>({lifecycle:state.urls[url],events:state.events[url]??[]});let current=snapshot();while(!current.lifecycle?.revoked&&!current.events.some(event=>event.error||event.event==='loadeddata')&&performance.now()<until){await new Promise(resolve=>setTimeout(resolve,25));current=snapshot();}return current;},failed.url);
        if(!observed.events.some(event=>event.error)&&(observed.lifecycle?.revoked||observed.events.some(event=>event.event==='loadeddata'&&event.duration>0))){report.expectedLocalMediaAborts.push({...failed,observed});return;}
      }
      report.failedRequests.push(failed);
    })().catch(cause=>report.failedRequests.push({...failed,observationError:cause.message})));});
    const response=await page.goto(origin+routePath+'?mode='+mode,{waitUntil:'domcontentloaded',timeout:90000});check(response.headers()['content-security-policy']===report.enforcedContentSecurityPolicy,'브라우저 응답에 제품 connect-src가 적용되지 않았습니다.');
    await page.getByTestId('personal-cloud-backup-panel').waitFor({timeout:90000});await page.evaluate(value=>window.cloudBackupFixture.useTheme.getState().setPreference(value),theme);
    await wait('연결 준비',()=>page.getByRole('button',{name:'백업 목록 새로 읽기',exact:true}).isEnabled(),Boolean);
    return {page,context,panel:page.getByTestId('personal-cloud-backup-panel')};
  }
  async function wait(name,read,accepted,timeoutMs=45000){report.currentOperation={name,startedAt:new Date().toISOString(),timeoutMs};const end=Date.now()+timeoutMs;let value;while(Date.now()<end){value=await read();if(accepted(value))return value;await new Promise(resolve=>setTimeout(resolve,50));}throw new Error(name+' 준비 기한 초과: '+JSON.stringify(value));}
  const ready=async panel=>wait('백업 패널 준비',()=>panel.getByRole('combobox',{name:'개인 클라우드',exact:true}).isEnabled(),Boolean);
  const click=async locator=>{await wait('작업 버튼 활성화',()=>locator.isEnabled(),Boolean);await locator.click();};
  async function choose(panel,provider){await ready(panel);await panel.getByRole('combobox',{name:'개인 클라우드',exact:true}).selectOption(provider);await wait('공급자 연결 상태',()=>panel.getByRole('button',{name:'백업 목록 새로 읽기',exact:true}).isEnabled(),Boolean);}
  const source=await newPage('source');const sourceId=await source.page.evaluate(()=>window.cloudBackupFixture.creation.project.id);const before=await source.page.evaluate(id=>window.cloudBackupFixture.read(id),sourceId);
  check(before.originals.length===2&&before.originals.every(item=>item.hash===item.actualHash)&&!before.rawContainsToken,'실제 원본의 CAS 저장 또는 키 제외가 다릅니다.',before.originals);report.original=before;report.runtime=await source.page.evaluate(()=>window.cloudBackupFixture.runtime);
  check(before.content.video.clips.every(item=>item.provenance?.sourceSha256===item.sha256)&&before.content.video.audioTracks.every(item=>item.provenance?.sourceSha256===item.sha256),'실제 원본 해시와 새 provenance 계약이 다릅니다.');
  stage('실제 PNG·분할 공유 WebM·스테레오 WAV·기존 canvas 원고 SQLite/OPFS 준비',{sourceId,casOriginals:before.originals});
  check(before.color.jobs.length===3&&before.color.content.records.length===2&&before.color.assets.every(asset=>asset.owned&&asset.hash===asset.actualHash),'실제 완료 채색 원본·CAS 또는 미완료 제외가 다릅니다.',before.color);
  const expectedOriginalHashes=new Set([...before.originals.map(item=>item.hash),'sha256:'+png.sha256,...before.color.assets.map(item=>item.hash)]);
  stage('실제 로컬 채색 Worker·명시적 AI 응답 합성·완료 2개와 미완료 1개 SQLite/CAS 준비',{completed:before.color.content.records.map(record=>({mode:record.result.mode,layers:record.result.layers.map(layer=>layer.role),statistics:record.result.statistics,sourceOrigin:record.source.origin,firstAiReference:record.firstAiReference?.sha256??null})),assets:before.color.assets,liveColorInferenceCalls:0});
  if(phase==='media'&&selectedProviders.includes('google-drive')){
    await source.panel.getByRole('combobox',{name:'백업할 기기 프로젝트',exact:true}).selectOption(sourceId);
    const pending=holdNext(url=>url.hostname==='www.googleapis.com'&&url.searchParams.get('alt')==='media');
    await click(source.panel.getByRole('button',{name:'원본 포함 새 백업 만들기',exact:true}));await wait('실제 업로드 뒤 원본 readback 대기',()=>pending.url,Boolean);
    intentionalAbortUrls.add(pending.url);await click(source.panel.getByRole('button',{name:'중단',exact:true}));pending.release();await ready(source.panel);
    check(report.published.length===0&&(await source.page.evaluate(id=>window.cloudBackupFixture.read(id),sourceId)).digest===before.digest,'사용자 중단이 manifest 또는 원본을 변경했습니다.');
    stage('실제 업로드 뒤 사용자 중단·늦은 응답은 완료 manifest를 게시하지 않음');
  }
  for(const provider of selectedProviders){
    await choose(source.panel,provider);await source.panel.getByRole('combobox',{name:'백업할 기기 프로젝트',exact:true}).selectOption(sourceId);
    await click(source.panel.getByRole('button',{name:'원본 포함 새 백업 만들기',exact:true}));await ready(source.panel);
    if(await source.panel.getByRole('alert').count()){
      const retained=await source.page.evaluate(id=>window.cloudBackupFixture.read(id),sourceId);
      report.failedBackupOriginals={provider,digest:retained.digest,revision:retained.revision,unchanged:retained.digest===before.digest&&retained.revision===before.revision};
    }
    check(await source.panel.getByRole('alert').count()===0,'백업 중 오류를 표시했습니다.',await source.panel.innerText());
    check((await source.panel.innerText()).includes('백업을 완료했어요.'),'원격 원본 확인 후 백업 완료가 없습니다.');
    const published=report.published.findLast(entry=>entry.provider===provider);check(published&&published.manifest.assets.length===expectedOriginalHashes.size+1&&published.manifest.completedColor?.records.length===2&&[...expectedOriginalHashes].every(hash=>published.manifest.assets.some(asset=>asset.hash===hash)),'백업 원본 개수 또는 manifest가 다릅니다.',published?.manifest.assets);
    const colorText=JSON.stringify(published.manifest.completedColor);check(!['request','remoteJobId','firstAiJobId','ownerId','projectId','phase','revision'].some(key=>colorText.includes(JSON.stringify(key)+':')),'완료 채색 manifest에 실행 권한이 섞였습니다.');
    stage(provider+' 실제 HTTP 어댑터·원본 readback·manifest 마지막 게시',{manifestId:published.id,assets:published.manifest.assets.map(item=>({hash:item.hash,bytes:item.bytes}))});
    const target=phase==='screen'?source:await newPage('restore');
    if(phase==='media')check((await target.page.evaluate(()=>window.cloudBackupFixture.projects())).length===0,'새 기기에 기존 프로젝트가 있습니다.');
    await choose(target.panel,provider);await click(target.panel.getByRole('button',{name:'백업 목록 새로 읽기',exact:true}));await ready(target.panel);
    await target.panel.getByRole('combobox',{name:'복원할 백업',exact:true}).selectOption(published.id);await click(target.panel.getByRole('button',{name:'선택한 백업 내용 확인',exact:true}));await ready(target.panel);
    if(phase==='media'&&provider==='google-drive'){
      providers.get(provider).files.get(published.id).version='2';await click(target.panel.getByRole('button',{name:'새 프로젝트로 복원',exact:true}));await ready(target.panel);
      check(await target.panel.getByRole('alert').count()===1&&(await target.page.evaluate(()=>window.cloudBackupFixture.projects())).length===0,'원격 버전 충돌에서 기기 쓰기를 막지 못했습니다.');
      stage('선택 뒤 원격 version 변경은 새 프로젝트 생성 전 거부');
      await click(target.panel.getByRole('button',{name:'백업 목록 새로 읽기',exact:true}));await ready(target.panel);await target.panel.getByRole('combobox',{name:'복원할 백업',exact:true}).selectOption(published.id);await click(target.panel.getByRole('button',{name:'선택한 백업 내용 확인',exact:true}));await ready(target.panel);
      providers.get(provider).corruptNextDownload(published.manifest.assets[0].remote.id);await click(target.panel.getByRole('button',{name:'새 프로젝트로 복원',exact:true}));await ready(target.panel);
      check(await target.panel.getByRole('alert').count()===1&&(await target.page.evaluate(()=>window.cloudBackupFixture.projects())).length===0,'원본 바이트 손상이 새 프로젝트에 저장됐습니다.');stage('원본 SHA 불일치는 현재·새 프로젝트 쓰기 전 거부');
      await target.page.evaluate(()=>window.cloudBackupFixture.failNextRestoreWrite());await click(target.panel.getByRole('button',{name:'새 프로젝트로 복원',exact:true}));await ready(target.panel);
      const failedStages=await target.page.evaluate(()=>window.cloudBackupFixture.staged());
      check(await target.panel.getByRole('alert').count()===1&&failedStages.length===1&&failedStages.every(item=>item.story===null&&item.video===null&&item.fallback===null)&&(await target.page.evaluate(()=>window.cloudBackupFixture.projects())).length===0,'실제 SQLite 단일 쓰기 오류 후 임시 원고나 공개 프로젝트가 남았습니다.',failedStages);
      check((await target.panel.getByRole('alert').innerText()).includes('SQLite 저장 용량 오류'),'실제 실패 원인 안내가 유실됐습니다.');
      stage('실제 SQLite repository 단일 쓰기 오류 주입·새 원고 rollback·현재 데이터 보존',{faultInjection:'새 영상 revision set 한 번에 QuotaExceededError; 나머지 SQLite/OPFS 읽기·쓰기 실제',failedStages});
      const pending=holdNext(url=>url.hostname==='www.googleapis.com'&&url.searchParams.get('alt')==='media'&&url.pathname.endsWith('/'+published.id));
      await click(target.panel.getByRole('button',{name:'새 프로젝트로 복원',exact:true}));await wait('복원 manifest 실제 읽기 대기',()=>pending.url,Boolean);intentionalAbortUrls.add(pending.url);
      const switched=await target.page.evaluate(()=>window.cloudBackupFixture.changeAuth('other-fixture-owner'));check(switched==='other-fixture-owner','실제 auth authority가 전환되지 않았습니다.');pending.release();await ready(target.panel);
      check((await target.page.evaluate(()=>window.cloudBackupFixture.projects())).length===0&&!((await target.panel.innerText()).includes('새 프로젝트로 복원했어요.')),'이전 계정의 늦은 복원 결과가 반영됐습니다.');
      stage('실제 auth 세대 전환·늦은 응답은 새 프로젝트 쓰기와 성공 표시를 막음');
      await target.page.evaluate(()=>window.cloudBackupFixture.changeAuth(null));await ready(target.panel);await click(target.panel.getByRole('button',{name:'백업 목록 새로 읽기',exact:true}));await ready(target.panel);await target.panel.getByRole('combobox',{name:'복원할 백업',exact:true}).selectOption(published.id);await click(target.panel.getByRole('button',{name:'선택한 백업 내용 확인',exact:true}));await ready(target.panel);
    }
    if(phase==='media'){
      const colorHash=published.manifest.completedColor.records[0].result.layers[1].png.hash;const colorAsset=published.manifest.assets.find(asset=>asset.hash===colorHash);check(colorAsset,'완료 채색 레이어 원본 참조가 없습니다.');
      providers.get(provider).corruptNextDownload(colorAsset.remote.id);await click(target.panel.getByRole('button',{name:'새 프로젝트로 복원',exact:true}));await ready(target.panel);
      check(await target.panel.getByRole('alert').count()===1&&(await target.page.evaluate(()=>window.cloudBackupFixture.projects())).length===0,'손상된 채색 레이어가 새 프로젝트에 게시됐습니다.');
      stage(provider+' 완료 채색 레이어 원본 손상은 저장 전에 거부');
      await target.page.evaluate(()=>window.cloudBackupFixture.failNextColorRestoreWrite());await click(target.panel.getByRole('button',{name:'새 프로젝트로 복원',exact:true}));await ready(target.panel);
      const failedColorStages=await target.page.evaluate(()=>window.cloudBackupFixture.staged());
      check(await target.panel.getByRole('alert').count()===1&&failedColorStages.length>0&&failedColorStages.every(item=>item.story===null&&item.video===null&&item.color===null&&item.fallback===null)&&(await target.page.evaluate(()=>window.cloudBackupFixture.projects())).length===0,'실제 채색 저장 실패 뒤 부분 원고·영상·채색 또는 공개 프로젝트가 남았습니다.',failedColorStages);
      check((await target.panel.getByRole('alert').innerText()).includes('채색 SQLite 저장 용량 오류'),'실제 채색 저장 실패 원인이 유실됐습니다.');
      stage(provider+' 실제 채색 SQLite 쓰기 실패는 새 원고·영상까지 rollback',{failedColorStages});
    }
    await click(target.panel.getByRole('button',{name:'새 프로젝트로 복원',exact:true}));await ready(target.panel);
    check(await target.panel.getByRole('alert').count()===0,'새 프로젝트 복원이 실패했습니다.',await target.panel.innerText());
    const projects=await target.page.evaluate(()=>window.cloudBackupFixture.projects());const restored=projects.find(item=>item.id!==sourceId);check(restored,'새 복원 프로젝트 ID가 없습니다.');
    const actual=await target.page.evaluate(id=>window.cloudBackupFixture.read(id),restored.id);
    check(actual.digest===before.digest&&actual.projectId!==sourceId&&actual.revision!==before.revision,'원본·편집·canvas 원고가 동일하지 않습니다.',{before,actual});
    check(actual.originals.every(item=>item.hash===item.actualHash&&actual.casRefs.includes(item.hash))&&!actual.rawContainsToken,'복원된 실제 CAS 소유 참조 또는 인증 제외가 다릅니다.');
    check(await target.panel.getByRole('link',{name:'채색 기록이 있는 원고 열기',exact:true}).getAttribute('href')==='/studio/p/'+encodeURIComponent(restored.id)+'/story?view=episodes','복원한 채색 기록의 정상 원고 진입 경로가 없습니다.');
    check(actual.color.jobs.length===2&&actual.color.jobs.every(job=>job.phase==='complete'&&job.persisted&&job.detachedComplete&&!job.request&&job.remoteJobId===null&&job.firstAiJobId===null&&!before.color.archiveIds.includes(job.id))&&actual.color.assets.every(asset=>asset.owned&&asset.hash===asset.actualHash),'완료 채색 복원의 새 UUID·권한 제거·실제 CAS 참조가 다릅니다.',actual.color);
    stage(provider+' 완료 채색 원본·A 참조·AI 원본·레이어·첫 참조·출처의 동일 바이트 복원, 요청 재개 권한 없음',{colorAssets:actual.color.assets,jobs:actual.color.jobs});
    stage(provider+' 새 기기 새 프로젝트 복원·실제 원본/편집/자막/음성/출처/원고 동일',{restoredProjectId:restored.id,digest:actual.digest,casRefs:actual.casRefs,provenance:actual.content.video.clips.map(item=>item.provenance).concat(actual.content.video.audioTracks.map(item=>item.provenance))});
    if(phase==='screen'){
      report.layouts.push(await measureCloudBackupLayout(target.page,target.panel,theme,directory,AxeBuilder,measureStoryPixelContrast));
      check(report.layouts.every(layout=>layout.passed),'화면 품질 기준을 충족하지 못했습니다.',report.layouts);
    }else{
      await target.page.reload({waitUntil:'domcontentloaded'});await target.panel.waitFor({timeout:90000});const reloaded=await target.page.evaluate(id=>window.cloudBackupFixture.read(id),restored.id);check(reloaded.digest===before.digest,'새로고침 후 복원 원본이 다릅니다.');stage(provider+' 재접속 이후 SQLite/OPFS readback 보존');
      report.cspViolations.push(...await target.page.evaluate(()=>window.cloudCspViolations));await Promise.all(observations);await target.context.close();
    }
  }
  const after=await source.page.evaluate(id=>window.cloudBackupFixture.read(id),sourceId);check(after.digest===before.digest&&after.revision===before.revision,'백업·복원이 현재 원본을 변경했습니다.');stage('현재 프로젝트 원본·저장 revision 미변경');
  if(largeSource&&selectedProviders.includes('google-drive')){check(report.chunks.some(item=>item.provider==='google-drive'&&item.no308&&item.responseStatus===200&&item.receivedEnd===8388607),'8MiB 초과 원본의 공식 no-308 중간 Range 응답이 없습니다.',report.chunks);stage('8MiB 초과 실제 WAV 원본·Drive no-308 중간 Range·최종 metadata·원본 SHA 동일',{chunks:report.chunks.filter(item=>item.provider==='google-drive')});}
  if(largeSource){check(dialogue.length>8*1024*1024&&selectedProviders.every(provider=>report.transfers.some(item=>item.provider===provider&&item.operation==='upload-completed'&&item.sha256===digest(dialogue))),'대용량 원본 바이트 전체 업로드와 해시 확인이 없습니다.');stage('8MiB 초과 원본 WAV의 전체 바이트·원본 해시 보존',{bytes:dialogue.length,providers:selectedProviders});}
  report.cspViolations.push(...await source.page.evaluate(()=>window.cloudCspViolations));await Promise.all(observations);
  report.sourceSha256After=await sourceHashes();check(JSON.stringify(report.sourceSha256Before)===JSON.stringify(report.sourceSha256After),'검증 중 제품 소스가 변경됐습니다.');
  check(!report.errors.length&&!report.consoleErrors.length&&!report.httpFailures.length&&!report.failedRequests.length&&!report.blockedExternal.length&&!report.targetCrashes.length&&!report.cspViolations.length&&!report.nativeFixture.tlsErrors.length,'브라우저 검증에 예상하지 않은 오류가 있습니다.',{errors:report.errors,consoleErrors:report.consoleErrors,httpFailures:report.httpFailures,failedRequests:report.failedRequests,blockedExternal:report.blockedExternal,targetCrashes:report.targetCrashes,cspViolations:report.cspViolations,tlsErrors:report.nativeFixture.tlsErrors});
  report.remote=Object.fromEntries([...providers].map(([id,provider])=>[id,provider.summaries()]));report.passed=true;
}catch(cause){report.passed=false;report.failure={message:cause.message,stack:cause.stack};console.error(cause.stack??cause);process.exitCode=1;}
finally{
  closing=true;for(const held of holds)held.release();
  const cleanupErrors=[];const close=async(name,work)=>{try{await work();}catch(cause){cleanupErrors.push(name+': '+(cause?.message??String(cause)));}};
  await Promise.all(contexts.map((context,index)=>close('브라우저 context '+index,()=>context.close())));
  await close('브라우저',async()=>{await browser?.close();});
  await close('Native fixture',async()=>{await nativeFixture?.close();});
  await close('Vite',async()=>{await server?.close();});
  // 종료 도중 추가된 실패 관찰도 전부 마친 뒤 최종 보고서의 성공 여부를 확정한다.
  let observed=0;
  while(observed<observations.length){
    const pending=observations.slice(observed);observed+=pending.length;
    for(const result of await Promise.allSettled(pending))if(result.status==='rejected')cleanupErrors.push('종료 관찰: '+(result.reason?.message??String(result.reason)));
  }
  report.cleanup={browserDisconnected:!browser?.isConnected(),serverStopped:!server?.httpServer?.listening,nativeFixtureClosed:!nativeFixture||report.nativeFixture?.closed===true,observations:observed,errors:cleanupErrors};
  report.errors.push(...cleanupErrors);
  const noErrors=!report.errors.length&&!report.consoleErrors.length&&!report.httpFailures.length&&!report.failedRequests.length&&!report.blockedExternal.length&&!report.targetCrashes.length&&!report.cspViolations.length&&!report.nativeFixture?.tlsErrors?.length;
  report.passed=report.passed===true&&noErrors&&report.cleanup.browserDisconnected&&report.cleanup.serverStopped&&report.cleanup.nativeFixtureClosed;
  if(!report.passed)process.exitCode=1;
  await fs.writeFile(path.join(directory,'report.json'),JSON.stringify(report,null,2)+'\n');
  console.log(JSON.stringify({passed:report.passed,stages:report.stages.length,layouts:report.layouts.length,report:path.join(directory,'report.json'),cleanup:report.cleanup}));
}
