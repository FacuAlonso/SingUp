import { describe, expect, it } from "vitest";
import { lyricFrame } from "./stage";
import { defaults } from "./types";
const rows = [{id:"a",text:"Primera",startMs:10000,endMs:12000},{id:"b",text:"Segunda",startMs:12000,endMs:14000},{id:"c",text:"Tercera",startMs:20000,endMs:22000}];
describe("stage lyric timing",()=>{
  it("hides the intro, previews at three seconds, and colors at 300ms",()=>{
    expect(lyricFrame(rows,6999,defaults)).toBeNull();
    expect(lyricFrame(rows,7000,defaults)).toEqual({index:0,colored:false});
    expect(lyricFrame(rows,9699,defaults)?.colored).toBe(false);
    expect(lyricFrame(rows,9700,defaults)?.colored).toBe(true);
  });
  it("keeps consecutive lyrics colored and resets for an instrumental gap",()=>{
    expect(lyricFrame(rows,12000,defaults)).toEqual({index:1,colored:true});
    expect(lyricFrame(rows,15000,defaults)).toBeNull();
    expect(lyricFrame(rows,17000,defaults)).toEqual({index:2,colored:false});
  });
  it("scrolls to the highlighted upcoming line during its color lead",()=>{
    expect(lyricFrame(rows,11699,defaults)).toEqual({index:0,colored:true});
    expect(lyricFrame(rows,11700,defaults)).toEqual({index:1,colored:true});
  });
  it("overlapping rows select the latest cue and never return to an older long subtitle",()=>{
    const overlap=[{id:'a',text:'Old',startMs:10000,endMs:18000},{id:'b',text:'New',startMs:12000,endMs:14000}];
    expect(lyricFrame(overlap,12500,defaults)).toEqual({index:1,colored:true});
    expect(lyricFrame(overlap,15000,defaults)).toBeNull();
  });
});
