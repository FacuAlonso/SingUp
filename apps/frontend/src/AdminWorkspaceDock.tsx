import {useEffect,useRef,useState,type CSSProperties} from 'react';
import {api} from './api';
import {usePartyState} from './useState';
import {defaultLayout,layoutKey,layoutPresets,panelNames,parseAdminLayout,type AdminLayout,type AdminPanel} from './adminLayout';
import {WorkspaceSplitHandle,WorkspaceWidthHandle} from './WorkspaceResizeHandle';
import {ManualLyricsControl} from './ManualLyricsControl';
import {LyricsSyncPanel} from './LyricsSyncPanel';
import {LyricsSources} from './lyricsSources';
import {WaitingVolumeFader} from './WaitingVolumeFader';
import {LyricsStyleCard} from './LyricsStyleGallery';
import {useFavoriteLyricsStyles} from './useFavoriteLyricsStyles';
import {lyricsStyles,prioritizedLyricsStyles} from './lyricsStyles';
import type {LyricsPreset} from './types';

export function useAdminLayout(){
  const [layout,setLayout]=useState<AdminLayout>(()=>{try{return parseAdminLayout(JSON.parse(sessionStorage.getItem(layoutKey)||localStorage.getItem(layoutKey+'-default')||'null'));}catch{return parseAdminLayout(null);}});
  useEffect(()=>{try{sessionStorage.setItem(layoutKey,JSON.stringify(layout));}catch{}},[layout]);
  return [layout,(next:AdminLayout)=>setLayout(parseAdminLayout(next))] as const;
}

export function AdminLayoutDialog({layout,onChange,onClose}:{layout:AdminLayout;onChange:(value:AdminLayout)=>void;onClose:()=>void}){
  const dialog=useRef<HTMLDialogElement>(null),[message,setMessage]=useState('');
  useEffect(()=>{dialog.current?.showModal();return()=>dialog.current?.close();},[]);
  return <dialog ref={dialog} className="ops-card ops-layout-dialog" aria-labelledby="workspace-layout-title" onCancel={onClose}>
    <header><div><span className="ops-kicker">TU ESPACIO DE TRABAJO</span><h2 id="workspace-layout-title">Personalizar paneles</h2></div><button onClick={onClose} aria-label="Cerrar personalización">Cerrar ×</button></header>
    <p>Reproductor y cola siempre a mano. Elegí qué necesitás en esta ventana; las otras ventanas no cambian.</p>
    <div className="ops-layout-presets">{layoutPresets.map(preset=><button key={preset.name} onClick={()=>onChange({...layout,panels:[...preset.panels]})}>{preset.name}</button>)}</div>
    {[0,1].map(index=><label key={index}>Panel {index+1}<select aria-label={'Contenido del panel '+(index+1)} value={layout.panels[index]} onChange={e=>{const panels=[...layout.panels] as AdminLayout['panels'];panels[index]=e.target.value as AdminPanel;onChange({...layout,panels});}}>{Object.entries(panelNames).map(([key,name])=><option key={key} value={key} disabled={key!=='none'&&layout.panels[1-index]===key}>{name}</option>)}</select></label>)}
    <label>Distribución<select aria-label="Distribución de paneles" value={layout.direction} onChange={e=>onChange({...layout,direction:e.target.value as AdminLayout['direction']})}><option value="auto">Adaptable al espacio</option><option value="columns">Lado a lado</option><option value="rows">Uno arriba del otro</option></select></label>
    <label>Ancho del área derecha <output>{layout.width} px</output><input aria-label="Ancho del área derecha" type="range" min="280" max="1200" step="10" value={layout.width} onChange={e=>onChange({...layout,width:Number(e.target.value)})}/></label>
    <label>Espacio del primer panel <output>{Math.round(layout.split*100)}%</output><input aria-label="Espacio del primer panel" type="range" min="25" max="80" step="1" value={Math.round(layout.split*100)} onChange={e=>onChange({...layout,split:Number(e.target.value)/100})}/></label>
    <p className="ops-note">También podés arrastrar los separadores. Si no hay espacio, los paneles se apilan automáticamente. La distribución se recuerda al recargar esta ventana.</p>
    {message&&<p role="status" className="ops-success">{message}</p>}
    <footer><button onClick={()=>onChange({...defaultLayout,panels:[...defaultLayout.panels]})}>Restablecer</button><button onClick={()=>{try{localStorage.setItem(layoutKey+'-default',JSON.stringify(layout));setMessage('Guardado para nuevas ventanas. Las que ya están abiertas conservan su distribución.');}catch{setMessage('El navegador no permitió guardar la distribución.');}}}>Usar en nuevas ventanas</button><button className="ops-primary" onClick={onClose}>Listo</button></footer>
  </dialog>;
}

