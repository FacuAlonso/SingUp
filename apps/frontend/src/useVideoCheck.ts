import { useEffect, useState } from "react";
import { api } from "./api";

export function useVideoCheck(video: { videoId: string } | null) {
  const [result, setResult] = useState({ id: "", ready: false, error: "" });
  const id = video?.videoId || "";
  useEffect(() => {
    if (!id) return;
    const controller = new AbortController();
    setResult({ id, ready: false, error: "" });
    api<{ ok: boolean }>(`/videos/${encodeURIComponent(id)}/check`, { signal: controller.signal })
      .then(value => { if (!controller.signal.aborted) setResult({ id, ready: value.ok === true, error: value.ok ? "" : "Este video no está disponible. Elegí otra versión." }); })
      .catch(error => { if (!controller.signal.aborted) setResult({ id, ready: false, error: error.message }); });
    return () => controller.abort();
  }, [id]);
  return { ready: result.id === id && result.ready, error: result.id === id ? result.error : "" };
}
