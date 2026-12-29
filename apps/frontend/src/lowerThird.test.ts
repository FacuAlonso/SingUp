import {expect,it} from 'vitest';
import {lowerThirdFrame} from '../shared/lyrics.mjs';
import type {QueueEntry} from './types';
const entry={title:"Pet Shop Boys - It's A Sin (Official Video) [HD REMASTERED]",channel:'PetShopBoysVEVO'} as QueueEntry;
const config={lowerThirdEnabled:true,lowerThirdStartSeconds:8,lowerThirdEndSeconds:12,lowerThirdStartDelaySeconds:0,lowerThirdEndLeadSeconds:30};
it('shows intro and outro on the media clock, handles seeks, and hides at the end',()=>{
  expect(lowerThirdFrame(entry,0,240000,config)).toEqual({title:"It's A Sin",artist:'Pet Shop Boys',phase:'intro'});
  expect(lowerThirdFrame(entry,7999,240000,config)?.phase).toBe('intro');
  expect(lowerThirdFrame(entry,8000,240000,config)).toBeNull();
  expect(lowerThirdFrame(entry,209999,240000,config)).toBeNull();
  expect(lowerThirdFrame(entry,210000,240000,config)?.phase).toBe('outro');
  expect(lowerThirdFrame(entry,221999,240000,config)?.phase).toBe('outro');
  expect(lowerThirdFrame(entry,222000,240000,config)).toBeNull();
  expect(lowerThirdFrame(entry,239999,240000,config)).toBeNull();
  expect(lowerThirdFrame(entry,240000,240000,config)).toBeNull();
  expect(lowerThirdFrame(entry,5000,240000,config)?.phase).toBe('intro');
});
it('supports delayed intro, independent outro duration and clipped short videos',()=>{
  const delayed={...config,lowerThirdStartDelaySeconds:3};
  expect(lowerThirdFrame(entry,2999,240000,delayed)).toBeNull();
  expect(lowerThirdFrame(entry,3000,240000,delayed)?.phase).toBe('intro');
  expect(lowerThirdFrame(entry,11000,240000,delayed)).toBeNull();
  expect(lowerThirdFrame(entry,210000,240000,{...config,lowerThirdEndLeadSeconds:0})).toBeNull();
  expect(lowerThirdFrame(entry,210000,240000,{...config,lowerThirdEndSeconds:0})).toBeNull();
  expect(lowerThirdFrame(entry,239000,240000,{...config,lowerThirdEndSeconds:60})?.phase).toBe('outro');
  expect(lowerThirdFrame(entry,9000,20000,{...config,lowerThirdStartSeconds:0})?.phase).toBe('outro');
  expect(lowerThirdFrame(entry,12000,20000,{...config,lowerThirdStartSeconds:0})).toBeNull();
});
it('respects enable switch, zero windows and unknown duration; prefers server metadata',()=>{
  expect(lowerThirdFrame(entry,1000,0,config)?.phase).toBe('intro');
  expect(lowerThirdFrame(entry,230000,0,config)).toBeNull();
  expect(lowerThirdFrame(entry,0,240000,{...config,lowerThirdEnabled:false})).toBeNull();
  expect(lowerThirdFrame(entry,0,240000,{...config,lowerThirdStartSeconds:0})).toBeNull();
  expect(lowerThirdFrame(entry,235000,240000,{...config,lowerThirdEndSeconds:0})).toBeNull();
  expect(lowerThirdFrame({...entry,songTitle:'Título',songArtist:'Artista'},0,240000,config)?.title).toBe('Título');
});
