import {mkdir,readFile,writeFile,rename} from 'node:fs/promises';
import path from 'node:path';

// Only the dedicated Stage profile is configured, before Chrome starts.
export async function prepareStageProfile(profile,platform=process.platform){
  if(platform!=='darwin')return;
  const directory=path.join(profile,'Default'),file=path.join(directory,'Preferences');
  let preferences={};
  try{preferences=JSON.parse(await readFile(file,'utf8'));}
  catch(error){if(error.code!=='ENOENT')throw error;}
  if(!preferences||Array.isArray(preferences)||typeof preferences!=='object')throw Error('Preferencias de Stage inválidas');
  preferences.browser={...preferences.browser,show_fullscreen_toolbar:false};
  await mkdir(directory,{recursive:true});
  const temporary=file+'.singup-'+process.pid;
  await writeFile(temporary,JSON.stringify(preferences),'utf8');
  await rename(temporary,file);
}
