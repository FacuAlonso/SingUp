import { expect,it } from "vitest";
import { playbackPosition } from "./useState";
import type { AppState } from "./types";
import {createServerClock} from '../shared/server-clock.mjs';
const playback:AppState["playback"]={status:"PLAYING",positionMs:10000,durationMs:120000,observedAtMs:100000,revision:1,view:"song",transitionAt:null,stageConnected:true,stageReady:true,stageError:null,activeEntry:null};
it("interpolates every viewport from the same server clock",()=>{
  expect(playbackPosition(playback,100500)).toBe(10500);
  expect(playbackPosition(playback,99900)).toBe(10000);
  expect(playbackPosition({...playback,status:"PAUSED"},101000)).toBe(10000);
  expect(playbackPosition({...playback,durationMs:10200},101000)).toBe(10200);
});
it('ignores arrival-time snapshot jitter, rejects delayed pongs and never goes backwards',()=>{
  let now=0;const clock=createServerClock(()=>now,()=>100000);clock.seed(100000);expect(clock.now()).toBe(100000);
  now=10;expect(clock.pong(100005,0)).toBe(true);expect(clock.now()).toBe(100010);
  now=1000;clock.seed(900000);expect(clock.now()).toBe(101000);
  expect(clock.pong(500000,0)).toBe(false); // much slower than the best sample
  const before=clock.now();now=1010;clock.pong(99000,1005);expect(clock.now()).toBeGreaterThanOrEqual(before);
  now=4000;expect(clock.pong(999999,0)).toBe(false);
});
