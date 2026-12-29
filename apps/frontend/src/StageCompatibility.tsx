import type {StageClient} from './types';

export function StageCompatibility({stages}:{stages:StageClient[]|undefined}){
  const old=stages?.filter(stage=>stage.engine==='browser'&&stage.ready&&(!stage.capabilities?.lyricsVisibility||!stage.capabilities?.perSongStyle||!stage.capabilities?.safeSync))||[];
  if(!old.length)return null;
  return <aside className="ops-stage-compatibility" role="status"><div><strong>{old.length===1?'Hay un Stage con una versión anterior':'Hay '+old.length+' Stages con una versión anterior'}</strong><p>Algunos controles en vivo o la resincronización no se aplican en esas pantallas. Cerrá SingUp Light, actualizá la aplicación completa y volvé a abrirla.</p></div><a href="/setup">Actualizar SingUp Light</a></aside>;
}
