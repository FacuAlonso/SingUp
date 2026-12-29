// Arrival latency must not pull the transport backwards on every snapshot.
export function createServerClock(monotonic=()=>performance.now(),wall=()=>Date.now()){
  let offset=wall()-monotonic(),last=-Infinity,seeded=false,calibrated=false,best=Infinity,windowAt=monotonic();
  return {
    now(){last=Math.max(last,monotonic()+offset);return last;},
    seed(serverTime){if(!seeded&&Number.isFinite(serverTime)){offset=serverTime-monotonic();seeded=true;}},
    pong(serverTime,sentAt){
      const at=monotonic(),rtt=at-sentAt;
      if(!Number.isFinite(serverTime)||!Number.isFinite(rtt)||rtt<0||rtt>2000)return false;
      if(at-windowAt>60000){best=Infinity;windowAt=at;}
      if(rtt>best+25)return false;
      best=Math.min(best,rtt);const next=serverTime-(sentAt+at)/2;
      offset=calibrated?offset+Math.max(-100,Math.min(100,next-offset)):next;
      calibrated=seeded=true;return true;
    },
    reconnect(){best=Infinity;windowAt=monotonic();}
  };
}
