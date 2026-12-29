import {describe,expect,it} from 'vitest';
import {mergeSearchVideos,type SearchVideo} from './useSongSearch';
const video=(id:string,channel:string,verified=false):SearchVideo=>({videoId:id,channel,channelVerified:verified,title:'Official music video',url:id,thumbnail:id});
describe('expanded song results',()=>{
  it('keeps previous versions, removes duplicates and preserves server order',()=>{
    const a=video('a','Fan'),b=video('b','ArtistVEVO'),c=video('c','Artist',true);
    expect(mergeSearchVideos([a,b],[c,b])).toEqual([c,b,a]);
  });
});

it('does not promote verified channels over karaoke or relevance ordering',()=>{
  const karaoke=video('karaoke','Karaoke'),official=video('official','Artist',true);
  expect(mergeSearchVideos([],[karaoke,official])).toEqual([karaoke,official]);
});
