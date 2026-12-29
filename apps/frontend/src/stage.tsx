import { useEffect, useRef, useState } from "react";
import { playbackPosition, usePartyState } from "./useState";
import { youtubeReady } from "./youtube";
import type { LyricsSegment, StageSettings } from "./types";
import "./stage.css";
import "./stage-polish.css";
import "./lyrics-styles.css";
import {createWaitingEnvelope} from "../shared/waiting-envelope.mjs";
import { waitingTrack } from "./waitingMusic";
import { CountdownNumber } from "./CountdownNumber";
import { LyricsViewport } from "./LyricsViewport";
import { lyricFrame, lowerThirdFrame, createSongRevealGate } from "../shared/lyrics.mjs";
export { lyricFrame } from "../shared/lyrics.mjs";
import { installCountdownSound, type CountdownSound } from "../shared/countdown.mjs";
import {createMediaSynchronizer} from '../shared/media-sync.mjs';

export function StagePage() {
  const state=usePartyState(true), latest=useRef(state);latest.current=state;
  const player=useRef<any>(null),host=useRef<HTMLDivElement>(null),video=useRef<HTMLVideoElement>(null),audio=useRef<HTMLAudioElement>(null);
  const mediaSync=useRef(createMediaSynchronizer());
  const videoAttempt=useRef({entryId:0,generation:0,pending:false,retryAt:0,requestedAt:0});
  const [musicUrl,setMusicUrl]=useState<string|undefined>();
  const musicSource=useRef("");
  const envelope=useRef(createWaitingEnvelope());
  const reveal=useRef(createSongRevealGate());
  const countdownSound=useRef<CountdownSound|null>(null);
  const musicAttempt=useRef({generation:0,pending:false,retryAt:0,aligned:false});
  const playerFault=useRef<string|null>(null),failedVideo=useRef(false);
  const ready=useRef(false),lastMusicSeek=useRef(0),didPlay=useRef(false),lastSyncWarning=useRef(-Infinity);
  const ended=useRef<{id:number;revision:number}|null>(null),[endedEntry,setEndedEntry]=useState<number|null>(null);
  const [enabled,setEnabled]=useState(true);
  const [downloadHelp,setDownloadHelp]=useState(true);
  const [fullscreen,setFullscreen]=useState(!!document.fullscreenElement);
  useEffect(()=>{const changed=()=>setFullscreen(!!document.fullscreenElement);document.addEventListener('fullscreenchange',changed);return()=>document.removeEventListener('fullscreenchange',changed);},[]);
  async function toggleFullscreen(){try{if(document.fullscreenElement)await document.exitFullscreen();else await document.documentElement.requestFullscreen();}catch{setNotice('Podés usar F11 para activar pantalla completa.');}}
  const [blocked,setBlocked]=useState(false),[playerReady,setPlayerReady]=useState(false),[time,setTime]=useState(0),[clock,setClock]=useState(Date.now()),[notice,setNotice]=useState("");
  const enabledRef=useRef(enabled),blockedRef=useRef(blocked);
  const active=state.playback.activeEntry,local=active?.youtubeId.startsWith("local:");
  const song=state.playback.view==="song"&&!!active;
  const preparing=state.playback.view==="preparation"&&!!active;
  const remaining=Math.max(0,(state.playback.transitionAt||0)*1000-Math.min(clock,(state.playback.transitionPausedAt??Infinity)*1000));
  const lyricsReady = active?.preparationStatus === "READY_WITH_LYRICS";
  const canStart=lyricsReady||(state.stage.allowWithoutLyrics&&active?.preparationStatus==="READY_WITHOUT_LYRICS");
  const countdown=preparing&&state.playback.status==="COUNTDOWN"&&!state.playback.transitionPausedAt&&canStart&&remaining>0;
  const seconds=Math.ceil(remaining/1000);
  const youtubeState=player.current?.getPlayerState?.();
  const frameReady=local?(video.current?.readyState??0)>=2:playerReady&&(youtubeState===undefined?didPlay.current:[1,2].includes(youtubeState));
  const faded=reveal.current.sample({entryId:active?.id??null,view:state.playback.view,status:state.playback.status,remainingMs:remaining,fadeMs:state.stage.fadeMs,paused:!!state.playback.transitionPausedAt,ready:song&&!!frameReady,error:!!playerFault.current||failedVideo.current||blocked});
  useEffect(()=>{countdownSound.current=installCountdownSound();return()=>{countdownSound.current?.dispose();};},[]);
  useEffect(()=>{
    countdownSound.current?.sync({active:countdown&&state.connected&&!blocked,entryId:active?.id??null,seconds,remainingMs:remaining,phase:state.playback.status,revision:state.playback.revision,volume:state.stage.countdownBeepVolume});
  },[countdown,seconds,state.connected,blocked,active?.id,state.playback.status,state.playback.revision,state.stage.countdownBeepVolume]);
  function available(error:string|null=null) {
    const fault=error||(blockedRef.current?"El navegador requiere habilitar el audio. Usá ABRIR-STAGE.bat.":latest.current.playback.view==="song"?playerFault.current:null);
    latest.current.report({type:"stage.ready",ready:enabledRef.current&&!fault,error:fault});
  }
  function failPlayback(message:string,permission=false) {
    if(permission){blockedRef.current=true;setBlocked(true);available(message);}
    else {playerFault.current=message;setNotice(message);available();}
  }
  function sync(force=false) {
    const s=latest.current,p=s.playback;
    const native=p.activeEntry?.youtubeId.startsWith("local:");
    if(!p.activeEntry||!ready.current||failedVideo.current||playerFault.current)return;
    if(ended.current?.id===p.activeEntry.id){
      if(ended.current.revision===p.revision)return;
      ended.current=null;setEndedEntry(null);if(host.current)host.current.style.visibility='';if(video.current)video.current.style.visibility='';
    }
    const shouldPlay=s.connected&&!!s.stageId&&enabledRef.current&&!blockedRef.current&&p.view==="song"&&p.status==="PLAYING";
    const target=playbackPosition(p,s.serverNow())/1000;
    const current=native?video.current?.currentTime:player.current?.getCurrentTime?.();
    const playerState=player.current?.getPlayerState?.();
    const decision=mediaSync.current.sample({entryId:p.activeEntry.id,revision:p.revision,targetMs:target*1000,currentMs:Number(current)*1000,nowMs:performance.now(),playing:shouldPlay,canSeek:p.view==='song'&&Number.isFinite(current)&&(!native||!!video.current&&!video.current.seeking),buffering:native?!!video.current&&(video.current.seeking||video.current.readyState<3):playerState===3});
    if(decision.limited&&performance.now()-lastSyncWarning.current>30000){lastSyncWarning.current=performance.now();s.report({type:'stage.sync-warning'});}
    if(decision.seekMs!==null) {
      if(native&&video.current)video.current.currentTime=decision.seekMs/1000;
      else player.current?.seekTo?.(decision.seekMs/1000,true);
    }
    if(native&&video.current) {
      const rate=shouldPlay&&s.stage.smoothSync===true?decision.rate:1;if(Math.abs(video.current.playbackRate-rate)>.001){video.current.preservesPitch=true;video.current.playbackRate=rate;}
      video.current.volume=Math.max(0,Math.min(1,s.stage.songVolume??.8));
      video.current.muted=false;
      if(videoAttempt.current.entryId!==p.activeEntry.id)videoAttempt.current={entryId:p.activeEntry.id,generation:videoAttempt.current.generation+1,pending:false,retryAt:0,requestedAt:0};
      const attempt=videoAttempt.current;
      if(attempt.pending&&performance.now()-attempt.requestedAt>5000){attempt.generation++;attempt.pending=false;attempt.retryAt=performance.now()+1500;video.current.pause();}
      if(shouldPlay&&video.current.paused&&!attempt.pending&&performance.now()>=attempt.retryAt) {
        attempt.pending=true;attempt.requestedAt=performance.now();const own=++attempt.generation;
        const entryId=p.activeEntry.id;
        video.current.play().catch(error=>{
          const latestPlayback=latest.current.playback;
          if(videoAttempt.current!==attempt||own!==attempt.generation||latestPlayback.activeEntry?.id!==entryId||latestPlayback.view!=="song"||latestPlayback.status!=="PLAYING")return;
          attempt.retryAt=performance.now()+1500;
          if(error.name==="NotAllowedError")failPlayback("El navegador requiere habilitar el audio. Usá ABRIR-STAGE.bat.",true);
          else if(error.name!=="AbortError")failPlayback("No se pudo reproducir el video local.");
        }).finally(()=>{if(videoAttempt.current===attempt&&own===attempt.generation)attempt.pending=false;});
      }
      if(!shouldPlay){if(!video.current.paused)video.current.pause();if(attempt.pending){attempt.generation++;attempt.pending=false;}}
    } else if(player.current) {
      const volume=Math.max(0,Math.min(1,s.stage.songVolume??.8))*100;
      if(typeof player.current.getVolume!=='function'||Math.abs(player.current.getVolume()-volume)>.5)player.current.setVolume?.(volume);
      if(enabledRef.current&&p.view==="song")player.current.unMute?.();
      if(shouldPlay&&(force||!didPlay.current))player.current.playVideo?.();
      if(!shouldPlay&&didPlay.current)player.current.pauseVideo?.();
    }
    didPlay.current=shouldPlay;
  }
  function syncMusic(_force=false,gesture=false) {
    const s=latest.current,a=audio.current;
    if(!a)return;
    const selection=waitingTrack(s.playback.waitingMusic,s.serverNow());
    const nextUrl=selection?.track.url||"";
    if(nextUrl!==musicSource.current){
      musicAttempt.current={generation:musicAttempt.current.generation+1,pending:false,retryAt:0,aligned:false};
      a.volume=0;envelope.current.reset();a.pause();musicSource.current=nextUrl;setMusicUrl(nextUrl||undefined);return;
    }
    if(!selection){if(!a.paused)a.pause();return;}
    const showMusic=s.playback.view!=="song";
    const running=enabledRef.current&&!blockedRef.current&&s.connected&&s.stageId&&showMusic&&(gesture||s.playback.waitingMusic?.frozenAtMs==null);
    if(running) {
      if(a.getAttribute("src")!==nextUrl||a.readyState<1)return;
      if(a.duration&&Number.isFinite(a.duration)) {
        const target=Math.min(selection.positionMs/1000,Math.max(0,a.duration-.01));
        if(a.ended&&selection.positionMs/1000>=a.duration-.3)return;
        if(!a.seeking&&(!musicAttempt.current.aligned||(a.readyState>=3&&Math.abs(a.currentTime-target)>1.5&&performance.now()-lastMusicSeek.current>8000))) {
          a.currentTime=target;lastMusicSeek.current=performance.now();musicAttempt.current.aligned=true;
        }
      }
      a.volume=Math.max(0,Math.min(1,s.stage.waitingVolume*envelope.current.sample({playing:true,now:s.serverNow(),phase:s.playback.status,deadlineMs:s.playback.transitionAt===null?null:s.playback.transitionAt*1000,pausedAtMs:s.playback.transitionPausedAt?s.playback.transitionPausedAt*1000:null,fadeInMs:s.stage.waitingFadeInMs,fadeOutMs:s.stage.waitingFadeOutMs})));
      const attempt=musicAttempt.current;
      if(a.paused&&!attempt.pending&&performance.now()>=attempt.retryAt) {
        attempt.pending=true;
        a.play().catch(error=>{
          if(musicAttempt.current!==attempt||latest.current.playback.view==="song"||!latest.current.connected||latest.current.playback.waitingMusic?.frozenAtMs!=null)return;
          if(error.name==="NotAllowedError")failPlayback("El navegador requiere habilitar el audio. Usá ABRIR-STAGE.bat.",true);
          else if(error.name!=="AbortError") {attempt.retryAt=performance.now()+3000;setNotice("Reintentando la música de espera…");}
        }).finally(()=>{attempt.pending=false;});
      }
    } else {
      a.volume=0;envelope.current.reset();if(!a.paused)a.pause();
      // Invalidate an in-flight play rejection when this audio is no longer wanted.
      if(musicAttempt.current.pending)musicAttempt.current={...musicAttempt.current,generation:musicAttempt.current.generation+1,pending:false};
    }
  }
  function activate() {
    enabledRef.current=true;blockedRef.current=false;setEnabled(true);setBlocked(false);setNotice("");
    // This gesture unlocks this browser only. It never changes global transport.
    sync(true);syncMusic(true,true);available();
  }
  function progress(extra:object={}) {
    const s=latest.current;if(!s.stageId||!ready.current||!s.playback.activeEntry)return;
    const native=s.playback.activeEntry.youtubeId.startsWith("local:");
    const pos=native?video.current?.currentTime:player.current?.getCurrentTime?.();
    const duration=native?video.current?.duration:player.current?.getDuration?.();
    s.report({type:"stage.progress",entryId:s.playback.activeEntry.id,revision:s.playback.revision,
      positionMs:s.playback.view==="song"&&Number.isFinite(pos)?Math.round(pos*1000):playbackPosition(s.playback,s.serverNow()),durationMs:Number.isFinite(duration)?Math.round(duration*1000):0,...extra});
  }
  function finishPlayback(){
    const p=latest.current.playback;if(!p.activeEntry||ended.current?.id===p.activeEntry.id)return;
    ended.current={id:p.activeEntry.id,revision:p.revision};setEndedEntry(p.activeEntry.id);
    if(host.current)host.current.style.visibility='hidden';if(video.current)video.current.style.visibility='hidden';
    progress({ended:true});
  }
  useEffect(()=>{
    ready.current=false;setPlayerReady(false);didPlay.current=false;playerFault.current=null;failedVideo.current=false;setNotice("");ended.current=null;setEndedEntry(null);if(host.current)host.current.style.visibility='';if(video.current)video.current.style.visibility='';
    if(!active||local||!host.current)return;
    let disposed=false,autoplayCheck:number|undefined;const target=document.createElement("div");host.current.replaceChildren(target);
    youtubeReady().then(YT=>{
      if(disposed)return;
      player.current=new YT.Player(target,{width:"100%",height:"100%",videoId:active.youtubeId,
        playerVars:{autoplay:0,controls:0,disablekb:1,rel:0,playsinline:1,cc_load_policy:0,iv_load_policy:3,enablejsapi:1,origin:location.origin},
        events:{
          onReady:(event:any)=>{if(disposed)return;event.target.getIframe()?.setAttribute("allow","autoplay; encrypted-media; fullscreen");ready.current=true;setPlayerReady(true);available();sync(true);},
          onApiChange:(event:any)=>{try{event.target.unloadModule("captions");}catch{}},
          onAutoplayBlocked:()=>{
            const p=latest.current.playback;
            if(disposed||failedVideo.current||playerFault.current||p.activeEntry?.id!==active.id||p.view!=="song"||p.status!=="PLAYING")return;
            clearTimeout(autoplayCheck);
            // YouTube can emit this immediately before a conclusive video error.
            autoplayCheck=window.setTimeout(()=>{
              const current=latest.current.playback;
              if(!disposed&&!failedVideo.current&&!playerFault.current&&current.activeEntry?.id===active.id&&current.view==="song"&&current.status==="PLAYING")failPlayback("El navegador requiere habilitar el audio. Usá ABRIR-STAGE.bat.",true);
            },400);
          },
          onError:(event:any)=>{
            const s=latest.current;
            if(disposed||s.playback.activeEntry?.id!==active.id)return;
            clearTimeout(autoplayCheck);
            const code=Number(event.data);
            setNotice("Una pequeña pausa. Enseguida seguimos con más música.");
            if([100,101,150].includes(code)) {
              failedVideo.current=true;ready.current=false;
              s.report({type:"stage.video-error",entryId:active.id,videoId:active.youtubeId,revision:s.playback.revision,code});
            } else failPlayback(code===153?"YouTube no pudo identificar esta ventana. Abrí Stage desde la dirección del servidor.":"Error temporal de YouTube: "+code);
          },
          onStateChange:(event:any)=>{if(!disposed&&latest.current.playback.activeEntry?.id===active.id&&event.data===YT.PlayerState.ENDED)finishPlayback();}
        }});
    }).catch(()=>{if(!disposed)failPlayback("No se pudo conectar con YouTube.");});
    return()=>{disposed=true;clearTimeout(autoplayCheck);ready.current=false;player.current?.destroy?.();player.current=null;};
  },[active?.id,state.stageRetry]);
  useEffect(()=>{if(state.stageId)available();},[state.stageId,enabled,blocked,state.connected,state.playback.view,active?.id,state.stageRetry]);
  useEffect(()=>{sync(true);syncMusic(true);},[state.playback.revision,active?.id,playerReady,enabled,blocked,state.connected,state.stageId]);
  useEffect(()=>{
    if(!state.stageResync)return;
    // Keep waiting music and countdown running across a video resync.
    mediaSync.current.reset();
    sync();syncMusic();
  },[state.stageResync]);
  useEffect(()=>{
    const visual=window.setInterval(()=>{
      const s=latest.current;setClock(s.serverNow());
      const pos=s.playback.activeEntry?.youtubeId.startsWith("local:")?video.current?.currentTime:player.current?.getCurrentTime?.();
      setTime(ready.current&&Number.isFinite(pos)?Math.round(pos*1000):playbackPosition(s.playback,s.serverNow()));
    },80);
    const correction=window.setInterval(()=>{sync();syncMusic();},250);
    const telemetry=window.setInterval(()=>progress(),1000);
    const focus=()=>{sync();syncMusic();};
    window.addEventListener("focus",focus);document.addEventListener("visibilitychange",focus);
    return()=>{clearInterval(visual);clearInterval(correction);clearInterval(telemetry);window.removeEventListener("focus",focus);document.removeEventListener("visibilitychange",focus);if(video.current)video.current.playbackRate=1;if(audio.current){audio.current.volume=0;audio.current.pause();}};
  },[]);
  const segments = active?.lyrics?.segments || [];
  const lyricTime = time - (active?.lyricsOffsetMs || 0) - (active?.lyrics?.globalOffsetMs || 0);
  const manual=active?.lyricsMode==="manual";
  const frame = manual?(segments[active?.lyricsLine??-1]?{index:active!.lyricsLine!,colored:true}:null):lyricFrame(segments, lyricTime, state.stage);
  const banner=song&&state.playback.status==="PLAYING"?lowerThirdFrame(active,playbackPosition(state.playback,clock),state.playback.durationMs,state.stage):null;
  const bannerText=useRef(banner);if(banner)bannerText.current=banner;
  return <main className="stage" data-lower-third={!!banner} data-scene={song?'song':preparing?'preparation':'welcome'}>
    <audio ref={audio} src={musicUrl} preload="auto" onEnded={()=>syncMusic(true)} onLoadedMetadata={()=>syncMusic(true)} onError={() => setNotice("No se pudo reproducir la pista de espera. Revisá la biblioteca en Configuración.")}/>
    <div className={song ? "stage-media" : "stage-media is-hidden"}>{local ? <video ref={video} src={active?.youtubeUrl} playsInline onLoadedMetadata={() => { if (video.current) { video.current.currentTime = playbackPosition(latest.current.playback, latest.current.serverNow()) / 1000; ready.current=true;setPlayerReady(true);sync(true); } }} onEnded={finishPlayback}/> : <div ref={host}/>}</div>
    <section hidden={song} className={"stage-holding"+(song?" is-hidden":"")+(countdown?" is-countdown":"")+(countdown&&seconds<=3?" is-final":"")} aria-hidden={song}>
      <div className="stage-atmosphere" aria-hidden="true">{Array.from({length:10},(_,i)=><i className="stage-light" key={i} style={{"--i":i} as React.CSSProperties}/>)}</div>
      <div className="stage-holding-content" key={preparing?active?.id:"welcome"}>
        <span className="stage-sparkles">✦　♡　✦</span><p className="stage-eyebrow">{preparing?"TU MOMENTO SE ACERCA":"HOY CANTAMOS JUNTOS"}</p>
        <h1 className={!preparing?"stage-welcome-title":undefined}>{preparing?active?.title:<><span className="stage-welcome-prefix">Cumple de </span><span className="stage-welcome-name">Caro</span></>}</h1><h2>{preparing?active?.singer:"Una noche para cantar juntos"}</h2>
        {preparing&&<span className={lyricsReady?"stage-status ready":"stage-status loading"}>{lyricsReady?"Todo listo para cantar":"Preparando tu momento"}</span>}
        <div className="stage-moment"><span className="stage-moment-label">{countdown?"CANTAMOS EN":""}</span>{preparing&&!countdown&&<p className="stage-wait-message">{canStart?"Tu momento está por llegar":"La próxima canción va a ser la tuya"}</p>}</div>
      </div>
      {!preparing&&<div className="stage-qr"><img src={"/api/request-qr?v="+encodeURIComponent(state.stage.requestUrl)} alt="Escaneá para pedir una canción"/><span>Escaneá y elegí tu canción</span></div>}
    </section>
    {countdown&&<div className="stage-countdown"><CountdownNumber seconds={seconds} remainingMs={remaining}/></div>}
    {song && playerReady && segments.length>0 && <LyricsViewport segments={segments} time={lyricTime} frame={frame} preset={state.stage.lyricsPreset} visible={!active?.lyricsHidden} previewMs={manual?Infinity:state.stage.previewMs}/>}
    <aside className={"stage-lower-third"+(banner?" is-visible":"")} data-phase={bannerText.current?.phase} aria-label="Canción y artista" aria-hidden={!banner}><span className="stage-song-label">{bannerText.current?.phase==='outro'?'ESTÁS ESCUCHANDO':'AHORA SUENA'}</span><div className="stage-song-strip"><span className="stage-song-bars" aria-hidden="true"><i/><i/><i/><i/></span><div className="stage-song-copy"><strong className="stage-song-title">{bannerText.current?.title}</strong>{bannerText.current?.artist&&<span className="stage-song-artist">{bannerText.current.artist}</span>}</div></div></aside>
    {song&&endedEntry===active?.id&&<div className="stage-ended-curtain" aria-hidden="true"/>}
    <div className={faded ? "stage-fade visible" : "stage-fade"} style={{transitionDuration:state.stage.fadeMs+"ms"}}/>
    {(!enabled || blocked) && <div className="stage-activation"><button onClick={activate}>{blocked ? "Habilitar reproducción con audio" : "Activar pantalla y audio"}</button><p>Una vez y seguimos cantando.</p></div>}
    {!state.connected && <div className="stage-notice">Sin conexión · recuperando la sesión…</div>}
    {downloadHelp&&<aside className="stage-download-help" aria-label="Instalar SingUp Stage">
      <strong>Usá SingUp Stage en esta PC</strong>
      <p>Descargá el programa para reproducir YouTube con tu cuenta y controlar esta pantalla desde Admin.</p>
      <a className="stage-download-primary" href="/api/stage/launcher" download="SingUp_stage.exe">Descargar SingUp_stage.exe</a>
      <p>Abrí el ejecutable, ingresá esta dirección y elegí iniciar Stage:</p>
      <label htmlFor="stage-server-address">Dirección del servidor</label><input id="stage-server-address" readOnly value={window.location.origin} onFocus={event=>event.currentTarget.select()}/>
      <p className="stage-download-note">Para Windows. No necesitás copiar el proyecto a esta PC.</p>
      <button type="button" onClick={()=>setDownloadHelp(false)}>Cerrar ayuda</button>
    </aside>}
    <div className="stage-tools"><a href="/api/stage/launcher" download="SingUp_stage.exe">Descargar Stage</a><button type="button" aria-pressed={fullscreen} onClick={toggleFullscreen}>{fullscreen?'Salir de pantalla completa':'Pantalla completa'}</button></div>
    {notice && <button className="stage-notice" onClick={() => setNotice("")}>{notice} ×</button>}
  </main>;
}
