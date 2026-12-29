import { useCallback, useEffect, useRef, useState } from "react";
import { getState } from "./api";
import {createServerClock} from "../shared/server-clock.mjs";
import { defaults, type AppState } from "./types";

const initial: AppState = { party: null, queue: [], history: [], jobs: [], stage: defaults, playback: { status: "IDLE", positionMs: 0, durationMs: 0, revision: 0, view: "welcome", transitionAt: null, stages: [], stageConnected: false, stageReady: false, stageError: null, activeEntry: null } };
export function playbackPosition(playback: AppState["playback"], now: number) {
  const elapsed = playback.status === "PLAYING" && playback.observedAtMs ? Math.max(0, now - playback.observedAtMs) : 0;
  const position = playback.positionMs + elapsed;
  return playback.durationMs ? Math.min(playback.durationMs, position) : position;
}
export function usePartyState(stage = false) {
  const [state, setState] = useState<AppState>(initial), [stageId, setStageId] = useState<string|null>(null), [connected, setConnected] = useState(false);
  const [stageRetry,setStageRetry] = useState(0);
  const [stageResync,setStageResync] = useState(0);
  const socket = useRef<WebSocket | null>(null);
  const clock = useRef(createServerClock());
  const serverNow = useCallback(() => clock.current.now(), []);
  useEffect(() => {
    let disposed = false, retry: number, receivedSnapshot = false, lastSnapshotTime = 0;
    const apply = (payload: AppState) => {
      if (payload.serverTimeMs && payload.serverTimeMs < lastSnapshotTime) return;
      lastSnapshotTime = payload.serverTimeMs || 0;
      if (payload.serverTimeMs) clock.current.seed(payload.serverTimeMs);
      setState({ ...initial, ...payload, history: payload.history || [], stage: { ...defaults, ...payload.stage }, playback: { ...initial.playback, ...payload.playback } });
    };
    getState().then(data => { if (!disposed && !receivedSnapshot) apply(data); }).catch(() => {});
    function ping() { if (socket.current?.readyState === WebSocket.OPEN) socket.current.send(JSON.stringify({type:"clock.ping",clientTimeMs:performance.now()})); }
    function connect() {
      const ws = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/ws${stage ? "?role=stage" : ""}`);
      socket.current = ws;
      ws.onopen = () => { setConnected(true); clock.current.reconnect(); lastSnapshotTime=0; ping(); };
      ws.onmessage = event => {
        if (disposed||socket.current!==ws) return;
        let message;try{message=JSON.parse(event.data);}catch{return;}
        if (message.type === "clock.pong") {
          clock.current.pong(message.serverTimeMs,message.clientTimeMs);
        }
        if (message.type === "state.snapshot") { receivedSnapshot = true; apply(message.payload); }
        if (message.type === "playback.progress") setState(previous => previous.playback.activeEntry?.id === message.entryId && previous.playback.revision === message.revision && (message.observedAtMs || 0) >= (previous.playback.observedAtMs || 0) ? { ...previous, playback: { ...previous.playback, positionMs: message.positionMs, durationMs: message.durationMs, observedAtMs: message.observedAtMs } } : previous);
        if (message.type === "stage.registered") setStageId(message.stageId);
        if (message.type === "stage.retry") setStageRetry(value=>value+1);
        if (message.type === "stage.resync") setStageResync(value=>value+1);
      };
      ws.onclose = () => { if (!disposed) { setConnected(false); setStageId(null); retry = window.setTimeout(connect, 1500); } };
    }
    connect();
    const heartbeat = window.setInterval(ping, 2000);
    return () => { disposed = true; clearInterval(heartbeat); clearTimeout(retry); socket.current?.close(); };
  }, [stage]);
  const report = useCallback((message: object) => { if (socket.current?.readyState === WebSocket.OPEN) socket.current.send(JSON.stringify(message)); }, []);
  return { ...state, stageId, stageRetry, stageResync, connected, report, serverNow };
}
