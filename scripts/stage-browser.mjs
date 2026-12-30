import {spawn} from 'node:child_process';
import {mkdir,readFile,appendFile,writeFile} from 'node:fs/promises';
import {createServer} from 'node:net';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {chromium} from '../apps/frontend/node_modules/playwright-core/index.mjs';
import {installNativeStage,installNativeMusic,syncNativeVideo} from '../apps/frontend/public/native-stage.mjs';
import {installCountdownSound} from '../apps/frontend/shared/countdown.mjs';
import {installLyricsEngine} from '../apps/frontend/shared/lyrics.mjs';
import {installMediaSync,createMissingMediaRecovery} from '../apps/frontend/shared/media-sync.mjs';
import {createServerClock} from '../apps/frontend/shared/server-clock.mjs';
import {createWaitingEnvelope} from '../apps/frontend/shared/waiting-envelope.mjs';
import {createStageWindowController} from './stage-window.mjs';
import {prepareStageProfile} from './stage-profile.mjs';
import {checkYouTubeAccount} from './stage-account.mjs';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const args=process.argv.slice(2),login=args.includes('--login'),accountStatus=args.includes('--account-status');
const option=(name,fallback)=>{const i=args.indexOf(name);return i<0?fallback:args[i+1];};
const base=new URL(option('--server','http://127.0.0.1:8000'));
if(!['http:','https:'].includes(base.protocol)||base.username||base.password)throw Error('Dirección del servidor inválida');
const dataDir=path.resolve(option('--data-dir',path.join(root,'data')));
const profile=path.resolve(option('--profile',path.join(dataDir,'youtube-browser')));
const logFile=path.join(dataDir,'stage-browser.log');
await mkdir(dataDir,{recursive:true});
await mkdir(profile,{recursive:true});
async function log(message){await appendFile(logFile,new Date().toISOString()+' '+message+'\n').catch(()=>{});}
async function endpoint(){
  try{
    const {port,route}=JSON.parse(await readFile(path.join(profile,'singup-cdp.json'),'utf8').catch(()=>readFile(path.join(profile,'partyk-cdp.json'),'utf8')));
    if(!Number.isInteger(port)||port<1||port>65535||!route.startsWith('/devtools/browser/'))return null;
    const info=await fetch(`http://127.0.0.1:${port}/json/version`,{signal:AbortSignal.timeout(800)}).then(r=>r.json());
    if(new URL(info.webSocketDebuggerUrl).pathname!==route)return null;
    return `ws://127.0.0.1:${port}${route}`;
  }catch{return null;}
}
async function connect(){
  let address=await endpoint();
  if(!address){
    const executable=option('--browser',null);
    if(!executable)throw Error('No se encontró Edge/Chrome. Ejecutá ABRIR-STAGE.bat.');
    await prepareStageProfile(profile).catch(error=>log('Preferencias de pantalla completa: '+error.message));
    const probe=createServer();await new Promise(resolve=>probe.listen(0,'127.0.0.1',resolve));
    const port=probe.address().port;await new Promise(resolve=>probe.close(resolve));
    const process=spawn(executable,[`--user-data-dir=${profile}`,`--remote-debugging-port=${port}`,'--remote-debugging-address=127.0.0.1',
      '--autoplay-policy=no-user-gesture-required','--disable-background-timer-throttling','--disable-renderer-backgrounding',
      '--disable-backgrounding-occluded-windows','--no-first-run','--no-startup-window',...(args.includes('--headless')?['--headless=new']:[])],{detached:true,stdio:'ignore',windowsHide:true});
    process.on('error',error=>log(error.message));process.unref();
    for(let i=0;i<100&&!address;i++){
      await delay(100);
      try{
        const info=await fetch(`http://127.0.0.1:${port}/json/version`,{signal:AbortSignal.timeout(500)}).then(r=>r.json());
        const route=new URL(info.webSocketDebuggerUrl).pathname;
        await writeFile(path.join(profile,'singup-cdp.json'),JSON.stringify({port,route}));
        address=await endpoint();
      }catch{address=await endpoint();}
    }
  }
  if(!address)throw Error('No se pudo abrir el navegador de SingUp. Revisá data/stage-browser.log.');
  return chromium.connectOverCDP(address);
}
let socket,stagePage,musicPage,heartbeat,ownedBrowser,ownedCdp,closing=false;
async function finish(){
  if(closing)return;closing=true;socket?.close();
  clearInterval(heartbeat);
  if(musicPage&&!musicPage.isClosed())await musicPage.close().catch(()=>{});
  if(stagePage&&!stagePage.isClosed())await stagePage.close().catch(()=>{});
  // SingUp owns this dedicated browser. Closing the app releases its resources.
  if(ownedCdp)await ownedCdp.send('Browser.close').catch(()=>{});
  if(ownedBrowser)await ownedBrowser.close().catch(()=>{});
  process.exit(0);
}
process.on('SIGINT',finish);process.on('SIGTERM',finish);
process.stdin.resume();process.stdin.on('data',data=>{if(data.toString().includes('quit'))finish();});process.stdin.on('end',finish);
try{
  const browser=await connect(),context=browser.contexts()[0],cdp=await browser.newBrowserCDPSession();
  if(accountStatus){
    const status=await checkYouTubeAccount(cdp,context,message=>log('Verificación de sesión: '+message));
    await new Promise(resolve=>process.stdout.write(JSON.stringify({status})+'\n',resolve));
    process.exit(0);
  }
  const pageEvent=context.waitForEvent('page');
  await cdp.send('Target.createTarget',{url:login?'https://www.youtube.com/':'about:blank',newWindow:true});
  stagePage=await pageEvent;
  ownedBrowser=browser;ownedCdp=cdp;
  if(login){await stagePage.bringToFront();await log('Ventana de cuenta abierta. Inicio de sesión manual; no se leen cookies ni credenciales.');await new Promise(resolve=>browser.once('disconnected',resolve));process.exit(0);}
  const stageSession=await context.newCDPSession(stagePage);
  const {targetInfo}=await stageSession.send('Target.getTargetInfo');await stageSession.detach();
  const stageWindow=createStageWindowController(cdp,targetInfo.targetId);await stageWindow.refresh();
  await stagePage.exposeFunction('__singupToggleFullscreen',()=>stageWindow.toggle());
  const css=(await Promise.all(['stage.css','stage-polish.css','lyrics-styles.css'].map(file=>readFile(path.join(root,'apps/frontend/src',file),'utf8')))).join('\n');
  async function installPresentation(){await stageWindow.restoreAfterNavigation().catch(error=>log('Pantalla completa: '+error.message));await stagePage.evaluate(installLyricsEngine);await stagePage.evaluate(installMediaSync);await stagePage.evaluate(installNativeStage,{css,serverUrl:base.origin,windowFullscreen:stageWindow.fullscreen});if(state)await stagePage.evaluate(({state,now,fault,qr})=>window.__singupStage.render(state,now,fault,qr),{state,now:now(),fault,qr:qrKey===(state.stage.requestUrl||'')?qrData:null});}
  musicPage=await context.newPage();
  await musicPage.goto(new URL('/native-audio.html',base).href,{waitUntil:'domcontentloaded',timeout:15000});
  await musicPage.evaluate(createWaitingEnvelope);
  await musicPage.evaluate(installNativeMusic);
  await musicPage.evaluate(installCountdownSound);
  await stagePage.bringToFront();
  await stagePage.addInitScript(()=>{
    window.__singupDesiredPlay=false;
    const original=HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play=function(...args){
      if(this.tagName==='VIDEO'&&!window.__singupDesiredPlay){this.muted=true;if(!document.querySelector('.ad-showing'))return Promise.resolve();}
      return original.apply(this,args);
    };
    window.addEventListener('play',event=>{const video=event.target;if(video instanceof HTMLVideoElement&&!window.__singupDesiredPlay){video.muted=true;if(!document.querySelector('.ad-showing'))video.pause();}},true);
  });
  let state=null,connected=false,stageId=null,target='',installed=false,lastSnapshot=0,lastSyncWarning=-Infinity,recoveryAt=0,lastControlError='';
  const clock=createServerClock();
  let qrData=null,qrKey=null,qrPending=false,qrRetryAt=0;
  function refreshQr(){
    const wanted=state?.stage.requestUrl||'';
    if(qrPending||(qrKey===wanted&&qrData)||performance.now()<qrRetryAt)return;
    qrPending=true;
    fetch(new URL('/api/request-qr?format=matrix',base),{signal:AbortSignal.timeout(5000)}).then(async response=>{if(!response.ok)throw Error('QR '+response.status);return response.json();}).then(data=>{
      if(!data.matrix?.length||!data.url)throw Error('QR incompleto');
      if(wanted===(state?.stage.requestUrl||'')){qrData=data;qrKey=wanted;}
    }).catch(()=>{qrRetryAt=performance.now()+3000;}).finally(()=>{qrPending=false;});
  }
  let fault=null,faultRevision=-1,lastReady=null,lastMedia=null,telemetryAt=0,retry=false,loadStartedAt=0,windowCheckedAt=0,mismatchSince=0;
  const missingRecovery=createMissingMediaRecovery();
  stagePage.on('crash',()=>{retry=true;installed=false;log('El renderizador de Stage se interrumpió; recuperando la pantalla.');});
  stagePage.on('framenavigated',frame=>{if(frame===stagePage.mainFrame()){stageWindow.beginNavigation();installed=false;}});
  const now=()=>clock.now();
  await stagePage.exposeFunction('__singupPresentationState',()=>({state,now:now(),fault,qr:qrKey===(state?.stage.requestUrl||'')?qrData:null}));
  // Install before YouTube renders its UI, and render the current preparation
  // directly. A fresh document must never paint an intermediate welcome screen.
  await stagePage.addInitScript({content:`(()=>{const url=new URL(location.href);
    if(!(url.href==='about:blank'||url.origin===${JSON.stringify(base.origin)}||(url.hostname==='www.youtube.com'&&url.pathname==='/watch')))return;
    (${installLyricsEngine.toString()})();
    (${installMediaSync.toString()})();
    const boot=()=>{if(!document.documentElement)return false;
      const cover=document.createElement('style');cover.textContent='html{background:#000!important}body{visibility:hidden!important}';document.documentElement.append(cover);
      (${installNativeStage.toString()})(${JSON.stringify({css,serverUrl:base.origin})});
      window.__singupPresentationState().then(({state,now,fault,qr})=>{if(state&&!window.__singupStage.rendered)window.__singupStage.render(state,now,fault,qr);});return true;};
    if(!boot()){const observer=new MutationObserver(()=>{if(boot())observer.disconnect();});observer.observe(document,{childList:true,subtree:true});}})();`});
  const send=message=>{if(socket?.readyState===WebSocket.OPEN)socket.send(JSON.stringify(message));};
  const ready=(value,error=null)=>{const key=JSON.stringify([value,error]);if(key!==lastReady){lastReady=key;send({type:'stage.ready',ready:value,error,capabilities:{lyricsVisibility:true,perSongStyle:true,safeSync:true}});}};
  function wsConnect(){
    const url=new URL('/ws',base);url.protocol=base.protocol==='https:'?'wss:':'ws:';url.search='role=stage&engine=browser';
    const ws=new WebSocket(url);socket=ws;
    ws.onopen=()=>{if(socket!==ws)return;connected=true;lastReady=null;lastMedia=null;lastSnapshot=0;clock.reconnect();};
    ws.onmessage=event=>{
      if(socket!==ws)return;let message;try{message=JSON.parse(event.data);}catch{return;}
      if(message.type==='stage.registered'){stageId=message.stageId;lastReady=null;}
      if(message.type==='state.snapshot'){const incoming=message.payload;if(!incoming?.playback||(incoming.serverTimeMs||0)<lastSnapshot)return;lastSnapshot=incoming.serverTimeMs||0;state=incoming;if(state.serverTimeMs)clock.seed(state.serverTimeMs);refreshQr();}
      if(message.type==='clock.pong')clock.pong(message.serverTimeMs,message.clientTimeMs);
      if(message.type==='stage.resync'){
        // Resync the video independently. Music, its fade envelope and countdown
        // already follow the server clock; restarting them causes audible cuts.
        stagePage.evaluate(()=>{const run=window.__singupVideoRun;if(run){run.sync.reset();run.generation++;run.pending=false;run.retryAt=0;run.element.playbackRate=1;}}).catch(()=>{});
      }
      if(message.type==='stage.retry'){missingRecovery.reset();retry=true;fault=null;lastReady=null;}
      if(message.type==='playback.progress'&&state?.playback.activeEntry?.id===message.entryId&&state.playback.revision===message.revision&&(message.observedAtMs||0)>=(state.playback.observedAtMs||0))Object.assign(state.playback,message);
    };
    socket.onerror=()=>{};
    socket.onclose=()=>{if(socket!==ws)return;connected=false;stageId=null;musicPage.evaluate(()=>{window.__singupMusic?.stop();window.__singupCountdown?.stop();}).catch(()=>{});stagePage.evaluate(()=>{window.__singupDesiredPlay=false;const v=document.querySelector('video');if(v){v.playbackRate=1;v.pause();}}).catch(()=>{});if(!closing)setTimeout(wsConnect,1500);};
  }
  wsConnect();
  heartbeat=setInterval(()=>{if(connected)send({type:'clock.ping',clientTimeMs:performance.now()});},2000);
  stagePage.on('close',finish);musicPage.on('close',()=>{if(!closing)finish();});browser.on('disconnected',finish);
  await log('Stage navegador iniciado. Perfil persistente: data/youtube-browser.');
  const stageDocument=()=>{
    const url=new URL(stagePage.url());
    return url.href==='about:blank'||url.origin===base.origin||(url.hostname==='www.youtube.com'&&url.pathname==='/watch');
  };
  while(!closing&&!stagePage.isClosed()){
    if(!state||!connected||!stageId){await delay(100);continue;}
    try{
    refreshQr();
    const p=state.playback,active=p.activeEntry,c=state.stage;
    const next=active?(active.youtubeId.startsWith('local:')?new URL(active.youtubeUrl,base).href:`https://www.youtube.com/watch?v=${encodeURIComponent(active.youtubeId)}`):'about:blank';
    const left=Math.max(0,(p.transitionAt||0)*1000-now());
    const lyricsReady=active?.preparationStatus==='READY_WITH_LYRICS'||(c.allowWithoutLyrics&&active?.preparationStatus==='READY_WITHOUT_LYRICS');
    const countdown=p.view==='preparation'&&p.status==='COUNTDOWN'&&!p.transitionPausedAt&&lyricsReady&&left>0&&!fault;
    await musicPage.evaluate(payload=>{window.__singupMusic.sync(payload);window.__singupCountdown.sync(payload.countdown);},{library:p.waitingMusic,now:now(),playing:p.view!=='song',volume:c.waitingVolume,phase:p.status,deadlineMs:p.transitionAt===null?null:p.transitionAt*1000,pausedAtMs:p.transitionPausedAt?p.transitionPausedAt*1000:null,fadeInMs:c.waitingFadeInMs??3000,fadeOutMs:c.waitingFadeOutMs??3000,countdown:{active:!!countdown,entryId:active?.id??null,seconds:Math.ceil(left/1000),remainingMs:left,phase:p.status,revision:p.revision,volume:c.countdownBeepVolume??.18}}).catch(()=>{});
    if(next!==target||retry){
      target=next;retry=false;installed=false;fault=null;lastMedia=null;faultRevision=-1;
      loadStartedAt=performance.now();mismatchSince=0;
      if(active)send({type:'stage.media',entryId:active.id,ready:false});
      ready(true);
      // The audio tab is independent, so changing videos never reloads waiting music.
      try{await stagePage.goto(next,{waitUntil:'domcontentloaded',timeout:20000});}
      catch(error){await log('Carga de página: '+error.message.split('\n')[0]);}
      if(next===target){
        if(active?.youtubeId.startsWith('local:'))await stagePage.evaluate(()=>{const v=document.querySelector('video');if(v){v.className='html5-main-video';v.controls=false;}});
        if(stageDocument()){await installPresentation();installed=true;}
      }
    }
    if(state.playback.activeEntry?.id!==active?.id)continue;
    if(!stageDocument()){
      installed=false;ready(false,'Completá el aviso o inicio de sesión de YouTube en la ventana del navegador.');
      await delay(250);continue;
    }
    if(!installed){await installPresentation();installed=true;}
    if(performance.now()-windowCheckedAt>1000){
      windowCheckedAt=performance.now();
      await stageWindow.refresh().then(full=>stagePage.evaluate(value=>window.__singupStage?.setFullscreen(value),full)).catch(()=>{});
    }
    try{
      const current=state,currentNow=now(),transport=current.playback;
      if(transport.activeEntry?.id!==active?.id)continue;
      const position=transport.positionMs+(transport.status==='PLAYING'?Math.max(0,currentNow-(transport.observedAtMs||currentNow)):0);
      const result=await stagePage.evaluate(syncNativeVideo,{state:current,now:currentNow,position,fault,qr:qrKey===(current.stage.requestUrl||'')?qrData:null});
      if(state.playback.activeEntry?.id!==active?.id||state.playback.revision!==transport.revision)continue;
      if(result.limited&&performance.now()-lastSyncWarning>30000){lastSyncWarning=performance.now();send({type:'stage.sync-warning'});await log('Correcciones de video limitadas: se evita un bucle de saltos.');}
      lastControlError='';
      if(missingRecovery.sample({entryId:active?.id??null,missing:!!active&&transport.view==='song'&&result.missingMedia&&!result.error&&!result.ad&&!result.ended&&!result.videoMismatch&&!fault,nowMs:performance.now()})){
        await log('El video desapareció o quedó sin cargar; recuperando la pantalla en la posición actual.');retry=true;continue;
      }
      if(result.videoMismatch&&!result.ended&&!result.ad){
        if(!mismatchSince)mismatchSince=performance.now();
        if(transport.view==='song'&&performance.now()-mismatchSince>2000){await log('YouTube cambió de video; recuperando la canción seleccionada y su posición.');retry=true;continue;}
      }else mismatchSince=0;
      if(active&&!result.ready&&!result.ended&&!result.ad&&(!result.videoMismatch||transport.view!=='song')&&performance.now()-loadStartedAt>30000&&!result.error)result.error='YouTube no terminó de cargar. Revisá la conexión o iniciá sesión desde Cuenta de YouTube y reintentá el video.';
      if(result.error&&active&&!fault){fault=result.error.slice(0,300);faultRevision=transport.revision;send({type:'stage.video-error',entryId:active.id,videoId:active.youtubeId,revision:transport.revision,code:'browser',message:fault});await log('Error de reproducción: '+fault);}
      if(fault&&transport.revision!==faultRevision&&transport.status==='PLAYING'){retry=true;continue;}
      ready(!fault,fault);
      const mediaKey=JSON.stringify([active?.id,result.ready&&!fault]);
      if(active&&mediaKey!==lastMedia){lastMedia=mediaKey;send({type:'stage.media',entryId:active.id,ready:result.ready&&!fault});}
      if(active&&(result.ready||result.ended)&&!fault&&(result.ended||performance.now()-telemetryAt>700)){telemetryAt=performance.now();send({type:'stage.progress',entryId:active.id,revision:transport.revision,positionMs:result.positionMs,durationMs:result.durationMs,ended:result.ended});}
    }catch(error){
      if(lastControlError!==error.message){lastControlError=error.message;await log('Control de Stage: '+error.message.split('\n')[0]);}
      // Navigation/reloads temporarily destroy the execution context. Reinstall the view.
      if(!stagePage.isClosed()&&stageDocument()&&performance.now()>=recoveryAt){recoveryAt=performance.now()+3000;try{await installPresentation();installed=true;}catch{}}
    }
    await delay(200);
    }catch(error){
      // YouTube may navigate again while presentation is being installed.
      // Keep the helper and audio tab alive; retry installation in the new document.
      installed=false;
      if(lastControlError!==error.message){lastControlError=error.message;await log('Recuperación de presentación: '+error.message.split('\n')[0]);}
      await delay(300);
    }
  }
  await finish();
}catch(error){await log(error.stack||error.message);console.error('No se pudo abrir Stage: '+error.message);if(musicPage&&!musicPage.isClosed())await musicPage.close().catch(()=>{});if(ownedCdp)await ownedCdp.send('Browser.close').catch(()=>{});
  if(ownedBrowser)await ownedBrowser.close().catch(()=>{});process.exit(1);}
