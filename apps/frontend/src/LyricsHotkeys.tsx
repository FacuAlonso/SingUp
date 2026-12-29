import {useEffect,useRef,useState} from 'react';
import {api} from './api';
import {playbackPosition} from './useState';
import {lyricFrame} from '../shared/lyrics.mjs';
import type {AppState,QueueEntry,StageSettings} from './types';

export function LyricsHotkeys({entry,playback,settings,serverNow,connected}:{entry:QueueEntry|null;playback:AppState['playback'];settings:StageSettings;serverNow:()=>number;connected:boolean}){
  const latest=useRef({entry,playback,settings,serverNow,connected}),local=useRef(entry),previousRemote=useRef(entry);
  latest.current={entry,playback,settings,serverNow,connected};
  if(previousRemote.current!==entry){
    if(local.current?.id!==entry?.id||(entry?.lyricsRevision??0)>=(local.current?.lyricsRevision??0))local.current=entry;
    previousRemote.current=entry;
  }
  const [notice,setNotice]=useState('');
  useEffect(()=>{if(!notice)return;const timer=setTimeout(()=>setNotice(''),2500);return()=>clearTimeout(timer);},[notice]);
  useEffect(()=>{
    let disposed=false,running=false;const queue:{key:string;id:number}[]=[];
    async function flush(){
      if(running)return;running=true;
      try{while(queue.length&&!disposed){
        const task=queue.shift()!,state=latest.current,item=local.current;
        if(!state.connected||!item||task.id!==state.entry?.id||item.id!==task.id)continue;
        let path='lyrics-control',body:object,message='';
        if(task.key==='h'){
          path='lyrics-visibility';body={hidden:!item.lyricsHidden,expectedRevision:item.lyricsRevision??0};message=item.lyricsHidden?'Letra visible':'Letra oculta';
        }else if(task.key==='ArrowLeft'||task.key==='ArrowRight'){
          path='lyrics-offset';const offsetMs=Math.max(-60000,Math.min(60000,item.lyricsOffsetMs+(task.key==='ArrowLeft'?-500:500)));
          body={offsetMs};message='Desfase '+(offsetMs/1000).toFixed(3).replace('.',',')+' s';
        }else{
          const rows=item.lyrics?.segments||[];if(!rows.length)continue;
          const timed=item.lyrics?.timingPrecision!=='none';
          const time=playbackPosition(state.playback,state.serverNow())-item.lyricsOffsetMs-(item.lyrics?.globalOffsetMs||0);
          const index=item.lyricsMode==='manual'?(item.lyricsLine??-1):(lyricFrame(rows,time,state.settings)?.index??rows.reduce((last,row,i)=>row.startMs<=time?i:last,-1));
          const lineIndex=Math.max(0,Math.min(rows.length-1,index+(task.key==='ArrowUp'?-1:1)));
          body={action:timed?'sync':'select',lineIndex,expectedRevision:item.lyricsRevision??0};message=(timed?'Sincronizada':'Manual')+' · línea '+(lineIndex+1);
        }
        try{
          const result=await api<QueueEntry>(`/queue/${item.id}/${path}`,{method:'PATCH',body:JSON.stringify(body)});
          if(!disposed&&latest.current.entry?.id===result.id){local.current=result;setNotice(message);}
        }catch(e){queue.length=0;local.current=latest.current.entry;if(!disposed)setNotice((e as Error).message);}
      }}finally{running=false;}
    }
    const onKey=(event:KeyboardEvent)=>{
      if(event.defaultPrevented||event.ctrlKey||event.altKey||event.metaKey||event.shiftKey||event.isComposing)return;
      const target=event.target as HTMLElement;
      if(target.closest('input,textarea,select,[contenteditable]:not([contenteditable="false"]),[role="separator"],[role="slider"],[data-lyrics-shortcuts="off"]'))return;
      if(document.querySelector('dialog[open]:not(.ops-source-dialog)'))return;
      const key=event.key.toLowerCase()==='h'?'h':event.key;
      if(!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','h'].includes(key)||!latest.current.entry||!latest.current.connected)return;
      event.preventDefault();if(key==='h'&&event.repeat)return;
      if(queue.length<8){queue.push({key,id:latest.current.entry.id});void flush();}
    };
    window.addEventListener('keydown',onKey);return()=>{disposed=true;queue.length=0;window.removeEventListener('keydown',onKey);};
  },[]);
  return notice?<div className="ops-hotkey-notice" role="status">{notice}</div>:null;
}

export function LyricsShortcutLegend(){return <div className="ops-shortcut-legend" aria-label="Atajos de letras"><h3>Teclado en vivo</h3><p><kbd>←</kbd><kbd>→</kbd><span>Adelantar / retrasar 0,5 s</span></p><p><kbd>↑</kbd><kbd>↓</kbd><span>Línea anterior / siguiente<br/><small>Sincroniza y sigue automático</small></span></p><p><kbd>H</kbd><span>Ocultar / mostrar letra</span></p><small>No actúan mientras escribís o ajustás un campo.</small></div>;}
