import {useState,type ReactNode} from 'react';
import {setOffset} from './api';
import type {QueueEntry} from './types';
import {LyricsOffsetControl} from './LyricsOffsetControl';
import {LyricsVisibilityButton} from './LyricsVisibilityButton';
import {LyricsShortcutLegend} from './LyricsHotkeys';

export function LyricsSyncPanel({entry,connected,children,visibility=true}:{entry:QueueEntry|null;connected:boolean;children?:ReactNode;visibility?:boolean}){
  const [pending,setPending]=useState(false),[error,setError]=useState('');
  return <aside className="ops-card ops-sync-panel" aria-label="Sincronización de letras">
    <header className="ops-lyrics-header"><div><span className="ops-kicker">AJUSTES EN VIVO</span><h2>Sincronización</h2></div></header>
    <div className="ops-sync-body">{visibility&&<LyricsVisibilityButton entry={connected?entry:null}/>}<LyricsOffsetControl entry={entry} pending={pending||!connected} onApply={async(item,value)=>{
      setPending(true);setError('');try{await setOffset(item,value);return true;}catch(e){setError((e as Error).message);return false;}finally{setPending(false);}
    }}/>{error&&<p className="ops-error" role="alert">{error}</p>}{children}<LyricsShortcutLegend/></div>
  </aside>;
}
