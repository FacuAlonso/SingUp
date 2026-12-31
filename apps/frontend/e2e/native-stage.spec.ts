import {test,expect} from '@playwright/test';
import {readFileSync} from 'node:fs';
import {installNativeStage,installNativeMusic,syncNativeVideo} from '../public/native-stage.mjs';
import {createWaitingEnvelope} from '../shared/waiting-envelope.mjs';
import {installCountdownSound} from '../shared/countdown.mjs';
import {installLyricsEngine} from '../shared/lyrics.mjs';
import {createStageWindowController} from '../../../scripts/stage-window.mjs';
import {lyricsStyles} from '../src/lyricsStyles';
import {installMediaSync} from '../shared/media-sync.mjs';
test.beforeEach(async({page})=>{await page.addInitScript(installMediaSync);});

const css=['stage.css','stage-polish.css','lyrics-styles.css'].map(file=>readFileSync(new URL('../src/'+file,import.meta.url),'utf8')).join('\n');

test('tamaño del overlay nativo escala todos los estilos sin cambiar el video ni ocultarlo',async({page,context})=>{
  await context.route('**/native-lyrics-size',route=>route.fulfill({contentType:'text/html',body:'<html><body><video></video></body></html>'}));
  await page.goto('/native-lyrics-size');await page.evaluate(installLyricsEngine);
  await page.evaluate(installNativeStage,{css,serverUrl:'http://127.0.0.1:5173'});
  const s:any=state();Object.assign(s.playback,{status:'PAUSED',view:'song',positionMs:1500});
  const viewport=page.locator('#singup-native .stage-lyrics');
  for(const style of lyricsStyles){
    s.stage.lyricsPreset=style.key;s.stage.lyricsSizePercent=100;
    await page.evaluate(s=>(window as any).__singupStage.render(s,10000,null),s);
    const original=await viewport.evaluate(el=>parseFloat(getComputedStyle(el).fontSize));
    s.stage.lyricsSizePercent=135;
    await page.evaluate(s=>(window as any).__singupStage.render(s,10000,null),s);
    const changed=await viewport.evaluate(el=>parseFloat(getComputedStyle(el).fontSize));
    expect(changed,style.name).toBeCloseTo(original*1.35,1);
    await expect(viewport.locator('.is-current')).toHaveText('Primera línea');
  }
  s.playback.status='COUNTDOWN';s.playback.view='preparation';s.playback.activeEntry.preparationStatus='SEARCHING_LYRICS';s.playback.activeEntry.lyrics=null;
  await page.evaluate(s=>(window as any).__singupStage.render(s,11000,null),s);
  await expect(page.locator('#singup-native .stage-countdown')).toBeVisible();
  await expect(page.locator('#singup-native .stage-count')).toHaveText('2');
});

test('los 34 estilos desvanecen la salida y usan entrada propia o fade sin alterar el movimiento',async({page,context})=>{
  await context.route('**/native-all-fades',route=>route.fulfill({contentType:'text/html',body:'<html><body></body></html>'}));
  await page.goto('/native-all-fades');await page.evaluate(installLyricsEngine);await page.evaluate(installNativeStage,{css,serverUrl:'http://127.0.0.1:5173'});
  // Inspect exact keyframes independently of renderer/IPC speed on CI.
  await page.clock.install();const frozenAt=await page.evaluate(()=>Date.now()+60000);await page.clock.pauseAt(frozenAt);
  const s:any=state();Object.assign(s.playback,{status:'PAUSED',view:'song'});
  s.playback.activeEntry.lyrics.segments=[{id:'a',text:'Primera línea',startMs:1000,endMs:2000},{id:'b',text:'Y la que sigue',startMs:2000,endMs:3000},{id:'c',text:'Volvemos a cantar',startMs:9000,endMs:10000}];
  const render=()=>page.evaluate(s=>{
    (window as any).__singupStage.render(s,10000,null);
    document.querySelector('#singup-native')!.getAnimations({subtree:true}).forEach(animation=>animation.pause());
  },s);
  for(const [i,style] of lyricsStyles.entries()){
    s.stage.lyricsPreset=style.key;s.playback.activeEntry.id=100+i;s.playback.positionMs=1500;
    await render();
    await page.locator('#singup-native .stage-lyric-presence').evaluate(el=>{el.getAnimations().forEach(a=>a.finish());const row=el.querySelector('.is-current')!;row.getAnimations().forEach(a=>{if(a.effect!.getTiming().iterations===Infinity){a.pause();a.currentTime=2000;}else a.finish();});});
    s.playback.positionMs=2300;await render();
    const entrance=await page.locator('#singup-native .is-current').evaluate(el=>{
      const animations=el.getAnimations(),fallback=animations.find(a=>!(a as CSSAnimation).animationName&&!(a as CSSTransition).transitionProperty&&a.effect?.getTiming().duration===220);
      const own=animations.some(a=>(a as CSSAnimation).animationName&&a.effect!.getTiming().iterations!==Infinity);
      if(!fallback)return {own,fallback:false};fallback.pause();fallback.currentTime=110;const opacity=Number(getComputedStyle(el).opacity);fallback.finish();return {own,fallback:true,opacity};
    });
    expect(entrance.fallback,style.name+' entrance fallback').toBe(!entrance.own);
    if(entrance.fallback){expect(entrance.opacity).toBeGreaterThan(0);expect(entrance.opacity).toBeLessThan(1);}
    const fade=await page.locator('#singup-native .is-leaving').evaluate(el=>{
      const animation=el.getAnimations().find(a=>(a as CSSAnimation).animationName==='lyric-line-leave')!;animation.pause();
      return [0,110,220].map(time=>{animation.currentTime=time;const c=getComputedStyle(el);return {opacity:Number(c.opacity),transform:c.transform};});
    });
    expect(fade[0].opacity,style.name).toBeGreaterThan(.9);expect(fade[1].opacity,style.name).toBeGreaterThan(0);expect(fade[1].opacity).toBeLessThan(fade[0].opacity);expect(fade[2].opacity).toBe(0);expect(fade[2].transform).toBe(fade[0].transform);
    await page.locator('#singup-native .is-current').evaluate(el=>el.getAnimations().forEach(a=>{if(a.effect!.getTiming().iterations!==Infinity)a.finish();}));
    s.playback.positionMs=4500;await render();
    const presence=page.locator('#singup-native .stage-lyric-presence');
    const middle=await presence.evaluate(el=>{const a=el.getAnimations().find(a=>(a as CSSTransition).transitionProperty==='opacity')!;a.pause();a.currentTime=110;const value=Number(getComputedStyle(el).opacity);a.finish();return value;});
    expect(middle,style.name+' gap fade').toBeGreaterThan(0);expect(middle).toBeLessThan(1);await expect(presence).toHaveCSS('opacity','0');
    s.playback.positionMs=6100;await render();
    await expect(page.locator('#singup-native .is-current')).toHaveText('Volvemos a cantar');
    const own=await presence.evaluate(el=>el.classList.contains('is-own-entry'));
    if(own)await expect(presence).toHaveCSS('transition-duration','0s');
    else{const opacity=await presence.evaluate(el=>{const a=el.getAnimations().find(a=>(a as CSSTransition).transitionProperty==='opacity')!;a.pause();a.currentTime=110;const value=Number(getComputedStyle(el).opacity);a.finish();return value;});expect(opacity,style.name+' fallback fade').toBeGreaterThan(0);expect(opacity).toBeLessThan(1);}
    expect(await page.locator('#singup-native .stage-lyric-track').evaluate(el=>(el as HTMLElement).style.transitionDuration)).toBe('0ms');
  }
});

