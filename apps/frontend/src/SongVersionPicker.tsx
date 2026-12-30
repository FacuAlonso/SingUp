import {useId} from 'react';
import type {SearchMode} from './useSongSearch';
import './song-version-picker.css';

const versions=[
  {key:'official',title:'Con voz',detail:'Versión original'},
  {key:'karaoke',title:'Sin voz',detail:'Karaoke'},
  {key:'relevance',title:'Cualquier versión',detail:'Por relevancia'},
] as const;

export function SongVersionPicker({value,onChange}:{value:SearchMode;onChange:(value:SearchMode)=>void}){
  const name=useId(),help=name+'-help';
  return <fieldset className="song-version-picker" aria-describedby={help}>
    <legend>¿Cómo querés cantarla?</legend>
    <div className="song-version-options">{versions.map(version=><label className={value===version.key?'is-selected':''} key={version.key}>
      <input type="radio" name={name} value={version.key} checked={value===version.key} onChange={()=>onChange(version.key)}/>
      <span><strong>{version.title}</strong><small>{version.detail}</small></span>
    </label>)}</div>
    <p id={help}>Buscamos letras en todas las versiones. Elegí la pista que prefieras.</p>
  </fieldset>;
}
