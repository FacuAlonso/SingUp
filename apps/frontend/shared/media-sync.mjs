// Self-contained: installed in the native video document as well as web Stage.
export function installMediaSync(){
  function createMediaSynchronizer(){
    let key=null,entry=null,pending=true,driftSince=null,direction=0,lastSeek=-Infinity,seeks=[];
    return {
      reset(){key=null;entry=null;pending=true;driftSince=null;direction=0;lastSeek=-Infinity;seeks=[];},
      sample({entryId,revision,targetMs,currentMs,nowMs,playing,canSeek,buffering=false}){
        const next=entryId+':'+revision;
        if(entry!==entryId){entry=entryId;seeks=[];lastSeek=-Infinity;}
        if(next!==key){key=next;pending=true;driftSince=null;direction=0;}
        const result={seekMs:null,rate:1,limited:false,reason:null};
        if(!Number.isFinite(targetMs)||!Number.isFinite(currentMs)||!Number.isFinite(nowMs))return result;
        const drift=targetMs-currentMs,size=Math.abs(drift);
        if(pending){
          if(!canSeek)return result;
          pending=false;
          if(size>120){lastSeek=nowMs;return {...result,seekMs:Math.max(0,targetMs),reason:'command'};}
        }
        if(!playing||buffering||!canSeek){driftSince=null;return result;}
        if(size<250){driftSince=null;direction=0;return result;}
        result.rate=1+Math.max(-.03,Math.min(.03,drift/20000));
        if(size<1500){driftSince=null;return result;}
        if(driftSince===null||direction!==Math.sign(drift)){driftSince=nowMs;direction=Math.sign(drift);}
        if(nowMs-driftSince<2000||nowMs-lastSeek<8000)return result;
        seeks=seeks.filter(at=>nowMs-at<30000);
        if(seeks.length>=3){result.limited=true;return result;}
        seeks.push(nowMs);lastSeek=nowMs;driftSince=null;
        return {...result,rate:1,seekMs:Math.max(0,targetMs),reason:'drift'};
      }
    };
  }
  const engine={createMediaSynchronizer};
  if(typeof window!=='undefined')window.__singupMedia=engine;
  return engine;
}
export const {createMediaSynchronizer}=installMediaSync();

// Missing video is different from ordinary buffering. Recover at most twice
// per song, after a sustained absence, without touching the transport clock.
export function createMissingMediaRecovery(){
  let entry=null,since=null,last=-Infinity,attempts=0;
  return {reset(){entry=null;since=null;last=-Infinity;attempts=0;},sample({entryId,missing,nowMs}){
    if(entry!==entryId){entry=entryId;since=null;last=-Infinity;attempts=0;}
    if(!missing){since=null;return false;}
    if(since===null)since=nowMs;
    if(nowMs-since<8000||nowMs-last<15000||attempts>=2)return false;
    attempts++;last=nowMs;since=null;return true;
  }};
}
