import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,readFile,rm,access} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {prepareStageProfile} from './stage-profile.mjs';

async function clean(root){
  assert.equal(path.dirname(path.resolve(root)),path.resolve(os.tmpdir()));
  assert.ok(path.basename(root).startsWith('singup-profile-'));
  await rm(root,{recursive:true,force:true});
}

test('dedicated macOS profile hides the toolbar and preserves unrelated preferences',async()=>{
  const root=await mkdtemp(path.join(os.tmpdir(),'singup-profile-'));
  try{
    await mkdir(path.join(root,'Default'));
    const file=path.join(root,'Default','Preferences');
    await writeFile(file,JSON.stringify({browser:{show_fullscreen_toolbar:true,other:42},volume:0.8}));
    await prepareStageProfile(root,'darwin');
    assert.deepEqual(JSON.parse(await readFile(file,'utf8')),{browser:{show_fullscreen_toolbar:false,other:42},volume:0.8});
    await prepareStageProfile(root,'darwin');
    assert.equal(JSON.parse(await readFile(file,'utf8')).volume,0.8);
  }finally{await clean(root);}
});

test('new dedicated profile gets preferences; other platforms remain untouched',async()=>{
  const root=await mkdtemp(path.join(os.tmpdir(),'singup-profile-'));
  try{
    await prepareStageProfile(root,'win32');
    await assert.rejects(access(path.join(root,'Default')));
    await prepareStageProfile(root,'darwin');
    assert.equal(JSON.parse(await readFile(path.join(root,'Default','Preferences'),'utf8')).browser.show_fullscreen_toolbar,false);
  }finally{await clean(root);}
});

test('a malformed preferences file is preserved',async()=>{
  const root=await mkdtemp(path.join(os.tmpdir(),'singup-profile-'));
  try{
    await mkdir(path.join(root,'Default'));
    const file=path.join(root,'Default','Preferences');await writeFile(file,'broken fixture');
    await assert.rejects(prepareStageProfile(root,'darwin'));
    assert.equal(await readFile(file,'utf8'),'broken fixture');
  }finally{await clean(root);}
});
