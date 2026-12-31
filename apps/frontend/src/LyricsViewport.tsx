import {useLayoutEffect,useRef,type CSSProperties} from 'react';
import type {LyricsSegment,StageSettings} from './types';
import {createLyricsScroller,setLyricsPresence,type LyricsScroller,type LyricFrame} from '../shared/lyrics.mjs';

export function LyricsViewport({segments,time,frame,preset,previewMs,sizePercent=100,visible=true}:{segments:LyricsSegment[];time:number;frame:LyricFrame|null;preset:StageSettings['lyricsPreset'];previewMs:number;sizePercent?:number;visible?:boolean}){
  const lastFrame=useRef<LyricFrame>({index:0,colored:false});if(frame)lastFrame.current=frame;
  const shown=visible&&!!frame,current=frame||lastFrame.current;
  const presence=useRef<HTMLDivElement>(null),viewport=useRef<HTMLDivElement>(null),track=useRef<HTMLDivElement>(null),scroller=useRef<LyricsScroller|null>(null);
  useLayoutEffect(()=>{
    scroller.current=createLyricsScroller(viewport.current!,track.current!);
    return()=>{scroller.current?.dispose();scroller.current=null;};
  },[]);
  useLayoutEffect(()=>{
    const rows=Array.from(track.current!.children);
    if(frame){
      rows.forEach((row,index)=>row.classList.toggle('is-cue-hidden',index>current.index&&segments[index].startMs-time>previewMs));
      scroller.current?.align(current.index);
      rows.forEach((row,index)=>row.classList.toggle('is-singing',index===current.index&&current.colored));
    }
    setLyricsPresence(presence.current!,!!frame,rows[current.index]||null);
  },[current.index,current.colored,!!frame,preset,segments,time,previewMs]);
  return <div ref={presence} className="stage-lyric-presence is-cue-hidden"><div ref={viewport} style={{'--lyrics-scale':sizePercent/100} as CSSProperties} aria-hidden={!shown} className={`stage-lyrics preset-${preset}${visible?'':' is-concealed'}`}><div ref={track} className="stage-lyric-track">{segments.map(line=><p key={line.id}>{line.text}</p>)}</div></div></div>;
}
