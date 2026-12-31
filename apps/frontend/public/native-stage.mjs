// Runs inside the browser page. No credentials, cookies or account data leave it.
export function installNativeStage({css,serverUrl,windowFullscreen=false}) {
  if(window.__singupStage?.host?.isConnected&&window.__singupStage.css===css){window.__singupStage.repair?.();window.__singupStage.setFullscreen(windowFullscreen);return;}
  window.__singupStage?.dispose?.();
  document.getElementById('singup-native')?.remove();
  const host=document.createElement('div');host.id='singup-native';
  host.style.cssText='position:fixed;inset:0;z-index:2147483646;pointer-events:none';
  document.documentElement.append(host);
  const root=host.attachShadow({mode:'open'}),style=document.createElement('style');style.textContent=css;root.append(style);
  const stage=document.createElement('main');stage.className='stage native-stage';stage.style.background='transparent';root.append(stage);
  // Keep a black surface below YouTube even if it overrides the page background.
  document.getElementById('singup-video-backdrop')?.remove();
  const backdrop=document.createElement('div');backdrop.id='singup-video-backdrop';
  backdrop.style.cssText='position:fixed!important;inset:0!important;background:#000!important;z-index:9999!important;pointer-events:none!important';
  document.documentElement.append(backdrop);
  const holding=document.createElement('section');holding.className='stage-holding';
  holding.hidden=true;
  // YouTube enforces Trusted Types: build DOM nodes without HTML string sinks.
  const make=(tag,className,text='')=>{const el=document.createElement(tag);el.className=className;el.textContent=text;return el;};
  const atmosphere=make('div','stage-atmosphere');atmosphere.setAttribute('aria-hidden','true');
  for(let i=0;i<10;i++){const light=make('i','stage-light');light.style.setProperty('--i',i);atmosphere.append(light);}
  const content=make('div','stage-holding-content');
  content.append(make('span','stage-sparkles','✦　♡　✦'),make('p','stage-eyebrow'),make('h1',''),make('h2',''),make('span','stage-status'));
  const countdownLayer=make('div','stage-countdown'),number=make('strong','stage-count');countdownLayer.append(number);countdownLayer.hidden=true;
  const moment=make('div','stage-moment');moment.append(make('span','stage-moment-label'),make('p','stage-wait-message'));content.append(moment);holding.append(atmosphere,content);
  stage.append(holding,countdownLayer);
  const qr=make('div','stage-qr'),qrCanvas=make('canvas',''),qrLabel=make('span','','Preparando el QR…');qrCanvas.setAttribute('role','img');qrCanvas.setAttribute('aria-label','QR para pedir una canción');qrCanvas.hidden=true;qr.append(qrCanvas,qrLabel);stage.append(qr);
  let qrKey=null;
  const endedCurtain=make('div','stage-ended-curtain');endedCurtain.hidden=true;endedCurtain.setAttribute('aria-hidden','true');stage.append(endedCurtain);
  let presentingSong=false,currentPlayback=null;
  const rememberEnd=()=>{if(!presentingSong||!currentPlayback)return;const v=document.querySelector('video.html5-main-video')||document.querySelector('video');window.__singupFinished={entryId:currentPlayback.activeEntry?.id,revision:currentPlayback.revision,durationMs:Number.isFinite(v?.duration)?Math.round(v.duration*1000):currentPlayback.durationMs||0};endedCurtain.hidden=false;window.__singupDesiredPlay=false;if(v){v.muted=true;v.pause();}};
  const onEnded=event=>{if(presentingSong&&event.target===(document.querySelector('video.html5-main-video')||document.querySelector('video'))&&!document.querySelector('.ad-showing'))rememberEnd();};
  document.addEventListener('ended',onEnded,true);
  // YouTube sometimes replaces/resets the media element before emitting ended.
  const endObserver=new MutationObserver(()=>{const player=document.getElementById('movie_player'),v=document.querySelector('video.html5-main-video');if(presentingSong&&!document.querySelector('.ad-showing')&&player?.classList.contains('ended-mode')&&v&&v.duration>0&&v.currentTime>=v.duration-1)rememberEnd();});
  endObserver.observe(document.documentElement,{subtree:true,attributes:true,attributeFilter:['class']});
  const presence=make('div','stage-lyric-presence is-cue-hidden');
  const lyrics=document.createElement('div');lyrics.className='stage-lyrics';const track=document.createElement('div');track.className='stage-lyric-track';lyrics.append(track);presence.append(lyrics);stage.append(presence);
  const scroller=window.__singupLyrics.createLyricsScroller(lyrics,track);
  const lowerThird=make('aside','stage-lower-third');lowerThird.setAttribute('aria-label','Canción y artista');lowerThird.setAttribute('aria-hidden','true');
  const songLabel=make('span','stage-song-label'),songStrip=make('div','stage-song-strip'),songBars=make('span','stage-song-bars'),songCopy=make('div','stage-song-copy');songBars.setAttribute('aria-hidden','true');for(let i=0;i<4;i++)songBars.append(make('i',''));
  const songTitle=make('strong','stage-song-title'),songArtist=make('span','stage-song-artist');songCopy.append(songTitle,songArtist);songStrip.append(songBars,songCopy);lowerThird.append(songLabel,songStrip);stage.append(lowerThird);
  const fade=document.createElement('div');fade.className='stage-fade';stage.append(fade);
  const tools=document.createElement('div');tools.className='stage-tools';tools.style.pointerEvents='auto';
  const fullscreen=document.createElement('button');fullscreen.type='button';
  function setFullscreen(value){fullscreen.textContent=value?'Salir de pantalla completa':'Pantalla completa';fullscreen.setAttribute('aria-pressed',String(value));}
  setFullscreen(typeof window.__singupToggleFullscreen==='function'?windowFullscreen:!!document.fullscreenElement);
  const fullscreenChange=()=>{if(typeof window.__singupToggleFullscreen!=='function')setFullscreen(!!document.fullscreenElement);};
  document.addEventListener('fullscreenchange',fullscreenChange);
  fullscreen.addEventListener('click',async()=>{
    fullscreen.disabled=true;
    try{
      if(typeof window.__singupToggleFullscreen==='function')setFullscreen(await window.__singupToggleFullscreen());
      else {if(document.fullscreenElement)await document.exitFullscreen();else await document.documentElement.requestFullscreen();fullscreenChange();}
      fullscreen.title='';
    }catch{fullscreen.title='No se pudo activar. Usá el control de pantalla completa del navegador.';fullscreen.textContent='Pantalla completa';}
    finally{fullscreen.disabled=false;}
  });
  tools.append(fullscreen);stage.append(tools);
  document.getElementById('singup-video-layout')?.remove();
  const layout=document.createElement('style');layout.id='singup-video-layout';const layoutCss=`
    html,body{margin:0!important;overflow:hidden!important;background:#000!important}
    body{visibility:hidden!important}
    html[data-singup-scene="song"] #movie_player,html[data-singup-scene="song"] body>video{visibility:visible!important}
    html[data-singup-scene="song"] body>video{position:fixed!important;inset:0!important;width:100vw!important;height:100vh!important;z-index:10000!important}
    ytd-masthead,#masthead-container,#secondary,#comments,#below,#chat{display:none!important}
    #movie_player{position:fixed!important;inset:0!important;width:100vw!important;height:100vh!important;z-index:10000!important;background:#000!important}
    .html5-video-container{width:100%!important;height:100%!important;background:#000!important}
    video.html5-main-video{position:absolute!important;inset:0!important;width:100%!important;height:100%!important;object-fit:contain!important;background:#000!important}
    #cinematics,.ytp-cinematic-container{display:none!important}
    #movie_player .annotation,#movie_player .annotations-tooltip,#movie_player .video-annotations,
    #movie_player .ytp-cards-teaser,#movie_player .ytp-cards-button,#movie_player .ytp-ce-element,
    #movie_player .html5-endscreen,#movie_player .ytp-endscreen-content,#movie_player .ytp-videowall-still,
    #movie_player .ytp-autonav-endscreen,#movie_player .ytp-autonav-endscreen-upnext-container,
    #movie_player .ytp-pause-overlay,#movie_player .ytp-suggestion-set{display:none!important;visibility:hidden!important;pointer-events:none!important}
    .html5-video-player:not(.ad-showing){pointer-events:none!important}
    .html5-video-player:not(.ad-showing) .ytp-chrome-bottom,.html5-video-player:not(.ad-showing) .ytp-chrome-top,.html5-video-player:not(.ad-showing) .ytp-gradient-bottom{opacity:0!important;pointer-events:none!important}
  `;layout.textContent=layoutCss;document.documentElement.append(layout);
  let disposed=false;
  function repair(){
    if(disposed)return;
    const doc=document.documentElement;
    if(!backdrop.isConnected)doc.append(backdrop);
    if(!host.isConnected)doc.append(host);
    if(!layout.isConnected)doc.append(layout);
    if(layout.textContent!==layoutCss)layout.textContent=layoutCss;
    if(layout.sheet?.disabled)layout.sheet.disabled=false;
    if(style.parentNode!==root)root.prepend(style);
    if(style.textContent!==css)style.textContent=css;
    if(style.sheet?.disabled)style.sheet.disabled=false;
  }
  const repairObserver=new MutationObserver(repair);
  repairObserver.observe(document.documentElement,{childList:true});
  repairObserver.observe(root,{childList:true});
  let entryKey='',lastScene='',lastCount='',countAnimation=null;
  const reveal=window.__singupLyrics.createSongRevealGate();
  function text(selector,value){const el=holding.querySelector(selector);if(el.textContent!==value)el.textContent=value;}
  window.__singupStage={host,css,repair,rendered:false,render(state,now,error,qrData=null,recovering=false){
    repair();
    this.rendered=true;
    const p=state.playback,c=state.stage,active=p.activeEntry;
    currentPlayback=p;
    const song=p.view==='song'&&!!active&&!error&&!recovering,preparing=!!active&&(p.view==='preparation'||recovering)&&!error;
    presentingSong=song;
    const finished=window.__singupFinished;
    const latched=finished&&finished.entryId===active?.id&&finished.revision===p.revision;
    endedCurtain.hidden=!(song&&(latched||(document.querySelector('video.html5-main-video')||document.querySelector('video'))?.ended)&&!document.querySelector('.ad-showing'));
    const remainingMs=Math.max(0,(p.transitionAt||0)*1000-Math.min(now,(p.transitionPausedAt??Infinity)*1000)),seconds=Math.ceil(remainingMs/1000);
    const scene=song?'song':preparing?'preparation':'welcome';stage.dataset.scene=scene;
    document.documentElement.dataset.singupScene=scene;
    // A high z-index inside YouTube cannot escape every ancestor stacking
    // context. Remove our fallback surface from paint while presenting video;
    // the player supplies its own black letterbox, and fade owns the transition.
    backdrop.style.setProperty('display',song?'none':'block','important');
    // Once the song takes over, preparation must disappear immediately. Its
    // own 800 ms opacity transition must not bleed through the black reveal.
    holding.hidden=song;
    qr.hidden=!(scene==='welcome'||(song&&c.showQrDuringSongs));
    qr.classList.toggle('is-song',song);
    if(qrKey!==c.requestUrl){qrKey=c.requestUrl;qrCanvas.hidden=true;qrCanvas.dataset.url='';qrLabel.textContent='Preparando el QR…';}
    if(qrData?.matrix?.length&&qrCanvas.dataset.url!==qrData.url){
      const matrix=qrData.matrix,scale=8;qrCanvas.width=qrCanvas.height=matrix.length*scale;
      const context=qrCanvas.getContext('2d');context.fillStyle='#fff';context.fillRect(0,0,qrCanvas.width,qrCanvas.height);context.fillStyle='#000';
      matrix.forEach((row,y)=>row.forEach((cell,x)=>{if(cell)context.fillRect(x*scale,y*scale,scale,scale);}));
      qrCanvas.dataset.url=qrData.url;qrCanvas.hidden=false;qrLabel.textContent='Escaneá y elegí tu canción';
    }
    holding.classList.toggle('is-hidden',song);
    if(scene!==lastScene){if(lastScene)holding.querySelector('.stage-holding-content').animate([{opacity:0,transform:'translateY(16px)'},{opacity:1,transform:'translateY(0)'}],{duration:650,easing:'cubic-bezier(.2,.7,.3,1)'});lastScene=scene;}
    text('.stage-eyebrow',error?'LA FIESTA SIGUE':preparing?'TU MOMENTO SE ACERCA':'HOY CANTAMOS JUNTOS');
    const title=holding.querySelector('h1'),welcome=!preparing&&!error;
    if(welcome){
      if(!title.classList.contains('stage-welcome-title')){title.className='stage-welcome-title';title.replaceChildren(make('span','stage-welcome-name','SingUp'));}
    }else{title.className='';text('h1',error?'Una pequeña pausa':active.title);}
    text('h2',error?'Enseguida seguimos con más música':preparing?active.singer:'Una noche para cantar juntos');
    const status=holding.querySelector('.stage-status');status.hidden=!preparing;
    status.className='stage-status '+(active?.preparationStatus==='READY_WITH_LYRICS'?'ready':'loading');
    status.textContent=recovering?'Un instante, seguimos enseguida':active?.preparationStatus==='READY_WITH_LYRICS'?'Todo listo para cantar':'Preparando tu momento';
    const canStart=!!active&&active.preparationStatus!=='CANCELLED';
    const countdown=preparing&&!recovering&&p.status==='COUNTDOWN'&&!p.transitionPausedAt&&canStart&&seconds>0;
    text('.stage-moment-label',countdown?'CANTAMOS EN':'');
    const count=countdown?String(seconds):'';
    if(number.textContent!==count)number.textContent=count;holding.classList.toggle('is-countdown',countdown);countdownLayer.hidden=!countdown;
    holding.classList.toggle('is-final',countdown&&seconds<=3);
    const wait=holding.querySelector('.stage-wait-message');wait.hidden=!preparing||countdown||recovering;
    wait.textContent=canStart?'Tu momento está por llegar':'La próxima canción va a ser la tuya';
    if(countdown&&count!==lastCount){
      countAnimation?.cancel();
      const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
      countAnimation=number.animate(reduced?[{opacity:.5},{opacity:.5,offset:.65},{opacity:0}]:[{opacity:0,transform:'scale(.42)'},{opacity:.55,transform:'scale(.9)',offset:.24},{opacity:.2,transform:'scale(1.65)',offset:.65},{opacity:0,transform:'scale(2.8)'}],{duration:1000,easing:'linear',fill:'both'});
      countAnimation.currentTime=Math.min(999,Math.max(0,1000-(remainingMs-(seconds-1)*1000)));
    }else if(!countdown){countAnimation?.cancel();countAnimation=null;}
    lastCount=count;
    const rows=active?.lyrics?.segments||[],position=p.positionMs+(p.status==='PLAYING'?Math.max(0,now-(p.observedAtMs||now)):0);
    const banner=song&&p.status==='PLAYING'?window.__singupLyrics.lowerThirdFrame(active,position,p.durationMs,c):null;
    stage.dataset.lowerThird=String(!!banner);lowerThird.classList.toggle('is-visible',!!banner);lowerThird.setAttribute('aria-hidden',String(!banner));
    if(banner){lowerThird.dataset.phase=banner.phase;songLabel.textContent=banner.phase==='outro'?'ESTÁS ESCUCHANDO':'AHORA SUENA';songTitle.textContent=banner.title;songArtist.textContent=banner.artist;songArtist.hidden=!banner.artist;}
    const time=position-(active?.lyricsOffsetMs||0)-(active?.lyrics?.globalOffsetMs||0);
    const manual=active?.lyricsMode==='manual';
    const frame=manual?(rows[active.lyricsLine]?{index:active.lyricsLine,colored:true}:null):window.__singupLyrics.lyricFrame(rows,time,c),index=frame?.index??-1;
    const key=active?.id+':'+JSON.stringify(rows);
    if(key!==entryKey){track.replaceChildren(...rows.map(row=>{const el=document.createElement('p');el.textContent=row.text;return el;}));entryKey=key;scroller.reset();}
    lyrics.className='stage-lyrics preset-'+c.lyricsPreset+(active?.lyricsHidden?' is-concealed':'');lyrics.hidden=!song;
    lyrics.style.setProperty('--lyrics-scale',(c.lyricsSizePercent??100)/100);
    lyrics.setAttribute('aria-hidden',String(!song||index<0||!!active?.lyricsHidden));
    if(song&&index>=0){
      Array.from(track.children).forEach((el,i)=>{
        const row=rows[i];
        el.classList.toggle('is-cue-hidden',!manual&&i>index&&row.startMs-time>c.previewMs);
      });
      scroller.align(index);
      Array.from(track.children).forEach((el,i)=>el.classList.toggle('is-singing',i===index&&frame.colored));
    }
    window.__singupLyrics.setLyricsPresence(presence,song&&index>=0,track.children[index]||null);
    const media=document.querySelector('video.html5-main-video')||document.querySelector('video');
    const black=reveal.sample({entryId:active?.id??null,view:p.view,status:p.status,remainingMs,fadeMs:c.fadeMs,paused:!!p.transitionPausedAt,ready:song&&media?.readyState>=2,error:!!error});
    fade.style.transitionDuration=c.fadeMs+'ms';fade.classList.toggle('visible',black);
    window.__singupDesiredPlay=song&&p.status==='PLAYING'&&!latched;
  },setFullscreen,dispose(){disposed=true;repairObserver.disconnect();endObserver.disconnect();document.removeEventListener('ended',onEnded,true);document.removeEventListener('fullscreenchange',fullscreenChange);scroller.dispose();countAnimation?.cancel();layout.remove();backdrop.remove();}};
}