test('todos los estilos empalman entrada y reposo y cierran sus bucles sin saltos',async({page,context})=>{
  await context.route('**/native-all-seams',route=>route.fulfill({contentType:'text/html',body:'<html><body></body></html>'}));
  await page.goto('/native-all-seams');await page.evaluate(installLyricsEngine);await page.evaluate(installNativeStage,{css,serverUrl:'http://127.0.0.1:5173'});
  const s:any=state();Object.assign(s.playback,{status:'PAUSED',view:'song',positionMs:1500});
  for(const style of lyricsStyles){
    s.stage.lyricsPreset=style.key;await page.evaluate(s=>(window as any).__singupStage.render(s,10000,null),s);
    const checks=await page.locator('#singup-native .is-current').evaluate(el=>{
      const names=getComputedStyle(el).animationName.split(',').map(name=>name.trim());
      const animations=el.getAnimations().filter(a=>names.includes((a as CSSAnimation).animationName));animations.forEach(a=>a.pause());
      const read=(time:number)=>{animations.forEach(a=>a.currentTime=time);const c=getComputedStyle(el);return {matrix:Array.from(new DOMMatrix(c.transform).toFloat64Array()),opacity:Number(c.opacity)};};
      const results:{boundary:number;delta:number;opacity:number}[]=[];
      for(const animation of animations){
        const timing=animation.effect!.getTiming(),duration=Number(timing.duration),delay=Number(timing.delay);
        const boundaries=timing.iterations===Infinity?[delay+duration,delay+duration*2]:[delay+duration];
        for(const boundary of boundaries){if(!Number.isFinite(boundary)||boundary<=0)continue;const before=read(boundary-.01),after=read(boundary+.01);results.push({boundary,delta:Math.max(...before.matrix.map((v,i)=>Math.abs(v-after.matrix[i]))),opacity:Math.abs(before.opacity-after.opacity)});}
      }
      return results;
    });
    for(const check of checks){expect(check.delta,style.name+' @ '+check.boundary+'ms').toBeLessThan(.003);expect(check.opacity,style.name+' opacity').toBeLessThan(.003);}
  }
});

test('Halo empalma la entrada y el movimiento estable sin saltar de escala ni posición',async({page,context})=>{
  await context.route('**/native-halo-seam',route=>route.fulfill({contentType:'text/html',body:'<html><body></body></html>'}));
  await page.goto('/native-halo-seam');await page.evaluate(installLyricsEngine);await page.evaluate(installNativeStage,{css,serverUrl:'http://127.0.0.1:5173'});
  const s:any=state();s.stage.lyricsPreset='radiance';Object.assign(s.playback,{status:'PAUSED',view:'song',positionMs:1500});await page.evaluate(s=>(window as any).__singupStage.render(s,10000,null),s);
  const samples=await page.locator('#singup-native .is-current').evaluate(el=>{
    const animations=el.getAnimations().filter(a=>['lyric-halo-arrive','lyric-halo-drift'].includes((a as CSSAnimation).animationName));animations.forEach(a=>a.pause());
    return [699,700,701].map(time=>{animations.forEach(a=>a.currentTime=time);const c=getComputedStyle(el),m=new DOMMatrix(c.transform);return {matrix:[m.a,m.b,m.c,m.d,m.e,m.f],opacity:Number(c.opacity)};});
  });
  for(const sample of samples.slice(1)){sample.matrix.forEach((value,i)=>expect(Math.abs(value-samples[0].matrix[i])).toBeLessThan(.003));expect(sample.opacity).toBe(1);}
});

test('Halo desacelera sin escalones y flota desde el inicio sin un segundo arranque',async({page,context})=>{
  await context.route('**/native-halo-ramp',route=>route.fulfill({contentType:'text/html',body:'<html><body></body></html>'}));
  await page.goto('/native-halo-ramp');await page.evaluate(installLyricsEngine);await page.evaluate(installNativeStage,{css,serverUrl:'http://127.0.0.1:5173'});
  const s:any=state();s.stage.lyricsPreset='radiance';Object.assign(s.playback,{status:'PAUSED',view:'song',positionMs:1500});await page.evaluate(s=>(window as any).__singupStage.render(s,10000,null),s);
  const motion=await page.locator('#singup-native .is-current').evaluate(el=>{
    const animations=el.getAnimations().filter(a=>['lyric-halo-arrive','lyric-halo-drift'].includes((a as CSSAnimation).animationName));animations.forEach(a=>a.pause());
    const scales=Array.from({length:61},(_,i)=>{animations.forEach(a=>a.currentTime=100+i*10);return new DOMMatrix(getComputedStyle(el).transform).a;});
    const drift=animations.find(a=>(a as CSSAnimation).animationName==='lyric-halo-drift')!;
    return {scales,delay:drift.effect!.getTiming().delay,composition:getComputedStyle(el).animationComposition};
  });
  expect(motion.delay).toBe(0);expect(motion.composition).toBe('replace, add');
  const speeds=motion.scales.slice(1).map((scale,i)=>motion.scales[i]-scale);
  for(let i=1;i<speeds.length;i++){
    expect(speeds[i]).toBeGreaterThanOrEqual(-.00001);
    expect(speeds[i]-speeds[i-1]).toBeLessThan(.00003);
  }
  expect(speeds.at(-1)!).toBeLessThan(.0001);
});

test('Diamante y Spotlight conservan la siguiente línea y deslizan sin borrar de golpe la anterior',async({page,context})=>{
  await context.route('**/native-smooth-lyrics',route=>route.fulfill({contentType:'text/html',body:'<html><body></body></html>'}));
  await page.goto('/native-smooth-lyrics');await page.evaluate(installLyricsEngine);await page.evaluate(installNativeStage,{css,serverUrl:'http://127.0.0.1:5173'});
  const s:any=state();Object.assign(s.playback,{status:'PAUSED',view:'song',positionMs:1500});
  s.playback.activeEntry.lyrics.segments.push({id:'third',text:'Y seguimos cantando',startMs:3500,endMs:5000});
  for(const preset of ['diamond','spotlight','minimal']){
    s.stage.lyricsPreset=preset;s.playback.positionMs=1500;await page.evaluate(s=>(window as any).__singupStage.render(s,10000,null),s);
    const viewport=page.locator('#singup-native .stage-lyrics'),next=viewport.locator('.is-next');
    await expect(next).toHaveText('Y la que sigue');await expect(next).toBeVisible();
    expect(await next.evaluate(el=>{const r=el.getBoundingClientRect(),p=el.parentElement!.parentElement!.getBoundingClientRect();return r.bottom<=p.bottom+1;})).toBe(true);
    s.playback.positionMs=2300;await page.evaluate(s=>(window as any).__singupStage.render(s,10000,null),s);
    await expect(viewport.locator('.is-current')).toHaveText('Y la que sigue');
    const outgoing=viewport.locator('.is-leaving');await expect(outgoing).toHaveText('Primera línea');
    expect(await viewport.locator('.stage-lyric-track').evaluate(el=>(el as HTMLElement).style.transitionDuration)).toBe('480ms');
    if(preset==='diamond'){
      const motion=await viewport.locator('.is-current').evaluate(el=>{const a=el.getAnimations().find(a=>(a as CSSAnimation).animationName==='lyric-diamond-rise')!;a.pause();a.currentTime=0;const opacity=Number(getComputedStyle(el).opacity);a.finish();return opacity;});expect(motion).toBeGreaterThanOrEqual(.65);
    }
    await expect(outgoing).toHaveCount(0);await expect(viewport.locator('.is-next')).toHaveText('Y seguimos cantando');
  }
});

test('audio nativo conserva normalización de YouTube y permite evitar cambios de velocidad',async({page,context})=>{
  await context.route('**/native-audio-quality',route=>route.fulfill({contentType:'text/html',body:'<html><body><div id="movie_player"><video class="html5-main-video"></video></div></body></html>'}));
  await page.goto('/native-audio-quality');await page.evaluate(installLyricsEngine);await page.evaluate(installNativeStage,{css,serverUrl:'http://127.0.0.1:5173'});
  await page.evaluate(()=>{const v=document.querySelector('video')!,player=document.getElementById('movie_player') as any;Object.defineProperties(v,{readyState:{get:()=>4},duration:{get:()=>120},currentTime:{value:10,writable:true}});v.volume=.42;v.play=()=>Promise.resolve();let volume=100;player.getVolume=()=>volume;player.setVolume=(value:number)=>{volume=value;};player.getVideoData=()=>({video_id:'selected'});player.getPlayerState=()=>1;});
  const s:any=state();s.playback.activeEntry.youtubeId='selected';Object.assign(s.playback,{view:'song',status:'PLAYING',positionMs:10000,revision:10});Object.assign(s.stage,{songVolume:.8,smoothSync:false});
  await page.evaluate(syncNativeVideo,{state:s,now:10000,position:10000,fault:null,qr:null});
  await page.evaluate(syncNativeVideo,{state:s,now:10000,position:10500,fault:null,qr:null});
  expect(await page.locator('video').evaluate((v:HTMLVideoElement)=>v.playbackRate)).toBe(1);
  expect(await page.locator('video').evaluate((v:HTMLVideoElement)=>v.volume)).toBe(.42);
  expect(await page.evaluate(()=>(document.getElementById('movie_player') as any).getVolume())).toBe(80);
  s.stage.smoothSync=true;await page.evaluate(syncNativeVideo,{state:s,now:10000,position:10500,fault:null,qr:null});
  expect(await page.locator('video').evaluate((v:HTMLVideoElement)=>v.playbackRate)).toBeGreaterThan(1);
  Object.assign(s.stage,{smoothSync:false,songVolume:.65});await page.evaluate(syncNativeVideo,{state:s,now:10000,position:10500,fault:null,qr:null});
  expect(await page.locator('video').evaluate((v:HTMLVideoElement)=>v.playbackRate)).toBe(1);
  expect(await page.evaluate(()=>(document.getElementById('movie_player') as any).getVolume())).toBe(65);
});

