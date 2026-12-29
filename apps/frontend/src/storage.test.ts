import {expect,it} from 'vitest';
import {remembered,forget} from './storage';
it('migrates remembered names and tokens without resurrecting a logged-out session',()=>{
  const values=new Map<string,string>([['partyk-admin-token','saved-token'],['partyk-guest-name','Caro']]);
  const storage:Storage={get length(){return values.size;},key:index=>Array.from(values.keys())[index]??null,clear:()=>values.clear(),getItem:key=>values.get(key)??null,setItem:(key,value)=>{values.set(key,value);},removeItem:key=>{values.delete(key);}};
  expect(remembered(storage,'singup-admin-token')).toBe('saved-token');
  expect(storage.getItem('singup-admin-token')).toBe('saved-token');
  expect(remembered(storage,'singup-guest-name')).toBe('Caro');
  forget(storage,'singup-admin-token');expect(remembered(storage,'singup-admin-token')).toBeNull();
  expect(remembered(storage,'singup-guest-name')).toBe('Caro');
});