function DockStyles({value,connected,onGallery}:{value:LyricsPreset;connected:boolean;onGallery:()=>void}){
  const [hover,setHover]=useState<LyricsPreset|null>(null),[query,setQuery]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const [onlyFavorites,setOnlyFavorites]=useState(false),{favorites,toggle,warning}=useFavoriteLyricsStyles();
  const visible=prioritizedLyricsStyles.filter(style=>(!onlyFavorites||favorites.includes(style.key))&&style.name.toLocaleLowerCase().includes(query.toLocaleLowerCase()));
  async function apply(lyricsPreset:LyricsPreset){if(busy)return;setBusy(true);setError('');try{await api('/stage-settings',{method:'PATCH',body:JSON.stringify({lyricsPreset})});}catch(e){setError((e as Error).message);}finally{setBusy(false);}}
  return <section className="ops-dock-styles" aria-label="Estilos de letras en vivo"><div className="ops-dock-content-heading"><strong>Estilo global</strong><button onClick={onGallery}>Abrir galería</button></div>
    <div className="ops-dock-style-filters"><button aria-pressed={!onlyFavorites} onClick={()=>setOnlyFavorites(false)}>Todos</button><button aria-label="Ver estilos favoritos" aria-pressed={onlyFavorites} onClick={()=>setOnlyFavorites(true)}>★ Favoritos ({favorites.length})</button></div>
    <input type="search" aria-label="Filtrar estilos del panel" placeholder="Buscar estilo…" value={query} onChange={e=>setQuery(e.target.value)}/>
    {warning&&<p className="ops-note" role="status">{warning}</p>}{error&&<p className="ops-error" role="alert">{error}</p>}
    <div className="ops-dock-style-grid">{visible.map(style=><LyricsStyleCard key={style.key} style={style} selected={style.key===value} running={hover===style.key} disabled={busy||!connected} favorite={favorites.includes(style.key)} onHover={setHover} onFavorite={()=>toggle(style.key)} label={'Aplicar estilo '+style.name} onChoose={()=>void apply(style.key)}/>)}</div>
    {!visible.length&&<p className="ops-favorite-empty">{onlyFavorites&&!favorites.length?'Todavía no tenés favoritos. Tocá ☆ en los estilos que te gusten.':'No hay estilos que coincidan con esta búsqueda.'}</p>}
  </section>;
}

function DockAudio({state}:{state:ReturnType<typeof usePartyState>}){
  const [song,setSong]=useState(Math.round(state.stage.songVolume*100)),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const dragging=useRef(false),lock=useRef(false),applied=useRef(state.stage.songVolume);
  useEffect(()=>{if(!dragging.current&&!lock.current){setSong(Math.round(state.stage.songVolume*100));applied.current=state.stage.songVolume;}},[state.stage.songVolume]);
  async function apply(value:number){if(lock.current||value===applied.current)return;lock.current=true;setBusy(true);setError('');try{await api('/stage-settings',{method:'PATCH',body:JSON.stringify({songVolume:value})});applied.current=value;}catch(e){setError((e as Error).message);}finally{lock.current=false;setBusy(false);}}
  return <section className="ops-dock-audio" aria-label="Música y volumen"><h3>Audio en vivo</h3><label htmlFor="dock-song-volume">Canciones <output>{song}%</output></label><input id="dock-song-volume" aria-label="Volumen de canciones en panel" type="range" min="0" max="100" step="1" value={song} disabled={busy||!state.connected} onChange={e=>setSong(Number(e.target.value))} onPointerDown={()=>{dragging.current=true;}} onPointerUp={e=>{dragging.current=false;void apply(Number(e.currentTarget.value)/100);}} onPointerCancel={()=>{dragging.current=false;setSong(Math.round(state.stage.songVolume*100));}} onKeyUp={e=>{if(['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Home','End','PageUp','PageDown'].includes(e.key))void apply(Number(e.currentTarget.value)/100);}} onBlur={()=>{dragging.current=false;void apply(song/100);}}/><p className="ops-note">Se aplica al soltar. 80% deja margen de nivel.</p><WaitingVolumeFader volume={state.stage.waitingVolume} id="dock-waiting-volume" label="Volumen de espera en panel"/>{error&&<p role="alert" className="ops-error">{error}</p>}<h3>Biblioteca de espera</h3><p className="ops-note">Pistas de la carpeta waiting-music.</p><ul>{state.playback.waitingMusic?.tracks.map(track=><li key={track.id}>{track.title}</li>)}</ul>{!state.playback.waitingMusic?.tracks.length&&<p className="ops-note">No hay pistas disponibles.</p>}</section>;
}

