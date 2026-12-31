import {lyricsStyles} from '../src/lyricsStyles';
import { test, expect, type BrowserContext, type WebSocketRoute } from "@playwright/test";
import { Buffer } from "node:buffer";

function testAudio() {
  // Independent from the host's personal waiting-music folder.
  const rate=8000,size=Math.round(188.37*rate)*2,bytes=Buffer.alloc(44+size);
  bytes.write("RIFF",0);bytes.writeUInt32LE(36+size,4);bytes.write("WAVEfmt ",8);
  bytes.writeUInt32LE(16,16);bytes.writeUInt16LE(1,20);bytes.writeUInt16LE(1,22);
  bytes.writeUInt32LE(rate,24);bytes.writeUInt32LE(rate*2,28);bytes.writeUInt16LE(2,32);bytes.writeUInt16LE(16,34);
  bytes.write("data",36);bytes.writeUInt32LE(size,40);return bytes;
}
const audioBytes=testAudio();

const song = {id:1,youtubeId:"abcdefghijk",youtubeUrl:"https://www.youtube.com/watch?v=abcdefghijk",title:"Una canción para la fiesta",channel:"Artista",singer:"Caro",guestName:"Caro",preparationStatus:"READY_WITH_LYRICS",preparationMessage:"Letras listas",lyricsOffsetMs:0,disposition:"ACTIVE",lyrics:{globalOffsetMs:0,segments:[{id:"a",text:"Esta es la primera línea",startMs:10000,endMs:12000},{id:"b",text:"Y esta es la siguiente",startMs:12000,endMs:14000}]}};

test('tamaño de letra se guarda y cambia Stage sin alterar el transporte',async({page,context})=>{
  const f=await mock(context);desktopFixture(f);await fakeStageYoutube(context);
  Object.assign(f.state.playback,{status:'PAUSED',positionMs:45000});
  await context.addInitScript(()=>sessionStorage.setItem('singup-admin-token','test'));
  await page.setViewportSize({width:1440,height:900});await page.goto('/admin');
  const stage=await context.newPage();await stage.goto('/stage');
  const viewport=stage.locator('.stage-lyrics');await expect(viewport).toBeVisible();
  const original=await viewport.evaluate(el=>parseFloat(getComputedStyle(el).fontSize));
  await page.getByRole('button',{name:'Configuración',exact:true}).click();
  const size=page.getByLabel('Tamaño de la letra');await size.focus();await size.press('End');
  for(let i=0;i<5;i++)await size.press('ArrowLeft');
  await expect(size).toHaveValue('135');
  await page.getByRole('button',{name:'Guardar y aplicar en vivo'}).click();
  await expect.poll(()=>f.state.stage.lyricsSizePercent).toBe(135);
  await expect.poll(()=>viewport.evaluate(el=>parseFloat(getComputedStyle(el).fontSize))).toBeCloseTo(original*1.35,1);
  expect(f.commands).toHaveLength(0);
  await expect(page.getByText('Permitir inicio automático sin letras')).toHaveCount(0);
});

test('parada de emergencia actúa en un clic sin revisión y está disponible en multivista',async({page,context})=>{
  const f=await mock(context);desktopFixture(f);
  await context.route('**/api/queue/*/lyrics-sources',route=>route.fulfill({json:{mode:'auto',defaultKey:null,options:[],errors:[],needsReview:false,summary:'Sin letras',lyricsRevision:0}}));
  await context.addInitScript(()=>sessionStorage.setItem('singup-admin-token','test'));
  await page.setViewportSize({width:1024,height:768});await page.goto('/admin');
  const stop=page.getByRole('button',{name:'Detener show',exact:true});await expect(stop).toBeInViewport({ratio:1});
  await stop.click();await expect(stop).toHaveText('■SHOW DETENIDORetomá desde los controles');
  expect(f.commands).toHaveLength(1);expect(f.commands[0].command).toBe('hold');
  expect(f.commands[0].expectedRevision).toBeUndefined();
  expect(f.state.playback.status).toBe('HELD');expect(f.state.queue).toHaveLength(24);
  await page.getByRole('button',{name:'▶ Reproducir',exact:true}).click();
  await expect(stop).toBeEnabled();
  await page.getByRole('button',{name:'Multivista de letras',exact:true}).click();
  await page.getByRole('button',{name:'Detener show',exact:true}).click();
  expect(f.commands.map(command=>command.command)).toEqual(['hold','play','hold']);
});

test('preview de estilos conserva geometría al abrir Admin directamente',async({page,context})=>{
  const f=await mock(context);desktopFixture(f);
  await context.addInitScript(()=>sessionStorage.setItem('singup-admin-token','test'));
  await page.goto('/admin');
  await page.getByRole('button',{name:/Estilo:.*Ver galería/}).click();
  const gallery=page.getByRole('dialog',{name:'Estilo global de letras'});
  await expect(gallery.locator('.ops-style-demo')).toHaveCount(lyricsStyles.length);
  const invalid=await gallery.locator('.ops-style-demo').evaluateAll(cards=>cards.flatMap(card=>{
    const viewport=card.querySelector('.stage-lyrics')!,row=card.querySelector('.is-current')!;
    const style=getComputedStyle(viewport),line=getComputedStyle(row),rect=viewport.getBoundingClientRect(),preview=card.getBoundingClientRect();
    return style.position!=='absolute'||!Number.isFinite(parseFloat(style.getPropertyValue('--line-height')))||parseFloat(line.height)<=0||rect.width>preview.width||rect.height>preview.height
      ?[viewport.className]:[];
  }));
  expect(invalid).toEqual([]);
  await expect(gallery.locator('.ops-style-card').first()).toHaveAttribute('aria-label','Estilo Zoom infinito');
  await gallery.getByRole('button',{name:'Grandes',exact:true}).click();
  await expect(gallery.locator('.ops-style-card')).toHaveCount(7);
  await gallery.getByRole('button',{name:'Estilo Primer plano',exact:true}).click();
  await expect.poll(()=>f.state.stage.lyricsPreset).toBe('zoom-close');
  await page.screenshot({path:test.info().outputPath('admin-style-preview.png')});
});

function desktopFixture(f:any){
  const tracks=[['Don','Miranda!'],['Cupido','TINI'],['LALALA','Lali'],['Cruel Summer','Taylor Swift'],['Disciplina','Lali'],['La Triple T','TINI'],['Espresso','Sabrina Carpenter'],['En la ciudad','Emilia']];
  const lines=['Hoy las luces nos invitan a cantar','La noche recién empieza','Cada voz encuentra su lugar','Y el escenario vuelve a brillar'];
  const lyrics={globalOffsetMs:0,segments:Array.from({length:40},(_,i)=>({id:'desktop-'+i,text:lines[i%lines.length],startMs:10000+i*3000,endMs:13000+i*3000}))};
  f.state.queue=Array.from({length:24},(_,i)=>({...song,id:i+1,title:tracks[i%tracks.length][1]+' - '+tracks[i%tracks.length][0],songTitle:tracks[i%tracks.length][0],songArtist:tracks[i%tracks.length][1],singer:['Facu','Caro','Julieta'][i%3],preparationStatus:i%7===4?'SEARCHING_LYRICS':'READY_WITH_LYRICS',lyrics,lyricsMode:'auto',lyricsRevision:0,lyricsOffsetMs:-350,lyricsSelection:{label:'LRCLIB · '+tracks[i%tracks.length][1],mode:'auto',selectedKey:'test',needsReview:false,optionsCount:1}}));
  f.state.party.name='SingUp';
  Object.assign(f.state.playback,{activeEntry:f.state.queue[0],status:'PLAYING',view:'song',positionMs:45000,observedAtMs:Date.now(),durationMs:240000,stageConnected:true,stageReady:true,stages:[{id:'desktop-stage',ready:true,error:null}]});
}

test('atajos de letras serializan desfase, sincronizan sin manual y respetan campos de edición',async({page,context})=>{
  const f=await mock(context);desktopFixture(f);Object.assign(f.state.playback,{status:'PAUSED',positionMs:45000});
  await context.addInitScript(()=>sessionStorage.setItem('singup-admin-token','test'));
  const updates:any[]=[];
  await context.route(/\/api\/queue\/1\/lyrics-(offset|control|visibility)$/,async route=>{
    const body=route.request().postDataJSON(),item=f.state.queue[0],path=route.request().url().split('/').at(-1);updates.push({path,...body});
    await new Promise(resolve=>setTimeout(resolve,50));
    if(path!=='lyrics-offset')expect(body.expectedRevision).toBe(item.lyricsRevision);
    if(path==='lyrics-offset')item.lyricsOffsetMs=body.offsetMs;
    if(path==='lyrics-visibility')item.lyricsHidden=body.hidden;
    if(path==='lyrics-control'){item.lyricsMode=body.action==='sync'?'auto':'manual';item.lyricsLine=body.lineIndex;if(body.action==='sync')item.lyricsOffsetMs=45000-item.lyrics.segments[body.lineIndex].startMs;}
    if(path!=='lyrics-offset')item.lyricsRevision++;f.publish();await route.fulfill({json:item});
  });
  await page.setViewportSize({width:1920,height:1080});await page.goto('/admin');
  await expect(page.locator('.ops-lyric-context .current')).toContainText('Y el escenario vuelve a brillar');
  await page.keyboard.press('ArrowRight');await page.keyboard.press('ArrowRight');
  await expect.poll(()=>updates.filter(item=>item.path==='lyrics-offset').map(item=>item.offsetMs)).toEqual([150,650]);
  await expect(page.locator('#lyrics-offset-applied')).toContainText('0,650 s');
  await page.keyboard.press('ArrowLeft');await expect(page.locator('#lyrics-offset-applied')).toContainText('0,150 s');
  await page.keyboard.press('ArrowUp');await expect.poll(()=>f.state.queue[0].lyricsLine).toBe(10);expect(f.state.queue[0].lyricsMode).toBe('auto');
  await page.keyboard.press('ArrowDown');await expect.poll(()=>f.state.queue[0].lyricsLine).toBe(11);expect(f.state.queue[0].lyricsMode).toBe('auto');
  await page.keyboard.press('h');await expect(page.getByRole('button',{name:'Mostrar letra',exact:true})).toBeVisible();
  await page.keyboard.press('h');await expect(page.getByRole('button',{name:'Ocultar letra',exact:true})).toBeVisible();
  const count=updates.length,input=page.getByLabel('Buscar en la cola',{exact:true});await input.fill('h');await input.press('ArrowLeft');await input.press('ArrowDown');await input.press('h');
  await page.waitForTimeout(150);expect(updates).toHaveLength(count);
  await input.fill('');await page.locator('.ops-full-lyrics').evaluate(el=>el.scrollTop=el.scrollHeight);
  await expect(page.getByRole('button',{name:'Siguiente línea →',exact:true})).toBeInViewport({ratio:1});
  const areas=await page.locator('.ops-center,.ops-lyrics-panel,.ops-sync-panel').evaluateAll(elements=>elements.map(el=>{const r=el.getBoundingClientRect();return {x:r.x,right:r.right,top:r.top};}));
  expect(areas[2].x).toBeGreaterThan(areas[1].right);expect(areas[2].top).toBe(areas[1].top);expect(f.commands).toHaveLength(0);
  await page.getByLabel('Encontrar un verso').fill('cada voz');await expect(page.locator('.ops-full-lyrics button')).toHaveCount(10);
  await page.locator('.ops-full-lyrics button').first().click();await expect(page.getByLabel('Encontrar un verso')).toHaveValue('');await expect(page.locator('.ops-full-lyrics button')).toHaveCount(40);
  await expect(page.locator('#lyrics-offset-applied')).toContainText('29,000 s');
  Object.assign(f.state.queue[0],{lyricsMode:'manual',lyricsLine:0,lyrics:{...f.state.queue[0].lyrics,timingPrecision:'none'}});f.publish();
  await expect(page.locator('.ops-manual-lyrics .ops-badge')).toHaveText('Manual');await page.getByRole('heading',{name:'Letras',exact:true}).click();await page.keyboard.press('ArrowDown');
  await expect.poll(()=>updates.at(-1)).toMatchObject({action:'select',lineIndex:1});await expect.poll(()=>f.state.queue[0].lyricsLine).toBe(1);
  expect(f.state.queue[0].lyricsMode).toBe('manual');expect(f.state.queue[0].lyricsOffsetMs).toBe(29000);
  await page.screenshot({path:test.info().outputPath('three-panel-admin.png')});
});

test('multivista elige fuente y línea en un clic y filtra sin perder controles',async({page,context})=>{
  const f=await mock(context);desktopFixture(f);Object.assign(f.state.playback,{status:'PAUSED',positionMs:45000});
  await context.addInitScript(()=>sessionStorage.setItem('singup-admin-token','test'));
  const rows=f.state.queue[0].lyrics,updates:any[]=[];let selected='source-0';
  const sources=()=>({options:Array.from({length:8},(_,i)=>({key:'source-'+i,label:'Fuente '+i,lyrics:rows})),selectedKey:selected,defaultKey:'source-0',mode:selected,errors:[],label:selected,optionsCount:8,lyricsRevision:f.state.queue[0].lyricsRevision});
  await context.route('**/api/queue/1/lyrics-sources',route=>route.fulfill({json:sources()}));
  await context.route('**/api/queue/1/lyrics-source',async route=>{selected=route.request().postDataJSON().sourceKey;updates.push('source');f.state.queue[0].lyricsRevision++;f.publish();await route.fulfill({json:f.state.queue[0]});});
  await context.route('**/api/queue/1/lyrics-control',async route=>{const body=route.request().postDataJSON(),item=f.state.queue[0];expect(body.expectedRevision).toBe(item.lyricsRevision);updates.push(body);Object.assign(item,{lyricsMode:'auto',lyricsLine:body.lineIndex,lyricsOffsetMs:45000-rows.segments[body.lineIndex].startMs,lyricsRevision:item.lyricsRevision+1});f.publish();await route.fulfill({json:item});});
  for(const width of [1920,1366,1024,700]){
    await page.setViewportSize({width,height:900});await page.goto('/admin/lyrics');
    await expect(page.getByLabel('Control de líneas de letras')).toBeVisible();
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  }
  await page.setViewportSize({width:1366,height:768});await page.goto('/admin/lyrics');
  await page.getByLabel('Filtrar fuentes de letras').fill('Fuente 7');
  await expect(page.locator('.ops-live-source')).toHaveCount(1);
  await page.getByRole('button',{name:/Usar línea 12 de Fuente 7:/}).click();
  await expect.poll(()=>updates.length).toBe(2);expect(updates[0]).toBe('source');expect(updates[1]).toMatchObject({action:'sync',lineIndex:11});
  await expect(page.locator('.ops-manual-lyrics .ops-badge')).toHaveText('Automático');
  await expect(page.locator('#lyrics-offset-applied')).toContainText('2,000 s');
  await page.getByLabel('Filtrar fuentes de letras').fill('');
  await page.getByRole('button',{name:'● Fuente 7',exact:true}).click();
  await expect.poll(()=>page.locator('.ops-live-grid').evaluate(el=>el.scrollLeft)).toBeGreaterThan(100);
  await expect(page.getByRole('button',{name:'Siguiente línea →',exact:true})).toBeInViewport({ratio:1});expect(f.commands).toHaveLength(0);
  await page.screenshot({path:test.info().outputPath('three-panel-monitor.png')});
});

