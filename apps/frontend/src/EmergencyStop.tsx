import {useRef,useState} from 'react';
import {sendCommand} from './api';
import './emergency-stop.css';

export function EmergencyStop({status}:{status:string}){
  const [pending,setPending]=useState(false),[error,setError]=useState('');
  const lock=useRef(false),held=status==='HELD';
  async function stop(){
    if(lock.current)return;
    lock.current=true;setPending(true);setError('');
    // An emergency must not wait for another form or fail on a stale revision.
    try{await sendCommand('hold');}catch(e){setError((e as Error).message);}
    finally{lock.current=false;setPending(false);}
  }
  return <div className="ops-emergency"><button type="button" className={'ops-emergency-stop'+(['WAITING','COUNTDOWN','PLAYING'].includes(status)?' is-armed':'')} disabled={pending||held} onClick={()=>void stop()} aria-label="Detener show" title="Parada de emergencia: frena la canción y el avance automático. Reproducir o Iniciar countdown retoman el show."><span aria-hidden="true">■</span><span>{held?'SHOW DETENIDO':pending?'DETENIENDO…':'DETENER SHOW'}<small>{held?'Retomá desde los controles':'Frena canción y avance'}</small></span></button>{error&&<span className="ops-error" role="alert">{error}</span>}</div>;
}