export function AdminWorkspaceDock({layout,onChange,state,position,onSources,onGallery,onCustomize}:{layout:AdminLayout;onChange:(value:AdminLayout)=>void;state:ReturnType<typeof usePartyState>;position:number;onSources:(live:boolean)=>void;onGallery:()=>void;onCustomize:()=>void}){
  const entry=state.playback.activeEntry,panels=layout.panels.map((type,index)=>({type,index})).filter(panel=>panel.type!=='none');
  if(!panels.length)return null;
  return <><WorkspaceWidthHandle width={layout.width} onChange={width=>onChange({...layout,width})}/><aside className="ops-admin-dock" aria-label="Paneles personalizables">
    <header className="ops-dock-toolbar"><span>Esta ventana</span><button aria-label="Opciones de estos paneles" onClick={onCustomize}>Personalizar paneles</button><button aria-label="Ocultar todos los paneles" title="Usar todo el espacio para la cola" onClick={()=>onChange({...layout,panels:['none','none']})}>×</button></header>
    <div className="ops-dock-slots" data-direction={layout.direction} data-count={panels.length} style={{'--ops-dock-first':layout.split+'fr','--ops-dock-last':(1-layout.split)+'fr'} as CSSProperties}>
      {panels.map(({type,index},order)=><div className="ops-dock-slot-group" key={index}>
        {order>0&&<WorkspaceSplitHandle layout={layout} onChange={split=>onChange({...layout,split})}/>}
        <section className="ops-dock-slot" data-panel={type} aria-label={'Panel '+(index+1)+': '+panelNames[type]}>
          <header className="ops-dock-slot-heading"><select aria-label={'Contenido rápido del panel '+(index+1)} value={type} onChange={e=>{const next=[...layout.panels] as AdminLayout['panels'];next[index]=e.target.value as AdminPanel;onChange({...layout,panels:next});}}>{Object.entries(panelNames).map(([key,name])=><option key={key} value={key} disabled={key!=='none'&&layout.panels[1-index]===key}>{name}</option>)}</select><button aria-label={'Ocultar panel '+(index+1)} title="Ocultar este panel" onClick={()=>{const next=[...layout.panels] as AdminLayout['panels'];next[index]='none';onChange({...layout,panels:next});}}>×</button></header>
          <div className="ops-dock-slot-content">
            {type==='lyrics'&&<section id="ops-lyrics-section" className="ops-card ops-lyrics-panel" aria-label="Letras en vivo"><div className="ops-lyrics-header"><h2>Letras</h2><button aria-label="Comparar y elegir fuente" disabled={!entry} onClick={()=>onSources(false)}>Fuentes</button></div><div className="ops-lyrics-scroll"><ManualLyricsControl entry={entry} position={position} config={state.stage}/></div><footer className="ops-lyrics-footer"><span>Fuente: <strong>{entry?.lyricsSelection?.label||'Sin comparar'}</strong></span></footer></section>}
            {type==='sync'&&<LyricsSyncPanel entry={entry} connected={state.connected} visibility={false}><button className="ops-style-current-button" disabled={!state.connected} onClick={onGallery}>Estilo: {lyricsStyles.find(style=>style.key===state.stage.lyricsPreset)?.name} · Ver galería</button><button disabled={!entry} onClick={()=>onSources(true)}>Comparar letras</button></LyricsSyncPanel>}
            {type==='style'&&<DockStyles value={state.stage.lyricsPreset} connected={state.connected} onGallery={onGallery}/>}
            {type==='audio'&&<DockAudio state={state}/>}
            {type==='sources'&&(entry?<LyricsSources key={entry.id} embedded entry={entry} playback={state.playback} settings={state.stage} serverNow={state.serverNow} connected={state.connected} onClose={()=>{}}/>:<p className="ops-note">Las fuentes aparecerán al seleccionar una canción.</p>)}
          </div>
        </section>
      </div>)}
    </div>
  </aside></>;
}
