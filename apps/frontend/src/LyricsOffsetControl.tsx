import {useEffect,useRef,useState} from 'react';
import type {QueueEntry} from './types';
const display=(ms:number)=>(ms/1000).toFixed(3).replace('.',',');
const parse=(value:string)=>/^[+-]?(?:\d+(?:[.,]\d*)?|[.,]\d+)$/.test(value.trim())?Math.round(Number(value.replace(',','.'))*1000):NaN;
export function LyricsOffsetControl({entry,pending,onApply}:{entry:QueueEntry|null;pending:boolean;onApply:(entry:QueueEntry,value:number)=>Promise<boolean>}){
  const remoteApplied=entry?.lyricsOffsetMs??0;
  const [applied,setApplied]=useState(remoteApplied),[draft,setDraft]=useState(display(remoteApplied)),[dirty,setDirty]=useState(false),[autoSave,setAutoSave]=useState(false);
  const previousId=useRef(entry?.id),draftRef=useRef(draft),saving=useRef(false),timer=useRef<ReturnType<typeof setTimeout>|undefined>(undefined);
  const applyRef=useRef(onApply);applyRef.current=onApply;draftRef.current=draft;
  useEffect(()=>{
    setApplied(remoteApplied);
    if(previousId.current!==entry?.id){previousId.current=entry?.id;setDraft(display(remoteApplied));setDirty(false);setAutoSave(false);}
    else if(!dirty)setDraft(display(remoteApplied));
    else if(parse(draft)===remoteApplied)setDirty(false);
  },[entry?.id,remoteApplied]);
  const value=parse(draft),valid=Number.isFinite(value)&&Math.abs(value)<=60000,changed=valid&&value!==applied;
  async function save(target:number){
    clearTimeout(timer.current);setAutoSave(false);
    if(!entry||pending||saving.current||!Number.isFinite(target)||Math.abs(target)>60000)return;
    saving.current=true;
    try{const saved=await applyRef.current(entry,target);if(saved&&previousId.current===entry.id){setApplied(target);if(parse(draftRef.current)===target)setDirty(false);}}
    finally{saving.current=false;}
  }
  useEffect(()=>{if(autoSave&&dirty&&valid&&changed&&!pending)timer.current=setTimeout(()=>void save(value),1000);return()=>clearTimeout(timer.current);},[draft,autoSave,pending,entry?.id]);
  function immediate(target:number){setDraft(display(target));draftRef.current=display(target);setDirty(true);void save(target);}
  const step=(delta:number)=><button key={delta} type="button" disabled={!entry||pending} aria-label={(delta<0?'Adelantar ':'Retrasar ')+display(Math.abs(delta))+' segundos'} onClick={()=>immediate(Math.max(-60000,Math.min(60000,(Number.isFinite(value)?value:applied)+delta)))}>{delta>0?'+':'−'}{(Math.abs(delta)/1000).toFixed(1).replace('.',',')}</button>;
  return <form className="ops-offset" onSubmit={event=>{event.preventDefault();if(changed)void save(value);}}>
    <div className="ops-offset-heading"><label htmlFor="lyrics-offset-seconds">Desfase de las letras <span className="ops-offset-unit">segundos</span></label><span className="ops-kicker">SINCRONIZACIÓN</span></div>
    <div className="ops-offset-steps" aria-label="Ajustes precisos del desfase">{[-500,-100].map(step)}<input id="lyrics-offset-seconds" type="text" inputMode="decimal" autoComplete="off" spellCheck={false} value={draft} disabled={!entry||pending} aria-invalid={!valid} aria-describedby="lyrics-offset-help lyrics-offset-applied" onChange={e=>{setDraft(e.target.value);setDirty(true);setAutoSave(true);}}/>{[100,500].map(step)}</div>
    <p id="lyrics-offset-help" className="ops-note">− adelanta · + retrasa. Botones en vivo; escritura tras 1 s.</p>
    <div className="ops-offset-footer">
    <p id="lyrics-offset-applied" className="ops-offset-applied">Aplicado: <strong>{applied>0?'+':''}{display(applied)} s</strong>{changed&&<span> · Pendiente</span>}</p>
    <div className="ops-transport"><button type="submit" disabled={!entry||pending||!valid||!changed}>Aplicar desfase</button><button type="button" disabled={!entry||pending||(!applied&&!changed)} onClick={()=>immediate(0)}>Poner en cero</button></div></div>
    {!valid&&<p className="ops-error" role="alert">Ingresá un valor entre −60 y 60 segundos. Podés usar coma o punto.</p>}
  </form>;
}
