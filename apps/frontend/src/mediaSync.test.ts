import {expect,it} from 'vitest';
import {createMediaSynchronizer,createMissingMediaRecovery} from '../shared/media-sync.mjs';
const input={entryId:1,revision:1,targetMs:10000,currentMs:10000,nowMs:0,playing:true,canSeek:true};
it('recovers sustained missing media with a per-song retry budget and cooldown',()=>{
  const recovery=createMissingMediaRecovery(),sample=(nowMs:number,missing=true,entryId=1)=>recovery.sample({nowMs,missing,entryId});
  expect(sample(0)).toBe(false);expect(sample(7900)).toBe(false);expect(sample(8000)).toBe(true);
  expect(sample(9000)).toBe(false);expect(sample(17000)).toBe(false);expect(sample(23000)).toBe(true);
  expect(sample(24000)).toBe(false);expect(sample(60000)).toBe(false);
  expect(sample(61000,false)).toBe(false);expect(sample(62000)).toBe(false);expect(sample(70000)).toBe(false);
  expect(sample(71000,true,2)).toBe(false);expect(sample(79000,true,2)).toBe(true);
  recovery.reset();expect(sample(80000)).toBe(false);expect(sample(88000)).toBe(true);
});
it('corrects small drift with bounded rate and never seeks on clock jitter',()=>{
  const sync=createMediaSynchronizer();sync.sample(input);
  for(let i=1;i<80;i++){const decision=sync.sample({...input,targetMs:10000+i*200,currentMs:10000+i*200-500,nowMs:i*200});expect(decision.seekMs).toBeNull();expect(decision.rate).toBeGreaterThan(1);expect(decision.rate).toBeLessThanOrEqual(1.03);}
});
it('waits out buffering and requires persistent drift before a rate-limited seek',()=>{
  const sync=createMediaSynchronizer();sync.sample(input);
  for(let t=0;t<10000;t+=200)expect(sync.sample({...input,targetMs:15000,currentMs:10000,nowMs:t,buffering:true}).seekMs).toBeNull();
  expect(sync.sample({...input,targetMs:15000,nowMs:10000}).seekMs).toBeNull();
  expect(sync.sample({...input,targetMs:15000,nowMs:12000}).seekMs).toBe(15000);
  expect(sync.sample({...input,targetMs:15000,nowMs:12500}).seekMs).toBeNull();
});
it('limits repeated hard corrections but always allows explicit seek commands',()=>{
  const sync=createMediaSynchronizer();sync.sample(input);let count=0,limited=false;
  for(let t=0;t<29000;t+=500){const result=sync.sample({...input,targetMs:20000,nowMs:t});if(result.seekMs!==null)count++;limited ||= result.limited;}
  expect(count).toBe(3);expect(limited).toBe(true);
  expect(sync.sample({...input,revision:2,targetMs:30000,nowMs:29500}).seekMs).toBe(30000);
  sync.reset();expect(sync.sample({...input,targetMs:40000,nowMs:30000}).seekMs).toBe(40000);
});
it('defers explicit commands until media can seek and ignores invalid observations',()=>{
  const sync=createMediaSynchronizer();expect(sync.sample({...input,targetMs:30000,canSeek:false}).seekMs).toBeNull();expect(sync.sample({...input,targetMs:30000,nowMs:200}).seekMs).toBe(30000);
  expect(sync.sample({...input,targetMs:NaN}).seekMs).toBeNull();
});
