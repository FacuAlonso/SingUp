// Self-contained so the same engine can also be installed in the native browser.
export function installLyricsEngine(){
  function createSongRevealGate(){
    let entry=null,armed=false;
    return {sample({entryId,view,status,remainingMs,fadeMs,paused,ready,error=false}){
      if(entry!==entryId){entry=entryId;armed=false;}
      if(!entryId||error||view==='welcome'||(view==='preparation'&&status!=='COUNTDOWN')){armed=false;return false;}
      if(view==='preparation'&&status==='COUNTDOWN'&&!paused&&remainingMs<=fadeMs)armed=true;
      if(view==='song'&&ready)armed=false;
      return armed;
    }};
  }
  function lowerThirdFrame(entry,positionMs,durationMs,config){
    if(!entry||!config.lowerThirdEnabled||positionMs<0||(durationMs>0&&positionMs>=durationMs))return null;
    const introStart=(config.lowerThirdStartDelaySeconds??0)*1000;
    const intro=positionMs>=introStart&&positionMs<introStart+(config.lowerThirdStartSeconds??8)*1000;
    const lead=(config.lowerThirdEndLeadSeconds??30)*1000;
    const outroStart=Math.max(0,durationMs-lead);
    const outro=durationMs>0&&lead>0&&positionMs>=outroStart&&positionMs<Math.min(durationMs,outroStart+(config.lowerThirdEndSeconds??12)*1000);
    if(!intro&&!outro)return null;
    const cleaned=(entry.title||'').replace(/\([^)]*(?:official|oficial|video|remaster|lyrics|audio)[^)]*\)|\[[^\]]*(?:official|oficial|video|remaster|hd|lyrics|audio)[^\]]*\]/gi,'').trim();
    const parts=cleaned.split(/\s+[-–—|]\s+/);
    return {title:entry.songTitle||(parts.length>1?parts.slice(1).join(' - '):cleaned),artist:entry.songArtist||(parts.length>1?parts[0]:(entry.channel||'').replace(/(?:VEVO|\s*-\s*Topic)$/i,'').trim()),phase:intro?'intro':'outro'};
  }
  function lyricFrame(segments,time,config){
    const lead=Math.min(Math.max(0,config.colorLeadMs),Math.max(0,config.previewMs));
    let index=-1;
    for(let i=0;i<segments.length;i++){
      const row=segments[i];
      if(time>=row.startMs-lead&&(index<0||row.startMs>=segments[index].startMs))index=i;
    }
    // A long overlapping subtitle must not pull the viewport back to an older row.
    if(index>=0&&time>=segments[index].endMs)index=-1;
    if(index<0)index=segments.findIndex(row=>row.startMs>time&&row.startMs-time<=config.previewMs);
    if(index<0)return null;
    const row=segments[index],previous=segments[index-1];
    const consecutive=previous&&row.startMs-previous.endMs<=config.consecutiveGapMs&&time>=previous.startMs;
    return {index,colored:time>=row.startMs-lead||!!consecutive};
  }
  function hasLyricsEntrance(row){
    return !!row?.getAnimations().some(animation=>{
      const effect=animation.effect,timing=effect?.getTiming();
      return typeof animation.animationName==='string'&&animation.animationName!=='lyric-line-leave'&&timing&&timing.iterations!==Infinity&&Number(timing.duration)>0&&Number(animation.currentTime??0)<effect.getComputedTiming().endTime;
    });
  }
  function setLyricsPresence(layer,visible,row){
    const hidden=layer.classList.contains('is-cue-hidden');
    // Flush the initial hidden pose before revealing a newly mounted viewport.
    if(visible&&hidden)getComputedStyle(layer).opacity;
    layer.classList.toggle('is-own-entry',visible&&hasLyricsEntrance(row));
    layer.classList.toggle('is-cue-hidden',!visible);
    layer.setAttribute('aria-hidden',String(!visible));
  }
  function createLyricsScroller(viewport,track){
    let current=-1,lastOffset=NaN;
    const leaving=new Map(),entrances=new Map(),duration=480;
    function clearEntrance(row){const animation=entrances.get(row);entrances.delete(row);animation?.cancel();}
    function clearLeaving(row){
      if(leaving.has(row))clearTimeout(leaving.get(row));leaving.delete(row);
      row.classList.remove('is-leaving');row.style.removeProperty('--lyric-leave-transform');row.style.removeProperty('--lyric-leave-opacity');
    }
    function clearAllLeaving(){for(const row of leaving.keys())clearLeaving(row);for(const row of entrances.keys())clearEntrance(row);}
    function update(smooth=false){
      const row=track.children[current],first=track.children[0];
      if(!row||viewport.hidden||!viewport.clientHeight)return;
      const offset=row.offsetTop-first.offsetTop;
      if(Math.abs(offset-lastOffset)<.1)return;
      track.style.transitionDuration=smooth?duration+'ms':'0ms';
      track.style.transitionTimingFunction='cubic-bezier(.22,.7,.25,1)';
      track.style.transform=`translate3d(0,${-offset}px,0)`;lastOffset=offset;
    }
    const resize=()=>update(false);
    const observer=typeof ResizeObserver==='undefined'?null:new ResizeObserver(resize);
    observer?.observe(viewport);observer?.observe(track);
    window.addEventListener('resize',resize);
    return {
      align(index){
        const previous=current,presence=viewport.closest('.stage-lyric-presence'),revealing=presence?.classList.contains('is-cue-hidden');current=index;
        if(previous!==index){
          const consecutive=previous>=0&&index===previous+1&&!revealing;
          if(!consecutive)clearAllLeaving();
          const next=track.children[index];if(next)clearLeaving(next);
          const outgoing=track.children[previous];
          if(consecutive&&outgoing){
            const computed=getComputedStyle(outgoing),transform=computed.transform,opacity=computed.opacity;
            clearLeaving(outgoing);clearEntrance(outgoing);outgoing.style.setProperty('--lyric-leave-transform',transform);outgoing.style.setProperty('--lyric-leave-opacity',opacity);
            outgoing.classList.add('is-leaving');leaving.set(outgoing,setTimeout(()=>clearLeaving(outgoing),duration+50));
          }
        }
        if(previous!==index)Array.from(track.children).forEach((row,i)=>{row.classList.toggle('is-current',i===index);row.classList.toggle('is-next',i===index+1);row.classList.toggle('is-past',i<index);});
        const incoming=track.children[index];
        if(previous!==index&&incoming&&!hasLyricsEntrance(incoming)&&!presence?.classList.contains('is-cue-hidden')&&!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches){
          const opacity=Math.min(.45,Number(getComputedStyle(incoming).opacity));clearEntrance(incoming);
          const animation=incoming.animate([{opacity},{opacity:1}],{duration:220,easing:'ease-out'});entrances.set(incoming,animation);
          animation.onfinish=()=>{if(entrances.get(incoming)===animation)entrances.delete(incoming);};
        }
        if(index<0){lastOffset=NaN;return;}
        update(previous>=0&&index===previous+1&&!revealing);
      },
      reset(){clearAllLeaving();current=-1;lastOffset=NaN;},
      dispose(){clearAllLeaving();observer?.disconnect();window.removeEventListener('resize',resize);}
    };
  }
  const engine={lyricFrame,createLyricsScroller,lowerThirdFrame,createSongRevealGate,setLyricsPresence};
  if(typeof window!=='undefined')window.__singupLyrics=engine;
  return engine;
}
export const {lyricFrame,createLyricsScroller,lowerThirdFrame,createSongRevealGate,setLyricsPresence}=installLyricsEngine();