test('barra de multivista mueve Stage al soltar, respeta pausa y separa la vista previa',async({page,context})=>{
  const f=await mock(context);desktopFixture(f);Object.assign(f.state.playback,{status:'PAUSED',positionMs:45000});
  await context.addInitScript(()=>sessionStorage.setItem('singup-admin-token','test'));
  await context.route('**/api/queue/1/lyrics-sources',route=>route.fulfill({json:{options:[{key:'test',label:'Fuente actual',lyrics:f.state.queue[0].lyrics}],selectedKey:'test',defaultKey:'test',mode:'auto',errors:[],optionsCount:1,label:'Fuente actual'}}));
  await page.setViewportSize({width:1920,height:1080});await page.goto('/admin/lyrics');
  const other=await context.newPage();await other.goto('/admin');
  const slider=page.getByRole('slider',{name:'Tiempo de comparación de letras'}),mode=page.getByLabel('Modo de la barra de tiempo');
  await expect(slider).toHaveValue('45000');await expect(mode).toHaveValue('video');
  await slider.press('Home');await expect.poll(()=>f.commands.length).toBe(1);expect(f.commands[0]).toMatchObject({command:'seek',positionMs:0,expectedRevision:0});
  await expect(other.getByRole('slider',{name:'Posición de reproducción'})).toHaveValue('0');expect(f.state.playback.status).toBe('PAUSED');
  const box=(await slider.boundingBox())!;await page.mouse.move(box.x+box.width*.2,box.y+box.height/2);await page.mouse.down();await page.mouse.move(box.x+box.width*.6,box.y+box.height/2,{steps:12});
  expect(f.commands).toHaveLength(1);const draft=await slider.inputValue();f.publish();await expect(slider).toHaveValue(draft);
  await page.mouse.up();await expect.poll(()=>f.commands.length).toBe(2);expect(f.commands[1]).toMatchObject({command:'seek',expectedRevision:1});expect(f.commands[1].positionMs).toBeGreaterThan(100000);expect(f.state.playback.status).toBe('PAUSED');
  await mode.selectOption('preview');await slider.press('Home');await expect(slider).toHaveValue('0');expect(f.commands).toHaveLength(2);
  await page.getByRole('button',{name:'Seguir video',exact:true}).click();await expect(mode).toHaveValue('video');await expect(slider).toHaveValue(String(f.state.playback.positionMs));
  await context.route('**/api/playback/command',route=>route.fulfill({status:409,json:{detail:'La reproducción cambió. Volvé a intentar.'}}));
  await slider.press('End');await expect(page.getByRole('alert')).toContainText('La reproducción cambió');await expect(slider).toBeEnabled();await expect(slider).toHaveValue(String(f.state.playback.positionMs));
});

test('comparación de fuentes sigue el video, desplaza cada letra y sólo aplica al elegir',async({page,context})=>{
  const f=await mock(context),applied:any[]=[];
  Object.assign(f.state.playback,{activeEntry:{...song},status:'PAUSED',view:'song',positionMs:10000});
  await context.addInitScript(()=>sessionStorage.setItem('singup-admin-token','test'));
  const rows=(shift:number)=>Array.from({length:25},(_,i)=>({id:'live-'+shift+'-'+i,text:'Verso '+i+' de esta fuente',startMs:i*3000+shift,endMs:(i+1)*3000+shift}));
  let sources:any={options:[{key:'a',label:'LRCLIB A',lyrics:{globalOffsetMs:0,segments:rows(0)}},{key:'b',label:'YouTube B',lyrics:{globalOffsetMs:0,segments:rows(1500)}},{key:'plain',label:'Texto sin tiempos',lyrics:{globalOffsetMs:0,timingPrecision:'none',segments:[{id:'plain-1',text:'Letra para control manual',startMs:0,endMs:0}]}}],defaultKey:'a',errors:[],mode:'auto',selectedKey:'a',label:'LRCLIB A',summary:'Tres alternativas',needsReview:true,optionsCount:3,lyricsRevision:0};
  await context.route('**/api/queue/1/lyrics-sources',route=>route.fulfill({json:sources}));
  await context.route('**/api/queue/1/lyrics-source',async route=>{const body=route.request().postDataJSON();applied.push(body);sources={...sources,mode:body.sourceKey,selectedKey:body.sourceKey,label:'YouTube B',lyricsRevision:1};await route.fulfill({json:{...song}});});
  await page.goto('/admin');await page.getByRole('button',{name:'Comparar y elegir fuente',exact:true}).click();
  await page.getByRole('button',{name:'Comparar en vivo',exact:true}).click();
  const live=page.getByLabel('Comparación de letras en vivo'),a=live.getByRole('article',{name:'LRCLIB A',exact:true}),b=live.getByRole('article',{name:'YouTube B',exact:true});
  await expect(a.locator('[aria-current=true]')).toContainText('Verso 3');await expect(b.locator('[aria-current=true]')).toContainText('Verso 2');
  expect(await a.locator('.ops-live-viewport').evaluate(el=>el.scrollTop)).toBeGreaterThan(0);
  await expect(live.getByRole('article',{name:'Texto sin tiempos',exact:true})).toContainText('Letra para control manual');
  expect(applied).toHaveLength(0);expect(f.commands).toHaveLength(0);
  Object.assign(f.state.playback,{status:'PLAYING',observedAtMs:Date.now()});f.publish();
  const clock=await live.locator('.ops-live-clock>strong').innerText();
  await expect.poll(()=>live.locator('.ops-live-clock>strong').innerText()).not.toBe(clock);
  Object.assign(f.state.playback,{status:'PAUSED',positionMs:40000});f.publish();
  await expect(a.locator('[aria-current=true]')).toContainText('Verso 13');
  await a.locator('.ops-live-viewport').dispatchEvent('wheel',{deltaY:200});
  await expect(live.getByLabel('Desplazar automáticamente')).not.toBeChecked();
  await live.getByLabel('Modo de la barra de tiempo').selectOption('preview');
  await live.getByRole('slider',{name:'Tiempo de comparación de letras'}).press('Home');
  await expect(a.locator('[aria-current=true]')).toContainText('Verso 0');expect(f.state.playback.positionMs).toBe(40000);
  await expect(live.getByLabel('Desplazar automáticamente')).toBeChecked();
  await expect.poll(()=>a.locator('.ops-live-viewport').evaluate(el=>el.scrollTop)).toBeLessThan(5);
  await a.locator('.ops-live-viewport').dispatchEvent('wheel',{deltaY:200});
  await expect(live.getByLabel('Desplazar automáticamente')).not.toBeChecked();
  await live.getByRole('button',{name:'Seguir video',exact:true}).click();await expect(a.locator('[aria-current=true]')).toContainText('Verso 13');
  await expect(live.getByLabel('Desplazar automáticamente')).toBeChecked();
  await expect.poll(()=>a.locator('.ops-live-viewport').evaluate(el=>el.scrollTop)).toBeGreaterThan(100);
  await page.screenshot({path:test.info().outputPath('live-lyrics-comparison.png')});
  await b.getByRole('button',{name:'Aplicar esta fuente',exact:true}).click();await expect(b.getByRole('button',{name:'Aplicada',exact:true})).toBeVisible();
  expect(applied).toEqual([{sourceKey:'b'}]);expect(f.commands).toHaveLength(0);
});

