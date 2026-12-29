import {useEffect,useRef,useState} from 'react';
import {api} from './api';
import type {QueueEntry,StageSettings} from './types';
import {lyricFrame} from '../shared/lyrics.mjs';
import {useLyricsIdleResume} from './useLyricsIdleResume';
export function ManualLyricsControl({entry,position,config}:{entry:QueueEntry|null;position:number;config:StageSettings}){
  const [busy,setBusy]=useState(false),[error,setError]=useState(''),[follow,setFollow]=useState(true);
  const [clickMode,setClickMode]=useState(entry?.lyricsMode==='manual'?'select':'sync'),[success,setSuccess]=useState('');
  const [query,setQuery]=useState('');
  const idle=useLyricsIdleResume(()=>{setFollow(true);setQuery('');},entry?.id);
  useEffect(()=>{setSuccess('');setError('');setFollow(true);setQuery('');setClickMode(entry?.lyricsMode==='manual'?'select':'sync');},[entry?.id]);
  const [local,setLocal]=useState<QueueEntry|null>(entry),lock=useRef(false),selected=useRef<HTMLButtonElement>(null),currentId=useRef(entry?.id);currentId.current=entry?.id;
  useEffect(()=>setLocal(current=>current?.id===entry?.id&&(current?.lyricsRevision??0)>(entry?.lyricsRevision??0)?current:entry),[entry?.id,entry?.lyricsRevision,entry?.lyrics]);
  const item=local?.id===entry?.id&&(local?.lyricsRevision??0)>=(entry?.lyricsRevision??0)?local:entry;
  const rows=item?.lyrics?.segments||[],manual=item?.lyricsMode==='manual';
  const time=position-(item?.lyricsOffsetMs||0)-(item?.lyrics?.globalOffsetMs||0);
  const index=manual?(item?.lyricsLine??-1):(lyricFrame(rows,time,config)?.index??-1);
  const timed=item?.lyrics?.timingPrecision!=='none';
  function stepLine(delta:number){if(manual||!timed){void control(delta<0?'previous':'next');return;}const cursor=index>=0?index:rows.reduce((last,row,i)=>row.startMs<=time?i:last,-1);const next=Math.max(0,Math.min(rows.length-1,cursor+delta));void control('sync',next);}
  useEffect(()=>{const row=selected.current,list=row?.parentElement;if(follow&&row&&list)list.scrollTo({top:row.offsetTop-list.clientHeight/2+row.clientHeight/2,behavior:'smooth'});},[index,follow,query]);
  async function control(action:string,lineIndex?:number){
    if(!item||lock.current)return;lock.current=true;setBusy(true);setError('');setSuccess('');
    try{const result=await api<QueueEntry>(`/queue/${item.id}/lyrics-control`,{method:'PATCH',body:JSON.stringify({action,lineIndex,expectedRevision:item.lyricsRevision??0})});if(currentId.current===result.id){setLocal(result);if(action==='manual')setClickMode('select');if(action==='auto')setClickMode('sync');if(lineIndex!==undefined){setQuery('');setFollow(true);}if(action==='sync')setSuccess('Siguiendo automáticamente · desfase '+(result.lyricsOffsetMs/1000).toFixed(3).replace('.',',')+' s');}}
    catch(e){setError((e as Error).message);}finally{lock.current=false;setBusy(false);}
  }
  return <section className="ops-manual-lyrics" aria-label="Control de líneas de letras" {...idle.events}>
    <h3>Líneas de la canción <span className="ops-badge">{manual?'Manual':'Automático'}</span></h3>
    <div className="ops-transport ops-mode-buttons"><button type="button" disabled={!rows.length||busy||manual} aria-pressed={manual} onClick={()=>control('manual')}>Control manual</button><button type="button" disabled={!rows.length||busy||!manual||item?.lyrics?.timingPrecision==='none'} aria-pressed={!manual} onClick={()=>control('auto')}>Seguir tiempos</button></div>
    <div className="ops-lyric-context" aria-live="polite"><p>Anterior <span>{rows[index-1]?.text||'—'}</span></p><p className="current">En pantalla <strong>{item?.lyricsHidden?'Letra oculta':rows[index]?.text||'Letra oculta'}</strong></p><p>Siguiente <span>{rows[index+1]?.text||'—'}</span></p></div>
    <div className="ops-transport ops-lyric-nav"><button type="button" aria-label="← Línea anterior" title="↑ · Anterior; conserva el automático" disabled={!rows.length||busy||index<=0} onClick={()=>stepLine(-1)}>↑ Anterior</button><button type="button" className="ops-primary" aria-label="Siguiente línea →" title="↓ · Siguiente; conserva el automático" disabled={!rows.length||busy||index>=rows.length-1} onClick={()=>stepLine(1)}>Siguiente línea ↓</button></div>
    {error&&<p className="ops-error" role="alert">{error}</p>}
    {success&&<p className="ops-success" role="status">{success}</p>}
    {!!rows.length&&<label>Al tocar una línea<select aria-label="Acción al tocar una línea" disabled={busy} value={item?.lyrics?.timingPrecision==='none'?'select':clickMode} onChange={e=>{setClickMode(e.target.value);setSuccess('');}}><option value="select">Mostrar en control manual</option><option value="sync" disabled={item?.lyrics?.timingPrecision==='none'}>Sincronizar y seguir automático</option></select><small>{item?.lyrics?.timingPrecision==='none'?'Esta letra no tiene tiempos: usá control manual.':clickMode==='sync'?'Tocá la línea justo cuando empieza a cantarse. Reemplaza el desfase y continúa con los tiempos de la letra.':'La línea elegida queda en pantalla hasta que la cambies. Conserva el desfase.'}</small></label>}
    {!rows.length?<p className="ops-note">Las líneas aparecen cuando se encuentra una letra.</p>:<><div className="ops-line-search"><label className="ops-check"><input type="checkbox" checked={follow} onChange={e=>setFollow(e.target.checked)}/>Seguir actual</label><input type="search" aria-label="Encontrar un verso" placeholder="Encontrar un verso…" value={query} onChange={e=>{setQuery(e.target.value);setFollow(!e.target.value);}}/></div><div className="ops-full-lyrics" aria-label="Letra completa" onWheel={()=>setFollow(false)} onPointerDown={()=>setFollow(false)} onTouchMove={()=>setFollow(false)} onKeyDown={event=>{if(["ArrowUp","ArrowDown","PageUp","PageDown","Home","End"," "].includes(event.key))setFollow(false);}}>{rows.map((row,i)=>({row,i})).filter(({row})=>row.text.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase().includes(query.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase())).map(({row,i})=><button ref={i===index?selected:undefined} type="button" key={row.id} disabled={busy} aria-current={i===index?'true':undefined} onClick={()=>control(item?.lyrics?.timingPrecision==='none'?'select':clickMode,i)}><small>{i+1}</small>{row.text}</button>)}</div><p className="ops-note">El cambio se aplica a todos los Stages. El video sigue reproduciéndose.</p></>}
  </section>;
}
