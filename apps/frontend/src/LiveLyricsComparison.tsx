import {memo,useCallback,useEffect,useLayoutEffect,useRef,useState} from 'react';
import type {AppState,QueueEntry,StageSettings} from './types';
import type {Choice} from './lyricsSources';
import {playbackPosition} from './useState';
import {lyricFrame} from '../shared/lyrics.mjs';
import {useLyricsIdleResume} from './useLyricsIdleResume';
import {LyricsTimeControl} from './LyricsTimeControl';

const stamp=(ms:number)=>Math.floor(Math.max(0,ms)/60000)+':'+String(Math.floor(Math.max(0,ms)/1000)%60).padStart(2,'0');
const timed=(option:Choice)=>option.lyrics.timingPrecision!=='none'&&option.lyrics.segments.some(row=>row.endMs>row.startMs);
const SourceCard=memo(function SourceCard({option,index,colored,follow,selected,pending,canSync,onApply,onManualScroll}:{option:Choice;index:number;colored:boolean;follow:boolean;selected:boolean;pending:boolean;canSync:boolean;onApply:(key:string,lineIndex?:number)=>void;onManualScroll:()=>void}){
  const viewport=useRef<HTMLDivElement>(null),track=useRef<HTMLDivElement>(null),previous=useRef(-1);
  useLayoutEffect(()=>{
    const view=viewport.current,row=track.current?.children[index] as HTMLElement|undefined;
    if(follow&&view&&row){view.scrollTo({top:Math.max(0,row.offsetTop-view.clientHeight*.3),behavior:previous.current>=0&&index===previous.current+1?'smooth':'instant'});}
    previous.current=index;
  },[index,follow,option.lyrics.segments]);
  return <article data-source={option.key} className={'ops-live-source'+(selected?' is-applied':'')} aria-label={option.label}>
    <header><h3>{option.label}</h3><div><span className={'ops-badge '+(selected?'ops-tone-success':'')}>{selected?'Fuente actual':timed(option)?'Con tiempos':'Sin tiempos · manual'}</span>{option.coverage!==undefined&&<span className="ops-live-coverage">{option.coverage}% de cobertura</span>}</div></header>
    <div className="ops-live-viewport" ref={viewport} onPointerDown={onManualScroll} onWheel={onManualScroll} onTouchMove={onManualScroll} onKeyDown={e=>{if(['ArrowUp','ArrowDown','PageUp','PageDown','Home','End',' '].includes(e.key))onManualScroll();}} tabIndex={0} aria-label={'Letra completa de '+option.label}><div className="ops-live-track" ref={track}>{option.lyrics.segments.map((row,i)=><button type="button" key={row.id} disabled={pending||!canSync||option.playable===false} title={timed(option)?'Usar esta fuente y sincronizar esta línea ahora; sigue automático':'Usar esta fuente y mostrar esta línea en manual'} aria-label={'Usar línea '+(i+1)+' de '+option.label+': '+row.text} aria-current={i===index?'true':undefined} className={i===index?(colored?'is-current is-singing':'is-current'):i<index?'is-past':''} onClick={()=>onApply(option.key,i)}><time>{timed(option)?stamp(row.startMs):String(i+1).padStart(2,'0')}</time><span>{row.text}</span></button>)}</div></div>
    <footer><button type="button" className={selected?'':'ops-primary'} disabled={pending||selected||option.playable===false} onClick={()=>onApply(option.key)}>{selected?'Aplicada':'Aplicar esta fuente'}</button>{!timed(option)&&<small>El texto sin tiempos se controla manualmente.</small>}</footer>
  </article>;
});