test('multivista independiente ajusta desfase, elige fuentes y sigue cambios de canción',async({page,context})=>{
  const f=await mock(context);desktopFixture(f);
  Object.assign(f.state.playback,{status:'PAUSED',positionMs:45000});
  await context.addInitScript(()=>sessionStorage.setItem('singup-admin-token','test'));
  const choices=(id:number)=>({options:[{key:'a',label:'LRCLIB '+id,lyrics:f.state.queue[0].lyrics},{key:'b',label:'YouTube '+id,lyrics:f.state.queue[0].lyrics}],defaultKey:'a',selectedKey:'a',mode:'auto',errors:[],summary:'Lista',label:'LRCLIB',optionsCount:2});
  let selected='a';
  await context.route(/\/api\/queue\/\d+\/lyrics-sources$/,route=>{const id=Number(route.request().url().split('/').at(-2));return route.fulfill({json:{...choices(id),selectedKey:selected}});});
  await context.route('**/api/queue/1/lyrics-offset',async route=>{f.state.queue[0].lyricsOffsetMs=route.request().postDataJSON().offsetMs;f.publish();await route.fulfill({json:f.state.queue[0]});});
  await context.route('**/api/queue/1/lyrics-source',async route=>{selected=route.request().postDataJSON().sourceKey;await route.fulfill({json:f.state.queue[0]});});
  await page.setViewportSize({width:1920,height:1080});await page.goto('/admin');
  await page.getByRole('button',{name:'Multivista de letras',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Don',exact:true})).toBeVisible();
  await expect(page.locator('.ops-sidebar')).toHaveCount(0);await expect(page.locator('.ops-player')).toHaveCount(0);
  const live=page.getByLabel('Comparación de letras en vivo');
  await expect(live.getByRole('article',{name:'LRCLIB 1',exact:true})).toBeVisible();
  await page.getByRole('button',{name:'Retrasar 0,100 segundos',exact:true}).click();
  await expect(page.locator('#lyrics-offset-applied')).toContainText('-0,250 s');
  await live.getByRole('article',{name:'YouTube 1',exact:true}).getByRole('button',{name:'Aplicar esta fuente',exact:true}).click();
  await expect(live.getByRole('article',{name:'YouTube 1',exact:true}).getByRole('button',{name:'Aplicada',exact:true})).toBeVisible();
  await page.screenshot({path:test.info().outputPath('lyrics-monitor-desktop.png')});
  await expect(page.getByRole('button',{name:'Control de líneas',exact:true})).toHaveAttribute('aria-pressed','true');await expect(page.getByLabel('Control de líneas de letras')).toBeVisible();
  const popup=page.waitForEvent('popup');await page.getByRole('button',{name:'Abrir en otra ventana',exact:true}).click();const second=await popup;
  await expect(second.getByRole('heading',{name:'Don',exact:true})).toBeVisible();
  Object.assign(f.state.playback,{activeEntry:f.state.queue[1],positionMs:0,revision:20});f.publish();
  await expect(page.getByRole('heading',{name:'Cupido',exact:true})).toBeVisible();await expect(second.getByRole('heading',{name:'Cupido',exact:true})).toBeVisible();
  await expect(page.getByRole('article',{name:'LRCLIB 2',exact:true})).toBeVisible();await expect(page.getByRole('article',{name:'LRCLIB 1',exact:true})).toHaveCount(0);
  Object.assign(f.state.playback,{activeEntry:null,status:'IDLE',view:'welcome'});f.publish();
  await expect(page.getByRole('heading',{name:'Todo listo para la próxima canción',exact:true})).toBeVisible();
  await expect(second.getByRole('heading',{name:'Todo listo para la próxima canción',exact:true})).toBeVisible();
  await second.getByRole('button',{name:'Volver al control',exact:true}).click();await expect(second.locator('.ops-sidebar')).toBeVisible();
  expect(f.commands).toHaveLength(0);
});

test('visores de letras retoman la línea actual tras diez segundos y reinician la espera al interactuar',async({page,context})=>{
  await page.clock.install();const f=await mock(context);desktopFixture(f);Object.assign(f.state.playback,{status:'PAUSED',positionMs:45000});
  await context.addInitScript(()=>sessionStorage.setItem('singup-admin-token','test'));
  await context.route('**/api/queue/1/lyrics-sources',route=>route.fulfill({json:{options:[{key:'test',label:'Fuente actual',lyrics:f.state.queue[0].lyrics}],selectedKey:'test',defaultKey:'test',mode:'auto',errors:[],optionsCount:1,label:'Fuente actual'}}));
  await page.goto('/admin/lyrics');await expect(page.getByRole('button',{name:'Control de líneas',exact:true})).toHaveAttribute('aria-pressed','true');
  const compare=page.getByLabel('Comparación de letras en vivo'),auto=compare.getByLabel('Desplazar automáticamente'),manual=page.getByLabel('Control de líneas de letras'),follow=manual.getByLabel('Seguir actual');
  const view=compare.locator('.ops-live-viewport');await view.focus();await view.press('Home');await expect(auto).not.toBeChecked();
  await manual.locator('.ops-full-lyrics').dispatchEvent('wheel',{deltaY:-300});await manual.locator('.ops-full-lyrics').evaluate(el=>el.scrollTop=0);await expect(follow).not.toBeChecked();
  await page.clock.fastForward(9000);await expect(auto).not.toBeChecked();await expect(follow).not.toBeChecked();
  await view.press('Home');await page.clock.fastForward(1100);await expect(auto).not.toBeChecked();await expect(follow).toBeChecked();
  await page.clock.fastForward(8900);await expect(auto).toBeChecked();
  await expect.poll(()=>view.evaluate(el=>el.scrollTop)).toBeGreaterThan(0);
  await compare.getByLabel('Modo de la barra de tiempo').selectOption('preview');
  const preview=compare.getByRole('slider',{name:'Tiempo de comparación de letras'});await preview.press('Home');await expect(compare.getByRole('button',{name:'Seguir video',exact:true})).toHaveAttribute('aria-pressed','false');
  await page.clock.fastForward(10000);await expect(compare.getByRole('button',{name:'Seguir video',exact:true})).toHaveAttribute('aria-pressed','true');
  await expect(compare.getByLabel('Modo de la barra de tiempo')).toHaveValue('preview');await preview.press('End');expect(f.commands).toHaveLength(0);
});

test('countdown web deja el número encima del fade a negro',async({page,context})=>{
  await page.clock.install();const f=await mock(context);await fakeStageYoutube(context);
  await page.goto('/stage');await expect(page.locator('main.stage')).toBeVisible();
  const pausedAt=await page.evaluate(()=>Date.now()+1000);await page.clock.pauseAt(pausedAt);
  Object.assign(f.state.playback,{activeEntry:song,status:'COUNTDOWN',view:'preparation',transitionAt:pausedAt/1000+2});f.state.stage.fadeMs=3000;f.publish();await page.clock.runFor(50);
 await expect(page.locator('.stage-count')).toHaveText(/^[1-3]$/);
  await page.locator('.stage-fade').evaluate(el=>el.getAnimations().forEach(animation=>animation.finish()));await expect(page.locator('.stage-fade')).toHaveCSS('opacity','1');
  const count=page.locator('.stage-count');await count.evaluate(el=>{const a=el.getAnimations()[0];a.pause();a.currentTime=320;});
  const layers=await count.evaluate(el=>{const layer=el.parentElement!,fade=document.querySelector('.stage-fade')!;return {sameParent:layer.parentElement===fade.parentElement,countZ:Number(getComputedStyle(layer).zIndex),fadeZ:Number(getComputedStyle(fade).zIndex),opacity:Number(getComputedStyle(el).opacity)};});
  expect(layers.sameParent).toBe(true);expect(layers.countZ).toBeGreaterThan(layers.fadeZ);expect(layers.opacity).toBeGreaterThan(.2);
});

test('volumen de canciones se aplica en vivo y la corrección de velocidad se configura por separado',async({page,context})=>{
  const f=await mock(context);Object.assign(f.state.stage,{songVolume:.8,smoothSync:false,waitingVolume:.1});await context.addInitScript(()=>sessionStorage.setItem('singup-admin-token','test'));
  await page.goto('/admin');await page.getByRole('button',{name:'Configuración',exact:true}).click();
  const slider=page.getByRole('slider',{name:'Volumen de las canciones',exact:true});await expect(slider).toHaveValue('80');
  await slider.fill('65');await slider.press('ArrowRight');await expect.poll(()=>f.state.stage.songVolume).toBe(.66);expect(f.state.stage.waitingVolume).toBe(.1);
  await page.getByLabel('Corregir sincronización variando suavemente la velocidad').check();await page.getByRole('button',{name:'Guardar y aplicar en vivo',exact:false}).click();
  await expect.poll(()=>f.state.stage.smoothSync).toBe(true);expect(f.state.stage.songVolume).toBe(.66);expect(f.commands).toHaveLength(0);
});

test('panel de estilos tiene tarjetas grandes y favoritos persistentes compartidos con galería y otras ventanas',async({page,context})=>{
  const f=await mock(context);desktopFixture(f);
  await context.addInitScript(()=>{sessionStorage.setItem('singup-admin-token','test');if(!sessionStorage.getItem('singup-admin-workspace-v1'))sessionStorage.setItem('singup-admin-workspace-v1',JSON.stringify({panels:['style','none'],direction:'auto',width:700,split:.64}));});
  const changes:any[]=[];context.on('request',request=>{if(request.method()==='PATCH'&&request.url().endsWith('/api/stage-settings'))changes.push(request.postDataJSON());});
  await page.setViewportSize({width:1920,height:1080});await page.goto('/admin');
  const panel=page.getByLabel('Estilos de letras en vivo'),cards=panel.locator('.ops-style-card');await expect(cards).toHaveCount(lyricsStyles.length);
  const bounds=(await cards.first().locator('.ops-style-demo').boundingBox())!;expect(bounds.height).toBeGreaterThanOrEqual(178);expect(bounds.width).toBeGreaterThan(290);
  await expect(cards.first().locator('.ops-style-caption small')).toBeVisible();
  await panel.getByRole('button',{name:'Agregar Impacto a favoritos',exact:true}).click();await panel.getByRole('button',{name:'Agregar Halo a favoritos',exact:true}).click();
  expect(f.state.stage.lyricsPreset).toBe('flow');expect(changes).toHaveLength(0);
  await panel.getByRole('button',{name:'Ver estilos favoritos',exact:true}).click();await expect(cards).toHaveCount(2);
  await panel.getByRole('button',{name:'Aplicar estilo Impacto',exact:true}).hover();await expect(panel.getByRole('button',{name:'Aplicar estilo Impacto',exact:true}).locator('.ops-style-live')).toHaveText('Vista animada');
  await panel.getByRole('button',{name:'Aplicar estilo Impacto',exact:true}).click();await expect.poll(()=>f.state.stage.lyricsPreset).toBe('impact');expect(changes).toHaveLength(1);
  await page.screenshot({path:test.info().outputPath('large-style-panel-favorites.png')});
  await panel.getByRole('button',{name:'Abrir galería',exact:true}).click();const gallery=page.getByRole('dialog',{name:'Estilo global de letras'});
  await gallery.getByRole('button',{name:'Ver estilos favoritos',exact:true}).click();await expect(gallery.locator('.ops-style-card')).toHaveCount(2);
  await gallery.getByRole('button',{name:'Quitar Halo de favoritos',exact:true}).click();await expect(gallery.locator('.ops-style-card')).toHaveCount(1);await expect(cards).toHaveCount(1);expect(changes).toHaveLength(1);
  const other=await context.newPage();await other.goto('/admin');const otherPanel=other.getByLabel('Estilos de letras en vivo');
  await otherPanel.getByRole('button',{name:'Ver estilos favoritos',exact:true}).click();await expect(otherPanel.locator('.ops-style-card')).toHaveCount(1);
  await otherPanel.getByRole('button',{name:'Quitar Impacto de favoritos',exact:true}).click();await expect(gallery.locator('.ops-style-card')).toHaveCount(0);await expect(gallery).toContainText('Todavía no tenés favoritos');
  await otherPanel.getByRole('button',{name:'Todos',exact:true}).click();await otherPanel.getByRole('button',{name:'Agregar Diamante a favoritos',exact:true}).focus();await otherPanel.getByRole('button',{name:'Agregar Diamante a favoritos',exact:true}).press('Space');
  await expect(gallery.getByRole('button',{name:'Quitar Diamante de favoritos',exact:true})).toHaveAttribute('aria-pressed','true');
  await other.reload();await expect(other.getByRole('button',{name:'Quitar Diamante de favoritos',exact:true})).toHaveAttribute('aria-pressed','true');
  expect(await other.evaluate(()=>JSON.parse(localStorage.getItem('singup-favorite-lyrics-styles')!))).toEqual(['diamond']);expect(f.commands).toHaveLength(0);expect(changes).toHaveLength(1);
  await gallery.getByRole('button',{name:'Listo',exact:true}).click();
  for(const width of [1366,900,390]){await page.setViewportSize({width,height:900});expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);}
});

test('galería global aplica estilos a todos los Stages y mantiene el estilo al cambiar de canción',async({page,context})=>{
  const f=await mock(context);desktopFixture(f);await fakeStageYoutube(context);
  await context.addInitScript(()=>sessionStorage.setItem('singup-admin-token','test'));
  f.state.queue[0].lyricsPreset='retro';
  await page.setViewportSize({width:1366,height:768});await page.goto('/admin');
  const stage=await context.newPage();await stage.goto('/stage');
  await expect(stage.locator('.stage-lyrics')).toHaveClass('stage-lyrics preset-flow');
  await page.getByRole('button',{name:/Estilo:.*Ver galería/}).click();
  const gallery=page.getByRole('dialog',{name:'Estilo global de letras'});
  await expect(gallery.locator('.ops-style-card')).toHaveCount(lyricsStyles.length);
  await gallery.getByRole('button',{name:'Resplandor',exact:true}).click();await expect(gallery.locator('.ops-style-card')).toHaveCount(6);
  for(const card of await gallery.locator('.ops-style-card').all())await expect(card.locator('.is-current')).toHaveCSS('opacity','1');
  await gallery.getByRole('button',{name:'Estilo Supernova',exact:true}).click();await expect(stage.locator('.stage-lyrics')).toHaveClass('stage-lyrics preset-supernova');
  await expect(gallery.getByRole('button',{name:'Estilo Supernova',exact:true})).toBeEnabled();
  await page.screenshot({path:test.info().outputPath('glow-style-gallery.png')});
  await gallery.getByRole('button',{name:'Todos',exact:true}).click();
  await expect(gallery.getByRole('button',{name:'Estilo Deslizamiento',exact:true})).toHaveCount(0);
  await gallery.getByRole('button',{name:'Videoclip',exact:true}).click();await expect(gallery.locator('.ops-style-card')).toHaveCount(8);
  for(const card of await gallery.locator('.ops-style-card').all())await expect(card.locator('.is-current')).toHaveCSS('opacity','1');
  await gallery.getByRole('button',{name:'Estilo Impacto XL',exact:true}).hover();
  await page.screenshot({path:test.info().outputPath('videoclip-style-gallery.png')});
  await gallery.getByRole('button',{name:'Estilo Relieve 3D',exact:true}).click();
  await expect(stage.locator('.stage-lyrics')).toHaveClass('stage-lyrics preset-extrude');
  await gallery.getByRole('button',{name:'Todos',exact:true}).click();
  const zoom=gallery.getByRole('button',{name:'Estilo Zoom infinito',exact:true});await zoom.hover();
  await expect(zoom.locator('.ops-style-live')).toHaveText('Vista animada');
  await gallery.getByRole('button',{name:'Estilo Zoom infinito',exact:true}).click();
  await expect(stage.locator('.stage-lyrics')).toHaveClass('stage-lyrics preset-zoom');
  expect(f.state.stage.lyricsPreset).toBe('zoom');
  const next=f.state.queue[1];next.lyricsPreset='neon';f.state.playback.activeEntry=next;f.publish();
  await expect(stage.locator('.stage-lyrics')).toHaveClass('stage-lyrics preset-zoom');
  await gallery.getByRole('button',{name:'Épicos',exact:true}).click();await expect(gallery.locator('.ops-style-card')).toHaveCount(6);
  await page.screenshot({path:test.info().outputPath('global-epic-styles.png')});
  await gallery.getByRole('button',{name:'Listo',exact:true}).click();
  await page.getByRole('button',{name:'Configuración',exact:true}).click();await page.getByRole('button',{name:'Ver galería de estilos',exact:true}).click();
  await page.getByRole('button',{name:'Estilo Cinema',exact:true}).click();
  await expect(stage.locator('.stage-lyrics')).toHaveClass('stage-lyrics preset-cinema');expect(f.commands).toHaveLength(0);
});

test('monitor independiente oculta letras y aplica estilos al tocar una tarjeta en vivo',async({page,context})=>{
  const f=await mock(context);desktopFixture(f);await fakeStageYoutube(context);await context.addInitScript(()=>sessionStorage.setItem('singup-admin-token','test'));
  Object.assign(f.state.playback,{status:'PAUSED',positionMs:45000,stages:[{id:'old-native',ready:true,error:null,engine:'browser'}]});
  await context.route('**/api/queue/1/lyrics-visibility',async route=>{const body=route.request().postDataJSON();Object.assign(f.state.queue[0],{lyricsHidden:body.hidden,lyricsRevision:body.expectedRevision+1});f.publish();await route.fulfill({json:f.state.queue[0]});});
  await context.route('**/api/queue/1/lyrics-style',async route=>{f.state.queue[0].lyricsPreset=route.request().postDataJSON().preset;f.publish();await route.fulfill({json:f.state.queue[0]});});
  await context.route('**/api/queue/1/lyrics-sources',route=>route.fulfill({json:{options:[],defaultKey:null,selectedKey:null,mode:'auto',label:'Waiting',errors:[],optionsCount:0}}));
  await page.goto('/admin/lyrics');const stage=await context.newPage();await stage.goto('/stage');
  await expect(page.getByText('Hay un Stage con una versión anterior',{exact:true})).toBeVisible();await expect(page.getByRole('link',{name:'Actualizar SingUp',exact:true})).toHaveAttribute('href','/setup');
  f.state.playback.stages[0].capabilities={lyricsVisibility:true,perSongStyle:true,safeSync:true};f.publish();await expect(page.getByText('Hay un Stage con una versión anterior',{exact:true})).toHaveCount(0);
  await expect(stage.locator('.stage-lyrics')).toBeVisible();await page.getByRole('button',{name:'Ocultar letra',exact:true}).click();await expect(stage.locator('.stage-lyrics')).toHaveCSS('opacity','0');
  await page.getByRole('button',{name:'Mostrar letra',exact:true}).click();await expect(stage.locator('.stage-lyrics')).toBeVisible();
  await page.getByRole('button',{name:'Estilo de letras',exact:true}).click();const gallery=page.getByRole('dialog');
  await gallery.getByRole('button',{name:'Estilo Cinema',exact:true}).click();await expect(stage.locator('.stage-lyrics')).toHaveClass('stage-lyrics preset-cinema');await expect(gallery).toBeVisible();
  await gallery.getByRole('button',{name:'Estilo Neón',exact:true}).click();await expect(stage.locator('.stage-lyrics')).toHaveClass('stage-lyrics preset-neon');
  await gallery.getByRole('button',{name:'Estilo Flow',exact:true}).click();await expect(stage.locator('.stage-lyrics')).toHaveClass('stage-lyrics preset-flow');
  await gallery.getByRole('button',{name:'Listo',exact:true}).click();expect(f.commands).toHaveLength(0);
});

test('resincronización conserva la música de espera sin pausarla ni reiniciar el fade',async({page,context})=>{
  const f=await mock(context);await context.addInitScript(()=>sessionStorage.setItem('singup-admin-token','test'));
  f.state.stage.waitingFadeInMs=0;
  await page.goto('/admin');const stage=await context.newPage();await stage.goto('/stage');
  const audio=stage.locator('audio');await expect.poll(()=>audio.evaluate((a:HTMLAudioElement)=>!a.paused&&a.volume>0)).toBe(true);
  await audio.evaluate((a:HTMLAudioElement)=>{(window as any).__musicPauses=0;const pause=a.pause.bind(a);a.pause=()=>{(window as any).__musicPauses++;pause();};});
  const before=await audio.evaluate((a:HTMLAudioElement)=>({time:a.currentTime,volume:a.volume,src:a.currentSrc}));
  await page.getByRole('button',{name:'Resincronizar audio y video',exact:true}).click();
  await expect.poll(()=>audio.evaluate((a:HTMLAudioElement)=>a.currentTime)).toBeGreaterThan(before.time+.3);
  expect(await stage.evaluate(()=>(window as any).__musicPauses)).toBe(0);
  expect(await audio.evaluate((a:HTMLAudioElement)=>a.volume)).toBe(before.volume);
  expect(await audio.evaluate((a:HTMLAudioElement)=>a.currentSrc)).toBe(before.src);
});

test('letra pegada ofrece Google y guarda original con alternativas de tiempos sin mover reproducción',async({page,context})=>{
  const f=await mock(context);desktopFixture(f);await context.addInitScript(()=>sessionStorage.setItem('singup-admin-token','test'));
  const body:any[]=[];let source:any={options:[],defaultKey:null,errors:[],mode:'auto',selectedKey:null,label:'Sin fuente',summary:'Sin letras',needsReview:true,optionsCount:0,lyricsRevision:0};
  await context.route('**/api/queue/1/lyrics-sources',route=>route.fulfill({json:source}));
  await context.route('**/api/queue/1/custom-lyrics',route=>{
    body.push(route.request().postDataJSON());const key='pasted:test';
    source={...source,mode:key,selectedKey:key,lyricsRevision:1,savedForVideo:true,options:[{key,label:'Letra pegada · original',lyrics:{timingPrecision:'none',segments:[{id:'p1',startMs:0,endMs:0,text:'A pasted verse'}]}},{key:key+':youtube:0',label:'Letra pegada + YouTube · 100%',lyrics:song.lyrics}]};
    return route.fulfill({json:{sources:source,alignedCount:1,warning:null}});
  });
  await page.goto('/admin');await page.getByRole('button',{name:'Comparar y elegir fuente',exact:true}).click();
  const dialog=page.getByRole('dialog');await dialog.getByLabel('Texto para buscar en LRCLIB').fill('My artist My song');
  const link=dialog.getByRole('link',{name:'Buscar letra en Google'});expect(new URL(await link.getAttribute('href')||'').searchParams.get('q')).toBe('My artist My song letra lyrics');
  await dialog.getByLabel('Letra completa',{exact:true}).fill('A pasted verse\nAnother verse');
  await dialog.getByRole('button',{name:'Guardar letra pegada',exact:true}).click();
  await expect(dialog.getByLabel('Fuente de letras',{exact:true})).toHaveValue('pasted:test');
  await expect(dialog.getByRole('status')).toContainText('alternativas con tiempos de YouTube');
  expect(body).toEqual([{text:'A pasted verse\nAnother verse',alignYoutube:true,expectedRevision:0}]);expect(f.commands).toHaveLength(0);
});

test('resincronización desde Admin alinea Stage sin recargar el reproductor ni cambiar la cola',async({page,context})=>{
  const f=await mock(context);desktopFixture(f);await fakeStageYoutube(context);await context.addInitScript(()=>sessionStorage.setItem('singup-admin-token','test'));Object.assign(f.state.playback,{status:'PAUSED',positionMs:45000});
  await page.goto('/admin');const stage=await context.newPage();await stage.goto('/stage');await expect.poll(()=>stage.evaluate(()=>(window as any).__players?.[0]?.pos)).toBe(45);
  await stage.evaluate(()=>(window as any).__players[0].pos=40);const revision=f.state.playback.revision;
  await page.getByRole('button',{name:'Resincronizar audio y video',exact:true}).click();await expect.poll(()=>stage.evaluate(()=>(window as any).__players[0].pos)).toBe(45);
  expect(await stage.evaluate(()=>(window as any).__players.length)).toBe(1);expect(f.state.playback.revision).toBe(revision);expect(f.state.queue.length).toBe(24);expect(f.commands).toHaveLength(0);
});

for(const mode of ['request','admin'])test(mode+': Buscar más conserva versiones, prioriza canales verificados y conserva la búsqueda original',async({page,context})=>{
  await mock(context);const searches:{query:string;limit:number}[]=[];
  await context.addInitScript(()=>{sessionStorage.setItem('singup-admin-token','test');localStorage.setItem('singup-guest-name','Caro');localStorage.setItem('singup-guest-tutorial-v1','true');});
  await context.route('**/api/search?**',route=>{
    const params=new URL(route.request().url()).searchParams,limit=Number(params.get('limit'));searches.push({query:params.get('query')!,limit});
    const rows=Array.from({length:limit===10?10:15},(_,i)=>({videoId:'result'+String(i).padStart(5,'0'),url:'https://youtu.be/result'+String(i).padStart(5,'0'),title:'Versión '+i,channel:i===14?'Artista':'Otro canal',channelVerified:i===14,thumbnail:'/test-thumb.svg'}));
    // The API now owns priority; the client preserves this order.
    return route.fulfill({json:rows.sort((a,b)=>Number(b.channelVerified)-Number(a.channelVerified))});
  });
  if(mode==='request')await page.setViewportSize({width:390,height:844});else await page.setViewportSize({width:1366,height:768});
  await page.goto('/'+mode);
  if(mode==='kiosk'){await page.getByRole('button',{name:'Buscar por canción',exact:false}).click();await page.getByLabel('Nombre de la canción',{exact:true}).fill('Mi canción');await page.getByRole('button',{name:'Buscar',exact:true}).click();}
  else if(mode==='admin'){await page.getByRole('button',{name:'Agregar pedidos',exact:true}).click();await page.getByLabel('Canción, artista o link de YouTube',{exact:true}).fill('Mi canción');await page.getByRole('button',{name:'Buscar canciones',exact:true}).click();}
  else{await page.getByRole('searchbox').fill('Mi canción');await page.getByRole('button',{name:'Buscar canción',exact:true}).click();}
  const cards=page.locator(mode==='request'?'.rq-result':mode==='kiosk'?'.kiosk-result':'.ops-request-results>article');
  await expect(cards).toHaveCount(10);
  // Editing the text does not change the query to which Buscar más belongs.
  if(mode!=='kiosk')await page.getByRole('searchbox').fill('Texto sin buscar');
  await page.getByRole('button',{name:'Buscar más',exact:true}).click();
  await expect(cards).toHaveCount(15);await expect(cards.first()).toContainText('Versión 14');
  expect(await cards.locator('h2,h3').allTextContents()).toContain('Versión 0');
  await expect(page.getByRole('button',{name:'Buscar más',exact:true})).toHaveCount(0);
  expect(searches).toEqual([{query:'Mi canción',limit:10},{query:'Mi canción',limit:20}]);
  await page.screenshot({path:test.info().outputPath(mode+'-expanded-search.png'),fullPage:mode==='request'});
});

test('Admin genera pedidos, valida el video y permite cargar varias canciones sin repetir la búsqueda',async({page,context})=>{
  const f=await mock(context);await context.addInitScript(()=>sessionStorage.setItem('singup-admin-token','test'));
  await page.setViewportSize({width:1280,height:720});await page.goto('/admin');await page.getByRole('button',{name:'Agregar pedidos',exact:true}).click();
  await page.getByLabel('Canción, artista o link de YouTube',{exact:true}).fill('https://youtu.be/abcdefghijk');await page.getByRole('button',{name:'Buscar canciones',exact:true}).click();
  await page.getByRole('button',{name:'Elegir '+song.title,exact:true}).click();
  await page.getByLabel('Quién canta',{exact:true}).fill('Caro y amigas');
  await expect(page.getByRole('button',{name:'Agregar a la cola',exact:true})).toBeEnabled();
  await expect(page.getByRole('button',{name:'Agregar a la cola',exact:true})).toBeInViewport({ratio:1});
  await page.screenshot({path:test.info().outputPath('admin-create-request.png')});
  await page.getByRole('button',{name:'Agregar a la cola',exact:true}).dblclick();
  await expect(page.locator('.ops-add-requests [role=status]')).toContainText('Pedido agregado');expect(f.requests).toEqual([{youtubeUrl:song.youtubeUrl,title:song.title,channel:song.channel,searchMode:'official',singer:'Caro y amigas',guestName:'Pedido por admin'}]);
  await expect(page.getByRole('button',{name:'Elegir '+song.title,exact:true})).toBeVisible();await expect(page.getByLabel('Quién canta',{exact:true})).toHaveValue('Caro y amigas');
  await page.getByRole('button',{name:'Elegir '+song.title,exact:true}).click();await page.getByLabel('Quién canta',{exact:true}).fill('Julieta');await page.getByRole('button',{name:'Agregar a la cola',exact:true}).click();
  await expect.poll(()=>f.requests.length).toBe(2);expect(f.searches).toHaveLength(1);
  expect(f.requests[1].singer).toBe('Julieta');expect(f.commands).toHaveLength(0);
});

test('mobile conserva los resultados ante un error de Buscar más y permite reintentar',async({page,context})=>{
  await mock(context);await context.addInitScript(()=>{localStorage.setItem('singup-guest-name','Caro');localStorage.setItem('singup-guest-tutorial-v1','true');});
  let fail=true;
  await context.route('**/api/search?**',route=>{const count=Number(new URL(route.request().url()).searchParams.get('limit'));if(count===20&&fail)return route.fulfill({status:502,json:{detail:'Error temporal de búsqueda'}});return route.fulfill({json:Array.from({length:count},(_,i)=>({videoId:'result'+i,url:'url'+i,title:'Versión '+i,channel:'ArtistVEVO',thumbnail:'/test-thumb.svg'}))});});
  await page.goto('/request');await page.getByRole('searchbox').fill('Artist');await page.getByRole('button',{name:'Buscar canción',exact:true}).click();await expect(page.locator('.rq-result')).toHaveCount(10);
  await page.getByRole('button',{name:'Buscar más',exact:true}).click();await expect(page.getByRole('alert')).toContainText('Error temporal');await expect(page.locator('.rq-result')).toHaveCount(10);
  fail=false;await page.getByRole('button',{name:'Buscar más',exact:true}).click();await expect(page.locator('.rq-result')).toHaveCount(20);await expect(page.getByRole('alert')).toHaveCount(0);
});

test('marca SingUp en pedidos y migración del nombre recordado',async({page,context})=>{
  await mock(context);await context.addInitScript(()=>{localStorage.setItem('partyk-guest-name','Caro');localStorage.setItem('partyk-guest-tutorial-v1','true');});
  await page.goto('/request');await expect(page.locator('.rq-wordmark')).toContainText('SingUp');
  await expect(page.getByRole('searchbox')).toBeVisible();expect(await page.locator('body').innerText()).not.toMatch(/partyk/i);
});

test('accesos rápidos ocultan y muestran en dos admins y Stage, abren comparador y ajustan volumen',async({page,context})=>{
  const f=await mock(context);desktopFixture(f);await fakeStageYoutube(context);await context.addInitScript(()=>sessionStorage.setItem('singup-admin-token','test'));
  Object.assign(f.state.playback,{status:'PAUSED',positionMs:45000});Object.assign(f.state.queue[0],{lyricsMode:'manual',lyricsLine:11,lyricsRevision:0,lyricsHidden:false});
  const updates:any[]=[];
  await context.route('**/api/queue/1/lyrics-visibility',async route=>{const body=route.request().postDataJSON();updates.push(body);Object.assign(f.state.queue[0],{lyricsHidden:body.hidden,lyricsRevision:body.expectedRevision+1});f.publish();await route.fulfill({json:f.state.queue[0]});});
  await context.route('**/api/queue/1/lyrics-sources',route=>route.fulfill({json:{options:[{key:'a',label:'LRCLIB',lyrics:f.state.queue[0].lyrics}],selectedKey:'a',defaultKey:'a',mode:'auto',errors:[],label:'LRCLIB',summary:'Lista',optionsCount:1}}));
  await page.setViewportSize({width:1280,height:720});await page.goto('/admin');const other=await context.newPage();await other.goto('/admin');const stage=await context.newPage();await stage.goto('/stage');
  const quick=page.getByLabel('Controles rápidos');await expect(quick.getByRole('button',{name:'Ocultar letra',exact:true})).toBeInViewport({ratio:1});await expect(quick.getByRole('button',{name:'Comparar letras',exact:true})).toBeInViewport({ratio:1});
  await expect(stage.locator('.stage-lyrics')).toBeVisible();await quick.getByRole('button',{name:'Ocultar letra',exact:true}).click();
  await expect(stage.locator('.stage-lyrics')).toHaveCSS('opacity','0');await expect(other.getByRole('button',{name:'Mostrar letra',exact:true})).toBeVisible();
  expect(f.state.queue[0].lyricsMode).toBe('manual');expect(f.state.queue[0].lyricsLine).toBe(11);
  await other.getByRole('button',{name:'Mostrar letra',exact:true}).click();await expect(stage.locator('.stage-lyrics')).toBeVisible();
  await expect(quick.getByRole('button',{name:'Ocultar letra',exact:true})).toBeVisible();expect(updates).toEqual([{hidden:true,expectedRevision:0},{hidden:false,expectedRevision:1}]);
  await quick.getByRole('button',{name:'Comparar letras',exact:true}).click();await expect(page.getByLabel('Comparación de letras en vivo')).toBeVisible();await page.getByRole('button',{name:'Cerrar fuentes de letras',exact:true}).click();
  const fader=quick.getByRole('slider',{name:'Volumen de espera en inicio',exact:true});await fader.fill('27');await fader.press('ArrowRight');await expect.poll(()=>f.state.stage.waitingVolume).toBe(.28);
  await expect(other.getByRole('slider',{name:'Volumen de espera en inicio',exact:true})).toHaveValue('28');
  await quick.getByRole('button',{name:'Silenciar música de espera',exact:true}).click();await expect.poll(()=>f.state.stage.waitingVolume).toBe(0);
  await page.screenshot({path:test.info().outputPath('admin-quick-controls.png')});expect(f.commands).toHaveLength(0);
});

test('admin oscuro: cola larga, filtros, historial y fuentes conservan la operación',async({page,context})=>{
  const f=await mock(context);desktopFixture(f);
  f.state.history=[{...song,id:80,title:'Último pedido',disposition:'PLAYED'},{...song,id:79,title:'Pedido anterior',disposition:'CANCELLED'}];
  await context.addInitScript(()=>sessionStorage.setItem('singup-admin-token','test'));
  await context.route('**/api/queue/1/lyrics-sources',route=>route.fulfill({json:{options:[],defaultKey:null,errors:[],mode:'auto',label:'LRCLIB',needsReview:false,summary:'Lista',optionsCount:0}}));
  await page.setViewportSize({width:1366,height:768});await page.goto('/admin');
  expect(await page.locator('.ops-page').evaluate(el=>getComputedStyle(el).colorScheme)).toBe('dark');
  await expect(page.getByRole('button',{name:'Siguiente línea →',exact:true})).toBeInViewport({ratio:1});
  const scroll=page.locator('.ops-queue-scroll');expect(await scroll.evaluate(el=>el.scrollHeight>el.clientHeight)).toBe(true);
  await scroll.evaluate(el=>el.scrollTop=600);await expect(page.getByRole('button',{name:'▶ Reproducir',exact:true})).toBeInViewport({ratio:1});
  await page.getByLabel('Buscar en la cola',{exact:true}).fill('Julieta');await expect(page.locator('.ops-row')).toHaveCount(8);
  await page.getByLabel('Buscar en la cola',{exact:true}).fill('sin coincidencias');await expect(page.getByText('Sin coincidencias',{exact:true})).toBeVisible();
  await page.getByRole('button',{name:'Limpiar búsqueda',exact:true}).click();await expect(page.locator('.ops-row')).toHaveCount(24);
  await page.getByRole('button',{name:'Historial',exact:true}).click();await expect(page.locator('.ops-row').first()).toContainText('Último pedido');
  await page.getByRole('button',{name:'Cola activa',exact:true}).click();await page.getByRole('button',{name:'Comparar y elegir fuente',exact:true}).click();
  const dialog=page.getByRole('dialog');await expect(dialog.getByLabel('Texto para buscar en LRCLIB')).toBeVisible();
  expect(await dialog.evaluate(el=>{const rgb=getComputedStyle(el).backgroundColor.match(/\d+/g)!.map(Number);return Math.max(...rgb.slice(0,3))<60;})).toBe(true);
  await page.screenshot({path:test.info().outputPath('admin-dark-sources.png')});
  await dialog.getByRole('button',{name:'Cerrar fuentes de letras',exact:true}).click();
  await page.getByRole('button',{name:'Configuración',exact:true}).click();
  await page.screenshot({path:test.info().outputPath('admin-dark-settings.png')});
  expect(f.commands).toHaveLength(0);
});

test('Admin permite graduar ancho y proporción de sus paneles y recordarlos por ventana',async({page,context})=>{
  const f=await mock(context);desktopFixture(f);await context.addInitScript(()=>sessionStorage.setItem('singup-admin-token','test'));
  await page.setViewportSize({width:1366,height:768});await page.goto('/admin');
  const divider=page.getByRole('separator',{name:'Ancho del área personalizable',exact:true}),dock=page.locator('.ops-admin-dock'),main=page.locator('.ops-center');
  const original=(await dock.boundingBox())!.width,mainBefore=(await main.boundingBox())!.width,bar=(await divider.boundingBox())!;
  await page.mouse.move(bar.x+bar.width/2,bar.y+bar.height/2);await page.mouse.down();await page.mouse.move(bar.x+bar.width/2+80,bar.y+bar.height/2,{steps:6});await page.mouse.up();
  await expect.poll(async()=>Math.round((await dock.boundingBox())!.width)).toBe(original-80);
  expect((await main.boundingBox())!.width).toBeGreaterThan(mainBefore+70);expect(await page.evaluate(()=>document.body.style.cursor)).toBe('');
  expect(await page.evaluate(()=>JSON.parse(sessionStorage.getItem('singup-admin-workspace-v1')!).width)).toBe(original-80);
  await page.reload();await expect.poll(async()=>Math.round((await dock.boundingBox())!.width)).toBe(original-80);
  await divider.dblclick();await expect.poll(async()=>Math.round((await dock.boundingBox())!.width)).toBe(original);
  await divider.focus();await divider.press('ArrowRight');await expect.poll(async()=>Math.round((await dock.boundingBox())!.width)).toBe(original-20);
  await divider.press('End');expect((await main.boundingBox())!.width).toBeGreaterThanOrEqual(479);
  await page.setViewportSize({width:930,height:720});await expect.poll(async()=>(await main.boundingBox())!.width).toBeGreaterThanOrEqual(479);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  const split=page.getByRole('separator',{name:'Proporción entre paneles',exact:true});await split.focus();await split.press('ArrowUp');await expect(split).toHaveAttribute('aria-valuenow','61');
  await page.getByRole('button',{name:'Personalizar paneles',exact:true}).click();await page.getByLabel('Distribución de paneles').selectOption('rows');await page.getByRole('button',{name:'Listo',exact:true}).click();
  await expect(split).toHaveAttribute('aria-orientation','horizontal');await split.press('ArrowDown');await expect(split).toHaveAttribute('aria-valuenow','64');
  const firstPanel=page.locator('.ops-dock-slot').first(),heightBefore=(await firstPanel.boundingBox())!.height,splitBox=(await split.boundingBox())!;
  await page.mouse.move(splitBox.x+splitBox.width/2,splitBox.y+splitBox.height/2);await page.mouse.down();await page.mouse.move(splitBox.x+splitBox.width/2,splitBox.y+splitBox.height/2+35,{steps:5});await page.mouse.up();
  await expect.poll(async()=>(await firstPanel.boundingBox())!.height).toBeGreaterThan(heightBefore+25);
  await page.setViewportSize({width:390,height:844});await expect(divider).toBeHidden();expect(f.commands).toHaveLength(0);
});

test('paneles configurables: cada ventana conserva su armado y puede usar todo el ancho para la cola',async({page,context})=>{
  const f=await mock(context);desktopFixture(f);await context.addInitScript(()=>sessionStorage.setItem('singup-admin-token','test'));
  await context.route('**/api/queue/1/lyrics-sources',route=>route.fulfill({json:{options:[{key:'test',label:'Fuente actual',lyrics:f.state.queue[0].lyrics}],selectedKey:'test',defaultKey:'test',mode:'auto',errors:[],optionsCount:1,label:'Fuente actual'}}));
  await page.setViewportSize({width:1920,height:1080});await page.goto('/admin');await expect(page.locator('.ops-dock-slot')).toHaveCount(2);
  const other=await context.newPage();await other.goto('/admin');await expect(other.locator('.ops-dock-slot[data-panel="lyrics"]')).toBeVisible();
  const initial=(await page.locator('.ops-center').boundingBox())!.width;
  await page.getByRole('button',{name:'Personalizar paneles',exact:true}).click();
  await page.getByRole('button',{name:'Sólo cola y reproductor',exact:true}).click();await page.getByRole('button',{name:'Listo',exact:true}).click();
  await expect(page.locator('.ops-admin-dock')).toHaveCount(0);expect((await page.locator('.ops-center').boundingBox())!.width).toBeGreaterThan(initial+500);
  await expect(page.getByRole('button',{name:'▶ Reproducir',exact:true})).toBeInViewport({ratio:1});await expect(other.locator('.ops-dock-slot')).toHaveCount(2);
  await page.reload();await expect(page.locator('.ops-admin-dock')).toHaveCount(0);
  await page.getByRole('button',{name:'Personalizar paneles',exact:true}).click();await page.getByRole('button',{name:'Letras en otro monitor',exact:true}).click();await page.getByRole('button',{name:'Listo',exact:true}).click();
  await expect(page.locator('.ops-dock-slot[data-panel="audio"]')).toBeVisible();await expect(page.locator('.ops-dock-slot[data-panel="sync"]')).toBeVisible();await expect(page.locator('.ops-lyrics-panel')).toHaveCount(0);
  await expect(other.locator('.ops-lyrics-panel')).toBeVisible();expect(f.commands).toHaveLength(0);
  const songVolume=page.getByRole('slider',{name:'Volumen de canciones en panel',exact:true});await songVolume.fill('60');await songVolume.press('ArrowRight');await expect.poll(()=>f.state.stage.songVolume).toBe(.61);
  await page.getByLabel('Contenido rápido del panel 1').selectOption('style');
  await page.getByLabel('Filtrar estilos del panel').fill('Impacto');await page.getByRole('button',{name:'Aplicar estilo Impacto',exact:true}).click();await expect.poll(()=>f.state.stage.lyricsPreset).toBe('impact');
  await expect(other.locator('.ops-dock-slot[data-panel="lyrics"]')).toBeVisible();
  await page.getByRole('button',{name:'Personalizar paneles',exact:true}).click();await page.getByRole('button',{name:'Usar en nuevas ventanas',exact:true}).click();await expect(page.getByRole('dialog')).toContainText('Guardado para nuevas ventanas');await page.getByRole('button',{name:'Listo',exact:true}).click();
  const third=await context.newPage();await third.goto('/admin');await expect(third.locator('.ops-dock-slot[data-panel="style"]')).toBeVisible();await expect(third.locator('.ops-dock-slot[data-panel="audio"]')).toBeVisible();
  await expect(other.locator('.ops-dock-slot[data-panel="sync"]')).toBeVisible();
  await page.getByRole('button',{name:'Personalizar paneles',exact:true}).click();await page.getByRole('button',{name:'Comparar y sincronizar',exact:true}).click();await page.getByRole('button',{name:'Listo',exact:true}).click();
  await expect(page.locator('.ops-dock-slot[data-panel="sources"]')).toBeVisible();await expect(page.getByRole('slider',{name:'Tiempo de comparación de letras'})).toBeVisible();
  await page.screenshot({path:test.info().outputPath('workspace-sources-sync.png')});
  for(const width of [1366,1024,768,390]){await page.setViewportSize({width,height:900});expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);}
  expect(f.commands).toHaveLength(0);
});

