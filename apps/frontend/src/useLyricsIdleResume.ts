import {useCallback,useEffect,useRef} from 'react';

export function useLyricsIdleResume(resume:()=>void,identity:number|undefined){
  const callback=useRef(resume),timer=useRef<ReturnType<typeof setTimeout>|undefined>(undefined),held=useRef(false);callback.current=resume;
  const interact=useCallback(()=>{
    clearTimeout(timer.current);
    const check=()=>{if(held.current){timer.current=setTimeout(check,10000);return;}callback.current();};
    timer.current=setTimeout(check,10000);
  },[]);
  useEffect(()=>{held.current=false;clearTimeout(timer.current);const release=()=>{if(held.current){held.current=false;interact();}};window.addEventListener('pointerup',release);window.addEventListener('pointercancel',release);return()=>{clearTimeout(timer.current);window.removeEventListener('pointerup',release);window.removeEventListener('pointercancel',release);};},[identity,interact]);
  return {interact,events:{onPointerDownCapture:()=>{held.current=true;interact();},onPointerMoveCapture:(event:{buttons:number})=>{if(event.buttons)interact();},onWheelCapture:interact,onTouchMoveCapture:interact,onKeyDownCapture:interact}};
}
