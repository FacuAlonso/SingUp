from .config import env
import json
import os
import re
import unicodedata
from urllib.parse import parse_qs, urlencode, urlparse
from urllib.request import Request
from .network import urlopen


VIDEO_ID = re.compile(r"^[A-Za-z0-9_-]{11}$")


def extract_video_id(value: str) -> str | None:
    value = value.strip()
    if VIDEO_ID.fullmatch(value):
        return value
    parsed = urlparse(value)
    if parsed.hostname in {"youtu.be", "www.youtu.be"}:
        candidate = parsed.path.strip("/").split("/")[0]
    else:
        candidate = parse_qs(parsed.query).get("v", [None])[0]
        if not candidate and "/embed/" in parsed.path:
            candidate = parsed.path.split("/embed/", 1)[1].split("/", 1)[0]
    return candidate if candidate and VIDEO_ID.fullmatch(candidate) else None


def _get_json(url: str) -> dict:
    request = Request(url, headers={"User-Agent": "SingUp/0.1"})
    with urlopen(request, timeout=8) as response:
        return json.loads(response.read().decode("utf-8"))


def lookup_video(video_id: str) -> dict:
    data = _get_json("https://www.youtube.com/oembed?" + urlencode({"url": f"https://www.youtube.com/watch?v={video_id}", "format": "json"}))
    return {"videoId": video_id, "url": f"https://www.youtube.com/watch?v={video_id}", "title": data.get("title", "YouTube video"), "channel": data.get("author_name", "YouTube"), "thumbnail": f"https://i.ytimg.com/vi/{video_id}/hqdefault.jpg"}


def official_priority(video: dict) -> int:
    """Channel signals outrank video titles, which any uploader can copy."""
    channel = video.get("channel", "").casefold().strip()
    if video.get("channelVerified"):
        return 100
    if re.search(r"\bvevo\b|vevo$", channel):
        return 90
    if channel.endswith((" - topic", " - tema")):
        return 80
    if re.search(r"\b(official|oficial)\b", channel):
        return 40
    return 0


def prioritize_official(results: list[dict]) -> list[dict]:
    return rank_results(results, "official")


KARAOKE = re.compile(r"\b(karaoke|instrumental|backing\s+track|sin\s+voz|sin\s+voces|no\s+vocals?|without\s+vocals?)\b", re.I)

# Hide our overlay when the selected version probably already provides lyrics,
# or is intended as a backing track. This never prevents looking up lyrics.
VIDEO_LYRICS = re.compile(
    r"\b(karaoke|instrumental|lyrics?|lyrical|letras?|subtitulos?|subtitulado[sa]?|"
    r"subtitles?|sing[\s-]*along|sing[\s-]+a[\s-]+long|backing[\s-]+track|"
    r"sin[\s-]+(?:voz|voces|vocales|cantante)|(?:no|without)[\s-]+(?:vocals?|voice)|"
    r"off[\s-]+vocal|vocals?[\s-]+removed|minus[\s-]+one|pista(?:\s+de\s+karaoke)?)\b", re.I)


def hide_lyrics_by_default(title: str, channel: str = "", search_mode: str | None = None) -> bool:
    text = unicodedata.normalize("NFKD", title + " " + channel)
    text = "".join(char for char in text if not unicodedata.combining(char))
    return search_mode == "karaoke" or bool(VIDEO_LYRICS.search(text))


def rank_results(results: list[dict], mode: str = "official") -> list[dict]:
    unique = {}
    for video in results:
        unique.setdefault(video["videoId"], video)
    unique = list(unique.values())
    if mode == "relevance":
        return unique
    def key(video):
        karaoke = bool(KARAOKE.search(video.get("title", "") + " " + video.get("channel", "")))
        return (karaoke if mode == "karaoke" else not karaoke, official_priority(video))
    return sorted(unique, key=key, reverse=True)


def search_query(query: str, mode: str) -> str:
    return query + " karaoke" if mode == "karaoke" and not KARAOKE.search(query) else query


def search_videos(query: str, limit: int = 10, mode: str = "official") -> list[dict]:
    backend = env("SINGUP_SEARCH_BACKEND", "yt_dlp").strip().lower()
    if backend == "yt_dlp":
        return yt_dlp_search(query, limit, mode)
    if backend != "api":
        raise RuntimeError("SINGUP_SEARCH_BACKEND debe ser 'yt_dlp' o 'api'.")
    key = os.getenv("YOUTUBE_API_KEY")
    if not key:
        raise RuntimeError("Configura YOUTUBE_API_KEY para buscar por texto. También podés pegar una URL o ID de YouTube.")
    results, token = [], None
    while len(results) < limit:
        params = {"part": "snippet", "type": "video", "maxResults": min(50, limit-len(results)), "q": query, "key": key}
        if token:
            params["pageToken"] = token
        data = _get_json("https://www.googleapis.com/youtube/v3/search?" + urlencode(params))
        results.extend({"videoId": item["id"]["videoId"], "url": f"https://www.youtube.com/watch?v={item['id']['videoId']}", "title": item["snippet"]["title"], "channel": item["snippet"]["channelTitle"], "thumbnail": item["snippet"]["thumbnails"]["high"]["url"]} for item in data.get("items", []))
        next_token = data.get("nextPageToken")
        if not next_token or next_token == token or not data.get("items"):
            break
        token = next_token
    return rank_results(results, mode)[:limit]


def yt_dlp_search(query: str, limit: int = 10, mode: str = "official") -> list[dict]:
    """Experimental unauthenticated discovery. It extracts metadata only; never downloads media."""
    try:
        from yt_dlp import YoutubeDL
    except ImportError as exc:
        raise RuntimeError("Falta yt-dlp. Ejecutá INSTALAR-SingUp.bat para habilitar búsqueda experimental.") from exc
    options = {"quiet": True, "no_warnings": True, "skip_download": True, "extract_flat": True, "ignoreconfig": True, "socket_timeout": 10}
    try:
        with YoutubeDL(options) as downloader:
            data = downloader.extract_info(f"ytsearch{limit}:{query}", download=False) or {}
    except Exception as exc:
        raise RuntimeError(f"La búsqueda experimental no está disponible: {exc}") from exc
    results = []
    for entry in data.get("entries") or []:
        video_id = entry.get("id")
        if not video_id or not VIDEO_ID.fullmatch(video_id):
            continue
        results.append({"videoId": video_id, "url": f"https://www.youtube.com/watch?v={video_id}", "title": entry.get("title") or "Video de YouTube", "channel": entry.get("channel") or entry.get("uploader") or "YouTube", "channelVerified": entry.get("channel_is_verified") is True, "thumbnail": entry.get("thumbnail") or f"https://i.ytimg.com/vi/{video_id}/hqdefault.jpg"})
    return rank_results(results, mode)
