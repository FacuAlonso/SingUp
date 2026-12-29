import {useEffect,useRef,useState} from 'react';
import {api} from './api';
import type {QueueEntry} from './types';
import {AdminIcon} from './AdminIcon';

export function LyricsVisibilityButton({entry}:{entry:QueueEntry|null}){
  const [local,setLocal]=useState(entry),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const lock=useRef(false),currentId=useRef(entry?.id);currentId.current=entry?.id;
  useEffect(()=>{setError('');setLocal(previous=>previous?.id===entry?.id&&(previous?.lyricsRevision??0)>(entry?.lyricsRevision??0)?previous:entry);},[entry?.id,entry?.lyricsRevision,entry?.lyricsHidden]);
  const item=local?.id===entry?.id&&(local?.lyricsRevision??0)>(entry?.lyricsRevision??0)?local:entry,hidden=!!item?.lyricsHidden;
  return <div className="ops-visibility-control"><button type="button" className={hidden?'ops-lyrics-hidden':'ops-hide-lyrics'} disabled={!item||busy} aria-label={hidden?'Mostrar letra':'Ocultar letra'} aria-pressed={hidden} title={hidden?'Volver a mostrar las letras conservando el modo y la sincronización':'Oculta las letras en todas las pantallas; el video continúa'} onClick={async()=>{
    if(!item||lock.current)return;lock.current=true;setBusy(true);setError('');
    try{const result=await api<QueueEntry>(`/queue/${item.id}/lyrics-visibility`,{method:'PATCH',body:JSON.stringify({hidden:!hidden,expectedRevision:item.lyricsRevision??0})});if(currentId.current===result.id)setLocal(result);}
    catch(e){setError((e as Error).message);}finally{lock.current=false;setBusy(false);}
  }}><AdminIcon name={hidden?'eyeOpen':'eye'} size={17}/>{hidden?'Mostrar letra':'Ocultar letra'}<span className="ops-visibility-state">{hidden?'OCULTA':'ACTIVA'}</span></button>{error&&<span className="ops-quick-error" role="alert">{error}</span>}</div>;
}
