import {remembered} from "./storage";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { api } from "./api";
import { useVideoCheck } from "./useVideoCheck";
import { usePartyState } from "./useState";
import { Icon } from "./icons";
import type { QueueEntry } from "./types";
import "./request.css";

import {useSongSearch,type SearchVideo as Video} from "./useSongSearch";
import {SongVersionPicker} from "./SongVersionPicker";
const NAME_KEY = "singup-guest-name";
const TUTORIAL_KEY = "singup-guest-tutorial-v1";
function read(key: string) { try { return remembered(localStorage,key) || ""; } catch { return ""; } }
const slides = [
  { icon: "search" as const, title: "Buscá tu canción.", text: "Escribí una canción, un artista o pegá un link de YouTube. Todo en el mismo buscador." },
  { icon: "check" as const, title: "Elegí y confirmá.", text: "Revisá la versión y tocá Pedir canción. Tu nombre ya está guardado." },
  { icon: "mic" as const, title: "Después, a cantar.", text: "Tu pedido aparece en la cola mientras preparamos la canción. ¡Disfrutá la fiesta!" },
];
export function RequestPage() {
  const state = usePartyState();
  const [name, setName] = useState(() => read(NAME_KEY) || read("singup-singer"));
  const [draftName, setDraftName] = useState(name);
  const [step, setStep] = useState<"name" | "tutorial" | "search">(() => !read(NAME_KEY) ? "name" : read(TUTORIAL_KEY) ? "search" : "tutorial");
  const [slide, setSlide] = useState(0);
  const [editing, setEditing] = useState(false);
  const [query, setQuery] = useState("");
  const songSearch=useSongSearch();
  const {results,searched,searching}=songSearch;
  const [selected, setSelected] = useState<Video | null>(null);
  const videoCheck = useVideoCheck(selected);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [storageNotice, setStorageNotice] = useState("");
  const [receipt, setReceipt] = useState<QueueEntry | null>(null);
  const busy = useRef(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (selected) dialog.current?.showModal(); else dialog.current?.close();
    if (!selected) return;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = overflow; };
  }, [selected]);
  function save(key: string, value: string) {
    try { localStorage.setItem(key, value); }
    catch { setStorageNotice("Este navegador no permite guardar tu nombre. Lo recordaremos mientras esta página siga abierta."); }
  }
  function saveName(event: FormEvent) {
    event.preventDefault();
    const value = draftName.trim();
    if (!value) return;
    save(NAME_KEY, value); setName(value); setError("");
    setStep(editing || read(TUTORIAL_KEY) ? "search" : "tutorial");
    setEditing(false);
  }
  function finishTutorial() { save(TUTORIAL_KEY, "1"); setStep("search"); }
  async function search(event: FormEvent) {
    event.preventDefault();if(!query.trim())return;
    setError("");setReceipt(null);input.current?.blur();await songSearch.search(query);
  }
  async function confirm() {
    if (!selected || !videoCheck.ready || busy.current) return;
    busy.current = true; setSending(true); setError("");
    try {
      const entry = await api<QueueEntry>("/requests", { method: "POST", body: JSON.stringify({ youtubeUrl: selected.url, title: selected.title.slice(0,300), channel: selected.channel.slice(0,200), searchMode: selected.searchMode, singer: name, guestName: name }) });
      setReceipt(entry); setSelected(null); setQuery(""); songSearch.reset();
    } catch (reason) { setError((reason as Error).message); }
    finally { busy.current = false; setSending(false); }
  }
  const active = state.playback.view === "song" ? state.playback.activeEntry : null;
  const queue = state.queue.filter(entry => entry.preparationStatus !== "CANCELLED" && entry.id !== active?.id);
  const liveReceipt = receipt ? state.queue.find(entry => entry.id === receipt.id) : null;
  const header = <header className="rq-header"><a href="/request" className="rq-wordmark" aria-label="SingUp inicio"><Icon name="mic" />SingUp<span className="rq-dot">.</span></a>
    {step === "search" && <button className="rq-button rq-secondary rq-profile" onClick={() => { setDraftName(name); setEditing(true); setStep("name"); setError(""); }}><Icon name="user" /><span>{name}</span><span className="rq-profile-edit">Cambiar</span></button>}
    {step !== "search" && <span className="rq-header-note">SINGUP · KARAOKE</span>}
  </header>;

  return <main className="rq-page"><div className="rq-shell">{header}
    {storageNotice && <p className="rq-notice" role="status">{storageNotice}</p>}
    {step === "name" && <section className="rq-welcome">
      <div className="rq-event-label">SINGUP · KARAOKE <span aria-hidden="true">✦</span></div>
      <div className="rq-ticket-art" aria-hidden="true"><Icon name="mic" /></div>
      <h1>{editing ? "¿Cómo te llamamos?" : "¡A cantar y brillar!"}</h1>
      <p className="rq-lead">{editing ? "Los próximos pedidos llevarán este nombre." : "Primero, decinos tu nombre. Después elegimos el temazo."}</p>
      <form className="rq-name-form" onSubmit={saveName}><label htmlFor="guest-name">Tu nombre o apodo</label><input id="guest-name" required maxLength={80} autoComplete="nickname" enterKeyHint="done" value={draftName} onChange={event => setDraftName(event.target.value)} placeholder="¿Cómo te llamás?" />
        <button className="rq-button rq-primary" disabled={!draftName.trim()}>{editing ? "Guardar nombre" : "Vamos a cantar"}<Icon name="arrow" /></button>
        {editing ? <button type="button" className="rq-button rq-secondary" onClick={() => { setStep("search"); setEditing(false); }}>Volver sin cambiar</button> : <p className="rq-helper">Lo recordamos en este dispositivo. Sin cuentas ni contraseñas.</p>}
      </form>
    </section>}
    {step === "tutorial" && <section className="rq-tutorial"><div className="rq-section-heading"><span className="rq-kicker">ASÍ DE FÁCIL</span><span>Paso {slide + 1} de 3</span></div><div className="rq-tutorial-art" aria-hidden="true"><Icon name={slides[slide].icon} /><span>0{slide + 1}</span></div><h1>{slides[slide].title}</h1><p className="rq-lead">{slides[slide].text}</p><div className="rq-steps" aria-label={`Paso ${slide + 1} de 3`}>{slides.map((_, index) => <i key={index} className={index === slide ? "is-current" : ""} />)}</div><button className="rq-button rq-primary" onClick={() => slide === 2 ? finishTutorial() : setSlide(slide + 1)}>{slide === 2 ? "Elegir mi canción" : "Siguiente"}<Icon name="arrow" /></button><button className="rq-button rq-secondary" onClick={finishTutorial}>Omitir tutorial</button></section>}
    {step === "search" && <>
      <section className="rq-search-intro"><div className="rq-event-label">LA PLAYLIST LA ARMAMOS ENTRE TODOS <span aria-hidden="true">✦</span></div><h1><em>SingUp</em><span aria-hidden="true">✧</span></h1><p className="rq-lead">Una noche para cantar a todo volumen.</p></section>
      <section className="rq-search-card" aria-labelledby="search-title"><h2 id="search-title">¿Qué querés cantar?</h2><form onSubmit={search}><label htmlFor="song-query">Canción, artista o link de YouTube</label><div className="rq-input-wrap"><Icon name="search" /><input ref={input} id="song-query" type="search" maxLength={500} placeholder="Buscá ese temazo…" autoComplete="off" enterKeyHint="search" value={query} onChange={event => setQuery(event.target.value)} /></div><SongVersionPicker value={songSearch.mode} onChange={songSearch.selectMode}/><button className="rq-button rq-primary" disabled={!query.trim() || searching}>{searching ? "Buscando canciones…" : "Buscar canción"}{searching ? <span className="rq-spinner" aria-hidden="true" /> : <Icon name="arrow" />}</button></form></section>
      {!selected && (error||songSearch.error) && <p className="rq-notice rq-error" role="alert">{error||songSearch.error}</p>}
      {searching && <p className="rq-feedback" role="status">Estamos buscando versiones para vos…</p>}
      {liveReceipt && <section className="rq-receipt" role="status"><Icon name="check" /><div><strong>¡Tu pedido está en la cola!</strong><p>{liveReceipt.title}</p><small>{liveReceipt.preparationMessage}</small></div></section>}
      {searched && <section className="rq-results" aria-label="Resultados"><div className="rq-section-heading"><h2>Elegí tu versión</h2><span>{results.length} resultados</span></div>{results.length === 0 ? <p className="rq-empty">No encontramos esa canción. Probá con el artista o pegá un enlace.</p> : results.map(video => <article className="rq-result" key={video.videoId}><img src={video.thumbnail} alt="" loading="lazy" /><div><h3>{video.title}</h3><p>{video.channel}{video.channelVerified&&<span className="rq-verified"> ✓ Verificado</span>}</p></div><button className="rq-button rq-secondary" aria-label={`Elegir ${video.title}`} onClick={() => { setError(""); setSelected(video); }}>Elegir</button></article>)}{songSearch.canLoadMore&&<button type="button" className="rq-button rq-secondary rq-search-more" disabled={searching} onClick={()=>void songSearch.loadMore()}>{songSearch.loadingMore?"Buscando más…":"Buscar más"}</button>}{songSearch.limit===100&&<p className="rq-helper">Probá con el artista o un nombre más preciso para ver otras versiones.</p>}</section>}
      {active && <aside className="rq-now"><span className="rq-live-dot" /><div><span>EN EL ESCENARIO</span><strong>{active.singer}</strong><p>{active.title}</p></div></aside>}
      <details className="rq-queue"><summary><Icon name="list" /><span>Cola de canciones</span><b>{queue.length}</b><span className="rq-chevron" aria-hidden="true">⌄</span></summary>{queue.length ? <ol>{queue.map(entry => <li key={entry.id}><strong>{entry.title}</strong><span>{entry.singer} · {entry.preparationMessage}</span></li>)}</ol> : <p className="rq-empty">La pista está libre. ¡Pedí la primera!</p>}</details>
      <footer className="rq-footer">Hecho para cantar juntos <span aria-hidden="true">♡</span></footer>
    </>}
    <dialog className="rq-dialog" aria-label="Confirmar pedido de canción" ref={dialog} onCancel={event => { if (sending) event.preventDefault(); else setSelected(null); }}>
      {selected && <><div className="rq-section-heading"><span className="rq-kicker">TU MOMENTO</span><button className="rq-button rq-icon-button rq-secondary" aria-label="Cerrar confirmación" disabled={sending} onClick={() => setSelected(null)}><Icon name="close" /></button></div><img className="rq-confirm-image" src={selected.thumbnail} alt="" /><h2>¿Cantamos esta?</h2><h3>{selected.title}</h3><p>{selected.channel}</p><div className="rq-singer"><Icon name="user" /><span>Canta <strong>{name}</strong></span></div>{(error || videoCheck.error) && <p className="rq-notice rq-error" role="alert">{error || videoCheck.error}</p>}{!videoCheck.ready && !videoCheck.error && <p role="status">Comprobando video...</p>}<button className="rq-button rq-primary" onClick={confirm} disabled={sending || !videoCheck.ready}>{sending ? "Enviando pedido…" : "Pedir canción"}<Icon name="check" /></button><button className="rq-button rq-secondary" disabled={sending} onClick={() => setSelected(null)}>Elegir otra versión</button></>}
    </dialog>
  </div></main>;
}