test('admin oscuro: diagnóstico y acceso mantienen contraste y controles claros',async({page,context})=>{
  await mock(context);await page.setViewportSize({width:1366,height:768});
  await context.route('**/api/diagnostics',route=>route.fulfill({json:{runtime:{cpu:{usagePercent:24},memory:{usagePercent:46},workers:{active:1,recommended:4},gpu:{status:'Disponible'}},errors:[{createdAt:'2026-11-06 01:50:00',component:'lyrics-pipeline',message:'La fuente de letras requiere revisión de sincronización.'}]}}));
  await page.goto('/admin');await expect(page.getByRole('button',{name:'Ingresar al control',exact:true})).toBeVisible();
  await page.screenshot({path:test.info().outputPath('admin-dark-login.png')});
  await page.getByLabel('Contraseña',{exact:true}).fill('singup');await page.getByRole('button',{name:'Ingresar al control',exact:true}).click();
  await page.getByRole('button',{name:'Sistema',exact:true}).click();
  await expect(page.getByText('24%',{exact:true})).toBeVisible();
  await expect(page.getByText('La fuente de letras requiere revisión de sincronización.',{exact:true})).toBeVisible();
  await expect(page.getByRole('button',{name:'Actualizar diagnóstico',exact:true})).toBeVisible();
  await page.screenshot({path:test.info().outputPath('admin-dark-diagnostics.png')});
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth&&document.documentElement.scrollHeight<=innerHeight)).toBe(true);
});

