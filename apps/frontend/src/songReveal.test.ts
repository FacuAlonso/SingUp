import {expect,it} from 'vitest';
import {createSongRevealGate} from '../shared/lyrics.mjs';
const input={entryId:1,view:'preparation',status:'COUNTDOWN',remainingMs:1000,fadeMs:1500,paused:false,ready:false};
it('keeps black at zero and during a late video reveal until the first frame is available',()=>{
  const gate=createSongRevealGate();expect(gate.sample(input)).toBe(true);
  expect(gate.sample({...input,remainingMs:0})).toBe(true);
  expect(gate.sample({...input,remainingMs:0,view:'song',status:'PLAYING'})).toBe(true);
  expect(gate.sample({...input,remainingMs:0,view:'song',status:'PLAYING',ready:true})).toBe(false);
  expect(gate.sample({...input,view:'song',status:'PLAYING',ready:false})).toBe(false);
});
it('resets on cancel, error, explicit welcome or another song without flashing a false countdown',()=>{
  for(const reset of [{view:'welcome'},{status:'READY'},{error:true},{entryId:2,remainingMs:9000}]){
    const gate=createSongRevealGate();gate.sample(input);expect(gate.sample({...input,...reset})).toBe(false);
  }
  expect(createSongRevealGate().sample({...input,view:'song',status:'PLAYING'})).toBe(false);
});
