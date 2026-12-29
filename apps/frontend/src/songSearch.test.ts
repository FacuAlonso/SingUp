import {describe,expect,it} from 'vitest';
import {mergeSearchVideos,type SearchVideo} from './useSongSearch';
const video=(id:string,channel:string,verified=false):SearchVideo=>({videoId:id,channel,channelVerified:verified,title:'Official music video',url:id,thumbnail:id});
describe('expanded song results',()=>{
  it('keeps previous versions, removes duplicates and ranks channel signals first',()=>{
    const a=video('a','Fan'),b=video('b','ArtistVEVO'),c=video('c','Artist',true);
    expect(mergeSearchVideos([a,b],[c,b])).toEqual([c,b,a]);
  });
});