test('búsqueda manual LRCLIB carga una fuente en esa canción sin mover el video',async({page,context})=>{
  const f=await mock(context),imports:any[]=[];
  Object.assign(f.state.playback,{activeEntry:{...song},status:'PAUSED',view:'song',positionMs:43000});
  await context.addInitScript(()=>localStorage.setItem('singup-admin-token','test'));
  let source:any={options:[],defaultKey:null,errors:[],mode:'auto',selectedKey:null,label:'Sin fuente',summary:'Sin letras',needsReview:true,optionsCount:0,lyricsRevision:0};
  await context.route('**/api/queue/1/lyrics-sources',route=>route.fulfill({json:source}));
  await context.route('**/api/queue/1/lrclib-search?*',route=>{
    expect(new URL(route.request().url()).searchParams.get('query')).toBe('Pet Shop Boys sin');
    return route.fulfill({json:[{id:123,title:"It's A Sin",artist:'Pet Shop Boys',album:'Actually',duration:300,synced:true,preview:['A first line','Another line']}]});
  });
  await context.route('**/api/queue/1/lrclib-source',async route=>{
    const body=route.request().postDataJSON();imports.push(body);
    const option={key:'manual-lrclib:123',label:"LRCLIB · Pet Shop Boys · It's A Sin · elegida manualmente",lyrics:{globalOffsetMs:0,segments:[{id:'imported',text:'Imported lyric',startMs:2000,endMs:4000}]}};
    source={...source,options:[option],mode:option.key,selectedKey:option.key,label:option.label,optionsCount:1,lyricsRevision:1};
    const entry={...song,lyrics:option.lyrics,lyricsRevision:1,lyricsOffsetMs:0,lyricsSelection:{...source}};
    await route.fulfill({json:{entry,sources:source}});f.state.playback.activeEntry=entry;f.publish();
  });
  await page.goto('/admin');await page.getByRole('button',{name:'Comparar y elegir fuente',exact:true}).click();
  const dialog=page.getByRole('dialog');await dialog.getByLabel('Texto para buscar en LRCLIB').fill('Pet Shop Boys sin');
  await dialog.getByRole('button',{name:'Buscar en LRCLIB',exact:true}).click();
  await expect(dialog.getByLabel('Resultados de LRCLIB')).toContainText('Actually');
  await dialog.getByText('Ver fragmento de la letra',{exact:true}).click();await expect(dialog.getByText('A first line',{exact:false})).toBeVisible();
  await dialog.getByRole('button',{name:"Cargar It's A Sin de Pet Shop Boys",exact:true}).click();
  await expect(dialog.getByRole('status')).toContainText('Letra de LRCLIB cargada');
  await expect(dialog.getByLabel('Fuente de letras',{exact:true})).toHaveValue('manual-lrclib:123');
  await expect(dialog.getByLabel('Vista previa de la fuente')).toContainText('Imported lyric');
  expect(imports).toEqual([{recordId:123,expectedRevision:0}]);expect(f.commands).toHaveLength(0);expect(f.state.playback.positionMs).toBe(43000);
});

test('lower third web se habilita desde Admin y se actualiza en vivo',async({page,context})=>{
  const f=await mock(context);await fakeStageYoutube(context);
  Object.assign(f.state.playback,{activeEntry:{...song,songTitle:'La canción',songArtist:'La artista'},status:'PLAYING',view:'song',positionMs:1000,observedAtMs:Date.now()});
  await context.addInitScript(()=>localStorage.setItem('singup-admin-token','test'));
  const stage=await context.newPage();await stage.goto('/stage');
  const banner=stage.locator('.stage-lower-third');await expect(banner).toHaveAttribute('aria-hidden','true');
  await page.goto('/admin');await page.getByRole('button',{name:'Configuración',exact:true}).click();
  await page.getByLabel('Mostrar lower third al comienzo y al final').check();
  await page.getByLabel('Duración al comienzo (segundos)').fill('20');
  await page.getByLabel('Aparecer antes del final (segundos)').fill('30');
  await page.getByLabel('Duración del recordatorio (segundos)').fill('12');
  await page.getByRole('button',{name:'Guardar y aplicar en vivo',exact:true}).click();
  await expect(banner).toHaveAttribute('aria-hidden','false');await expect(banner.locator('strong')).toHaveText('La canción');await expect(banner.locator('.stage-song-artist')).toHaveText('La artista');
  expect(f.state.stage.lowerThirdStartSeconds).toBe(20);expect(f.state.stage.lowerThirdEndSeconds).toBe(12);
  expect(f.state.stage.lowerThirdEndLeadSeconds).toBe(30);
  Object.assign(f.state.playback,{positionMs:90000,observedAtMs:Date.now()});f.publish();await expect(banner).toHaveAttribute('data-phase','outro');await expect(banner).toHaveAttribute('aria-hidden','false');
  Object.assign(f.state.playback,{positionMs:102000,observedAtMs:Date.now()});f.publish();await expect(banner).toHaveAttribute('aria-hidden','true');
  Object.assign(f.state.playback,{positionMs:119000,observedAtMs:Date.now()});f.publish();await expect(banner).toHaveAttribute('aria-hidden','true');
  await page.getByLabel('Mostrar lower third al comienzo y al final').uncheck();
  await page.getByRole('button',{name:'Guardar y aplicar en vivo',exact:true}).click();
  await expect(banner).toHaveAttribute('aria-hidden','true');expect(f.commands).toHaveLength(0);
});

test('clic de sincronización reemplaza desfase, sigue automático y permite volver al manual',async({page,context})=>{
  const f=await mock(context),updates:any[]=[];
  Object.assign(f.state.playback,{activeEntry:{...song,lyrics:{...song.lyrics,globalOffsetMs:2000},lyricsMode:'manual',lyricsLine:-1,lyricsRevision:0,lyricsOffsetMs:9000},positionMs:45000,status:'PAUSED',view:'song'});
  await context.addInitScript(()=>localStorage.setItem('singup-admin-token','test'));
  await context.route('**/api/queue/1/lyrics-control',async route=>{
    const body=route.request().postDataJSON(),entry=f.state.playback.activeEntry;updates.push(body);
    expect(body.expectedRevision).toBe(entry.lyricsRevision);
    entry.lyricsLine=body.lineIndex;entry.lyricsMode=body.action==='sync'?'auto':'manual';
    if(body.action==='sync')entry.lyricsOffsetMs=f.state.playback.positionMs-entry.lyrics.globalOffsetMs-entry.lyrics.segments[body.lineIndex].startMs;
    entry.lyricsRevision++;await route.fulfill({json:entry});f.publish();
  });
  await page.goto('/admin');const other=await context.newPage();await other.goto('/admin');
  await page.getByLabel('Acción al tocar una línea').selectOption('sync');
  await page.locator('.ops-full-lyrics button').nth(0).click();
  await expect(page.locator('.ops-manual-lyrics .ops-badge')).toHaveText('Automático');
  await expect(other.locator('.ops-manual-lyrics .ops-badge')).toHaveText('Automático');
  await expect(other.locator('#lyrics-offset-applied')).toContainText('33,000 s');
  await expect(page.locator('.ops-manual-lyrics')).toContainText('Siguiendo automáticamente');
  await page.getByLabel('Acción al tocar una línea').selectOption('select');
  await page.locator('.ops-full-lyrics button').nth(1).click();
  await expect(other.locator('.ops-manual-lyrics .ops-badge')).toHaveText('Manual');
  await expect(other.locator('#lyrics-offset-applied')).toContainText('33,000 s');
  expect(updates.map(row=>row.action)).toEqual(['sync','select']);expect(f.commands).toHaveLength(0);
});

test('control manual desde dos admins y selección de cualquier línea',async({page,context})=>{
  const f=await mock(context),updates:any[]=[];
  Object.assign(f.state.playback,{activeEntry:{...song,lyricsMode:'manual',lyricsLine:-1,lyricsRevision:0},status:'PAUSED',view:'song'});
  await context.addInitScript(()=>localStorage.setItem('singup-admin-token','test'));
  await context.route('**/api/queue/1/lyrics-control',async route=>{
    const body=route.request().postDataJSON();updates.push(body);const entry=f.state.playback.activeEntry;
    expect(body.expectedRevision).toBe(entry.lyricsRevision);
    entry.lyricsLine=body.action==='select'?body.lineIndex:body.action==='next'?entry.lyricsLine+1:entry.lyricsLine-1;
    entry.lyricsMode=body.action==='auto'?'auto':'manual';entry.lyricsRevision++;
    await route.fulfill({json:entry});f.publish();
  });
  await page.goto('/admin');const other=await context.newPage();await other.goto('/admin');
  await page.getByRole('button',{name:'Siguiente línea →',exact:true}).click();
  await expect(other.locator('.ops-lyric-context .current')).toContainText(song.lyrics.segments[0].text);
  await other.locator('.ops-full-lyrics button').nth(1).click();
  await expect(page.locator('.ops-lyric-context .current')).toContainText(song.lyrics.segments[1].text);
  await page.getByRole('button',{name:'← Línea anterior',exact:true}).click();
  await expect(other.locator('.ops-lyric-context .current')).toContainText(song.lyrics.segments[0].text);
  expect(updates.map(row=>row.action)).toEqual(['next','select','previous']);expect(f.commands).toHaveLength(0);
});