// Self-contained: Playwright installs this controller in the video document.
export function syncNativeVideo({state,now,position,fault,qr}){
  const p=state.playback,v=document.querySelector('video.html5-main-video')||document.querySelector('video');
  const ad=!!document.querySelector('.ad-showing');
  let finished=window.__singupFinished;
  if(finished&&(finished.entryId!==p.activeEntry?.id||finished.revision!==p.revision)){window.__singupFinished=null;finished=null;}
  const player=document.getElementById('movie_player');
  let playerEnded=false,videoMismatch=false;
  try{playerEnded=player?.getPlayerState?.()===0;const id=player?.getVideoData?.()?.video_id;videoMismatch=!!id&&!!p.activeEntry&&!p.activeEntry.youtubeId?.startsWith('local:')&&id!==p.activeEntry.youtubeId;}catch{}
  // Ignore initial UNSTARTED/ended UI while preloading. Require the actual
  // media or shared playhead to be near the end before accepting player state.
  const durationMs=!videoMismatch&&v&&Number.isFinite(v.duration)&&v.duration>0?Math.round(v.duration*1000):p.durationMs||finished?.durationMs||0;
  const nearEnd=durationMs>0&&Math.max(!videoMismatch&&v?.currentTime*1000||0,position)>=durationMs-1000;
  const restarting=window.__singupMediaRevision!==p.revision&&durationMs>0&&position<durationMs-1000;
  const terminal=!ad&&p.view==='song'&&(finished||(!restarting&&((!videoMismatch&&v?.ended)||((playerEnded||videoMismatch||player?.classList.contains('ended-mode'))&&nearEnd))));
  if(terminal&&!finished){finished={entryId:p.activeEntry?.id,revision:p.revision,durationMs};window.__singupFinished=finished;}
  const mediaReady=!!v&&v.readyState>=1&&!ad&&!videoMismatch;
  const error=terminal?null:v?.error?`El navegador no pudo reproducir el video (${v.error.code}).`:(document.querySelector('.ytp-error-content-wrap')||document.querySelector('yt-playability-error-supported-renderers'))?.textContent?.trim();
  const subtitles=document.querySelector('.ytp-subtitles-button[aria-pressed="true"]');if(subtitles)subtitles.click();
  const autonav=document.querySelector('.ytp-autonav-toggle-button[aria-checked="true"]');if(autonav)autonav.click();
  if(v&&videoMismatch&&!ad){v.muted=true;v.pause();}
  let limited=false,correction=null;
  if(v&&!ad&&!videoMismatch){
    const play=p.view==='song'&&p.status==='PLAYING'&&!fault;
    const newCommand=window.__singupMediaRevision!==p.revision;
    let run=window.__singupVideoRun;
    if(!run||run.element!==v||run.entryId!==p.activeEntry?.id){
      if(run?.element){run.element.playbackRate=1;run.element.muted=true;run.element.pause();}
      run={element:v,entryId:p.activeEntry?.id,sync:window.__singupMedia.createMediaSynchronizer(),pending:false,generation:0,retryAt:0,requestedAt:0};window.__singupVideoRun=run;
    }
    const decision=run.sync.sample({entryId:p.activeEntry?.id,revision:p.revision,targetMs:position,currentMs:v.currentTime*1000,nowMs:performance.now(),playing:play,canSeek:!finished&&mediaReady&&p.view==='song'&&!v.seeking&&(!v.ended||newCommand),buffering:v.readyState<3||v.seeking});
    if(decision.seekMs!==null)v.currentTime=Math.min(decision.seekMs/1000,Math.max(0,v.duration-.05));
    const rate=play&&!finished&&state.stage.smoothSync===true?decision.rate:1;if(Math.abs(v.playbackRate-rate)>.001){v.preservesPitch=true;v.playbackRate=rate;}
    const requestedVolume=Number(state.stage.songVolume??.8),songVolume=Number.isFinite(requestedVolume)?Math.max(0,Math.min(1,requestedVolume)):.8;
    // Respect YouTube's own normalization: use the player volume control rather
    // than repeatedly overwriting the media element's normalized output level.
    if(typeof player?.setVolume==='function'&&typeof player?.getVolume==='function'){
      try{const currentVolume=Number(player.getVolume());if(!Number.isFinite(currentVolume)||Math.abs(currentVolume-songVolume*100)>.5)player.setVolume(songVolume*100);}catch{}
    }else if(Math.abs(v.volume-songVolume)>.005)v.volume=songVolume;
    limited=decision.limited;correction=decision.reason;
    window.__singupMediaRevision=p.revision;window.__singupDesiredPlay=play&&!finished&&!v.ended;v.muted=!window.__singupDesiredPlay;
    if(run.pending&&performance.now()-run.requestedAt>5000){run.generation++;run.pending=false;run.retryAt=performance.now()+1500;v.pause();}
    if(play&&v.paused&&!finished&&!v.ended&&!run.pending&&performance.now()>=run.retryAt){run.pending=true;run.requestedAt=performance.now();const own=++run.generation;v.play().catch(()=>{if(own===run.generation)run.retryAt=performance.now()+1500;}).finally(()=>{if(own===run.generation)run.pending=false;});}
    else if(!play||finished){if(!v.paused)v.pause();if(run.pending){run.generation++;run.pending=false;}}
  }
  const visualState=mediaReady&&p.view==='song'?{...state,playback:{...p,positionMs:Math.round(v.currentTime*1000),observedAtMs:now}}:state;
  window.__singupStage.render(visualState,now,fault,qr,p.view==='song'&&!mediaReady&&!terminal);
  return {ready:mediaReady,missingMedia:!v||v.readyState===0,ad,error,videoMismatch,limited,correction,positionMs:finished?finished.durationMs:v?Math.round(v.currentTime*1000):0,durationMs:finished?.durationMs||durationMs,ended:!!finished};
}

