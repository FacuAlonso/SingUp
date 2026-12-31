import {useRef,useState,type FormEvent} from 'react';
import {api} from './api';
import {AdminIcon} from './AdminIcon';
import {useSongSearch,type SearchVideo} from './useSongSearch';
import {useVideoCheck} from './useVideoCheck';
import {SongVersionPicker} from './SongVersionPicker';
import type {QueueEntry} from './types';

export function AdminRequests({queueCount}:{queueCount:number}){
  const search=useSongSearch(),[query,setQuery]=useState(''),[singer,setSinger]=useState('Pedido por admin'),[selected,setSelected]=useState<SearchVideo|null>(null),[pending,setPending]=useState(false),[error,setError]=useState(''),[added,setAdded]=useState('');
  const check=useVideoCheck(selected),lock=useRef(false);
  function find(event:FormEvent){event.preventDefault();setError('');setAdded('');void search.search(query);}
  async function add(event:FormEvent){
    event.preventDefault();if(!selected||!singer.trim()||!check.ready||lock.current)return;
    lock.current=true;setPending(true);setError('');setAdded('');
    const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),25000);
    try{const entry=await api<QueueEntry>('/requests',{method:'POST',signal:controller.signal,body:JSON.stringify({youtubeUrl:selected.url,title:selected.title.slice(0,300),channel:selected.channel.slice(0,200),searchMode:selected.searchMode,singer:singer.trim(),guestName:'Pedido por admin'})});setAdded(entry.title+' · '+entry.singer);setSelected(null);}
    catch(e){setError(controller.signal.aborted?'No pudimos confirmar el pedido. Revisá la cola antes de volver a intentar.':(e as Error).message);}finally{clearTimeout(timeout);lock.current=false;setPending(false);}
  }
  return <section className="ops-card ops-add-requests" aria-label="Buscador y generador de pedidos">
    <div className="ops-section-heading"><div><h2>Agregar pedidos</h2><p>Buscá una canción o pegá un enlace. Elegí quién canta y agregala a la cola.</p></div><span className="ops-badge">{queueCount} en cola</span></div>
    <form className="ops-request-search" onSubmit={find}><label htmlFor="admin-song-query">Canción, artista o link de YouTube</label><div><input id="admin-song-query" type="search" maxLength={500} value={query} onChange={e=>setQuery(e.target.value)} placeholder="Artista, canción o https://youtu.be/…"/><button className="ops-primary" disabled={!query.trim()||search.searching}><AdminIcon name="search"/>{search.searching&&!search.loadingMore?'Buscando…':'Buscar canciones'}</button></div><SongVersionPicker value={search.mode} onChange={search.selectMode}/></form>
    {added&&<p className="ops-success" role="status">Pedido agregado: {added}</p>}{(search.error||error)&&<p className="ops-error" role="alert">{error||search.error}</p>}
    <div className="ops-request-workspace"><div className="ops-request-results" aria-label="Resultados de canciones">
      {!search.searched&&!search.searching&&<p className="ops-empty">Buscá una canción y elegí cómo querés cantarla.</p>}
      {search.searching&&!search.loadingMore&&<p role="status">Buscando canciones…</p>}
      {search.searched&&!search.results.length&&<p className="ops-empty">Sin resultados. Probá con menos palabras o pegá un enlace.</p>}
      {search.results.map(video=><article className={selected?.videoId===video.videoId?'is-selected':''} key={video.videoId}><img src={video.thumbnail} alt="" loading="lazy"/><div><h3>{video.title}</h3><p>{video.channel}{video.channelVerified&&<span className="ops-verified"> ✓ Verificado</span>}</p></div><button type="button" disabled={pending} aria-label={'Elegir '+video.title} onClick={()=>{setSelected(video);setError('');setAdded('');}}>{selected?.videoId===video.videoId?'Elegida':'Elegir'}</button></article>)}
      {search.canLoadMore&&<button type="button" className="ops-request-more" disabled={search.searching} onClick={()=>void search.loadMore()}>{search.loadingMore?'Buscando más…':'Buscar más'}</button>}
      {search.limit===100&&<p className="ops-note">Para ver otras versiones, afiná el nombre de la canción o del artista.</p>}
    </div><form className="ops-request-draft" onSubmit={add}><span className="ops-kicker">NUEVO PEDIDO</span><label htmlFor="admin-request-singer">Quién canta</label><input id="admin-request-singer" maxLength={80} required value={singer} disabled={pending} onChange={e=>setSinger(e.target.value)} placeholder="Nombre o grupo"/>
      {selected?<><h3>{selected.title}</h3><p>{selected.channel}</p>{!check.ready&&!check.error&&<p role="status">Comprobando video…</p>}{check.error&&<p className="ops-error" role="alert">{check.error}</p>}<div className="ops-request-submit"><button type="submit" className="ops-primary" disabled={pending||!check.ready||!singer.trim()}><AdminIcon name="queue"/>{pending?'Agregando…':'Agregar a la cola'}</button><button type="button" aria-label="Cancelar selección" title="Cancelar selección" disabled={pending} onClick={()=>setSelected(null)}><AdminIcon name="remove"/></button></div></>:<p className="ops-note">Elegí un resultado para confirmar el pedido. Podés cargar varias canciones seguidas.</p>}
    </form></div>
  </section>;
}
