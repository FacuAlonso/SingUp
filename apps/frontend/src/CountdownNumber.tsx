import {useLayoutEffect,useRef} from 'react';

export function CountdownNumber({seconds,remainingMs}:{seconds:number;remainingMs:number}) {
  const element=useRef<HTMLElement>(null),latest=useRef(remainingMs);latest.current=remainingMs;
  useLayoutEffect(()=>{
    if(!element.current)return;
    const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
    const animation=element.current.animate(reduced?
      [{opacity:.5},{opacity:.5,offset:.65},{opacity:0}]:
      [{opacity:0,transform:'scale(.42)'},{opacity:.55,transform:'scale(.9)',offset:.24},{opacity:.2,transform:'scale(1.65)',offset:.65},{opacity:0,transform:'scale(2.8)'}],
      {duration:1000,easing:'linear',fill:'both'});
    animation.currentTime=Math.min(999,Math.max(0,1000-(latest.current-(seconds-1)*1000)));
    return()=>animation.cancel();
  },[seconds]);
  return <strong ref={element} className="stage-count">{seconds}</strong>;
}