for (const mode of ["request"]) test(mode+": impide confirmar un video no reproducible", async({page,context})=>{
  const f=await mock(context);
  await context.addInitScript(()=>{localStorage.setItem("singup-guest-name","Caro");localStorage.setItem("singup-guest-tutorial-v1","true");});
  await context.route("**/api/videos/*/check",route=>route.fulfill({status:409,json:{detail:"Este video no permite reproducirse en Stage. Elegí otra versión."}}));
  await page.goto("/"+mode);
  if(mode==="kiosk")await page.getByRole("button",{name:"Buscar por canción",exact:false}).click();
  await page.getByRole(mode==="kiosk"?"textbox":"searchbox").first().fill("Tini");
  await page.getByRole("button",{name:mode==="kiosk"?"Buscar":"Buscar canción",exact:true}).click();
  await page.getByRole("button",{name:mode==="kiosk"?"Agregar a la lista: "+song.title:"Elegir "+song.title,exact:true}).click();
  const dialog=page.getByRole("dialog");
  await expect(dialog.getByRole("alert")).toContainText("Elegí otra versión");
  await expect(dialog.getByRole("button",{name:mode==="kiosk"?"Agregar a la lista":"Pedir canción",exact:true})).toBeDisabled();
  await dialog.getByRole("button",{name:mode==="kiosk"?"Cancelar":"Elegir otra versión",exact:true}).click();
  await expect(dialog).not.toBeVisible();
  expect(f.requests).toHaveLength(0);
});
async function mock(primary:BrowserContext, others:BrowserContext[] = []) {
  let state:any = { party:{id:"test",name:"Caro"},queue:[song],history:[],jobs:[],stage:{lyricsPreset:"flow",previewMs:3000,colorLeadMs:300,waitSeconds:30,countdownSeconds:10,fadeMs:1500},playback:{status:"IDLE",positionMs:0,durationMs:120000,revision:0,view:"welcome",activeEntry:null,stageConnected:false,stageReady:false,stages:[]} };
  const sockets:WebSocketRoute[] = [], commands:any[] = [], requests:any[] = [], reports:any[] = [];
  state.playback.waitingMusic={epochMs:Date.now(),revision:1,scanning:false,processing:null,errors:[],tracks:[{id:"default",title:"Waiting",file:"waiting-default.mp3",durationMs:188370,url:"/api/waiting-music",converted:false}]};
  const auths:string[]=[];
  const searches:string[]=[];
  const publish=()=>sockets.forEach(ws=>{try{ws.send(JSON.stringify({type:"state.snapshot",payload:state}));}catch{}});
  for(const context of [primary,...others]) {
  await context.routeWebSocket("**/ws*",ws=>{
    sockets.push(ws);
    const isStage=ws.url().includes("role=stage"),id="stage-"+Math.random();
    if(isStage) {state.playback.stageConnected=true;state.playback.stages.push({id,ready:false,error:null});ws.send(JSON.stringify({type:"stage.registered",stageId:id}));}
    ws.send(JSON.stringify({type:"state.snapshot",payload:state}));
    ws.onClose(()=>{
      const index=sockets.indexOf(ws);if(index>=0)sockets.splice(index,1);
      state.playback.stages=state.playback.stages.filter((s:any)=>s.id!==id);
      state.playback.stageConnected=!!state.playback.stages.length;
      state.playback.stageReady=state.playback.stages.some((s:any)=>s.ready);
      if(isStage&&!state.playback.stageReady&&state.playback.status==="PLAYING")state.playback.status="PAUSED";
      publish();
    });
    ws.onMessage(raw=>{
      const m=JSON.parse(String(raw));reports.push(m);
      if(m.type==="clock.ping"){ws.send(JSON.stringify({type:"clock.pong",clientTimeMs:m.clientTimeMs,serverTimeMs:Date.now()}));return;}
      if(isStage&&m.type==="stage.ready"){
        const stage=state.playback.stages.find((s:any)=>s.id===id);if(stage){stage.ready=m.ready;stage.error=m.error;}
        state.playback.stageReady=state.playback.stages.some((s:any)=>s.ready&&!s.error);publish();
      }
      if(isStage&&m.type==="stage.video-error"&&m.entryId===state.playback.activeEntry?.id&&m.revision===state.playback.revision){
        const stage=state.playback.stages.find((s:any)=>s.id===id);if(stage){stage.ready=false;stage.error="No se pudo reproducir";}
        state.playback.stageReady=state.playback.stages.some((s:any)=>s.ready&&!s.error);
        if(!state.playback.stageReady&&state.playback.status==="PLAYING")state.playback.status="PAUSED";
        publish();
      }
    });
  });
  await context.route("**/api/**",async route=>{
    const path=new URL(route.request().url()).pathname, body=route.request().postDataJSON();
    if(path==="/api/waiting-music"||path.startsWith("/api/waiting-music/files/")) {
      const bytes=audioBytes,range=route.request().headers()["range"];
      const headers:Record<string,string>={"content-type":"audio/wav","accept-ranges":"bytes"};
      if(range){const match=/bytes=(\d+)-(\d*)/.exec(range)!;const start=Number(match[1]),end=match[2]?Math.min(Number(match[2]),bytes.length-1):bytes.length-1;headers["content-range"]=`bytes ${start}-${end}/${bytes.length}`;return route.fulfill({status:206,headers,body:bytes.subarray(start,end+1)});}
      return route.fulfill({headers,body:bytes});
    }
    if(path==="/api/stage/retry"){sockets.forEach(ws=>ws.send(JSON.stringify({type:"stage.retry"})));return route.fulfill({json:{ok:true}});}
    if(path==="/api/stage/resync"){sockets.forEach(ws=>ws.send(JSON.stringify({type:"stage.resync"})));return route.fulfill({json:{ok:true}});}
    if(path==="/api/auth/login")return route.fulfill({json:{accessToken:"test-"+Math.random()}});
    if(path==="/api/state")return route.fulfill({json:state});
    if(path==="/api/diagnostics")return route.fulfill({json:{runtime:{cpu:{usagePercent:12},memory:{usagePercent:35},workers:{active:0,recommended:2},gpu:{status:"available"}},errors:[]}});
    if(path==="/api/search"){searches.push(new URL(route.request().url()).searchParams.get("query")||"");return route.fulfill({json:[{videoId:song.youtubeId,url:song.youtubeUrl,title:song.title,channel:song.channel,thumbnail:"/test-thumb.svg"}]});}
    if(path==="/api/requests"){requests.push(body);state.queue.push({...song,id:2,singer:body.singer});publish();return route.fulfill({json:{...song,id:2,singer:body.singer}});}
    if(path==="/api/playback/command"){
      auths.push(route.request().headers()["authorization"]||"");
      commands.push(body); const p=state.playback; p.revision++;
      if(body.command==="play"){p.activeEntry=song;p.status="PLAYING";p.view="song";}
      if(body.command==="countdown"){p.activeEntry=song;p.status="COUNTDOWN";p.view="preparation";p.transitionAt=Date.now()/1000+3;}
      if(body.command==="pause")p.status="PAUSED";
      if(body.command==="hold"){p.status="HELD";p.view="welcome";p.transitionAt=null;}
      if(body.command==="welcome"){p.status="PAUSED";p.view="welcome";}
      if(body.command==="seek")p.positionMs=body.positionMs;
      publish(); return route.fulfill({json:p});
    }
    if(path==="/api/stage-settings"){state.stage={...state.stage,...body};publish();return route.fulfill({json:state.stage});}
    if(path.endsWith("/cancel")){state.queue=[];state.history=[{...song,disposition:"CANCELLED"}];publish();return route.fulfill({json:{ok:true}});}
    return route.fulfill({json:{ok:true}});
  });
  await context.route("**/test-thumb.svg",route=>route.fulfill({contentType:"image/svg+xml",body:'<svg xmlns="http://www.w3.org/2000/svg" width="240" height="140"><rect width="240" height="140" fill="#d4b4e6"/><text x="100" y="90" font-size="56" fill="#71358d">♫</text></svg>'}));
  }
  return {commands,requests,reports,publish, state,auths,searches};
}

for(const width of [320,390,768]) test("mobile pedido y nombre recordado "+width,async({page,context})=>{
  const f=await mock(context);await page.setViewportSize({width,height:844});await page.goto("/request");
  await expect(page.getByLabel("Tu nombre o apodo")).toBeVisible();
  await page.getByLabel("Tu nombre o apodo").fill("Julieta");
  await page.getByRole("button",{name:"Vamos a cantar"}).click();
  await page.getByRole("button",{name:"Omitir tutorial"}).click();
  await expect(page.getByRole("heading",{name:"SingUp"})).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBeTruthy();
  await page.screenshot({path:"test-results/request-"+width+".png",fullPage:true});
  await page.getByLabel("Canción, artista o link de YouTube").fill("mi canción");
  await page.getByRole("button",{name:"Buscar canción"}).click();
  await page.getByRole("button",{name:"Elegir "+song.title,exact:true}).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.getByRole("button",{name:"Pedir canción",exact:true}).click();
  await expect(page.getByText("¡Tu pedido está en la cola!")).toBeVisible();
  expect(f.requests).toHaveLength(1);expect(f.requests[0].singer).toBe("Julieta");
  await page.reload();
  await expect(page.getByLabel("Canción, artista o link de YouTube")).toBeVisible();
  await page.getByRole("button",{name:/Julieta/}).click();
  await page.getByLabel("Tu nombre o apodo").fill("Otro nombre");
  await page.getByRole("button",{name:"Volver sin cambiar"}).click();
  await expect(page.getByRole("button",{name:/Julieta/})).toBeVisible();
});

test("Admin opera Stage: primer play, seek, pausa y bienvenida",async({page,context})=>{
  test.setTimeout(90000);
  const f=await mock(context);
  await context.addInitScript(()=>localStorage.setItem("singup-admin-token","test"));
  await context.route("https://www.youtube.com/iframe_api",route=>route.fulfill({contentType:"application/javascript",body:`
    window.__calls=[];window.__yt=null;
    window.YT={PlayerState:{ENDED:0,PLAYING:1},Player:class {
      constructor(target,options){this.pos=0;this.o=options;this.iframe=document.createElement('iframe');target.replaceWith(this.iframe);window.__yt=this;setTimeout(()=>options.events.onReady({target:this}),10);}
      getIframe(){return this.iframe;} getCurrentTime(){return this.pos;} getDuration(){return 120;}
      seekTo(n){this.pos=n;window.__calls.push(['seek',n]);}playVideo(){window.__calls.push(['play']);}
      pauseVideo(){window.__calls.push(['pause']);}unMute(){}mute(){}unloadModule(){}destroy(){this.iframe.remove();}
    }};window.onYouTubeIframeAPIReady();
  `}));
  const stage=await context.newPage();await stage.setViewportSize({width:1600,height:900});await stage.goto("/stage");
  await expect(stage.getByRole("heading",{name:"SingUp"})).toBeVisible();
  await expect(stage.getByRole("button",{name:"Activar pantalla y audio"})).not.toBeVisible();
  await page.setViewportSize({width:1440,height:1000});await page.goto("/admin");
  await expect(page.getByText("Pantallas activas: 1",{exact:false})).toBeVisible();
  await page.screenshot({path:test.info().outputPath("admin-desktop.png"),fullPage:true});
  await page.getByRole("button",{name:"▶ Reproducir",exact:true}).click();
  await expect.poll(()=>stage.evaluate(()=>(window as any).__calls?.filter((c:any)=>c[0]==="play").length || 0)).toBeGreaterThan(0);
  await page.getByRole("button",{name:"+10 segundos",exact:true}).click();
  await expect.poll(()=>stage.evaluate(()=>(window as any).__yt.pos)).toBe(10);
  await expect(stage.locator(".stage-lyrics")).toBeVisible();
  await expect(stage.getByText("Y esta es la siguiente",{exact:true})).toBeVisible();
  await stage.screenshot({path:"test-results/stage-lyrics.png"});
  await page.getByRole("button",{name:"Ⅱ Pausar",exact:true}).click();
  await expect(page.locator(".ops-panel-title").first()).toContainText("Pausada");
  await page.getByRole("button",{name:"Pantalla de bienvenida",exact:true}).click();
  await expect(stage.getByRole("heading",{name:"SingUp"})).toBeVisible();
  expect(f.commands.map(c=>c.command)).toEqual(["play","seek","pause","welcome"]);
  await page.getByRole("button",{name:"Configuración",exact:true}).click();
  await page.getByLabel("Mostrar letras antes del cue (ms)").fill("2500");
  await page.getByRole("button",{name:"Guardar y aplicar en vivo"}).click();
  expect(f.state.stage.previewMs).toBe(2500);
  await page.setViewportSize({width:390,height:844});await page.getByRole("button",{name:"Cola activa",exact:false}).click();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBeTruthy();
  await page.screenshot({path:"test-results/admin-mobile.png",fullPage:true});
  // A conclusive video failure reports the exact video and transport revision.
  const errorRevision=f.state.playback.revision;
  await stage.evaluate(()=>(window as any).__yt.o.events.onError({data:101}));
  await expect.poll(()=>f.reports.filter(r=>r.type==="stage.video-error").length).toBe(1);
  expect(f.reports.find(r=>r.type==="stage.video-error")).toMatchObject({entryId:song.id,videoId:song.youtubeId,revision:errorRevision,code:101});
});

test("la precarga lenta de YouTube no borra la posición recuperada",async({page,context})=>{
  const f=await mock(context);
  Object.assign(f.state.playback,{activeEntry:song,status:"PAUSED",positionMs:42000,revision:5,view:"welcome"});
  await context.route("https://www.youtube.com/iframe_api",route=>route.fulfill({contentType:"application/javascript",body:`
    window.__yt=null;
    window.YT={PlayerState:{ENDED:0,PLAYING:1},Player:class {
      constructor(target,o){this.pos=0;this.i=document.createElement('iframe');target.replaceWith(this.i);window.__yt=this;setTimeout(()=>o.events.onReady({target:this}),1800);}
      getIframe(){return this.i;}getCurrentTime(){return this.pos;}getDuration(){return 120;}
      seekTo(n){this.pos=n;}playVideo(){}pauseVideo(){}unMute(){}mute(){}destroy(){this.i.remove();}
    }};window.onYouTubeIframeAPIReady();
  `}));
  await page.goto("/stage");
  await expect(page.getByRole("heading",{name:"SingUp"})).toBeVisible();
  await expect.poll(()=>f.reports.filter(r=>r.type==="stage.progress").length).toBeGreaterThan(0);
  expect(f.reports.filter(r=>r.type==="stage.progress").every(r=>r.positionMs===42000)).toBeTruthy();
});