export function installNativeMusic(){
  window.__singupMusic?.dispose?.();
  const audio=document.createElement('audio');audio.preload='auto';audio.volume=0;document.body.append(audio);
  const envelope=window.__singupCreateWaitingEnvelope();
  let payload=null,receivedAt=0;
  const ramp=setInterval(()=>{if(payload){if(performance.now()-receivedAt>3000){payload=null;generation++;pending=false;aligned=false;audio.volume=0;audio.pause();envelope.reset();return;}const now=payload.now+performance.now()-receivedAt;audio.volume=Math.max(0,Math.min(1,payload.volume*envelope.sample({...payload,now})));}},30);
  let source='',pending=false,retryAt=0,aligned=false,generation=0,lastSeek=-Infinity,driftSince=null;
  window.__singupMusic={sync(input){
    const {library,now,playing,volume}=input;
    const tracks=library?.tracks||[],total=tracks.reduce((n,t)=>n+t.durationMs,0);
    let left=total?Math.max(0,(library.frozenAtMs??now)-library.epochMs)%total:0,selection=null;
    for(const row of tracks){if(left<row.durationMs){selection=row;break;}left-=row.durationMs;}
    const next=selection?new URL(selection.url,location.origin).href:'';
    if(next!==source){audio.pause();audio.volume=0;envelope.reset();source=next;generation++;pending=false;aligned=false;lastSeek=-Infinity;driftSince=null;if(next)audio.src=next;else audio.removeAttribute('src');}
    const running=playing&&selection&&library.frozenAtMs==null;
    payload={...input,playing:!!running};receivedAt=performance.now();
    audio.volume=Math.max(0,Math.min(1,volume*envelope.sample(payload)));
    if(!running){audio.pause();driftSince=null;return;}
    const drift=Math.abs(audio.currentTime-left/1000);
    if(drift>1.5&&driftSince===null)driftSince=performance.now();else if(drift<=1.5)driftSince=null;
    if(audio.readyState>=1&&!audio.seeking&&(!aligned||(audio.readyState>=3&&driftSince!==null&&performance.now()-driftSince>2000&&performance.now()-lastSeek>8000))){audio.currentTime=Math.min(left/1000,Math.max(0,audio.duration-.01));aligned=true;lastSeek=performance.now();driftSince=null;}
    if(audio.paused&&!pending&&Date.now()>=retryAt){const own=generation;pending=true;audio.play().catch(()=>{if(own===generation)retryAt=Date.now()+3000;}).finally(()=>{if(own===generation)pending=false;});}
  },stop(){payload=null;generation++;pending=false;aligned=false;driftSince=null;audio.volume=0;audio.pause();envelope.reset();},dispose(){clearInterval(ramp);payload=null;generation++;audio.volume=0;audio.pause();audio.remove();}};
}