test('el fondo auxiliar nunca tapa el video aunque YouTube lo encierre en otro contexto de apilado',async({page,context})=>{
  await context.route('**/native-stacked-video',route=>route.fulfill({contentType:'text/html',body:'<html style="background:white!important"><body><div style="position:relative;isolation:isolate;z-index:0"><div id="movie_player" style="background:#00ff00!important"></div></div></body></html>'}));
  await page.goto('/native-stacked-video');await page.evaluate(installLyricsEngine);await page.evaluate(installNativeStage,{css,serverUrl:'http://127.0.0.1:5173'});
  const s:any=state();Object.assign(s.playback,{view:'song',status:'PAUSED',positionMs:1500});
  await page.evaluate(s=>(window as any).__singupStage.render(s,10000,null),s);
  await expect(page.locator('#singup-video-backdrop')).toHaveCSS('display','none');
  await expect(page.locator('#movie_player')).toBeVisible();
  await page.evaluate(installNativeStage,{css,serverUrl:'http://127.0.0.1:5173'});
  await expect(page.locator('#singup-video-backdrop')).toHaveCSS('display','none');
  s.playback.view='welcome';s.playback.status='IDLE';s.playback.activeEntry=null;
  await page.evaluate(s=>(window as any).__singupStage.render(s,11000,null),s);
  await expect(page.locator('#singup-video-backdrop')).toHaveCSS('display','block');
  await expect(page.locator('#singup-native .stage-holding')).toBeVisible();
});

test('el negro final continúa a cero y oculta la preparación al revelar el primer frame del video',async({page,context})=>{
  await context.route('**/native-count-reveal',route=>route.fulfill({contentType:'text/html',body:'<html><body><video></video></body></html>'}));
  await page.goto('/native-count-reveal');await page.evaluate(installLyricsEngine);await page.evaluate(installNativeStage,{css,serverUrl:'http://127.0.0.1:5173'});
  const s:any=state();s.stage.fadeMs=100;s.playback.status='COUNTDOWN';s.playback.transitionAt=10.05;
  await page.evaluate(s=>(window as any).__singupStage.render(s,10000,null),s);
  const fade=page.locator('#singup-native .stage-fade');await expect(fade).toHaveCSS('opacity','1');
  await page.evaluate(s=>(window as any).__singupStage.render(s,10200,null),s);
  await expect(fade).toHaveClass('stage-fade visible');await expect(page.locator('#singup-native .stage-countdown')).toBeHidden();
  Object.assign(s.playback,{view:'song',status:'PLAYING',transitionAt:null});
  await page.evaluate(s=>(window as any).__singupStage.render(s,10400,null,null,true),s);await expect(fade).toHaveCSS('opacity','1');
  await page.evaluate(()=>Object.defineProperty(document.querySelector('video')!,'readyState',{get:()=>4}));
  await page.evaluate(s=>(window as any).__singupStage.render(s,10600,null),s);
  await expect(page.locator('#singup-native .stage-holding')).toBeHidden();
  await expect(fade).toHaveCSS('opacity','0');
  expect(await page.locator('#singup-native .stage-holding').evaluate(el=>(el as HTMLElement).hidden)).toBe(true);
});