test("Admin inicia la cuenta final y Stage reproduce sin otro clic",async({page,context})=>{
  const f=await mock(context);await fakeStageYoutube(context);
  await context.addInitScript(()=>localStorage.setItem("singup-admin-token","test"));
  const stage=await context.newPage();await stage.goto('/stage');
  await expect.poll(()=>f.state.playback.stageReady).toBe(true);
  await page.goto('/admin');await page.getByRole('button',{name:'Iniciar countdown',exact:true}).click();
  await expect(stage.locator('.stage-count')).toHaveText('3');
  await expect(page.getByRole('button',{name:'Iniciar countdown',exact:true})).toBeDisabled();
  expect(f.commands.map(c=>c.command)).toEqual(['countdown']);
  Object.assign(f.state.playback,{status:'PLAYING',view:'song',transitionAt:null,revision:2});f.publish();
  await expect.poll(()=>stage.evaluate(()=>(window as any).__calls.filter((c:any)=>c[0]==='play').length)).toBeGreaterThan(0);
  expect(f.commands.map(c=>c.command)).toEqual(['countdown']);
});

test("desfase preciso: coma decimal, pasos pequeños, sin rueda ni guardados involuntarios",async({page,context})=>{
  const f=await mock(context),updates:any[]=[];
  Object.assign(f.state.playback,{activeEntry:{...song},status:'PAUSED',view:'song'});
  await context.addInitScript(()=>localStorage.setItem('singup-admin-token','test'));
  await context.route('**/api/queue/1/lyrics-offset',async route=>{
    const body=route.request().postDataJSON();updates.push(body);
    f.state.playback.activeEntry={...f.state.playback.activeEntry,lyricsOffsetMs:body.offsetMs};
    await route.fulfill({json:f.state.playback.activeEntry});
  });
  await page.goto('/admin');const input=page.getByLabel('Desfase de las letras',{exact:false});
  await input.fill('');await input.pressSequentially('0,1');await expect(input).toHaveValue('0,1');
  await input.fill('0,250');await input.hover();await page.mouse.wheel(0,300);await expect(input).toHaveValue('0,250');
  await page.getByRole('button',{name:'Retrasar 0,100 segundos',exact:true}).click();await expect(input).toHaveValue('0,350');
  await page.getByRole('button',{name:'Adelantar 0,500 segundos',exact:true}).click();await expect(input).toHaveValue('-0,150');
  await expect.poll(()=>updates.length).toBe(2);expect(updates.map(row=>row.offsetMs)).toEqual([350,-150]);
  await expect(page.locator('#lyrics-offset-applied')).toContainText('-0,150 s');
  await input.fill('-0,350');f.state.playback.activeEntry={...f.state.playback.activeEntry,lyricsOffsetMs:700};f.publish();
  await expect(input).toHaveValue('-0,350');await expect(page.locator('#lyrics-offset-applied')).toContainText('0,700 s');
  await expect.poll(()=>updates.length).toBe(3);expect(updates[2].offsetMs).toBe(-350);
  await input.fill('61');await expect(page.getByRole('button',{name:'Aplicar desfase',exact:true})).toBeDisabled();
  await page.getByRole('button',{name:'Poner en cero',exact:true}).click();await expect(input).toHaveValue('0,000');await expect.poll(()=>updates.length).toBe(4);expect(updates[3].offsetMs).toBe(0);
});

test("Admin compara y aplica fuentes sin cambiar el transporte",async({page,context})=>{
  const f=await mock(context);
  const raw={key:"lrclib:42",label:"LRCLIB · Caro · Una canción",note:"Tiempos del audio",lyrics:song.lyrics};
  const aligned={key:"aligned:42:automatic:es",label:"LRCLIB + tiempos de YouTube",note:"100% de líneas localizadas",coverage:100,lyrics:{...song.lyrics,segments:song.lyrics.segments.map(s=>({...s,startMs:s.startMs+10000,endMs:s.endMs+10000}))}};
  const sourceData:any={options:[raw,aligned],defaultKey:aligned.key,mode:"auto",selectedKey:aligned.key,label:aligned.label,needsReview:false,summary:"Texto de LRCLIB sincronizado con el video.",errors:[],optionsCount:2};
  let applied:any=null;
  await context.addInitScript(()=>localStorage.setItem("singup-admin-token","test"));
  await context.route("**/api/queue/1/lyrics-sources",route=>route.fulfill({json:sourceData}));
  await context.route("**/api/queue/1/lyrics-source",route=>{
    applied=route.request().postDataJSON();sourceData.mode=applied.sourceKey;
    sourceData.selectedKey=applied.sourceKey==="auto"?aligned.key:applied.sourceKey;
    sourceData.label=sourceData.selectedKey===raw.key?raw.label:aligned.label;
    return route.fulfill({json:{ok:true}});
  });
  await page.goto("/admin");
  await page.getByRole("button",{name:"Fuentes de letras",exact:true}).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await expect(page.getByText("Cobertura de coincidencias: 100%")).toBeVisible();
  await page.setViewportSize({width:390,height:844});
  await page.screenshot({path:"test-results/lyrics-sources-mobile.png",fullPage:true});
  await page.getByLabel("Fuente de letras",{exact:true}).selectOption(raw.key);
  await page.getByRole("button",{name:"Aplicar fuente a Stage",exact:true}).click();
  await expect(page.getByText("Fuente aplicada en vivo. Desfase restablecido a 0 ms.")).toBeVisible();
  expect(applied).toEqual({sourceKey:raw.key});expect(f.commands).toHaveLength(0);
  await page.getByRole("button",{name:"Cerrar fuentes de letras"}).click();
  await expect(page.getByRole("dialog")).not.toBeVisible();
});

test("dos admins independientes y tres Stages reciben los mismos controles",async({page,context,browser})=>{
  const other=await browser.newContext();
  try {
    const f=await mock(context,[other]);
    await context.route("https://www.youtube.com/iframe_api",route=>route.fulfill({contentType:"application/javascript",body:`
      window.__yt=null;window.__calls=[];
      window.YT={PlayerState:{ENDED:0,PLAYING:1},Player:class{
        constructor(target,o){this.pos=0;this.muted=false;this.playing=false;this.i=document.createElement('iframe');target.replaceWith(this.i);window.__yt=this;setTimeout(()=>o.events.onReady({target:this}),10);}
        getIframe(){return this.i;}getCurrentTime(){return this.pos;}getDuration(){return 120;}
        seekTo(n){this.pos=n;}playVideo(){this.playing=true;window.__calls.push('play');}pauseVideo(){this.playing=false;}
        unMute(){this.muted=false;}mute(){this.muted=true;}destroy(){this.i.remove();}
      }};window.onYouTubeIframeAPIReady();
    `}));
    await page.goto("/admin");
    await page.getByLabel("Contraseña",{exact:true}).fill("singup");
    await page.getByRole("button",{name:"Ingresar al control"}).click();
    const adminB=await other.newPage();await adminB.goto("/admin");
    await adminB.getByLabel("Contraseña",{exact:true}).fill("singup");
    await adminB.getByRole("button",{name:"Ingresar al control"}).click();
    const stageA=await context.newPage(),stageB=await context.newPage();
    for(const stage of [stageA,stageB]){
      await stage.goto("/stage");await expect(stage.getByRole("button",{name:"Activar pantalla y audio"})).not.toBeVisible();
    }
    await expect(page.getByText("Pantallas activas: 2")).toBeVisible();
    await page.getByRole("button",{name:"▶ Reproducir",exact:true}).click();
    for(const stage of [stageA,stageB])await expect.poll(()=>stage.evaluate(()=>(window as any).__yt?.playing)).toBe(true);
    await adminB.getByRole("button",{name:"+10 segundos",exact:true}).click();
    for(const stage of [stageA,stageB]){
      await expect.poll(()=>stage.evaluate(()=>(window as any).__yt?.pos)).toBe(10);
      expect(await stage.evaluate(()=>(window as any).__yt.muted)).toBe(false);
    }
    const stageC=await context.newPage();await stageC.goto("/stage");
    await expect(stageC.getByRole("button",{name:"Activar pantalla y audio"})).not.toBeVisible();
    await expect.poll(()=>stageC.evaluate(()=>(window as any).__yt?.pos)).toBe(10);
    await expect.poll(()=>stageC.evaluate(()=>(window as any).__yt?.playing)).toBe(true);
    expect(f.state.playback.status).toBe("PLAYING");
    await adminB.getByRole("button",{name:"Ⅱ Pausar",exact:true}).click();
    for(const stage of [stageA,stageB,stageC])await expect.poll(()=>stage.evaluate(()=>(window as any).__yt?.playing)).toBe(false);
    await expect(page.locator(".ops-player")).toContainText("Pausada");
    await expect(adminB.locator(".ops-player")).toContainText("Pausada");
    expect(f.auths[0]).not.toBe(f.auths[1]);
    await page.getByRole("button",{name:"Salir",exact:true}).click();
    await adminB.getByRole("button",{name:"▶ Reproducir",exact:true}).click();
    await stageA.close();
    await expect(adminB.getByText("Pantallas activas: 2")).toBeVisible();
    expect(f.state.playback.status).toBe("PLAYING");
    for(const stage of [stageB,stageC])await expect.poll(()=>stage.evaluate(()=>(window as any).__yt?.playing)).toBe(true);
    await adminB.getByRole("button",{name:"Pantalla de bienvenida",exact:true}).click();
    for(const stage of [stageB,stageC])await expect(stage.getByRole("heading",{name:"SingUp"})).toBeVisible();
  }finally{await other.close();}
});

test("la lista de waiting-music cambia de pista en todas las pantallas",async({page,context})=>{
  const f=await mock(context),duration=188370;
  f.state.playback.waitingMusic.tracks=[
    {id:"a",title:"Primera",file:"A.mp3",durationMs:duration,url:"/api/waiting-music/files/a",converted:false},
    {id:"b",title:"Segunda",file:"B.flac",durationMs:duration,url:"/api/waiting-music/files/b",converted:true},
  ];
  f.state.playback.waitingMusic.epochMs=Date.now()-5000;
  const second=await context.newPage();
  for(const stage of [page,second]){
    await stage.goto("/stage");
    await expect(stage.getByRole("button",{name:"Activar pantalla y audio"})).not.toBeVisible();
    await expect.poll(()=>stage.locator("audio").evaluate((a:HTMLAudioElement)=>a.src)).toContain("/files/a");
    await expect.poll(()=>stage.locator("audio").evaluate((a:HTMLAudioElement)=>!a.paused)).toBe(true);
  }
  f.state.playback.waitingMusic.epochMs=Date.now()-duration-8000;
  f.state.playback.waitingMusic.revision++;f.publish();
  for(const stage of [page,second]){
    await expect.poll(()=>stage.locator("audio").evaluate((a:HTMLAudioElement)=>a.src)).toContain("/files/b");
    await expect.poll(()=>stage.locator("audio").evaluate((a:HTMLAudioElement)=>a.currentTime)).toBeGreaterThan(7);
    expect(await stage.locator("audio").evaluate((a:HTMLAudioElement)=>a.loop)).toBe(false);
  }
  const positions=await Promise.all([page,second].map(stage=>stage.locator("audio").evaluate((a:HTMLAudioElement)=>a.currentTime)));
  expect(Math.abs(positions[0]-positions[1])).toBeLessThan(.6);
});

test("Admin ajusta volumen de espera en vivo y sólo guarda ese volumen",async({page,context})=>{
  const f=await mock(context);f.state.stage.waitingVolume=.1;
  await context.addInitScript(()=>sessionStorage.setItem("singup-admin-token","test"));
  const stages=[await context.newPage(),await context.newPage()];
  for(const stage of stages){await stage.goto("/stage");await expect(stage.getByRole("button",{name:"Activar pantalla y audio"})).not.toBeVisible();}
  await page.setViewportSize({width:1440,height:1000});await page.goto("/admin");
  await page.getByRole("button",{name:"Configuración",exact:true}).click();
  const slider=page.getByRole("slider",{name:"Volumen de la música de espera",exact:true});
  await expect(slider).toHaveValue("10");
  await page.getByLabel("Mostrar letras antes del cue (ms)").fill("2700");
  await slider.press("Home");
  await expect.poll(()=>f.state.stage.waitingVolume).toBe(0);
  for(const stage of stages)await expect.poll(()=>stage.locator("audio").evaluate((audio:HTMLAudioElement)=>audio.volume)).toBe(0);
  await slider.press("ArrowRight");
  await expect.poll(()=>f.state.stage.waitingVolume).toBe(.01);
  for(const stage of stages)await expect.poll(()=>stage.locator("audio").evaluate((audio:HTMLAudioElement)=>audio.volume)).toBe(.01);
  await expect(page.getByLabel("Mostrar letras antes del cue (ms)")).toHaveValue("2700");
  expect(f.state.stage.previewMs).toBe(3000);
  await page.screenshot({path:test.info().outputPath("admin-waiting-volume.png"),fullPage:true});
});

async function fakeStageYoutube(context:BrowserContext) {
  await context.route("https://www.youtube.com/iframe_api",route=>route.fulfill({contentType:"application/javascript",body:`
    window.__players=[];window.__calls=[];
    window.YT={PlayerState:{ENDED:0,PLAYING:1},Player:class {
      constructor(target,o){this.pos=0;this.o=o;this.i=document.createElement('iframe');target.replaceWith(this.i);window.__players.push(this);setTimeout(()=>o.events.onReady({target:this}),10);}
      getIframe(){return this.i;}getCurrentTime(){return this.pos;}getDuration(){return 120;}
      seekTo(n){this.pos=n;window.__calls.push(['seek',n]);}playVideo(){window.__calls.push(['play']);}
      pauseVideo(){window.__calls.push(['pause']);}unMute(){}mute(){}destroy(){this.i.remove();}
    }};window.onYouTubeIframeAPIReady();
  `}));
}

test('Stage web oculta el iframe al terminar y no vuelve a reproducir sin comando',async({page,context})=>{
  const f=await mock(context);await fakeStageYoutube(context);
  Object.assign(f.state.playback,{activeEntry:{...song},status:'PLAYING',view:'song',positionMs:119000,revision:7});
  await page.goto('/stage');await expect.poll(()=>page.evaluate(()=>(window as any).__players?.length||0)).toBe(1);
  expect(await page.evaluate(()=>(window as any).__players[0].o.playerVars.iv_load_policy)).toBe(3);
  await page.evaluate(()=>{const player=(window as any).__players[0];player.pos=120;player.o.events.onStateChange({data:0});});
  await expect(page.locator('.stage-ended-curtain')).toBeVisible();await expect(page.locator('.stage-media iframe')).toBeHidden();
  await expect.poll(()=>f.reports.some(report=>report.type==='stage.progress'&&report.ended)).toBe(true);
  const playCalls=await page.evaluate(()=>(window as any).__calls.filter((call:any)=>call[0]==='play').length);
  await page.waitForTimeout(900);expect(await page.evaluate(()=>(window as any).__calls.filter((call:any)=>call[0]==='play').length)).toBe(playCalls);
  Object.assign(f.state.playback,{revision:8,positionMs:20000});f.publish();
  await expect(page.locator('.stage-ended-curtain')).toHaveCount(0);await expect(page.locator('.stage-media iframe')).toBeVisible();
});

