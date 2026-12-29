// A temporary minimized page checks a boolean; no cookie/account contents are read.
export async function checkYouTubeAccount(cdp,context,onError=()=>{}){
  let page;
  try{
    const pageEvent=context.waitForEvent('page',{timeout:5000});
    await cdp.send('Target.createTarget',{url:'about:blank',newWindow:true,windowState:'minimized',background:true});
    page=await pageEvent;
    await page.goto('https://www.youtube.com/',{waitUntil:'domcontentloaded',timeout:12000});
    await page.waitForFunction(()=>typeof window.ytcfg?.get?.('LOGGED_IN')==='boolean',{},{timeout:3000}).catch(()=>{});
    return await page.evaluate(()=>{
      const flag=window.ytcfg?.get?.('LOGGED_IN');
      return flag===true?'signed_in':flag===false?'signed_out':'unknown';
    });
  }catch(error){onError(error.message);return 'unknown';}
  finally{if(page&&!page.isClosed())await page.close().catch(()=>{});}
}

