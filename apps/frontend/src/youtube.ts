declare global { interface Window { YT: any; onYouTubeIframeAPIReady: (() => void) | undefined; } }
let ready: Promise<any> | undefined;
export function youtubeReady() {
  if (window.YT?.Player) return Promise.resolve(window.YT);
  if (ready) return ready;
  ready = new Promise((resolve, reject) => {
    const script = document.createElement("script"); script.src = "https://www.youtube.com/iframe_api";
    const timeout = window.setTimeout(() => { ready = undefined; script.remove(); reject(new Error("YouTube no respondió")); }, 15000);
    window.onYouTubeIframeAPIReady = () => { clearTimeout(timeout); resolve(window.YT); };
    script.onerror = () => { clearTimeout(timeout); ready = undefined; script.remove(); reject(new Error("No se pudo cargar YouTube")); };
    document.head.append(script);
  });
  return ready;
}
