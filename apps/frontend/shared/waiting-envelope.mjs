// Shared by the web Stage and the persistent audio tab in the native Stage.
export function createWaitingEnvelope(){
  if(typeof window!=='undefined')window.__singupCreateWaitingEnvelope=createWaitingEnvelope;
  let started=null;
  return {
    reset(){started=null;},
    sample({playing,now,phase,deadlineMs,pausedAtMs,fadeInMs=3000,fadeOutMs=3000}){
      if(!playing){started=null;return 0;}
      if(started===null)started=now;
      const incoming=fadeInMs>0?Math.min(1,Math.max(0,now-started)/fadeInMs):1;
      // COUNTDOWN remains silent at zero until the server changes phase.
      // Never use `remaining > 0` to decide whether the fade still applies.
      const left=Math.max(0,(deadlineMs??now)-Math.min(now,pausedAtMs??Infinity));
      const outgoing=phase==='COUNTDOWN'?(fadeOutMs>0?Math.min(1,left/fadeOutMs):left>0?1:0):1;
      return incoming*outgoing;
    }
  };
}
