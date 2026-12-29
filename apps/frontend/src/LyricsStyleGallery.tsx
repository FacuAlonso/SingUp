import {useEffect,useRef,useState} from 'react';
import type {LyricsPreset} from './types';
import {defaults} from './types';
import {LyricsViewport} from './LyricsViewport';
import {lyricFrame} from '../shared/lyrics.mjs';
import {lyricsStyles,prioritizedLyricsStyles,largeLyricsPresets} from './lyricsStyles';
import {useFavoriteLyricsStyles} from './useFavoriteLyricsStyles';
import './stage.css';
import './stage-polish.css';
import './lyrics-styles.css';

const sample=[{id:'one',text:'Esta noche vamos a brillar',startMs:1000,endMs:3000},{id:'two',text:'Cantá conmigo una vez más',startMs:3000,endMs:5000},{id:'three',text:'Que la música nos lleve',startMs:5000,endMs:7000}];
export function StylePreview({preset,running}:{preset:LyricsPreset;running:boolean}){
  const [time,setTime]=useState(1500);
  useEffect(()=>{setTime(1500);if(!running)return;const start=performance.now();const timer=setInterval(()=>setTime(1000+(performance.now()-start)%5700),80);return()=>clearInterval(timer);},[running]);
  const frame=lyricFrame(sample,time,defaults)||{index:0,colored:false};
  return <div className="stage ops-style-demo" data-animated={running} aria-hidden="true"><div className="ops-style-backdrop"/><LyricsViewport segments={sample} time={time} frame={frame} preset={preset} previewMs={defaults.previewMs}/><span className="ops-style-live">{running?'Vista animada':'Vista previa'}</span></div>;
}
export function LyricsStyleCard({style,selected,running,disabled,favorite,onChoose,onHover,onFavorite,label}:{style:(typeof lyricsStyles)[number];selected:boolean;running:boolean;disabled:boolean;favorite:boolean;onChoose:()=>void;onHover:(value:LyricsPreset|null)=>void;onFavorite:()=>void;label?:string}){
  return <article className="ops-style-item" onMouseEnter={()=>onHover(style.key)} onMouseLeave={()=>onHover(null)} onFocusCapture={()=>onHover(style.key)} onBlurCapture={event=>{if(!event.currentTarget.contains(event.relatedTarget as Node|null))onHover(null);}}>
    <button type="button" className="ops-style-card" disabled={disabled} aria-label={label||'Estilo '+style.name} aria-pressed={selected} onClick={onChoose}><StylePreview preset={style.key} running={running}/><span className="ops-style-caption"><strong>{style.name}{selected?' ✓':''}</strong><small>{style.detail}</small></span></button>
    <button type="button" className="ops-style-favorite" aria-label={(favorite?'Quitar ':'Agregar ')+style.name+(favorite?' de favoritos':' a favoritos')} aria-pressed={favorite} title={favorite?'Quitar de favoritos':'Guardar en favoritos'} onClick={onFavorite}>{favorite?'★':'☆'}</button>
  </article>;
}
export function LyricsStyleGallery({value,title,onChoose,onClose,liveApply=true}:{value:LyricsPreset;title:string;onChoose:(value:LyricsPreset)=>Promise<boolean>;onClose:()=>void;liveApply?:boolean}){
  const dialog=useRef<HTMLDialogElement>(null),lock=useRef(false);
  const [selected,setSelected]=useState(value),[hover,setHover]=useState<LyricsPreset|null>(null),[group,setGroup]=useState('Todos'),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const {favorites,toggle,warning}=useFavoriteLyricsStyles();
  const visible=prioritizedLyricsStyles.filter(style=>group==='Todos'||(group==='Grandes'?largeLyricsPresets.includes(style.key):group==='Favoritos'?favorites.includes(style.key):style.group===group));
  useEffect(()=>{const overflow=document.body.style.overflow;document.body.style.overflow='hidden';dialog.current?.showModal();return()=>{document.body.style.overflow=overflow;dialog.current?.close();};},[]);
  useEffect(()=>setSelected(value),[value]);
  const effective=selected;
  async function apply(next:LyricsPreset,close:boolean){
    if(lock.current)return;lock.current=true;setBusy(true);setError('');
    try{if(await onChoose(next)){setSelected(next);if(close)onClose();}}catch(e){setError((e as Error).message);}finally{lock.current=false;setBusy(false);}
  }
  return <dialog ref={dialog} className="ops-card ops-style-gallery" aria-labelledby="style-gallery-title" onCancel={onClose}>
    <header><div><span className="ops-kicker">ESTILO GLOBAL / TODAS LAS CANCIONES</span><h2 id="style-gallery-title">{title}</h2><p>{liveApply?'Tocá una tarjeta para aplicar el estilo en vivo a Stage. Pasá el mouse para ver la animación de ejemplo.':'Pasá el mouse o enfocá una tarjeta para ver su animación. Elegí y aplicá cuando quieras.'}</p></div><button type="button" onClick={onClose} aria-label="Cerrar estilos de letras">Cerrar ×</button></header>
    <div className="ops-style-filters" aria-label="Familias de estilos">{['Todos','Grandes','Favoritos','Resplandor','Videoclip','Épicos','Energéticos','Suaves','Clásicos'].map(item=><button type="button" key={item} aria-label={item==='Favoritos'?'Ver estilos favoritos':undefined} aria-pressed={group===item} onClick={()=>setGroup(item)}>{item==='Favoritos'?'★ Favoritos ('+favorites.length+')':item}</button>)}</div>
    {warning&&<p className="ops-favorite-note" role="status">{warning}</p>}
    <div className="ops-style-grid">{visible.map(style=><LyricsStyleCard key={style.key} style={style} selected={effective===style.key} running={hover===style.key} disabled={busy} favorite={favorites.includes(style.key)} onHover={setHover} onFavorite={()=>toggle(style.key)} onChoose={()=>liveApply?void apply(style.key,false):setSelected(style.key)}/>)}</div>
    {!visible.length&&<p className="ops-favorite-empty">Todavía no tenés favoritos. Tocá ☆ en los estilos que te gusten.</p>}
    <footer>{error&&<p className="ops-error" role="alert">{error}</p>}<div><span>{busy?'Aplicando…':liveApply?'En Stage: '+(lyricsStyles.find(style=>style.key===effective)?.name||effective):lyricsStyles.find(style=>style.key===selected)?.name}</span><button type="button" className="ops-primary" disabled={busy} onClick={()=>liveApply?onClose():void apply(selected,true)}>{busy?'Aplicando…':liveApply?'Listo':'Aplicar estilo'}</button></div></footer>
  </dialog>;
}