test('ocultar y mostrar letras nativas interpola opacidad y conserva el cursor mientras cambia de línea',async({page,context})=>{
  await context.route('**/native-lyrics-fade',route=>route.fulfill({contentType:'text/html',body:'<html><body></body></html>'}));
  await page.goto('/native-lyrics-fade');await page.evaluate(installLyricsEngine);await page.evaluate(installNativeStage,{css,serverUrl:'http://127.0.0.1:5173'});
  const s:any=state();Object.assign(s.playback,{status:'PAUSED',view:'song',positionMs:1500});
  await page.evaluate(s=>(window as any).__singupStage.render(s,10000,null),s);
  const viewport=page.locator('#singup-native .stage-lyrics');await expect(viewport).toHaveCSS('opacity','1');
  await viewport.evaluate(()=>new Promise<void>(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
  s.playback.activeEntry.lyricsHidden=true;await page.evaluate(s=>(window as any).__singupStage.render(s,10000,null),s);
  const fading=await viewport.evaluate(el=>{const animation=el.getAnimations().find(a=>(a as CSSTransition).transitionProperty==='opacity');if(!animation)return {duration:getComputedStyle(el).transitionDuration,opacity:Number(getComputedStyle(el).opacity)};animation.pause();animation.currentTime=225;const opacity=Number(getComputedStyle(el).opacity);animation.finish();return {duration:getComputedStyle(el).transitionDuration,opacity};});
  expect(fading.duration).toContain('0.45s');expect(fading.opacity).toBeGreaterThan(0);expect(fading.opacity).toBeLessThan(1);
  await expect(viewport).toHaveCSS('opacity','0');expect(await viewport.evaluate(el=>(el as HTMLElement).hidden)).toBe(false);
  s.playback.positionMs=2300;await page.evaluate(s=>(window as any).__singupStage.render(s,10000,null),s);
  s.playback.activeEntry.lyricsHidden=false;await page.evaluate(s=>(window as any).__singupStage.render(s,10000,null),s);
  await expect(viewport).toHaveCSS('opacity','1');await expect(viewport.locator('.is-current')).toHaveText('Y la que sigue');
});

test('nuevos estilos épicos animan la línea activa continuamente sin cambiar su posición de scroll',async({page,context})=>{
  await context.route('**/native-epic-styles',route=>route.fulfill({contentType:'text/html',body:'<html><body></body></html>'}));
  await page.setViewportSize({width:1366,height:768});await page.goto('/native-epic-styles');await page.evaluate(installLyricsEngine);await page.evaluate(installNativeStage,{css,serverUrl:'http://127.0.0.1:5173'});
  const s:any=state();Object.assign(s.playback,{status:'PAUSED',view:'song',positionMs:1500});
  for(const preset of ['zoom-close','zoom-wide','camera-pan','camera-drift','camera-depth','camera-breathe','zoom','orbit','impact','epic','bounce','tilt','rush','dream','slam','elastic','chromatic','whip','sticker','extrude','comet','portal','supernova','laser','phoenix','radiance','diamond','electric']){
    s.stage.lyricsPreset=preset;await page.evaluate(s=>(window as any).__singupStage.render(s,10000,null),s);
    const row=page.locator('#singup-native .is-current');
    await expect(row).toBeVisible();await expect(row).toBeInViewport();
    const motion=await row.evaluate(el=>{const animation=el.getAnimations().find(a=>a.effect?.getTiming().iterations===Infinity)!;animation.pause();animation.currentTime=1500;const first=getComputedStyle(el).transform;animation.currentTime=3000;return {first,second:getComputedStyle(el).transform,scroll:(el.parentElement as HTMLElement).style.transform};});
    expect(motion.first).not.toBe(motion.second);expect(motion.scroll).toBe('translate3d(0px, 0px, 0px)');
  }
  await page.screenshot({path:test.info().outputPath('lyrics-dream.png')});
});

test('Stage repara capas eliminadas o deshabilitadas sin reconstruir letras y mantiene fondo negro bajo el video',async({page,context})=>{
  await context.route('**/native-repair',route=>route.fulfill({contentType:'text/html',body:'<html style="background:white!important"><body><div id="movie_player"><video class="html5-main-video"></video></div></body></html>'}));
  await page.goto('/native-repair');await page.evaluate(installLyricsEngine);await page.evaluate(installNativeStage,{css,serverUrl:'http://127.0.0.1:5173'});
  const s:any=state();Object.assign(s.playback,{view:'song',status:'PAUSED',positionMs:1500,observedAtMs:10000});
  await page.evaluate(s=>(window as any).__singupStage.render(s,10000,null),s);
  await page.evaluate(()=>{const host=document.getElementById('singup-native')!;(window as any).__originalTrack=host.shadowRoot!.querySelector('.stage-lyric-track');document.getElementById('singup-video-layout')!.remove();document.getElementById('singup-video-backdrop')!.remove();host.shadowRoot!.querySelector('style')!.remove();host.remove();});
  await expect(page.locator('#singup-native .stage-lyrics')).toBeVisible();
  expect(await page.evaluate(()=>document.getElementById('singup-native')!.shadowRoot!.querySelector('.stage-lyric-track')===(window as any).__originalTrack)).toBe(true);
  await expect(page.locator('#singup-video-backdrop')).toHaveCSS('background-color','rgb(0, 0, 0)');
  const layers=await page.evaluate(()=>({backdrop:Number(getComputedStyle(document.getElementById('singup-video-backdrop')!).zIndex),player:Number(getComputedStyle(document.getElementById('movie_player')!).zIndex),overlay:Number(getComputedStyle(document.getElementById('singup-native')!).zIndex)}));
  expect(layers.backdrop).toBeLessThan(layers.player);expect(layers.player).toBeLessThan(layers.overlay);
  await page.evaluate(()=>{document.getElementById('singup-video-layout')!.textContent='';document.getElementById('singup-native')!.shadowRoot!.querySelector('style')!.sheet!.disabled=true;});
  await page.evaluate(s=>(window as any).__singupStage.render(s,10000,null),s);
  expect(await page.evaluate(()=>document.getElementById('singup-native')!.shadowRoot!.querySelector('style')!.sheet!.disabled)).toBe(false);
  await expect(page.locator('#movie_player')).toHaveCSS('background-color','rgb(0, 0, 0)');
});

test('Stage sin video muestra recuperación y oculta el recuadro de letras hasta que vuelve el medio',async({page,context})=>{
  await context.route('**/native-missing',route=>route.fulfill({contentType:'text/html',body:'<html><body></body></html>'}));
  await page.goto('/native-missing');await page.evaluate(installLyricsEngine);await page.evaluate(installNativeStage,{css,serverUrl:'http://127.0.0.1:5173'});
  const s:any=state();Object.assign(s.playback,{view:'song',status:'PAUSED',positionMs:1500,observedAtMs:10000});
  let result=await page.evaluate(syncNativeVideo,{state:s,now:10000,position:1500,fault:null,qr:null});expect(result.missingMedia).toBe(true);
  await expect(page.locator('#singup-native .stage-holding')).toBeVisible();await expect(page.locator('#singup-native .stage-status')).toHaveText('Un instante, seguimos enseguida');
  await expect(page.locator('#singup-native .stage-lyrics')).toBeHidden();await expect(page.locator('#singup-native .stage-countdown')).toBeHidden();
  await page.evaluate(()=>{const v=document.createElement('video');v.className='html5-main-video';Object.defineProperties(v,{readyState:{get:()=>4},duration:{get:()=>120},currentTime:{value:1.5,writable:true}});document.body.append(v);});
  result=await page.evaluate(syncNativeVideo,{state:s,now:10000,position:1500,fault:null,qr:null});expect(result.ready).toBe(true);
  await expect(page.locator('#singup-native .stage-holding')).toBeHidden();await expect(page.locator('#singup-native .stage-lyrics')).toBeVisible();
});

test('los 34 estilos nativos conservan el cue y respetan estilo global y movimiento reducido',async({page,context})=>{
  await page.emulateMedia({reducedMotion:'reduce'});
  await context.route('**/native-styles',route=>route.fulfill({contentType:'text/html',body:'<html><body></body></html>'}));
  await page.goto('/native-styles');await page.evaluate(installLyricsEngine);await page.evaluate(installNativeStage,{css,serverUrl:'http://127.0.0.1:5173'});
  const s:any=state();s.stage.lyricsPreset='flow';Object.assign(s.playback,{status:'PAUSED',view:'song',positionMs:26500});
  s.playback.activeEntry.lyrics.segments=Array.from({length:30},(_,i)=>({id:'style-'+i,text:'Cantá conmigo una vez más '+i,startMs:i*2000,endMs:i*2000+2000}));
  for(const style of lyricsStyles){
    s.playback.activeEntry.lyricsPreset='retro';s.stage.lyricsPreset=style.key;await page.evaluate(s=>(window as any).__singupStage.render(s,10000,null),s);
    const viewport=page.locator('#singup-native .stage-lyrics');await expect(viewport).toHaveClass('stage-lyrics preset-'+style.key);
    await expect(viewport.locator('.is-singing')).toContainText('más 13');
    await expect.poll(()=>viewport.evaluate(el=>Math.abs(el.querySelector('.is-current')!.getBoundingClientRect().top-el.getBoundingClientRect().top))).toBeLessThan(5);
    expect(await viewport.locator('.is-current').evaluate(el=>getComputedStyle(el).animationName)).toBe('none');
  }
  s.playback.activeEntry.lyricsPreset=null;s.stage.lyricsPreset='cinema';await page.evaluate(s=>(window as any).__singupStage.render(s,10000,null),s);
  await expect(page.locator('#singup-native .stage-lyrics')).toHaveClass('stage-lyrics preset-cinema');
});
const state=()=>({stage:{lyricsPreset:'flow',previewMs:3000,colorLeadMs:300,consecutiveGapMs:200,fadeMs:1500},playback:{status:'WAITING',view:'preparation',transitionAt:13,positionMs:0,observedAtMs:10000,activeEntry:{id:1,title:'Una canción con <etiquetas> y un nombre largo para la fiesta',singer:'Caro',preparationStatus:'READY_WITH_LYRICS',lyrics:{globalOffsetMs:0,segments:[{id:'a',text:'Primera línea',startMs:1000,endMs:2000},{id:'b',text:'Y la que sigue',startMs:2000,endMs:3500}]}}}});

test('precarga nativa reutiliza la presentación y no reinicia texto ni countdown al reinstalar',async({page,context})=>{
  await context.route('**/native-stable-preload',route=>route.fulfill({contentType:'text/html',body:'<html><body></body></html>'}));
  await page.goto('/native-stable-preload');await page.evaluate(installLyricsEngine);await page.evaluate(installNativeStage,{css,serverUrl:'http://127.0.0.1:5173'});
  const s:any=state();await page.evaluate(s=>{(window as any).__singupStage.render(s,10000,null);(window as any).__originalHost=(window as any).__singupStage.host;(window as any).__originalTitle=(window as any).__singupStage.host.shadowRoot.querySelector('h1');},s);
  for(let i=0;i<4;i++){
    await page.evaluate(installNativeStage,{css,serverUrl:'http://127.0.0.1:5173'});
    s.playback.activeEntry.preparationStatus=i%2?'READY_WITH_LYRICS':'SEARCHING_LYRICS';
    await page.evaluate(s=>(window as any).__singupStage.render(s,10000,null),s);
    expect(await page.evaluate(()=>(window as any).__singupStage.host===(window as any).__originalHost&&(window as any).__singupStage.host.shadowRoot.querySelector('h1')===(window as any).__originalTitle)).toBe(true);
  }
  expect(await page.locator('#singup-native .stage-holding-content').evaluate(el=>el.getAnimations().length)).toBe(0);
  s.playback.activeEntry.preparationStatus='READY_WITH_LYRICS';s.playback.status='COUNTDOWN';await page.evaluate(s=>(window as any).__singupStage.render(s,11000,null),s);
  const count=page.locator('#singup-native .stage-count');await count.evaluate(el=>{const a=el.getAnimations()[0];a.pause();a.currentTime=450;(window as any).__countAnimation=a;});
  await page.evaluate(installNativeStage,{css,serverUrl:'http://127.0.0.1:5173'});await page.evaluate(s=>(window as any).__singupStage.render(s,11000,null),s);
  expect(await count.evaluate(el=>el.getAnimations()[0]===(window as any).__countAnimation)).toBe(true);
  s.playback.status='PLAYING';s.playback.view='song';s.playback.positionMs=1500;s.playback.observedAtMs=11000;s.playback.activeEntry.lyricsHidden=true;
  await page.evaluate(s=>(window as any).__singupStage.render(s,11000,null),s);await expect(page.locator('#singup-native .stage-lyrics')).toHaveCSS('opacity','0');
  s.playback.activeEntry.lyricsHidden=false;await page.evaluate(s=>(window as any).__singupStage.render(s,11000,null),s);await expect(page.locator('#singup-native .is-singing')).toHaveText('Primera línea');
});

test('Stage nativo oculta tarjetas y cierre, conserva el final y permite seek explícito',async({page,context})=>{
  await context.route('**/native-end-cards',route=>route.fulfill({contentType:'text/html',body:'<!doctype html><html><body><div id="movie_player" class="html5-video-player"><div class="html5-video-container"><video class="html5-main-video"></video></div><div class="ytp-ce-element">Tarjeta</div><div class="html5-endscreen">Recomendados</div><div class="ytp-cards-teaser">Anotación</div></div></body></html>'}));
  await page.goto('/native-end-cards');await page.evaluate(installLyricsEngine);await page.evaluate(installNativeStage,{css,serverUrl:'http://127.0.0.1:5173'});
  const s:any=state();Object.assign(s.playback,{status:'PLAYING',view:'song',positionMs:99000,observedAtMs:1000,durationMs:100000,revision:10});
  await page.evaluate(s=>{
    let current=99,paused=false;const v=document.querySelector('video')!;
    Object.defineProperties(v,{currentTime:{get:()=>current,set:value=>{current=value;}},duration:{get:()=>100},readyState:{get:()=>4},ended:{get:()=>current>=100},paused:{get:()=>paused}});
    (window as any).__playCalls=0;v.play=async()=>{(window as any).__playCalls++;paused=false;};v.pause=()=>{paused=true;};
    (window as any).__finishVideo=()=>{current=100;paused=true;v.dispatchEvent(new Event('ended'));};
    (window as any).__singupMediaRevision=10;(window as any).__singupStage.render(s,1000,null);
  },s);
  await expect(page.locator('.ytp-ce-element')).toBeHidden();await expect(page.locator('.html5-endscreen')).toBeHidden();await expect(page.locator('.ytp-cards-teaser')).toBeHidden();
  await page.evaluate(()=>{const card=document.createElement('div');card.className='ytp-videowall-still';card.textContent='Recomendación nueva';document.getElementById('movie_player')!.append(card);});
  await expect(page.locator('.ytp-videowall-still')).toBeHidden();
  await page.evaluate(()=>(window as any).__finishVideo());
  await expect(page.locator('#singup-native .stage-ended-curtain')).toBeVisible();
  const ended=await page.evaluate(syncNativeVideo,{state:s,now:1000,position:99200,fault:null,qr:null});
  expect(ended.ended).toBe(true);expect(ended.positionMs).toBe(100000);expect(await page.evaluate(()=>(window as any).__playCalls)).toBe(0);
  s.playback.revision=11;s.playback.positionMs=20000;
  const resumed=await page.evaluate(syncNativeVideo,{state:s,now:1000,position:20000,fault:null,qr:null});
  expect(resumed.ended).toBe(false);expect(resumed.positionMs).toBe(20000);expect(await page.evaluate(()=>(window as any).__playCalls)).toBe(1);
  await expect(page.locator('#singup-native .stage-ended-curtain')).toBeHidden();
});

test('video nativo evita seeks repetidos por jitter o buffering y conserva el seek explícito',async({page,context})=>{
  await context.route('**/native-sync-stress',route=>route.fulfill({contentType:'text/html',body:'<html><body><video class="html5-main-video"></video></body></html>'}));await page.goto('/native-sync-stress');await page.evaluate(installLyricsEngine);await page.evaluate(installNativeStage,{css,serverUrl:'http://127.0.0.1:5173'});
  await page.evaluate(()=>{const data={time:10,ready:4,seeks:0};(window as any).__mediaData=data;const v=document.querySelector('video')!;Object.defineProperties(v,{currentTime:{get:()=>data.time,set:value=>{data.time=value;data.seeks++;}},readyState:{get:()=>data.ready},duration:{get:()=>200},paused:{get:()=>false}});v.pause=()=>{};});
  const s:any=state();Object.assign(s.playback,{status:'PLAYING',view:'song',revision:10,durationMs:200000});await page.evaluate(syncNativeVideo,{state:s,now:1000,position:10000,fault:null,qr:null});
  for(let i=1;i<=25;i++){await page.evaluate(t=>(window as any).__mediaData.time=t,10+i*.2-.5);await page.evaluate(syncNativeVideo,{state:s,now:1000+i*200,position:10000+i*200,fault:null,qr:null});}
  expect(await page.evaluate(()=>(window as any).__mediaData.seeks)).toBe(0);
  await page.evaluate(()=>(window as any).__mediaData.ready=1);
  for(let i=0;i<15;i++)await page.evaluate(syncNativeVideo,{state:s,now:10000+i*200,position:30000+i*200,fault:null,qr:null});
  expect(await page.evaluate(()=>(window as any).__mediaData.seeks)).toBe(0);
  s.playback.revision=11;await page.evaluate(syncNativeVideo,{state:s,now:14000,position:45000,fault:null,qr:null});expect(await page.evaluate(()=>(window as any).__mediaData.time)).toBe(45);
  expect(await page.evaluate(()=>(window as any).__mediaData.seeks)).toBe(1);
});

test('audio nativo caducado se silencia, invalida plays pendientes y se reinstala sin duplicar audio',async({page,context})=>{
  await page.clock.install();await context.route('**/native-audio-stale',route=>route.fulfill({contentType:'text/html',body:'<html><body></body></html>'}));await page.goto('/native-audio-stale');
  await page.evaluate(()=>{(window as any).__pendingAudio=[];(window as any).__audioPlays=0;Object.defineProperties(HTMLMediaElement.prototype,{readyState:{get:()=>4},duration:{get:()=>100},paused:{get:()=>true}});HTMLMediaElement.prototype.play=function(){(window as any).__audioPlays++;return new Promise<void>(resolve=>(window as any).__pendingAudio.push(resolve));};HTMLMediaElement.prototype.pause=function(){};});
  await page.evaluate(createWaitingEnvelope);await page.evaluate(installNativeMusic);
  const payload={library:{tracks:[{url:'/waiting.wav',durationMs:100000}],epochMs:0,frozenAtMs:null},now:1000,playing:true,phase:'WAITING',volume:.1,fadeInMs:0,fadeOutMs:3000,deadlineMs:null};
  await page.evaluate(p=>(window as any).__singupMusic.sync(p),payload);expect(await page.evaluate(()=>(window as any).__audioPlays)).toBe(1);
  await page.clock.fastForward(4000);await expect(page.locator('audio')).toHaveJSProperty('volume',0);
  await page.evaluate(p=>(window as any).__singupMusic.sync(p),{...payload,now:5000});expect(await page.evaluate(()=>(window as any).__audioPlays)).toBe(2);
  await page.evaluate(()=>(window as any).__pendingAudio[0]());await page.evaluate(p=>(window as any).__singupMusic.sync(p),{...payload,now:5000});expect(await page.evaluate(()=>(window as any).__audioPlays)).toBe(2);
  await page.evaluate(installNativeMusic);await expect(page.locator('audio')).toHaveCount(1);
});

test('final nativo persiste si YouTube reinicia o retira el video y no requiere el evento ended',async({page,context})=>{
  await context.route('**/native-spa-end',route=>route.fulfill({contentType:'text/html',body:'<html><body><div id="movie_player"><video class="html5-main-video"></video><div class="html5-endscreen">Recomendados</div></div></body></html>'}));
  await page.goto('/native-spa-end');await page.evaluate(installLyricsEngine);await page.evaluate(installNativeStage,{css,serverUrl:'http://127.0.0.1:5173'});
  const s:any=state();Object.assign(s.playback,{status:'PLAYING',view:'song',positionMs:99200,observedAtMs:1000,durationMs:100000,revision:10});
  await page.evaluate(()=>{
    const v=document.querySelector('video')!;let current=0;
    Object.defineProperties(v,{duration:{get:()=>100},currentTime:{get:()=>current,set:value=>{current=value;}},readyState:{get:()=>4},paused:{get:()=>true}});
    (document.getElementById('movie_player') as any).getPlayerState=()=>0;
    (window as any).__singupMediaRevision=10;(window as any).__playCalls=0;v.play=async()=>{(window as any).__playCalls++;};
  });
  // YouTube has reset currentTime and ended=false, but its player reports 0.
  let result=await page.evaluate(syncNativeVideo,{state:s,now:1000,position:99200,fault:null,qr:null});
  expect(result.ended).toBe(true);expect(result.durationMs).toBe(100000);
  await expect(page.locator('#singup-native .stage-ended-curtain')).toBeVisible();
  await page.evaluate(()=>document.querySelector('video')!.remove());
  result=await page.evaluate(syncNativeVideo,{state:s,now:1200,position:99400,fault:null,qr:null});
  expect(result.ended).toBe(true);expect(result.ready).toBe(false);expect(result.durationMs).toBe(100000);
  expect(await page.evaluate(()=>(window as any).__playCalls)).toBe(0);
  expect(await page.evaluate(()=>(window as any).__singupDesiredPlay)).toBe(false);
  await expect(page.locator('#singup-native .stage-ended-curtain')).toBeVisible();
  s.playback.activeEntry.id=2;s.playback.status='WAITING';s.playback.view='preparation';s.playback.revision=11;
  result=await page.evaluate(syncNativeVideo,{state:s,now:1300,position:0,fault:null,qr:null});
  expect(result.ended).toBe(false);await expect(page.locator('#singup-native .stage-ended-curtain')).toBeHidden();
});

test('un salto de YouTube a otro video no altera duración ni reproduce una recomendación',async({page,context})=>{
  await context.route('**/native-wrong-video',route=>route.fulfill({contentType:'text/html',body:'<html><body><div id="movie_player"><video class="html5-main-video"></video></div></body></html>'}));
  await page.goto('/native-wrong-video');await page.evaluate(installLyricsEngine);await page.evaluate(installNativeStage,{css,serverUrl:'http://127.0.0.1:5173'});
  await page.evaluate(()=>{const v=document.querySelector('video')!;Object.defineProperties(v,{duration:{get:()=>400},currentTime:{get:()=>5},readyState:{get:()=>4}});const player=document.getElementById('movie_player') as any;player.getPlayerState=()=>1;player.getVideoData=()=>({video_id:'recommended'});(window as any).__singupMediaRevision=10;});
  const s:any=state();s.playback.activeEntry.youtubeId='selected';Object.assign(s.playback,{status:'PLAYING',view:'song',durationMs:100000,revision:10});
  let result=await page.evaluate(syncNativeVideo,{state:s,now:1000,position:20000,fault:null,qr:null});
  expect(result.videoMismatch).toBe(true);expect(result.ready).toBe(false);expect(result.ended).toBe(false);expect(result.durationMs).toBe(100000);
  expect(await page.locator('video').evaluate((v:HTMLVideoElement)=>v.muted&&v.paused)).toBe(true);
  result=await page.evaluate(syncNativeVideo,{state:s,now:1000,position:99500,fault:null,qr:null});
  expect(result.ended).toBe(true);expect(result.durationMs).toBe(100000);await expect(page.locator('#singup-native .stage-ended-curtain')).toBeVisible();
});

test('el estado ended de YouTube durante la precarga o al principio no termina una canción',async({page,context})=>{
  await context.route('**/native-early-end',route=>route.fulfill({contentType:'text/html',body:'<html><body><div id="movie_player"><video class="html5-main-video"></video></div></body></html>'}));
  await page.goto('/native-early-end');await page.evaluate(installLyricsEngine);await page.evaluate(installNativeStage,{css,serverUrl:'http://127.0.0.1:5173'});
  await page.evaluate(()=>{const v=document.querySelector('video')!;Object.defineProperties(v,{duration:{get:()=>100},readyState:{get:()=>4}});v.play=async()=>{};(document.getElementById('movie_player') as any).getPlayerState=()=>0;});
  const s:any=state();Object.assign(s.playback,{durationMs:100000,revision:1});
  expect((await page.evaluate(syncNativeVideo,{state:s,now:1000,position:0,fault:null,qr:null})).ended).toBe(false);
  s.playback.status='PLAYING';s.playback.view='song';s.playback.revision=2;
  expect((await page.evaluate(syncNativeVideo,{state:s,now:1000,position:0,fault:null,qr:null})).ended).toBe(false);
});

test('QR nativo funciona con imágenes bloqueadas y queda separado del fullscreen',async({page,context},testInfo)=>{
  await context.route('**/native-qr',route=>route.fulfill({contentType:'text/html',headers:{'Content-Security-Policy':"require-trusted-types-for 'script'; img-src 'none'"},body:'<!doctype html><html><body></body></html>'}));
  await page.setViewportSize({width:1280,height:720});await page.goto('/native-qr');await page.evaluate(installLyricsEngine);
  await page.evaluate(installNativeStage,{css,serverUrl:'http://127.0.0.1:5173'});
  const s:any=state();Object.assign(s.playback,{status:'IDLE',view:'welcome',activeEntry:null});
  const qr={url:'http://192.168.1.20:8000/request',matrix:[[false,false,false],[false,true,false],[false,false,false]]};
  await page.evaluate(({s,qr})=>(window as any).__singupStage.render(s,10000,null,qr),{s,qr});
  const canvas=page.locator('#singup-native .stage-qr canvas');await expect(canvas).toBeVisible();
  expect(await canvas.evaluate((el:HTMLCanvasElement)=>Array.from(el.getContext('2d')!.getImageData(12,12,1,1).data))).toEqual([0,0,0,255]);
  expect(await canvas.evaluate((el:HTMLCanvasElement)=>Array.from(el.getContext('2d')!.getImageData(4,4,1,1).data))).toEqual([255,255,255,255]);
  const qrBox=await canvas.boundingBox(),fullscreen=page.locator('#singup-native .stage-tools button'),buttonBox=await fullscreen.boundingBox();
  expect(buttonBox!.y+buttonBox!.height).toBeLessThan(qrBox!.y);
  await expect(fullscreen).toBeVisible();await fullscreen.click();await expect(fullscreen).toHaveAttribute('aria-pressed','true');
  await page.screenshot({path:testInfo.outputPath('native-qr-fullscreen.png')});
});

test('lower third nativo: intro, cierre, pausa y letras sin superposición',async({page,context},testInfo)=>{
  await context.route('**/native-lower-third',route=>route.fulfill({contentType:'text/html',body:'<!doctype html><html><body><video></video></body></html>'}));
  await page.setViewportSize({width:1366,height:768});await page.goto('/native-lower-third');await page.evaluate(installLyricsEngine);
  await page.evaluate(installNativeStage,{css,serverUrl:'http://127.0.0.1:5173'});
  const s:any=state();Object.assign(s.stage,{lowerThirdEnabled:true,lowerThirdStartSeconds:8,lowerThirdEndSeconds:12,lowerThirdEndLeadSeconds:30});
  Object.assign(s.playback,{view:'song',status:'PLAYING',positionMs:1000,observedAtMs:1000,durationMs:120000});
  Object.assign(s.playback.activeEntry,{title:"Pet Shop Boys - It's A Sin (Official Video) [HD REMASTERED]",songTitle:"It's A Sin",songArtist:'Pet Shop Boys'});
  const render=()=>page.evaluate(s=>(window as any).__singupStage.render(s,1000,null),s);
  const banner=page.locator('#singup-native .stage-lower-third');
  await render();await expect(banner).toHaveAttribute('aria-hidden','false');
  await expect(banner).toHaveAttribute('data-phase','intro');await expect(banner.locator('.stage-song-label')).toHaveText('AHORA SUENA');
  await expect(banner.locator('strong')).toHaveText("It's A Sin");await expect(banner.locator('.stage-song-artist')).toHaveText('Pet Shop Boys');
  await expect(banner).toHaveCSS('opacity','1');
  await expect(page.locator('#singup-native .stage-lyrics')).toBeVisible();
  await expect(page.locator('#singup-native .stage-lyrics')).toHaveCSS('opacity','1');
  await expect(page.locator('#singup-native .is-singing')).toHaveText('Primera línea');
  const bounds=await page.locator('#singup-native').evaluate(host=>{const root=host.shadowRoot!;return {lyricBottom:root.querySelector('.stage-lyrics')!.getBoundingClientRect().bottom,bannerTop:root.querySelector('.stage-lower-third')!.getBoundingClientRect().top};});
  expect(bounds.lyricBottom).toBeLessThan(bounds.bannerTop);
  await page.screenshot({path:testInfo.outputPath('lower-third.png')});
  s.playback.positionMs=45000;await render();await expect(banner).toHaveAttribute('aria-hidden','true');
  s.playback.positionMs=90000;await render();await expect(banner).toHaveAttribute('aria-hidden','false');await expect(banner).toHaveAttribute('data-phase','outro');await expect(banner.locator('.stage-song-label')).toHaveText('ESTÁS ESCUCHANDO');
  s.playback.positionMs=102000;await render();await expect(banner).toHaveAttribute('aria-hidden','true');
  s.playback.positionMs=119000;await render();await expect(banner).toHaveAttribute('aria-hidden','true');
  s.playback.positionMs=95000;await render();await expect(banner).toHaveAttribute('aria-hidden','false');
  s.playback.status='PAUSED';await render();await expect(banner).toHaveAttribute('aria-hidden','true');
  s.playback.status='PLAYING';s.stage.lowerThirdEnabled=false;await render();await expect(banner).toHaveAttribute('aria-hidden','true');
});

test('audio nativo: volumen inicial cero y sin rebote después del countdown',async({page,context})=>{
  await context.route('**/native-envelope',route=>route.fulfill({contentType:'text/html',body:'<!doctype html><html><body></body></html>'}));
  await page.goto('/native-envelope');
  await page.evaluate(createWaitingEnvelope);await page.evaluate(installNativeMusic);
  expect(await page.locator('audio').evaluate((a:HTMLAudioElement)=>a.volume)).toBe(0);
  const library={epochMs:0,tracks:[{url:'/test.wav',durationMs:60000}]};
  for(const [now,expected] of [[7000,.1],[8500,.05],[10000,0],[10400,0]]){
    const volume=await page.evaluate(({library,now})=>{(window as any).__singupMusic.sync({library,now,playing:true,volume:.1,phase:'COUNTDOWN',deadlineMs:10000,fadeInMs:0,fadeOutMs:3000});return document.querySelector('audio')!.volume;},{library,now});
    expect(volume).toBeCloseTo(expected,2);
  }
  await page.waitForTimeout(150);
  expect(await page.locator('audio').evaluate((a:HTMLAudioElement)=>a.volume)).toBe(0);
});

test('letras manuales: cursor compartido ignora los tiempos y deja ver la siguiente',async({page,context})=>{
  await context.route('**/native-manual',route=>route.fulfill({contentType:'text/html',body:'<!doctype html><html><body><video></video></body></html>'}));
  await page.goto('/native-manual');await page.evaluate(installLyricsEngine);
  await page.evaluate(installNativeStage,{css,serverUrl:'http://127.0.0.1:5173'});
  const s:any=state();Object.assign(s.playback,{status:'PLAYING',view:'song',positionMs:90000});
  Object.assign(s.playback.activeEntry,{lyricsMode:'manual',lyricsLine:0});
  await page.evaluate(s=>(window as any).__singupStage.render(s,90000,null),s);
  await expect(page.locator('#singup-native .is-singing')).toHaveText('Primera línea');
  await expect(page.locator('#singup-native .stage-lyric-track p').nth(1)).toBeVisible();
  s.playback.activeEntry.lyricsLine=1;await page.evaluate(s=>(window as any).__singupStage.render(s,90000,null),s);
  await expect(page.locator('#singup-native .is-singing')).toHaveText('Y la que sigue');
  s.playback.activeEntry.lyricsLine=-1;await page.evaluate(s=>(window as any).__singupStage.render(s,90000,null),s);
  await expect(page.locator('#singup-native .stage-lyrics')).toHaveAttribute('aria-hidden','true');
  await expect(page.locator('#singup-native .stage-lyric-presence')).toHaveCSS('opacity','0');
});

test('navegador nativo: Trusted Types, preparación, countdown y letras sin texto técnico',async({page,context})=>{
  await context.route('**/native-test',route=>route.fulfill({contentType:'text/html',headers:{'Content-Security-Policy':"require-trusted-types-for 'script'"},body:'<!doctype html><html><body><video></video></body></html>'}));
  await page.setViewportSize({width:1366,height:768});await page.goto('/native-test');
  await page.evaluate(installLyricsEngine);
  await page.evaluate(installNativeStage,{css,serverUrl:'http://127.0.0.1:5173'});
  const s=state();await page.evaluate(({s})=>(window as any).__singupStage.render(s,10000,null),{s});
  await expect(page.locator('#singup-native h1')).toHaveText(s.playback.activeEntry.title);
  await expect(page.locator('#singup-native .stage-countdown')).not.toBeVisible();
  await expect(page.locator('#singup-native .stage-wait-message')).toHaveText('Tu momento está por llegar');
  expect(await page.locator('#singup-native').innerText()).not.toContain('Admin');
  await page.screenshot({path:'test-results/native-preparation.png',animations:'disabled'});
  s.playback.status='COUNTDOWN';await page.evaluate(({s})=>(window as any).__singupStage.render(s,11000,null),{s});
  await expect(page.locator('#singup-native .stage-count')).toHaveText('2');
  await expect(page.locator('#singup-native .stage-countdown')).toBeVisible();
  await page.locator('#singup-native .stage-count').evaluate(el=>el.getAnimations().forEach(animation=>{animation.pause();animation.currentTime=320;}));
  await page.screenshot({path:'test-results/native-countdown.png'});
  s.playback.activeEntry.preparationStatus='SEARCHING_LYRICS';
  await page.evaluate(({s})=>(window as any).__singupStage.render(s,11000,null),{s});
  await expect(page.locator('#singup-native .stage-countdown')).toBeVisible();
  s.playback.activeEntry.preparationStatus='READY_WITH_LYRICS';
  s.playback.status='PLAYING';s.playback.view='song';s.playback.positionMs=1500;s.playback.observedAtMs=11000;
  await page.evaluate(({s})=>(window as any).__singupStage.render(s,11000,null),{s});
  await expect(page.locator('#singup-native .stage-holding')).not.toBeVisible();
  await expect(page.locator('#singup-native .stage-lyrics')).toBeVisible();
  await expect(page.locator('#singup-native .stage-lyrics')).toContainText('Y la que sigue');
  await page.evaluate(({s})=>(window as any).__singupStage.render(s,11000,'provider detail must stay private'),{s});
  await expect(page.locator('#singup-native h1')).toHaveText('Una pequeña pausa');
  expect(await page.locator('#singup-native').innerText()).not.toContain('provider detail');
});

test('bienvenida nativa: título de fiesta sin cuenta regresiva',async({page,context})=>{
  await context.route('**/native-welcome',route=>route.fulfill({contentType:'text/html',body:'<!doctype html><html><body></body></html>'}));
  await page.setViewportSize({width:1920,height:1080});await page.goto('/native-welcome');
  await page.evaluate(installLyricsEngine);
  await page.evaluate(installNativeStage,{css,serverUrl:'http://127.0.0.1:5173'});
  const s=state();s.playback.status='IDLE';s.playback.view='welcome';
  await page.evaluate(({s})=>(window as any).__singupStage.render(s,10000,null),{s});
  await expect(page.locator('#singup-native h1')).toHaveText('SingUp');
  await expect(page.locator('#singup-native .stage-countdown')).not.toBeVisible();
  await page.screenshot({path:'test-results/native-welcome.png',animations:'disabled'});
});

test('el número nativo permanece sobre el fade a negro durante el countdown final',async({page,context})=>{
  await context.route('**/native-count-fade',route=>route.fulfill({contentType:'text/html',body:'<html><body></body></html>'}));await page.goto('/native-count-fade');await page.evaluate(installLyricsEngine);await page.evaluate(installNativeStage,{css,serverUrl:'http://127.0.0.1:5173'});
  const s:any=state();s.stage.fadeMs=3000;s.playback.status='COUNTDOWN';await page.evaluate(s=>(window as any).__singupStage.render(s,11500,null),s);
  const count=page.locator('#singup-native .stage-count');await expect(count).toHaveText('2');await count.evaluate(el=>{const animation=el.getAnimations()[0];animation.pause();animation.currentTime=320;});
  await expect(page.locator('#singup-native .stage-fade')).toHaveCSS('opacity','1');
  const layers=await count.evaluate(el=>{const layer=el.parentElement!,fade=layer.parentElement!.querySelector('.stage-fade')!;return {sameParent:layer.parentElement===fade.parentElement,countZ:Number(getComputedStyle(layer).zIndex),fadeZ:Number(getComputedStyle(fade).zIndex),opacity:Number(getComputedStyle(el).opacity)};});
  expect(layers.sameParent).toBe(true);expect(layers.countZ).toBeGreaterThan(layers.fadeZ);expect(layers.opacity).toBeGreaterThan(.2);
  await page.screenshot({path:test.info().outputPath('countdown-over-black.png')});
});

test('beeps reales de Web Audio: un pulso por número y silencio mientras carga',async({page,context})=>{
  await context.route('**/native-sound',route=>route.fulfill({contentType:'text/html',body:'<!doctype html><html><body></body></html>'}));
  await page.goto('/native-sound');
  await page.evaluate(async()=>{
    // Device startup can exceed the deliberately short stale-pulse window on
    // virtual Intel Macs. Exercise real oscillators after audio is ready;
    // delayed activation and discarded pulses are covered by the unit tests.
    const ReadyAudio=window.AudioContext,ready=new ReadyAudio();await ready.resume();
    (window as any).__beepStarts=0;
    const create=AudioContext.prototype.createOscillator;
    AudioContext.prototype.createOscillator=function(){
      const oscillator=create.call(this),start=oscillator.start.bind(oscillator);
      oscillator.start=(when?:number)=>{(window as any).__beepStarts++;start(when);};return oscillator;
    };
    (window as any).AudioContext=function(){return ready;};
  });
  await page.evaluate(installCountdownSound);
  const pulse={active:true,entryId:1,seconds:3,remainingMs:3000,phase:'COUNTDOWN',volume:.18};
  await page.evaluate(pulse=>(window as any).__singupCountdown.sync(pulse),pulse);
  await expect.poll(()=>page.evaluate(()=>(window as any).__beepStarts)).toBe(2);
  for(let i=0;i<3;i++)await page.evaluate(pulse=>(window as any).__singupCountdown.sync(pulse),pulse);
  expect(await page.evaluate(()=>(window as any).__beepStarts)).toBe(2);
  await page.evaluate(pulse=>(window as any).__singupCountdown.sync({...pulse,active:false,seconds:2}),pulse);
  expect(await page.evaluate(()=>(window as any).__beepStarts)).toBe(2);
  await page.evaluate(()=>(window as any).__singupCountdown.dispose());
});

test('scroll nativo mantiene la fila activa arriba tras muchas líneas, cambio de modo y resize',async({page,context})=>{
  await context.route('**/native-lyrics',route=>route.fulfill({contentType:'text/html',headers:{'Content-Security-Policy':"require-trusted-types-for 'script'"},body:'<!doctype html><html><body></body></html>'}));
  await page.setViewportSize({width:1366,height:768});await page.goto('/native-lyrics');
  await page.evaluate(installLyricsEngine);await page.evaluate(installNativeStage,{css,serverUrl:'http://127.0.0.1:5173'});
  const s=state();s.playback.status='PAUSED';s.playback.view='song';
  s.playback.activeEntry.lyrics.segments=Array.from({length:40},(_,i)=>({id:'row-'+i,text:'Línea '+i+' — Una frase de la canción que también puede ocupar más de un renglón',startMs:i*2000,endMs:i*2000+1800}));
  const topDistance=()=>page.locator('#singup-native .stage-lyrics').evaluate(el=>{
    const active=el.querySelector('.is-singing')!;return Math.abs(active.getBoundingClientRect().top-el.getBoundingClientRect().top);
  });
  for(const index of [0,12,35]){
    s.playback.positionMs=index*2000+500;
    await page.evaluate(s=>(window as any).__singupStage.render(s,10000,null),s);
    await expect(page.locator('#singup-native .is-singing')).toHaveCount(1);
    await expect(page.locator('#singup-native .is-singing')).toContainText('Línea '+index+' —');
    await expect.poll(topDistance).toBeLessThan(1.5);
  }
  s.stage.lyricsPreset='big';await page.evaluate(s=>(window as any).__singupStage.render(s,10000,null),s);
  await expect.poll(topDistance).toBeLessThan(1.5);
  await page.setViewportSize({width:1920,height:1080});await expect.poll(topDistance).toBeLessThan(1.5);
  s.stage.lyricsPreset='minimal';await page.evaluate(s=>(window as any).__singupStage.render(s,10000,null),s);
  await expect.poll(topDistance).toBeLessThan(1.5);
  // Overlapping subtitles and the color lead select the same row for color and scroll.
  s.playback.activeEntry.lyrics.segments=[{id:'long',text:'Anterior superpuesta',startMs:10000,endMs:18000},{id:'new',text:'La que sigue',startMs:12000,endMs:14000}];
  s.playback.positionMs=11800;await page.evaluate(s=>(window as any).__singupStage.render(s,10000,null),s);
  await expect(page.locator('#singup-native .is-singing')).toHaveText('La que sigue');
  await expect.poll(topDistance).toBeLessThan(1.5);
});

test('pantalla completa nativa entra, persiste al cambiar de página y permite salir',async({page,context,browser})=>{
  await context.route('**/window-*',route=>route.fulfill({contentType:'text/html',body:'<!doctype html><html><body></body></html>'}));
  const cdp=await browser.newBrowserCDPSession(),session=await context.newCDPSession(page);
  const {targetInfo}=await session.send('Target.getTargetInfo');await session.detach();
  const controller=createStageWindowController(cdp,targetInfo.targetId);
  await page.exposeFunction('__singupToggleFullscreen',()=>controller.toggle());
  const install=async()=>{await controller.restoreAfterNavigation();await page.evaluate(installLyricsEngine);await page.evaluate(installNativeStage,{css,serverUrl:'http://127.0.0.1:5173',windowFullscreen:controller.fullscreen});};
  try{
    await page.goto('/window-first');await install();
    await page.getByRole('button',{name:'Pantalla completa',exact:true}).click();
    await expect(page.getByRole('button',{name:'Salir de pantalla completa',exact:true})).toBeVisible();
    expect(await controller.refresh()).toBe(true);
    expect(await page.evaluate(()=>!!document.fullscreenElement)).toBe(false);
    controller.beginNavigation();await page.goto('/window-second');await install();
    expect(await controller.refresh()).toBe(true);
    await page.getByRole('button',{name:'Salir de pantalla completa',exact:true}).click();
    await expect(page.getByRole('button',{name:'Pantalla completa',exact:true})).toBeVisible();
    expect(await controller.refresh()).toBe(false);
  }finally{if(await controller.refresh())await controller.toggle();await cdp.detach();}
});

test('botón alternativo de fullscreen refleja la salida de pantalla completa del navegador',async({page,context})=>{
  await context.route('**/fullscreen-fallback',route=>route.fulfill({contentType:'text/html',body:'<!doctype html><html><body></body></html>'}));
  await page.goto('/fullscreen-fallback');await page.evaluate(installLyricsEngine);await page.evaluate(installNativeStage,{css,serverUrl:'http://127.0.0.1:5173'});
  await page.getByRole('button',{name:'Pantalla completa',exact:true}).click();
  await expect.poll(()=>page.evaluate(()=>!!document.fullscreenElement)).toBe(true);
  await expect(page.getByRole('button',{name:'Salir de pantalla completa',exact:true})).toBeVisible();
  await page.evaluate(()=>document.exitFullscreen());
  await expect(page.getByRole('button',{name:'Pantalla completa',exact:true})).toBeVisible();
});


test('QR de pedidos se muestra durante canciones sin depender de la bienvenida',async({page,context})=>{
  await context.route('**/qr-fixture',route=>route.fulfill({contentType:'text/html',body:'<html><body></body></html>'}));
  await page.goto('/qr-fixture');await page.evaluate(installLyricsEngine);
  await page.evaluate(installNativeStage,{css,serverUrl:'http://127.0.0.1:5173'});
  const s:any=state();Object.assign(s.playback,{view:'song',status:'PAUSED',positionMs:1500});
  Object.assign(s.stage,{requestUrl:'http://192.168.1.20:8000/request',showQrDuringSongs:false});
  const qr={url:s.stage.requestUrl,matrix:[[true,false,true],[false,true,false],[true,false,true]]};
  const render=()=>page.evaluate(({s,qr})=>(window as any).__singupStage.render(s,10000,null,qr),{s,qr});
  await render();await expect(page.locator('#singup-native .stage-qr')).toBeHidden();
  s.stage.showQrDuringSongs=true;await render();
  const card=page.locator('#singup-native .stage-qr');await expect(card).toBeVisible();
  await expect(card.locator('canvas')).toBeVisible();await expect(card).toHaveClass(/is-song/);
  await expect(page.locator('#singup-native .stage-holding')).toBeHidden();
  const rect=await card.boundingBox();expect(rect!.y+rect!.height).toBeLessThan(400);
  await page.screenshot({path:test.info().outputPath('song-request-qr.png')});
  s.stage.showQrDuringSongs=false;await render();await expect(card).toBeHidden();
  Object.assign(s.playback,{view:'welcome',activeEntry:null});await render();await expect(card).toBeVisible();
});