export function LiveLyricsComparison({entry,playback,settings,serverNow,connected,options,selectedKey,pending,onApply}:{entry:QueueEntry;playback:AppState['playback'];settings:StageSettings;serverNow:()=>number;connected:boolean;options:Choice[];selectedKey:string|null;pending:boolean;onApply:(key:string,lineIndex?:number)=>void}){
  const sameVideo=playback.activeEntry?.id===entry.id;
  const [followVideo,setFollowVideo]=useState(sameVideo),[cursor,setCursor]=useState(0),[autoScroll,setAutoScroll]=useState(true),[useOffset,setUseOffset]=useState(true);
  const [,tick]=useState(0),lastPosition=useRef(playback.positionMs);
  const [filter,setFilter]=useState('');
  const grid=useRef<HTMLDivElement>(null);
  const visible=options.filter(option=>option.label.toLocaleLowerCase().includes(filter.toLocaleLowerCase()));
  function focusSource(key:string){const cards=Array.from(grid.current?.children||[]) as HTMLElement[],card=cards.find(item=>item.dataset.source===key);if(card&&grid.current)grid.current.scrollTo({left:card.offsetLeft-grid.current.offsetLeft,behavior:'smooth'});}
  const choose=useCallback((key:string,lineIndex?:number)=>{if(lineIndex!==undefined){setAutoScroll(true);setFollowVideo(true);}onApply(key,lineIndex);},[onApply]);
  const idle=useLyricsIdleResume(()=>{setAutoScroll(true);if(sameVideo)setFollowVideo(true);},entry.id);
  const manualScroll=useCallback(()=>setAutoScroll(false),[]);
  useEffect(()=>{if(!sameVideo||!followVideo||!connected||playback.status!=='PLAYING')return;const timer=setInterval(()=>tick(value=>value+1),100);return()=>clearInterval(timer);},[sameVideo,followVideo,connected,playback.status]);
  if(connected)lastPosition.current=playbackPosition(playback,serverNow());
  const position=followVideo&&sameVideo?lastPosition.current:cursor;
  const max=Math.max(1000,sameVideo?playback.durationMs:0,position,options.reduce((end,option)=>option.lyrics.segments.reduce((value,row)=>Math.max(value,row.endMs+(option.lyrics.globalOffsetMs||0)+(useOffset?entry.lyricsOffsetMs:0)),end),0));
  const offset=useOffset?entry.lyricsOffsetMs:0;
  function preview(time:number){setCursor(time);setFollowVideo(false);setAutoScroll(true);}
  function followPlayback(){setFollowVideo(true);setAutoScroll(true);}
  return <section className="ops-live-comparison" aria-label="Comparación de letras en vivo" {...idle.events}>
    <div className="ops-live-toolbar"><div><h3>{options.length} fuentes · un mismo reloj</h3><p>Comparar no cambia la letra de Stage. Aplicá una fuente cuando encuentres la mejor.</p></div><span className={'ops-badge '+(sameVideo&&followVideo?'ops-tone-success':'')}>{!connected?'Sin conexión':sameVideo&&followVideo?playback.status==='PLAYING'?'Video en reproducción':'Video en pausa':'Vista previa independiente'}</span></div>
    <LyricsTimeControl entryId={entry.id} playback={playback} connected={connected} sameVideo={sameVideo} following={followVideo} position={position} previewMax={max} onPreview={preview} onFollow={followPlayback}/>
    <div className="ops-live-options"><label className="ops-check"><input type="checkbox" checked={autoScroll} onChange={e=>setAutoScroll(e.target.checked)}/>Desplazar automáticamente</label><label className="ops-check"><input type="checkbox" checked={useOffset} onChange={e=>setUseOffset(e.target.checked)}/>Usar desfase actual ({(entry.lyricsOffsetMs/1000).toFixed(3).replace('.',',')} s)</label></div>
    {!sameVideo&&<p className="ops-source-warning">Este pedido no es el video actual. Usá el control de tiempo para comparar sus fuentes sin mover la reproducción.</p>}
    <div className="ops-source-navigator"><input type="search" aria-label="Filtrar fuentes de letras" placeholder="Filtrar fuentes…" value={filter} onChange={e=>setFilter(e.target.value)}/><div aria-label="Ir a una fuente">{visible.map(option=><button type="button" key={option.key} aria-pressed={option.key===selectedKey} onClick={()=>focusSource(option.key)}>{option.key===selectedKey?'● ':''}{option.label}</button>)}</div></div>
    <p className="ops-note">Clic en un verso: elige esa fuente y sincroniza la línea; sigue automático. Sin tiempos: manual. La vista retoma el seguimiento tras 10 s.</p>
    <div className="ops-live-grid" ref={grid}>{visible.map(option=>{const frame=sameVideo&&followVideo&&entry.lyricsMode==='manual'&&selectedKey===option.key?{index:entry.lyricsLine??-1,colored:true}:timed(option)?lyricFrame(option.lyrics.segments,position-offset-(option.lyrics.globalOffsetMs||0),settings):null;return <SourceCard key={option.key} option={option} index={frame?.index??-1} colored={frame?.colored??false} follow={autoScroll} selected={selectedKey===option.key} pending={pending||!connected} canSync={sameVideo&&connected} onApply={choose} onManualScroll={manualScroll}/>;})}</div>
    {!visible.length&&<p className="ops-note">No hay fuentes que coincidan con el filtro.</p>}
  </section>;
}
