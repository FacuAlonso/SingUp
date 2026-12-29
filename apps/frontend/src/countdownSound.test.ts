import {afterEach,expect,test,vi} from 'vitest';
import {installCountdownSound} from '../shared/countdown.mjs';

afterEach(()=>{vi.restoreAllMocks();vi.unstubAllGlobals();});
function audio(suspended=false){
  const starts:number[]=[],resume:Array<()=>void>=[];let now=0,closed=0,disconnected=0;
  vi.spyOn(performance,'now').mockImplementation(()=>now);
  class Audio {
    state=suspended?'suspended':'running';currentTime=0;destination={};
    resume(){return new Promise<void>(resolve=>resume.push(()=>{this.state='running';resolve();}));}
    close(){closed++;return Promise.resolve();}
    createGain(){return {gain:{setValueAtTime(){},exponentialRampToValueAtTime(){}},connect(){},disconnect(){disconnected++;}};}
    createOscillator(){let frequency=0;return {type:'',frequency:{setValueAtTime(value:number){frequency=value;}},connect(){},disconnect(){disconnected++;},onended:null,start(){starts.push(frequency);},stop(){}};}
  }
  vi.stubGlobal('window',{AudioContext:Audio});
  return {starts,resume,advance:(ms=1000)=>{now+=ms;},closed:()=>closed,disconnected:()=>disconnected};
}
const pulse={active:true,entryId:1,seconds:10,remainingMs:9900,phase:'COUNTDOWN',volume:.18};

test('one gentle pulse per number, including duplicate snapshots and resumed countdowns',()=>{
  const a=audio(),sound=installCountdownSound();
  for(let i=0;i<15;i++)sound.sync(pulse);
  expect(a.starts).toHaveLength(2); // fundamental + quiet overtone, one audible pulse
  sound.sync({...pulse,active:false});sound.sync(pulse);
  expect(a.starts).toHaveLength(2);
  a.advance();sound.sync({...pulse,seconds:9,remainingMs:9000});expect(a.starts).toHaveLength(4);
  sound.sync({...pulse,seconds:8,remainingMs:8000,volume:0});expect(a.starts).toHaveLength(4);
  a.advance();sound.sync({...pulse,seconds:1,remainingMs:1000});expect(a.starts.at(-2)).toBe(880);
  sound.sync({...pulse,seconds:0,remainingMs:0});expect(a.starts).toHaveLength(6);
  sound.dispose();
});

test('delayed browser audio permission never replays stale or cancelled beeps',async()=>{
  const a=audio(true),sound=installCountdownSound();
  sound.sync(pulse);sound.sync({...pulse,seconds:9,remainingMs:9000});sound.sync({...pulse,active:false});
  a.resume.forEach(resolve=>resolve());await Promise.resolve();
  expect(a.starts).toHaveLength(0);
  a.advance();sound.sync({...pulse,seconds:8,remainingMs:8000});expect(a.starts).toHaveLength(2);
  sound.dispose();
});
test('never emits a burst, replays a rewound number or accepts an old transport revision',()=>{
  const a=audio(),sound=installCountdownSound();sound.sync({...pulse,revision:5});sound.sync({...pulse,seconds:9,remainingMs:9000,revision:5});expect(a.starts).toHaveLength(2);
  a.advance();sound.sync({...pulse,seconds:10,revision:5});expect(a.starts).toHaveLength(2);
  sound.sync({...pulse,seconds:8,revision:5});expect(a.starts).toHaveLength(4);
  sound.sync({...pulse,phase:'PLAYING',active:false,revision:6});a.advance();sound.sync({...pulse,seconds:7,revision:5});expect(a.starts).toHaveLength(4);
  expect(a.disconnected()).toBeGreaterThanOrEqual(8);sound.dispose();
});
test('reinstall disposes the prior audio context and a slow resume cannot emit a stale pulse',async()=>{
  const a=audio(true),old=installCountdownSound();old.sync(pulse);a.advance(500);a.resume.forEach(resolve=>resolve());await Promise.resolve();expect(a.starts).toHaveLength(0);
  const next=installCountdownSound();expect(a.closed()).toBe(1);old.sync({...pulse,seconds:8});expect(a.starts).toHaveLength(0);next.dispose();
});
