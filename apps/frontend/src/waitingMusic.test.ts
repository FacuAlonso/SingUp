import { expect,it } from "vitest";
import { waitingTrack } from "./waitingMusic";
import type { WaitingMusic } from "./types";
const library:WaitingMusic={epochMs:10000,revision:1,scanning:false,processing:null,errors:[],tracks:[
  {id:"a",title:"A",file:"A.mp3",durationMs:1000,url:"/a",converted:false},
  {id:"b",title:"B",file:"B.wav",durationMs:2000,url:"/b",converted:true},
]};
it("all screens select the same track and offset at exact boundaries",()=>{
  expect(waitingTrack(library,10999)).toEqual({track:library.tracks[0],positionMs:999});
  expect(waitingTrack(library,11000)).toEqual({track:library.tracks[1],positionMs:0});
  expect(waitingTrack(library,13000)).toEqual({track:library.tracks[0],positionMs:0});
  expect(waitingTrack({...library,frozenAtMs:11500},20000)?.positionMs).toBe(500);
  expect(waitingTrack({...library,tracks:[]},20000)).toBeNull();
});