test('Stage web desvanece pausas de letras y reaparece sin mostrar el verso anterior',async({page,context})=>{
  const f=await mock(context);await fakeStageYoutube(context);
  const rows=[{id:'a',text:'Antes de la pausa',startMs:1000,endMs:2000},{id:'b',text:'Volvemos a cantar',startMs:7000,endMs:8000}];
  Object.assign(f.state.playback,{activeEntry:{...song,lyrics:{globalOffsetMs:0,segments:rows}},status:'PAUSED',view:'song',positionMs:1500});
  await page.goto('/stage');const presence=page.locator('.stage-lyric-presence');await expect(presence).toHaveCSS('opacity','1');
  f.state.playback.positionMs=2500;f.state.playback.revision++;f.publish();await expect(page.locator('.stage-lyrics')).toHaveAttribute('aria-hidden','true');
  const hiding=await presence.evaluate(el=>{const a=el.getAnimations().find(a=>(a as CSSTransition).transitionProperty==='opacity')!;a.pause();a.currentTime=110;const opacity=Number(getComputedStyle(el).opacity);a.finish();return opacity;});
  expect(hiding).toBeGreaterThan(0);expect(hiding).toBeLessThan(1);await expect(presence).toHaveCSS('opacity','0');
  f.state.playback.positionMs=4500;f.state.playback.revision++;f.publish();await expect(page.locator('.stage-lyrics .is-current')).toHaveText('Volvemos a cantar');
  const showing=await presence.evaluate(el=>{const a=el.getAnimations().find(a=>(a as CSSTransition).transitionProperty==='opacity')!;a.pause();a.currentTime=110;const opacity=Number(getComputedStyle(el).opacity);a.finish();return opacity;});
  expect(showing).toBeGreaterThan(0);expect(showing).toBeLessThan(1);await expect(page.locator('.stage-lyric-track')).toHaveCSS('transition-duration','0s');
  await expect(page.locator('.stage-lyrics .is-leaving')).toHaveCount(0);expect(f.commands).toHaveLength(0);
});

test("scroll web mantiene la letra activa arriba al avanzar, retroceder y redimensionar",async({page,context})=>{
  const f=await mock(context);await fakeStageYoutube(context);
  const rows=Array.from({length:40},(_,i)=>({id:'row-'+i,text:'Línea '+i+' de una canción larga',startMs:i*2000,endMs:i*2000+1800}));
  Object.assign(f.state.playback,{activeEntry:{...song,lyrics:{globalOffsetMs:0,segments:rows}},status:'PAUSED',view:'song',positionMs:70500});
  await page.goto('/stage');
  const distance=()=>page.locator('.stage-lyrics').evaluate(el=>Math.abs(el.querySelector('.is-singing')!.getBoundingClientRect().top-el.getBoundingClientRect().top));
  for(const index of [35,0,15,36]){
    f.state.playback.positionMs=index*2000+500;f.state.playback.revision++;f.publish();
    await expect(page.locator('.stage-lyrics .is-singing')).toHaveText(rows[index].text);
    await expect.poll(distance).toBeLessThan(1.5);
  }
  f.state.stage.lyricsPreset='big';f.publish();await expect.poll(distance).toBeLessThan(1.5);
  await page.setViewportSize({width:1920,height:1080});await expect.poll(distance).toBeLessThan(1.5);
});

test("Stage arranca solo, descarta error de precarga y conserva espera y countdown",async({page,context})=>{
  const f=await mock(context);await fakeStageYoutube(context);
  const next={...song,id:2,youtubeId:"lmnopqrstuv",title:"La siguiente canción"};
  f.state.queue=[song,next];
  Object.assign(f.state.playback,{activeEntry:song,status:"WAITING",view:"preparation",transitionAt:Date.now()/1000+30,revision:2});
  await page.goto("/stage");
  await expect.poll(()=>page.locator("audio").evaluate((a:HTMLAudioElement)=>!a.paused)).toBe(true);
  await expect.poll(()=>page.evaluate(()=>(window as any).__players?.length||0)).toBe(1);
  expect(await page.evaluate(()=>(window as any).__calls)).toEqual([]);
  // A hidden preload must never revoke the working waiting audio permission.
  await page.evaluate(()=>{const p=(window as any).__players[0];p.o.events.onAutoplayBlocked();p.o.events.onError({data:150});});
  await expect(page.getByRole("heading",{name:song.title,exact:true})).toBeVisible();
  expect(f.state.queue).toHaveLength(2);
  await page.evaluate(()=>fetch("/api/stage/retry",{method:"POST"}));
  await expect.poll(()=>page.evaluate(()=>(window as any).__players.length)).toBe(2);
  await page.evaluate(()=>(window as any).__players[0].o.events.onAutoplayBlocked());
  await expect(page.locator(".stage-activation")).toHaveCount(0);
  expect(f.state.playback.status).toBe("WAITING");
  expect(f.state.playback.stageReady).toBe(true);
  await expect.poll(()=>page.locator("audio").evaluate((a:HTMLAudioElement)=>!a.paused)).toBe(true);
  Object.assign(f.state.playback,{status:"COUNTDOWN",transitionAt:Date.now()/1000+3,revision:f.state.playback.revision+1});f.publish();
  await expect(page.locator(".stage-count")).toHaveText("3");
  await expect(page.locator(".stage-count")).toHaveText("1",{timeout:4000});
  await expect.poll(()=>page.locator("audio").evaluate((a:HTMLAudioElement)=>a.volume)).toBeLessThan(.1);
  Object.assign(f.state.playback,{status:"PLAYING",view:"song",transitionAt:null,revision:f.state.playback.revision+1});f.publish();
  await expect.poll(()=>page.evaluate(()=>(window as any).__calls.filter((c:any)=>c[0]==="play").length)).toBeGreaterThan(0);
  await expect.poll(()=>page.locator("audio").evaluate((a:HTMLAudioElement)=>a.paused)).toBe(true);
  await expect(page.locator(".stage-activation")).toHaveCount(0);
});

test("un error de video inmediatamente después del aviso de autoplay no deshabilita Stage",async({page,context})=>{
  const f=await mock(context);await fakeStageYoutube(context);
  f.state.queue=[song,{...song,id:2,youtubeId:"lmnopqrstuv",title:"Siguiente"}];
  Object.assign(f.state.playback,{activeEntry:song,status:"PLAYING",view:"song",revision:2});
  await page.goto("/stage");
  await expect.poll(()=>page.evaluate(()=>(window as any).__calls?.filter((c:any)=>c[0]==="play").length||0)).toBeGreaterThan(0);
  await page.evaluate(()=>{const p=(window as any).__players[0];p.o.events.onAutoplayBlocked();p.o.events.onError({data:150});});
  await expect(page.locator(".stage-notice")).toContainText("Una pequeña pausa");
  expect(f.state.playback.activeEntry.id).toBe(song.id);expect(f.state.queue).toHaveLength(2);
  await expect(page.locator(".stage-activation")).toHaveCount(0);
  expect(f.state.playback.status).toBe("PAUSED");
  expect(f.reports.filter(r=>r.type==="stage.ready"&&!r.ready)).toHaveLength(0);
});

test("waiting-music con reloj congelado permanece pausada y no rebobina en bucle",async({page,context})=>{
  const f=await mock(context);
  await context.addInitScript(()=>{
    (window as any).__musicSeeks=0;
    const descriptor=Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype,"currentTime")!;
    Object.defineProperty(HTMLMediaElement.prototype,"currentTime",{...descriptor,set(value){if(this.tagName==="AUDIO")(window as any).__musicSeeks++;descriptor.set!.call(this,value);}});
  });
  f.state.playback.waitingMusic.epochMs=Date.now()-7000;
  f.state.playback.waitingMusic.frozenAtMs=Date.now();
  await page.goto("/stage");
  await expect.poll(()=>page.locator("audio").evaluate((a:HTMLAudioElement)=>a.readyState)).toBeGreaterThan(0);
  await expect.poll(()=>f.state.playback.stageReady).toBe(true);
  expect(await page.locator("audio").evaluate((a:HTMLAudioElement)=>a.paused)).toBe(true);
  expect(await page.evaluate(()=>(window as any).__musicSeeks)).toBe(0);
  f.state.playback.waitingMusic.epochMs=Date.now()-7000;f.state.playback.waitingMusic.frozenAtMs=null;f.publish();
  await expect.poll(()=>page.locator("audio").evaluate((a:HTMLAudioElement)=>!a.paused)).toBe(true);
  await expect.poll(()=>page.locator("audio").evaluate((a:HTMLAudioElement)=>a.currentTime)).toBeGreaterThan(6);
  f.state.playback.waitingMusic.frozenAtMs=Date.now();f.publish();
  await expect.poll(()=>page.locator("audio").evaluate((a:HTMLAudioElement)=>a.paused)).toBe(true);
  const seeks=await page.evaluate(()=>(window as any).__musicSeeks);
  await page.waitForTimeout(1700);
  expect(await page.evaluate(()=>(window as any).__musicSeeks)).toBe(seeks);
});

test("un play pendiente de espera no se repite ni bloquea la canción por un rechazo tardío",async({page,context})=>{
  const f=await mock(context);await fakeStageYoutube(context);
  await context.addInitScript(()=>{
    const original=HTMLMediaElement.prototype.play;
    (window as any).__musicPlays=0;
    HTMLMediaElement.prototype.play=function(){
      if(this.tagName==="AUDIO"){
        (window as any).__musicPlays++;
        return new Promise<void>((_resolve,reject)=>{(window as any).__rejectMusic=reject;});
      }
      return original.call(this);
    };
  });
  Object.assign(f.state.playback,{activeEntry:song,status:"WAITING",view:"preparation",transitionAt:Date.now()/1000+30,revision:2});
  await page.goto("/stage");
  await expect.poll(()=>page.evaluate(()=>(window as any).__musicPlays)).toBe(1);
  await page.waitForTimeout(800);
  expect(await page.evaluate(()=>(window as any).__musicPlays)).toBe(1);
  Object.assign(f.state.playback,{status:"PLAYING",view:"song",transitionAt:null,revision:3});f.publish();
  await expect.poll(()=>page.evaluate(()=>(window as any).__calls.filter((c:any)=>c[0]==="play").length)).toBeGreaterThan(0);
  await page.evaluate(()=>(window as any).__rejectMusic(new DOMException("late","NotAllowedError")));
  await expect(page.locator(".stage-activation")).toHaveCount(0);
  expect(f.state.playback.stageReady).toBe(true);
});

for(const [width,height] of [[1280,720],[1366,768],[1920,1080]])test("escritorio 16:9 "+width+"x"+height,async({page,context})=>{
  const f=await mock(context);desktopFixture(f);await context.addInitScript(()=>sessionStorage.setItem("singup-admin-token","test"));
  await page.setViewportSize({width,height});await page.goto("/admin");
  await expect(page.getByRole("heading",{name:"Cola activa",exact:true})).toBeVisible();
  const centre=await page.locator(".ops-center").boundingBox(),lyrics=await page.locator(".ops-lyrics-panel").boundingBox();
  expect(lyrics!.x).toBeGreaterThan(centre!.x+centre!.width);
  const transport=await page.locator(".ops-player").boundingBox(),queue=await page.locator(".ops-queue-card").boundingBox();
  expect(queue!.y).toBeGreaterThanOrEqual(transport!.y+transport!.height);
  expect(queue!.y+queue!.height).toBeLessThanOrEqual(height);
  await expect(page.getByRole("button",{name:"▶ Reproducir",exact:true})).toBeInViewport({ratio:1});
  await expect(page.getByRole('button',{name:'Salir',exact:true})).toBeInViewport({ratio:1});
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth&&document.documentElement.scrollHeight<=innerHeight)).toBeTruthy();
  await page.screenshot({path:test.info().outputPath("admin-wide-"+width+".png")});
  await page.getByRole("button",{name:"Configuración",exact:true}).click();
  await page.getByRole("slider",{name:"Volumen de la música de espera",exact:true}).scrollIntoViewIfNeeded();
  await expect(page.getByRole("button",{name:"▶ Reproducir",exact:true})).toBeInViewport({ratio:1});

});


test('QR en vivo se controla desde Admin',async({page,context})=>{
  const f=await mock(context);desktopFixture(f);
  await context.addInitScript(()=>sessionStorage.setItem('singup-admin-token','test'));
  await page.goto('/admin');
  await page.getByRole('button',{name:'Mostrar QR',exact:true}).click();
  await expect.poll(()=>f.state.stage.showQrDuringSongs).toBe(true);
  await expect(page.getByRole('button',{name:'Ocultar QR',exact:true})).toHaveAttribute('aria-pressed','true');
  await page.getByRole('button',{name:'Configuración',exact:true}).click();
  await expect(page.getByLabel('Mostrar QR también durante las canciones')).toBeChecked();
  await expect(page.getByLabel('Prioridad de resultados')).toHaveCount(0);
  await page.getByRole('button',{name:'Ocultar QR',exact:true}).click();
  await expect.poll(()=>f.state.stage.showQrDuringSongs).toBe(false);
});


for(const target of ['request','admin'])test(target+': tipo de versión por búsqueda es independiente y conserva el modo al ampliar',async({page,context})=>{
  const f=await mock(context);desktopFixture(f);const calls:any[]=[];
  await context.addInitScript(()=>{sessionStorage.setItem('singup-admin-token','test');localStorage.setItem('singup-guest-name','Invitado');localStorage.setItem('singup-guest-tutorial-v1','true');});
  await context.route('**/api/search?**',route=>{
    const p=new URL(route.request().url()).searchParams,mode=p.get('mode'),limit=Number(p.get('limit'));calls.push({mode,limit,query:p.get('query')});
    return route.fulfill({json:Array.from({length:limit},(_,i)=>({videoId:'result'+i,url:'https://youtu.be/result'+i,title:mode+' versión '+i,channel:'Canal de prueba',thumbnail:'/test-thumb.svg'}))});
  });
  await page.setViewportSize({width:target==='request'?390:1366,height:target==='request'?844:768});
  await page.goto('/'+target);
  if(target==='admin')await page.getByRole('button',{name:'Agregar pedidos',exact:true}).click();
  await page.getByRole('radio',{name:/Sin voz/}).check();
  await page.getByRole('searchbox').fill('Artista Canción');
  await page.getByRole('button',{name:target==='admin'?'Buscar canciones':'Buscar canción',exact:true}).click();
  await expect.poll(()=>calls.at(-1)?.mode).toBe('karaoke');
  await expect(page.getByRole('heading',{name:'karaoke versión 0',exact:true})).toBeVisible();
  await page.getByRole('button',{name:'Buscar más',exact:true}).click();
  await expect.poll(()=>calls.at(-1)).toEqual({mode:'karaoke',limit:20,query:'Artista Canción'});
  await page.getByRole('radio',{name:/Con voz/}).check();
  await expect.poll(()=>calls.at(-1)).toEqual({mode:'official',limit:10,query:'Artista Canción'});
  await expect(page.getByRole('heading',{name:'official versión 0',exact:true})).toBeVisible();
  await page.getByRole('radio',{name:/Cualquier versión/}).check();
  await expect.poll(()=>calls.at(-1)?.mode).toBe('relevance');
  const other=await context.newPage();await other.goto('/request');
  await expect(other.getByRole('radio',{name:/Con voz/})).toBeChecked();
  await expect(page.getByRole('radio',{name:/Cualquier versión/})).toBeChecked();
  expect(f.state.stage.searchMode).not.toBe('karaoke');await other.close();
  const radioSizes=await page.locator('.song-version-picker input').evaluateAll(inputs=>inputs.map(input=>{const r=input.getBoundingClientRect();return {width:r.width,height:r.height};}));
  expect(radioSizes).toEqual(Array.from({length:3},()=>({width:15,height:15})));
  if(target==='request'){await page.setViewportSize({width:320,height:844});expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);await page.setViewportSize({width:390,height:844});}

  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  await page.screenshot({path:test.info().outputPath(target+'-version-picker.png'),fullPage:target==='request'});
});
