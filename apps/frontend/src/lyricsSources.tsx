import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { api } from "./api";
import type { Lyrics, LyricsSelection, QueueEntry,AppState,StageSettings } from "./types";
import {LiveLyricsComparison} from './LiveLyricsComparison';

export type Choice = { key: string; label: string; note?: string; coverage?: number; playable?: boolean; needsReview?: boolean; lyrics: Lyrics };
type Sources = LyricsSelection & { options: Choice[]; defaultKey: string | null; errors: string[]; lyricsRevision?: number };
type LRCLIBResult = {id:number;title:string;artist:string;album:string;duration:number|null;synced:boolean;preview:string[]};
const timestamp = (ms:number) => Math.floor(ms/60000) + ":" + String(Math.floor(ms/1000)%60).padStart(2,"0");

export function LyricsSources({entry,onClose,playback,settings,serverNow,connected,embedded=false,initialLive=false}:{entry:QueueEntry;onClose:()=>void;playback:AppState['playback'];settings:StageSettings;serverNow:()=>number;connected:boolean;embedded?:boolean;initialLive?:boolean}) {
  const dialog = useRef<HTMLDialogElement>(null), busy = useRef(false), dirty = useRef(false);
  const [data,setData] = useState<Sources|null>(null), [choice,setChoice] = useState("auto");
  const [error,setError] = useState(""), [pending,setPending] = useState(false), [success,setSuccess] = useState("");
  const [query,setQuery]=useState((entry.songArtist&&entry.songTitle?entry.songArtist+' '+entry.songTitle:entry.title).slice(0,200));
  const [results,setResults]=useState<LRCLIBResult[]|null>(null),[searching,setSearching]=useState(false);
  const [pasted,setPasted]=useState(''),[alignYoutube,setAlignYoutube]=useState(true),[importing,setImporting]=useState(false);
  const latestRevision=useRef(-1);
  const applyContext=useRef({entry,data});applyContext.current={entry,data};
  const [live,setLive]=useState(embedded||initialLive);
  useEffect(()=>{if(embedded)return;const overflow=document.body.style.overflow;document.body.style.overflow="hidden";dialog.current?.showModal(); return ()=>{document.body.style.overflow=overflow;dialog.current?.close();};},[embedded]);
  useEffect(()=>{
    let disposed=false;
    const refresh=()=>api<Sources>(`/queue/${entry.id}/lyrics-sources`).then(result=>{
      if(disposed||(result.lyricsRevision??0)<latestRevision.current) return;latestRevision.current=result.lyricsRevision??0;setData(result); if(!dirty.current)setChoice(result.mode);
    }).catch(e=>{if(!disposed)setError((e as Error).message);});
    refresh(); const timer=window.setInterval(refresh,3000);
    return ()=>{disposed=true;clearInterval(timer);};
  },[entry.id,entry.lyricsSelection?.mode,entry.lyricsSelection?.selectedKey,entry.lyricsSelection?.optionsCount]);
  const selected=data?.options.find(item=>item.key===(choice==="auto"?data.defaultKey:choice));
  async function searchLRCLIB(event:FormEvent){
    event.preventDefault();if(busy.current||query.trim().length<2)return;
    busy.current=true;setPending(true);setSearching(true);setError('');setSuccess('');setResults(null);
    try{setResults(await api<LRCLIBResult[]>(`/queue/${entry.id}/lrclib-search?query=${encodeURIComponent(query.trim())}`));}
    catch(e){setError((e as Error).message);}finally{busy.current=false;setPending(false);setSearching(false);}
  }
  async function importLRCLIB(record:LRCLIBResult){
    if(busy.current)return;busy.current=true;setPending(true);setError('');setSuccess('');
    try{
      const result=await api<{entry:QueueEntry;sources:Sources}>(`/queue/${entry.id}/lrclib-source`,{method:'POST',body:JSON.stringify({recordId:record.id,expectedRevision:data?.lyricsRevision??entry.lyricsRevision??0})});
      latestRevision.current=result.sources.lyricsRevision??0;dirty.current=false;setData(result.sources);setChoice(result.sources.mode);
      setSuccess(record.synced?'Letra de LRCLIB cargada en esta canción. Desfase restablecido a 0 ms; podés sincronizarla desde el control de líneas.':'Letra cargada en esta canción. Como no tiene tiempos, queda en control manual.');
    }catch(e){setError((e as Error).message);}finally{busy.current=false;setPending(false);}
  }
  async function importPasted(event:FormEvent){
    event.preventDefault();if(busy.current||!pasted.trim()||!data)return;
    busy.current=true;setPending(true);setImporting(true);setError('');setSuccess('');
    try{
      const result=await api<{sources:Sources;alignedCount:number;warning:string|null}>(`/queue/${entry.id}/custom-lyrics`,{method:'POST',body:JSON.stringify({text:pasted.trim(),alignYoutube,expectedRevision:data.lyricsRevision??entry.lyricsRevision??0})});
      latestRevision.current=result.sources.lyricsRevision??0;dirty.current=false;setData(result.sources);setChoice(result.sources.mode);
      setSuccess('Letra completa guardada para este video. '+(result.alignedCount?`Hay ${result.alignedCount} alternativas con tiempos de YouTube: elegilas en Fuente de letras o Comparar en vivo. `:'')+(result.warning??''));
    }catch(e){setError((e as Error).message);}finally{busy.current=false;setPending(false);setImporting(false);}
  }
  const applySource=useCallback(async(key:string,lineIndex?:number)=>{
    if(busy.current)return;
    busy.current=true;setPending(true);setError("");setSuccess("");
    try {
      const {entry,data}=applyContext.current;
      const chosen=data?.options.find(option=>option.key===key);
      const result=lineIndex!==undefined&&data?.selectedKey===key?entry:await api<QueueEntry>(`/queue/${entry.id}/lyrics-source`,{method:"PATCH",body:JSON.stringify({sourceKey:key})});
      if(lineIndex!==undefined){
        await api(`/queue/${entry.id}/lyrics-control`,{method:'PATCH',body:JSON.stringify({action:chosen?.lyrics.timingPrecision==='none'?'select':'sync',lineIndex,expectedRevision:Math.max(result.lyricsRevision??0,lineIndex!==undefined&&data?.selectedKey===key?data?.lyricsRevision??0:0)})});
      }
      const refreshed=await api<Sources>(`/queue/${entry.id}/lyrics-sources`);latestRevision.current=refreshed.lyricsRevision??0;dirty.current=false;setData(refreshed);setChoice(refreshed.mode);
      setSuccess(lineIndex===undefined?"Fuente aplicada en vivo. Desfase restablecido a 0 ms.":chosen?.lyrics.timingPrecision==='none'?'Fuente y línea aplicadas en control manual.':'Fuente y línea sincronizadas. Sigue en automático.');
    }catch(e){setError((e as Error).message);}finally{busy.current=false;setPending(false);}
  },[entry.id]);
  function apply(event:FormEvent){event.preventDefault();if(selected)void applySource(choice);}
  async function retry() {
    if(busy.current)return;busy.current=true;setPending(true);setError("");setSuccess("");
    try {await api(`/queue/${entry.id}/retry-lyrics`,{method:"POST"});setSuccess("Comparando LRCLIB y YouTube. Los resultados se actualizan acá automáticamente.");}
    catch(e){setError((e as Error).message);}finally{busy.current=false;setPending(false);}
  }
  const content=<>
    {!embedded&&<><div className="ops-panel-title"><span className="ops-kicker">LETRAS / FUENTES</span><div className="ops-source-actions"><button type="button" disabled={!live&&!data?.options.length} aria-pressed={live} onClick={()=>setLive(value=>!value)}>{live?'Volver al selector':'Comparar en vivo'}</button><button type="button" onClick={onClose} aria-label="Cerrar fuentes de letras">Cerrar ×</button></div></div>
    <h2 id="lyrics-sources-title">{entry.title}</h2><p>Compará el texto y los tiempos. La elección se guarda para esta canción y se aplica a Stage sin detener el video.</p></>}
    {error&&<p className="ops-error" role="alert">{error}</p>}{success&&<p className="ops-success" role="status">{success}</p>}
    {data?.savedForVideo&&<p className="ops-success">Letra y ajustes guardados permanentemente para este video. Se recuperan en futuros pedidos.</p>}
    {embedded&&!data&&<p role="status">Cargando fuentes de letras…</p>}
    {embedded&&data&&!data.options.length&&<p role="status">Esperando letras para esta canción… Podés buscar otra fuente desde el selector.</p>}
    {live&&data&&<LiveLyricsComparison entry={entry} playback={playback} settings={settings} serverNow={serverNow} connected={connected} options={data.options} selectedKey={data.selectedKey} pending={pending} onApply={applySource}/>}
    <div className="ops-source-columns" hidden={live}><section className="ops-lrclib-search" aria-label="Búsqueda manual en LRCLIB"><h3>Buscar otra letra en LRCLIB</h3><p>Buscá por nombre de canción, artista o álbum y elegí qué letra usar en este video.</p>
      <form onSubmit={searchLRCLIB}><label htmlFor="lrclib-query">Texto para buscar en LRCLIB</label><div className="ops-lrclib-query"><input id="lrclib-query" type="search" minLength={2} maxLength={200} required value={query} disabled={pending} onChange={e=>setQuery(e.target.value)}/><button type="submit" disabled={pending||query.trim().length<2}>{searching?'Buscando…':'Buscar en LRCLIB'}</button></div></form>
      {searching&&<p role="status">Buscando letras en LRCLIB…</p>}
      {results!==null&&(results.length?<div className="ops-lrclib-results" aria-label="Resultados de LRCLIB">{results.map(record=><article key={record.id}><div><strong>{record.title}</strong><span>{record.artist}{record.album?' · '+record.album:''}{record.duration?' · '+timestamp(record.duration*1000):''}</span><b className="ops-badge">{record.synced?'Con tiempos':'Texto sin tiempos · control manual'}</b></div><details><summary>Ver fragmento de la letra</summary><p className="ops-lrclib-preview">{record.preview.join('\n')}</p></details><button type="button" className="ops-primary" disabled={pending||!data} aria-label={'Cargar '+record.title+' de '+record.artist} onClick={()=>importLRCLIB(record)}>Usar esta letra</button></article>)}</div>:<p role="status">No se encontraron letras. Probá con menos palabras o con otro nombre.</p>)}
      <div className="ops-pasted-lyrics"><h3>Buscar en la web o pegar una letra</h3>
        <p><a className="ops-web-lyrics-link" href={'https://www.google.com/search?q='+encodeURIComponent(query.trim()+' letra lyrics')} target="_blank" rel="noopener noreferrer">Buscar letra en Google ↗</a></p>
        <p className="ops-note">Abre Google con el texto del buscador de arriba. Copiá la letra que quieras usar y pegala acá, una línea por verso. También acepta LRC con tiempos.</p>
        <form onSubmit={importPasted}><label htmlFor="pasted-lyrics">Letra completa</label><textarea id="pasted-lyrics" rows={9} maxLength={20000} required value={pasted} disabled={pending} onChange={e=>setPasted(e.target.value)} placeholder="Pegá la letra acá…"/>
          <label className="ops-pasted-check"><input type="checkbox" checked={alignYoutube} disabled={pending} onChange={e=>setAlignYoutube(e.target.checked)}/> Buscar tiempos en subtítulos de YouTube</label>
          <p className="ops-note">Se conserva el original completo. Si hay coincidencias, se agregan versiones sincronizadas para comparar y aplicar. Si no hay tiempos, podés manejar las líneas manualmente.</p>
          <button className="ops-primary" disabled={pending||!data||!pasted.trim()}>{importing?'Guardando y comparando…':'Guardar letra pegada'}</button>
        </form>
      </div>
    </section>
    <section className="ops-source-current" aria-label="Fuente actual de la canción">{!data?<p role="status">Cargando fuentes…</p>:<>
      <p className={data.needsReview?"ops-source-warning":"ops-success"}>Selección automática: {data.summary}</p>
      <p className="ops-note">Fuente actual: <strong>{data.label}</strong>. {entry.preparationStatus==="SEARCHING_LYRICS"||entry.preparationStatus==="QUEUED"?"Buscando nuevas alternativas…":""}</p>
      <form onSubmit={apply}><label htmlFor="lyrics-source-choice">Fuente de letras</label><select id="lyrics-source-choice" value={choice} disabled={pending} onChange={e=>{setChoice(e.target.value);dirty.current=true;setSuccess("");}}>
        <option value="auto">Automática · mejor alternativa disponible</option>{data.options.map(option=><option key={option.key} value={option.key} disabled={option.playable===false}>{option.label}</option>)}
      </select>
      {selected?<section className="ops-source-preview" aria-label="Vista previa de la fuente"><h3>{selected.label}</h3><p>{selected.note}</p>{selected.coverage!==undefined&&<strong>Cobertura de coincidencias: {selected.coverage}%</strong>}<ol>{selected.lyrics.segments.slice(0,5).map(row=><li key={row.id}><time>{timestamp(row.startMs)}</time><span>{row.text}</span></li>)}</ol>{selected.needsReview&&<p className="ops-source-warning">Ajuste parcial: hay líneas sin coincidencias suficientes. Revisá esta versión antes de usarla.</p>}</section>:<p className="ops-note">No hay una elección automática segura. Podés elegir una alternativa explícitamente o volver a buscar.</p>}
      <div className="ops-transport"><button className="ops-primary" disabled={pending||!selected||selected.playable===false}>Aplicar fuente a Stage</button><button type="button" disabled={pending} onClick={retry}>Volver a buscar y comparar</button></div></form>
      {!!data.errors.length&&<details><summary>Estado de los proveedores</summary>{data.errors.map((message,i)=><p className="ops-log" key={i}>{message}</p>)}</details>}
      <p className="ops-note">El ajuste usa coincidencias de texto, no analiza el audio. Si la transcripción falta o reconoce mal el canto, la sincronización puede necesitar revisión. Las fuentes originales siempre se conservan.</p>
    </>}</section></div>
  </>;
  return embedded?<section className="ops-monitor-sources" aria-label="Fuentes de la canción actual">{content}</section>:<dialog ref={dialog} className="ops-card ops-source-dialog" aria-labelledby="lyrics-sources-title" onCancel={onClose}>{content}</dialog>;
}
