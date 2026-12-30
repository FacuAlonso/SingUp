// Keep fullscreen intent separate from document/Chrome navigation resets.
export function createStageWindowController(cdp,targetId){
  let full=false,wanted=false,navigating=false,restore='normal',pending=null;
  async function read(){
    const {bounds}=await cdp.send('Browser.getWindowForTarget',{targetId});
    full=bounds.windowState==='fullscreen';return bounds;
  }
  async function refresh(){await read();if(!navigating&&!pending)wanted=full;return full;}
  async function apply(entering){
    const {windowId}=await cdp.send('Browser.getWindowForTarget',{targetId});
    await cdp.send('Browser.setWindowBounds',{windowId,bounds:{windowState:entering?'fullscreen':restore}});
    for(let i=0;i<80;i++){
      await read();if(full===entering)return full;
      await new Promise(resolve=>setTimeout(resolve,50));
    }
    throw Error('No se pudo cambiar la pantalla completa. Usá el control de pantalla completa del navegador.');
  }
  return {refresh,get fullscreen(){return full;},beginNavigation(){navigating=true;},async restoreAfterNavigation(){
    if(pending)await pending.catch(()=>{});
    if(navigating)await read();else await refresh();
    try{if(wanted&&!full)await apply(true);return full;}finally{navigating=false;wanted=full;}
  },toggle(){
    if(!pending)pending=(async()=>{
      const bounds=await read();const entering=!full;
      if(entering)restore=bounds.windowState==='maximized'?'maximized':'normal';
      wanted=entering;return apply(entering);
    })().finally(()=>{pending=null;});
    return pending;
  }};
}
