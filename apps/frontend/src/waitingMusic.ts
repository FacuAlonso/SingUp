import type { WaitingMusic } from "./types";

export function waitingTrack(library: WaitingMusic | undefined, now: number) {
  if(!library)return null;
  const total=library.tracks.reduce((sum,track)=>sum+track.durationMs,0);
  if(!total)return null;
  const clock=library.frozenAtMs??now;
  let position=Math.max(0,clock-library.epochMs)%total;
  for(const track of library.tracks){
    if(position<track.durationMs)return {track,positionMs:position};
    position-=track.durationMs;
  }
  return null;
}
