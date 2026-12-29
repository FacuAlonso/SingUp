import {expect,it} from 'vitest';
import {createWaitingEnvelope} from '../shared/waiting-envelope.mjs';
it('fades in, fades out in the last three seconds, stays silent beyond zero and resets for the next wait',()=>{
  const gain=createWaitingEnvelope(),base={playing:true,phase:'WAITING',fadeInMs:3000,fadeOutMs:3000};
  expect(gain.sample({...base,now:0})).toBe(0);
  expect(gain.sample({...base,now:1500})).toBe(.5);
  expect(gain.sample({...base,now:3000})).toBe(1);
  const countdown={...base,phase:'COUNTDOWN',deadlineMs:10000};
  expect(gain.sample({...countdown,now:7000})).toBe(1);
  expect(gain.sample({...countdown,now:8500})).toBe(.5);
  expect(gain.sample({...countdown,now:10000})).toBe(0);
  expect(gain.sample({...countdown,now:10500})).toBe(0);
  expect(gain.sample({...base,playing:false,phase:'PLAYING',now:10600})).toBe(0);
  expect(gain.sample({...base,now:20000})).toBe(0);
  expect(gain.sample({...base,now:23000})).toBe(1);
});
