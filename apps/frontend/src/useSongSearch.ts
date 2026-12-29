import {useEffect,useRef,useState} from 'react';
import {api} from './api';

export type SearchVideo={videoId:string;url:string;title:string;channel:string;thumbnail:string;channelVerified?:boolean};
const priority=(video:SearchVideo)=>video.channelVerified?100:/\bvevo\b|vevo$/i.test(video.channel.trim())?90:/ - (topic|tema)$/i.test(video.channel.trim())?80:/\b(official|oficial)\b/i.test(video.channel)?40:0;
export function mergeSearchVideos(previous:SearchVideo[],incoming:SearchVideo[]){
  const unique=new Map(previous.map(video=>[video.videoId,video]));incoming.forEach(video=>unique.set(video.videoId,video));
  return [...unique.values()].sort((a,b)=>priority(b)-priority(a)).slice(0,100);
}
export function useSongSearch(){
  const [results,setResults]=useState<SearchVideo[]>([]),[searching,setSearching]=useState(false),[loadingMore,setLoadingMore]=useState(false),[searched,setSearched]=useState(false),[error,setError]=useState(''),[canLoadMore,setCanLoadMore]=useState(false),[limit,setLimit]=useState(10);
  const request=useRef<AbortController|null>(null),generation=useRef(0),lastQuery=useRef(''),loadedLimit=useRef(0);
  function cancel(){generation.current++;request.current?.abort();request.current=null;setSearching(false);setLoadingMore(false);}
  function reset(){cancel();lastQuery.current='';loadedLimit.current=0;setResults([]);setSearched(false);setCanLoadMore(false);setLimit(10);setError('');}
  useEffect(()=>()=>{generation.current++;request.current?.abort();},[]);
  async function run(query:string,more:boolean){
    const text=query.trim();if(!text||(more&&request.current))return;
    cancel();const own=generation.current,controller=new AbortController();request.current=controller;
    const count=more?Math.min(100,loadedLimit.current+10):10;
    if(!more){lastQuery.current=text;loadedLimit.current=0;setResults([]);setSearched(false);setCanLoadMore(false);setLimit(10);}
    setSearching(true);setLoadingMore(more);setError('');
    const timeout=setTimeout(()=>controller.abort(),25000);
    try{
      const data=await api<SearchVideo[]>(`/search?query=${encodeURIComponent(text)}&limit=${count}`,{signal:controller.signal});
      if(generation.current!==own)return;
      if(!Array.isArray(data))throw Error('No pudimos leer los resultados. Volvé a buscar.');
      setResults(previous=>mergeSearchVideos(more?previous:[],data));setSearched(true);setCanLoadMore(data.length>=count&&count<100);loadedLimit.current=count;setLimit(count);
    }catch(reason){if(generation.current===own)setError(controller.signal.aborted?'La búsqueda tardó demasiado. Volvé a intentar.':(reason as Error).message);}
    finally{clearTimeout(timeout);if(generation.current===own){request.current=null;setSearching(false);setLoadingMore(false);}}
  }
  return {results,searching,loadingMore,searched,error,canLoadMore,limit,search:(query:string)=>run(query,false),loadMore:()=>run(lastQuery.current,true),reset,cancel};
}
