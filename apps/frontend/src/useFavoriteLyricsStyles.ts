import {useCallback,useEffect,useState} from 'react';
import type {LyricsPreset} from './types';
import {lyricsStyles} from './lyricsStyles';

export const favoriteLyricsStylesKey='singup-favorite-lyrics-styles';
const changed='singup:favorite-lyrics-styles';
let memory:LyricsPreset[]=[];
let volatile=false;
export function parseFavoriteLyricsStyles(value:unknown):LyricsPreset[]{
  return Array.isArray(value)?Array.from(new Set(value.filter((key):key is LyricsPreset=>typeof key==='string'&&lyricsStyles.some(style=>style.key===key)))):[];
}
function read(){if(volatile)return memory;try{memory=parseFavoriteLyricsStyles(JSON.parse(localStorage.getItem(favoriteLyricsStylesKey)||'[]'));}catch{}return memory;}
export function useFavoriteLyricsStyles(){
  const [favorites,setFavorites]=useState(read),[warning,setWarning]=useState('');
  useEffect(()=>{
    const refresh=()=>setFavorites([...read()]);
    const storage=(event:StorageEvent)=>{if(event.key===favoriteLyricsStylesKey||event.key===null)refresh();};
    window.addEventListener(changed,refresh);window.addEventListener('storage',storage);
    return()=>{window.removeEventListener(changed,refresh);window.removeEventListener('storage',storage);};
  },[]);
  const toggle=useCallback((preset:LyricsPreset)=>{
    const current=read();memory=current.includes(preset)?current.filter(key=>key!==preset):[...current,preset];
    try{localStorage.setItem(favoriteLyricsStylesKey,JSON.stringify(memory));volatile=false;setWarning('');}catch{volatile=true;setWarning('El navegador no permitió guardar favoritos: se conservan durante esta sesión.');}
    setFavorites([...memory]);window.dispatchEvent(new Event(changed));
  },[]);
  return {favorites,toggle,warning};
}
