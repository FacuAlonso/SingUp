import {useLayoutEffect,useRef,useState} from 'react';

const KEY='singup-admin-lyrics-width',HANDLE=16;
export function AdminPanelDivider({enabled}:{enabled:boolean}){
  const handle=useRef<HTMLDivElement>(null),value=useRef(400),preferred=useRef<number|null>(null),drag=useRef<{x:number;width:number;cursor:string;selection:string}|null>(null);
  const [size,setSize]=useState(400),[bounds,setBounds]=useState({min:260,max:900});
  const limits=useRef(bounds);
  const container=()=>handle.current?.parentElement;
  function apply(width:number){
    const next=Math.round(Math.max(limits.current.min,Math.min(limits.current.max,width)));
    value.current=next;setSize(next);container()?.style.setProperty('--ops-lyrics-width',next+'px');
  }
  function persist(){preferred.current=value.current;try{localStorage.setItem(KEY,String(value.current));}catch{}}
  function finish(){
    const active=drag.current;if(!active)return;
    drag.current=null;document.body.style.cursor=active.cursor;document.body.style.userSelect=active.selection;handle.current?.removeAttribute('data-dragging');persist();
  }
  function reset(){preferred.current=null;try{localStorage.removeItem(KEY);}catch{}const parent=container();if(parent)apply(parseFloat(getComputedStyle(parent).getPropertyValue('--ops-lyrics-default'))||400);}
  useLayoutEffect(()=>{
    if(!enabled)return;const parent=container();if(!parent)return;
    try{const stored=localStorage.getItem(KEY),parsed=Number(stored);preferred.current=stored&&Number.isFinite(parsed)&&parsed>0?parsed:null;}catch{}
    const measure=()=>{
      if(drag.current)return;
      const css=getComputedStyle(parent),available=parent.clientWidth-parseFloat(css.paddingLeft)-parseFloat(css.paddingRight);
      const sync=parent.querySelector('.ops-sync-panel') as HTMLElement|null;
      const extra=sync&&getComputedStyle(parent).gridTemplateRows.split(' ').length===1?sync.getBoundingClientRect().width+12:0;
      const max=Math.max(260,Math.min(900,available-HANDLE-480-extra));limits.current={min:260,max};setBounds(limits.current);
      apply(preferred.current??(parseFloat(css.getPropertyValue('--ops-lyrics-default'))||400));
    };
    measure();const observer=new ResizeObserver(measure);observer.observe(parent);window.addEventListener('blur',finish);
    return()=>{observer.disconnect();window.removeEventListener('blur',finish);finish();};
  },[enabled]);
  return <div ref={handle} className="ops-panel-divider" hidden={!enabled} role="separator" aria-label="Ancho del panel de letras" aria-orientation="vertical" aria-controls="ops-main-section ops-lyrics-section" aria-valuemin={bounds.min} aria-valuemax={bounds.max} aria-valuenow={size} aria-valuetext={size+' píxeles para letras'} tabIndex={0} title="Arrastrá para ajustar los paneles. Doble clic para restablecer. También podés usar las flechas."
    onPointerDown={event=>{if(event.button!==0)return;event.preventDefault();event.currentTarget.focus();event.currentTarget.setPointerCapture(event.pointerId);drag.current={x:event.clientX,width:value.current,cursor:document.body.style.cursor,selection:document.body.style.userSelect};document.body.style.cursor='col-resize';document.body.style.userSelect='none';event.currentTarget.dataset.dragging='true';}}
    onPointerMove={event=>{if(drag.current)apply(drag.current.width-(event.clientX-drag.current.x));}}
    onPointerUp={event=>{finish();if(event.currentTarget.hasPointerCapture(event.pointerId))event.currentTarget.releasePointerCapture(event.pointerId);}}
    onPointerCancel={finish} onLostPointerCapture={finish} onDoubleClick={reset}
    onKeyDown={event=>{if(['ArrowLeft','ArrowRight','Home','End','Enter'].includes(event.key)){event.preventDefault();if(event.key==='Enter'){reset();return;}apply(event.key==='Home'?limits.current.min:event.key==='End'?limits.current.max:value.current+(event.key==='ArrowLeft'?20:-20)*(event.shiftKey?5:1));persist();}}}><span aria-hidden="true">⋮</span></div>;
}
