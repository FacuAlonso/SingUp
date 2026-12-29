import {useEffect,useRef,useState} from 'react';
import {sendCommand} from './api';
import type {AppState} from './types';

const stamp=(ms:number)=>Math.floor(Math.max(0,ms)/60000)+':'+String(Math.floor(Math.max(0,ms)/1000)%60).padStart(2,'0');
const navigation=['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Home','End','PageUp','PageDown'];

export function LyricsTimeControl({entryId,playback,connected,sameVideo,following,position,previewMax,onPreview,onFollow}:{entryId:number;playback:AppState['playback'];connected:boolean;sameVideo:boolean;following:boolean;position:number;previewMax:number;onPreview:(time:number)=>void;onFollow:()=>void}){
  const [draft,setDraft]=useState<number|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const [mode,setMode]=useState(sameVideo?'video':'preview');
  const target=useRef<number|null>(null),gesture=useRef<{entryId:number;revision:number}|null>(null),lock=useRef(false);
  const real=mode==='video'&&sameVideo,max=real?(playback.durationMs||previewMax):previewMax;
  const latest=useRef({entryId,connected,sameVideo,real});latest.current={entryId,connected,sameVideo,real};
  const value=Math.max(0,Math.min(max,Math.round(draft??position)));
  function reset(){target.current=null;gesture.current=null;setDraft(null);}
  useEffect(()=>{reset();setError('');},[entryId,real]);
  function start(){if(!gesture.current)gesture.current={entryId,revision:playback.revision};}
  async function commit(){
    const time=target.current,started=gesture.current,state=latest.current;
    if(time===null||lock.current)return;
    target.current=null;gesture.current=null;
    if(!state.connected||!state.sameVideo||!state.real||started?.entryId!==state.entryId){setDraft(null);return;}
    lock.current=true;setBusy(true);setError('');
    try{await sendCommand('seek',time,started.revision);onFollow();}
    catch(e){setError((e as Error).message);}
    finally{lock.current=false;setBusy(false);setDraft(null);}
  }
  return <>
    <div className="ops-live-clock-mode"><select aria-label="Modo de la barra de tiempo" value={real?'video':'preview'} disabled={busy} onChange={event=>{reset();setError('');setMode(event.target.value);if(event.target.value==='video')onFollow();else onPreview(position);}}><option value="video" disabled={!sameVideo}>Video · controla Stage</option><option value="preview">Vista previa · sólo letras</option></select><span>{real?'El cambio se aplica a todos los Stages':'No cambia la reproducción'}</span></div>
    <div className="ops-live-clock"><strong>{stamp(value)}</strong><input type="range" min="0" max={Math.ceil(max)} step="100" value={value} disabled={busy||(real&&!connected)} aria-label="Tiempo de comparación de letras" aria-valuetext={stamp(value)+(real?' · posición del video en Stage':' · vista previa de letras')} onPointerDown={()=>{if(real)start();}} onChange={event=>{const time=Number(event.target.value);if(real){start();target.current=time;setDraft(time);}else onPreview(time);}} onPointerUp={()=>{if(real)void commit();}} onPointerCancel={reset} onKeyDown={event=>{if(event.key==='Escape'){event.preventDefault();reset();}else if(real&&navigation.includes(event.key))start();}} onKeyUp={event=>{if(real&&navigation.includes(event.key))void commit();}} onBlur={()=>{if(real)void commit();}}/><span>{stamp(max)}</span><button type="button" disabled={!sameVideo||busy} aria-pressed={sameVideo&&following} onClick={()=>{reset();setMode('video');onFollow();}}>Seguir video</button></div>
    <p className="ops-note ops-preview-help">{real?'Arrastrá y soltá para adelantar o retroceder el video. Conserva el estado de pausa o reproducción.':'La barra recorre las letras sin mover el video. Seguir video vuelve al tiempo real.'}</p>
    {error&&<p className="ops-error" role="alert">{error}</p>}
  </>;
}
