import {useEffect,useRef,useState} from 'react';
import {api} from './api';
import {AdminIcon} from './AdminIcon';

export function WaitingVolumeFader({volume,id='home-waiting-volume',label='Volumen de espera en inicio'}:{volume:number;id?:string;label?:string}){
  const [value,setValue]=useState(volume),[error,setError]=useState(''),[saving,setSaving]=useState(false);
  const dragging=useRef(false),desired=useRef(volume),applied=useRef(volume),running=useRef(false);
  useEffect(()=>{if(!dragging.current&&!running.current){setValue(volume);desired.current=applied.current=volume;}},[volume]);
  async function commit(next:number){
    desired.current=next;setValue(next);if(running.current)return;running.current=true;setSaving(true);setError('');
    try{while(applied.current!==desired.current){const target=desired.current;await api('/stage-settings',{method:'PATCH',body:JSON.stringify({waitingVolume:target})});applied.current=target;}}
    catch(e){setError((e as Error).message);}finally{running.current=false;setSaving(false);}
  }
  return <div className="ops-home-volume"><label htmlFor={id}><AdminIcon name="volume" size={15}/>Música de espera <output>{Math.round(value*100)}%</output></label><div><input id={id} type="range" min="0" max="100" step="1" value={Math.round(value*100)} aria-label={label} aria-valuetext={Math.round(value*100)+'%'} onPointerDown={()=>{dragging.current=true;}} onChange={e=>{desired.current=Number(e.target.value)/100;setValue(desired.current);}} onPointerUp={e=>{dragging.current=false;void commit(Number(e.currentTarget.value)/100);}} onPointerCancel={()=>{dragging.current=false;void commit(desired.current);}} onKeyUp={e=>{if(['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Home','End','PageUp','PageDown'].includes(e.key))void commit(Number(e.currentTarget.value)/100);}} onBlur={()=>{dragging.current=false;void commit(desired.current);}}/><button type="button" disabled={saving&&value===0} title="Silenciar música de espera" aria-label="Silenciar música de espera" onClick={()=>void commit(0)}>Silenciar</button></div>{error&&<span className="ops-quick-error" role="alert">{error}</span>}</div>;
}
