import {useEffect,useRef,useState} from 'react';
import {api} from './api';
import {LyricsSources} from './lyricsSources';
import {LyricsSyncPanel} from './LyricsSyncPanel';
import {LyricsHotkeys} from './LyricsHotkeys';
import {ManualLyricsControl} from './ManualLyricsControl';
import {playbackPosition,usePartyState} from './useState';
import {LyricsStyleGallery} from './LyricsStyleGallery';
import {EmergencyStop} from './EmergencyStop';
import {StageCompatibility} from './StageCompatibility';

export function openLyricsMonitor(){window.open('/admin/lyrics','singup-lyrics','popup,width=1440,height=900');}

export function LyricsMonitor({state,onBack}:{state:ReturnType<typeof usePartyState>;onBack:()=>void}){
  const entry=state.playback.activeEntry;
  const [pending,setPending]=useState(false),[error,setError]=useState(''),[sources,setSources]=useState(false),[manual,setManual]=useState(true);
  const lock=useRef(false);
  const [styles,setStyles]=useState(false);
  useEffect(()=>{setError('');setSources(false);setStyles(false);},[entry?.id]);
  const position=playbackPosition(state.playback,state.serverNow());
  return <main className="ops-page ops-monitor">
    <header className="ops-monitor-header"><div><span className="ops-kicker">SINGUP / LETRAS EN VIVO</span><h1>{entry?.songTitle||entry?.title||'Esperando la próxima canción'}</h1><p>{entry?.songArtist||entry?.channel||'La vista sigue automáticamente la cola.'}</p></div><div className="ops-monitor-actions"><EmergencyStop status={state.playback.status}/><span className={'ops-badge '+(state.connected?'ops-tone-success':'ops-tone-warning')}>{state.connected?'En vivo':'Reconectando…'}</span><button onClick={openLyricsMonitor}>Abrir en otra ventana</button><button onClick={()=>{const task=document.fullscreenElement?document.exitFullscreen():document.documentElement.requestFullscreen();task.catch(()=>setError('Podés usar F11 para ampliar esta ventana.'));}}>Pantalla completa</button><button onClick={onBack}>Volver al control</button></div></header>
    {error&&<p className="ops-error" role="alert">{error}</p>}
    <StageCompatibility stages={state.playback.stages}/>
    <div className={'ops-monitor-body'+(manual?' with-manual':'')}>
      {entry?<LyricsSources key={entry.id} embedded entry={entry} playback={state.playback} settings={state.stage} serverNow={state.serverNow} connected={state.connected} onClose={()=>{}}/>:<div className="ops-monitor-empty"><h2>Todo listo para la próxima canción</h2><p>Las fuentes aparecerán acá cuando haya una canción seleccionada.</p></div>}
      {manual&&<aside className="ops-card ops-monitor-manual"><ManualLyricsControl entry={entry} position={position} config={state.stage}/></aside>}
      <LyricsSyncPanel entry={entry} connected={state.connected}><div className="ops-monitor-source-tools">
        <button disabled={!entry||!state.connected} onClick={()=>setSources(true)}>Buscar y elegir fuentes</button>
        <button disabled={!state.connected} onClick={()=>setStyles(true)}>Estilo de letras</button>
        <button aria-pressed={manual} onClick={()=>setManual(value=>!value)}>Control de líneas</button>
        <button disabled={pending||!state.playback.stageConnected} onClick={async()=>{if(lock.current)return;lock.current=true;setPending(true);setError('');try{await api('/stage/resync',{method:'POST'});}catch(e){setError((e as Error).message);}finally{lock.current=false;setPending(false);}}}>Resincronizar Stage</button>
        <button disabled={!entry||pending||!state.connected} onClick={async()=>{if(!entry||lock.current)return;lock.current=true;setPending(true);setError('');try{await api(`/queue/${entry.id}/retry-lyrics`,{method:'POST'});}catch(e){setError((e as Error).message);}finally{lock.current=false;setPending(false);}}}>Volver a buscar letras</button>
      </div></LyricsSyncPanel>
    </div>
    <LyricsHotkeys entry={entry} playback={state.playback} settings={state.stage} serverNow={state.serverNow} connected={state.connected}/>
    {sources&&entry&&<LyricsSources key={'selector-'+entry.id} entry={entry} playback={state.playback} settings={state.stage} serverNow={state.serverNow} connected={state.connected} onClose={()=>setSources(false)}/>}
    {styles&&<LyricsStyleGallery liveApply value={state.stage.lyricsPreset} title="Estilo global de letras" onClose={()=>setStyles(false)} onChoose={async lyricsPreset=>{await api('/stage-settings',{method:'PATCH',body:JSON.stringify({lyricsPreset})});return true;}}/>}
  </main>;
}
