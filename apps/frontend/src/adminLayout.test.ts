import {expect,it} from 'vitest';
import {defaultLayout,parseAdminLayout} from './adminLayout';

it('validates local layouts without allowing duplicate or unknown panels',()=>{
  expect(parseAdminLayout(null)).toEqual(defaultLayout);
  expect(parseAdminLayout({panels:['style','audio'],direction:'rows',width:820,split:.7})).toEqual({panels:['style','audio'],direction:'rows',width:820,split:.7});
  expect(parseAdminLayout({panels:['lyrics','lyrics'],width:999999,split:0,direction:'invalid'})).toEqual({panels:['lyrics','none'],direction:'auto',width:1200,split:.25});
  expect(parseAdminLayout({panels:['constructor','future-panel'],width:NaN,split:Infinity}).panels).toEqual(['none','none']);
  expect(parseAdminLayout({panels:['none','none']})).toMatchObject({panels:['none','none']});
});

it('returns independent defaults so one window cannot mutate another default',()=>{
  const first=parseAdminLayout(null),second=parseAdminLayout(null);first.panels[0]='audio';
  expect(second.panels).toEqual(['lyrics','sync']);expect(defaultLayout.panels).toEqual(['lyrics','sync']);
});
