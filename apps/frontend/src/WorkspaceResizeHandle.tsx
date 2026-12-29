import {useEffect,useRef,useState} from 'react';
import type {AdminLayout} from './adminLayout';

export function WorkspaceWidthHandle({width,onChange}:{width:number;onChange:(width:number)=>void}){
  const ref=useRef<HTMLDivElement>(null),drag=useRef<{x:number;width:number}|null>(null),[actual,setActual]=useState(width);
  const desired=useRef(width);desired.current=width;
  function limit(value:number){const parent=ref.current?.parentElement;if(!parent)return value;const css=getComputedStyle(parent),available=parent.clientWidth-parseFloat(css.paddingLeft)-parseFloat(css.paddingRight);return Math.round(Math.max(280,Math.min(1200,available-496,value)));}
  useEffect(()=>{
    const parent=ref.current?.parentElement;if(!parent)return;
    const measure=()=>{const value=limit(desired.current);parent.style.setProperty('--ops-dock-width',value+'px');setActual(value);};
    measure();const observer=new ResizeObserver(measure);observer.observe(parent);return()=>{observer.disconnect();parent.style.removeProperty('--ops-dock-width');};
  },[]);
  useEffect(()=>{const value=limit(width);ref.current?.parentElement?.style.setProperty('--ops-dock-width',value+'px');setActual(value);},[width]);
  return <div ref={ref} className="ops-workspace-resizer" role="separator" aria-label="Ancho del área personalizable" aria-orientation="vertical" aria-valuemin={280} aria-valuemax={1200} aria-valuenow={actual} tabIndex={0} title="Arrastrá para ajustar el ancho. Doble clic: ancho inicial."
    onPointerDown={e=>{if(e.button!==0)return;e.preventDefault();e.currentTarget.focus();e.currentTarget.setPointerCapture(e.pointerId);drag.current={x:e.clientX,width:limit(desired.current)};}}
    onPointerMove={e=>{if(drag.current)onChange(limit(drag.current.width+drag.current.x-e.clientX));}}
    onPointerUp={()=>{drag.current=null;}} onPointerCancel={()=>{drag.current=null;}} onLostPointerCapture={()=>{drag.current=null;}} onDoubleClick={()=>onChange(700)}
    onKeyDown={e=>{if(['ArrowLeft','ArrowRight','Home','End','Enter'].includes(e.key)){e.preventDefault();onChange(e.key==='Home'?280:e.key==='End'?limit(1200):e.key==='Enter'?700:limit(limit(desired.current)+(e.key==='ArrowLeft'?20:-20)*(e.shiftKey?5:1)));}}}><span aria-hidden="true">⋮</span></div>;
}

export function WorkspaceSplitHandle({layout,onChange}:{layout:AdminLayout;onChange:(value:number)=>void}){
  const ref=useRef<HTMLDivElement>(null),drag=useRef<{start:number;split:number;length:number;vertical:boolean}|null>(null),[vertical,setVertical]=useState(false);
  useEffect(()=>{const parent=ref.current?.closest('.ops-dock-slots');if(!parent)return;const measure=()=>setVertical(getComputedStyle(parent).getPropertyValue('--ops-dock-stacked').trim()==='1');measure();const observer=new ResizeObserver(measure);observer.observe(parent);return()=>observer.disconnect();},[layout.direction]);
  return <div ref={ref} className="ops-workspace-splitter" role="separator" aria-label="Proporción entre paneles" aria-orientation={vertical?'horizontal':'vertical'} aria-valuemin={25} aria-valuemax={80} aria-valuenow={Math.round(layout.split*100)} tabIndex={0} title="Arrastrá para repartir el espacio entre paneles. Doble clic: restaurar."
    onPointerDown={e=>{if(e.button!==0)return;e.preventDefault();e.currentTarget.focus();e.currentTarget.setPointerCapture(e.pointerId);const parent=e.currentTarget.closest('.ops-dock-slots')!,box=parent.getBoundingClientRect();drag.current={start:vertical?e.clientY:e.clientX,split:layout.split,length:(vertical?box.height:box.width)-12,vertical};}}
    onPointerMove={e=>{const active=drag.current;if(active)onChange(Math.max(.25,Math.min(.8,active.split+((active.vertical?e.clientY:e.clientX)-active.start)/Math.max(1,active.length))));}}
    onPointerUp={()=>{drag.current=null;}} onPointerCancel={()=>{drag.current=null;}} onLostPointerCapture={()=>{drag.current=null;}} onDoubleClick={()=>onChange(.64)}
    onKeyDown={e=>{if(['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Home','End','Enter'].includes(e.key)){e.preventDefault();onChange(e.key==='Home'?.25:e.key==='End'?.8:e.key==='Enter'?.64:Math.max(.25,Math.min(.8,layout.split+(['ArrowLeft','ArrowUp'].includes(e.key)?-.03:.03)*(e.shiftKey?3:1))));}}}><span aria-hidden="true">{vertical?'⋯':'⋮'}</span></div>;
}
