import json
import re
from urllib.parse import urlencode, urlparse, parse_qs
from urllib.request import Request
from .network import urlopen
from uuid import uuid4
from .contracts import LyricsSegment, NormalizedLyrics


LRC_TIME = re.compile(r"\[(?P<minutes>\d{1,3}):(?P<seconds>\d{2})(?:[.:](?P<fraction>\d{1,3}))?\]")


def parse_lrc(text: str, *, source: dict | None = None) -> NormalizedLyrics:
    rows: list[tuple[int, str]] = []
    for raw in text.splitlines():
        stamps = list(LRC_TIME.finditer(raw))
        if not stamps:
            continue
        lyric = LRC_TIME.sub("", raw).strip()
        for stamp in stamps:
            fraction = (stamp.group("fraction") or "0").ljust(3, "0")[:3]
            start = (int(stamp.group("minutes")) * 60 + int(stamp.group("seconds"))) * 1000 + int(fraction)
            rows.append((start, lyric))
    rows.sort(key=lambda row: row[0])
    segments = [LyricsSegment(id=str(uuid4()), startMs=start, endMs=rows[index + 1][0] if index + 1 < len(rows) else start + 4000, text=line)
                for index, (start, line) in enumerate(rows) if line]
    return NormalizedLyrics(timingPrecision="line", source=source or {}, segments=segments)


def clean_title(value: str) -> str:
    """Keep the song's punctuation; remove only video packaging and quality tags."""
    from html import unescape
    value = unescape(value).replace("’", "'").replace("‘", "'")
    packaging = r"(?i)\b(karaoke|instrumental|sin voz|sin voces|no vocals|backing track|official|oficial|video|audio|lyrics?|letra|hd|hq|remaster(?:ed)?|visuali[sz]er|\d{3,4}p|[248]k|version oficial|live|en vivo|performance)\b"
    value = re.sub(r"\([^)]*\)|\[[^]]*\]", lambda m: " " if re.search(packaging, m[0]) else m[0], value)
    value = re.sub(r"(?i)\s*[-|:]?\s*\b(?:official (?:music )?video|video oficial|official audio|lyric video|hd remastered|\d{4} remaster(?:ed)?|vevo)\b.*$", "", value)
    value = re.sub(r"(?i)^\s*(?:karaoke|instrumental)(?: version)?\s*[-|:]\s*", "", value)
    value = re.sub(r"(?i)\s+(?:[-|:]\s*)?(?:karaoke|instrumental|backing track|sin (?:voz|voces)|no vocals?)(?:\s+version)?\s*$", "", value)
    return " ".join(value.split()).strip(" -|:")


def lrclib_title_variants(value: str) -> list[str]:
    """Drop uploader suffixes; keep meaningful parentheses before a shorter fallback."""
    cleaned = clean_title(value)
    base = re.split(r"[|｜¦]", cleaned, maxsplit=1)[0].strip(" -–—:")
    short = clean_title(re.split(r"[\(\[（【{|｜¦]", value, maxsplit=1)[0]).strip(" -–—:")
    return list(dict.fromkeys(text for text in (base, short) if text)) or [cleaned]


def normalized(value: str) -> str:
    import unicodedata
    value = "".join(c for c in unicodedata.normalize("NFD", value) if not unicodedata.combining(c))
    value = clean_title(value)
    value = value.replace("'", "")
    value = re.sub(r"(?i)\b(official|videoclip|video|audio|lyrics?|letra|oficial|hd|ultrahd|1080p|720p|4k|vevo|remastered|music|visualizer)\b", " ", value)
    return " ".join(re.sub(r"[^\w\s]", " ", "".join(c for c in unicodedata.normalize("NFD", value) if not unicodedata.combining(c))).lower().split())


def candidate_score(item, title, artist, duration_seconds=None):
    from difflib import SequenceMatcher
    track = max(SequenceMatcher(None, normalized(variant), normalized(item.get("trackName", ""))).ratio()
                for variant in lrclib_title_variants(title))
    performer = SequenceMatcher(None, normalized(artist), normalized(item.get("artistName", ""))).ratio() if artist else 1
    score = .8 * track + .2 * performer
    # A clip can have an intro, dialogue or credits absent from the album audio.
    # Duration is diagnostic metadata, never a reason to discard the song.
    return score


def lrclib_candidates(title: str, artist: str, duration_seconds: int | None = None) -> list[NormalizedLyrics]:
    variants, artist = lrclib_title_variants(title), clean_title(artist)
    title = variants[0]
    queries = []
    for variant in variants:
        queries.extend([{"track_name": variant, "artist_name": artist},
                        {"q": " ".join([artist, variant]).strip()},
                        {"track_name": variant}])
    queries.extend([{"q": normalized(title)},
                    {"track_name": normalized(title), "artist_name": normalized(artist)}])
    if artist:
        queries.append({"q": normalized(artist)})
    seen, found, errors = set(), {}, []
    for params in queries:
        query = urlencode({k: v for k, v in params.items() if v})
        if not query or query in seen:
            continue
        seen.add(query)
        request = Request("https://lrclib.net/api/search?" + query, headers={"User-Agent": "SingUp/0.3 (private karaoke)"})
        try:
            with urlopen(request, timeout=8) as response:
                candidates = json.loads(response.read().decode("utf-8"))
        except Exception as exc:
            errors.append(str(exc))
            continue
        for item in candidates:
            score = candidate_score(item, title, artist, duration_seconds)
            if not (item.get("syncedLyrics") or item.get("plainLyrics")) or score < .48:
                continue
            found[item["id"]] = item
        # Exact matches are sufficient; keep alternative versions from that query.
        if any(candidate_score(item, title, artist) >= .98 for item in found.values()):
            break
    if not found and len(errors) == len(seen):
        raise RuntimeError("LRCLIB no respondió: " + "; ".join(errors))
    ranked = sorted(found.values(), key=lambda item: (candidate_score(item, title, artist), bool(item.get("syncedLyrics"))), reverse=True)[:5]
    result = []
    for item in ranked:
        source = {"provider": "lrclib", "id": item.get("id"), "title": item.get("trackName"),
                  "artist": item.get("artistName"), "duration": item.get("duration"),
                  "confidence": round(candidate_score(item, title, artist), 3)}
        if item.get("syncedLyrics"):
            lyrics = parse_lrc(item["syncedLyrics"], source=source)
        else:
            lyrics = NormalizedLyrics(timingPrecision="none", source=source,
                segments=[LyricsSegment(id=str(uuid4()), startMs=0, endMs=0, text=line.strip())
                          for line in item["plainLyrics"].splitlines() if line.strip()])
        if lyrics.segments:
            result.append(lyrics)
    return result


def lrclib_search(title: str, artist: str, duration_seconds: int | None = None) -> NormalizedLyrics | None:
    return next((item for item in lrclib_candidates(title, artist, duration_seconds)
                 if item.source["confidence"] >= .62 and item.timingPrecision != "none"), None)


def lrclib_text_search(query: str) -> list[dict]:
    """Operator search: no automatic title-match threshold or video-duration filter."""
    records, errors = [], []
    variants = lrclib_title_variants(query)
    for variant in variants:
        request = Request("https://lrclib.net/api/search?" + urlencode({"q": variant}),
                          headers={"User-Agent": "SingUp/0.3 (private karaoke)"})
        try:
            with urlopen(request, timeout=8) as response:
                found = json.loads(response.read(5_000_000).decode("utf-8"))
            records = [item for item in found if item.get("syncedLyrics") or item.get("plainLyrics")]
            if records:
                break
        except Exception as exc:
            errors.append(str(exc))
    if not records and len(errors) == len(variants):
        raise RuntimeError("LRCLIB no respondió: " + "; ".join(errors))
    results = []
    for item in records[:30]:
        synced, plain = item.get("syncedLyrics"), item.get("plainLyrics")
        if not (synced or plain):
            continue
        preview = [row.text for row in parse_lrc(synced).segments[:5]] if synced else plain.strip().splitlines()[:5]
        results.append({"id": item["id"], "title": item.get("trackName", ""),
                        "artist": item.get("artistName", ""), "album": item.get("albumName", ""),
                        "duration": item.get("duration"), "synced": bool(synced), "preview": preview})
    return results


def lrclib_get(record_id: int) -> NormalizedLyrics:
    request = Request(f"https://lrclib.net/api/get/{record_id}", headers={"User-Agent": "SingUp/0.3 (private karaoke)"})
    with urlopen(request, timeout=8) as response:
        item = json.loads(response.read(5_000_000).decode("utf-8"))
    source = {"provider": "lrclib", "id": item["id"], "title": item.get("trackName"),
              "artist": item.get("artistName"), "album": item.get("albumName"), "duration": item.get("duration")}
    if item.get("syncedLyrics"):
        lyrics = parse_lrc(item["syncedLyrics"], source=source)
    else:
        lyrics = NormalizedLyrics(timingPrecision="none", source=source,
            segments=[LyricsSegment(id=str(uuid4()), startMs=0, endMs=0, text=line.strip())
                      for line in (item.get("plainLyrics") or "").splitlines() if line.strip()])
    if not lyrics.segments:
        raise ValueError("Este resultado no contiene una letra utilizable.")
    return lyrics


def parse_json3(data: dict, language: str) -> NormalizedLyrics:
    from .contracts import WordTiming
    segments = []
    for event in data.get("events", []):
        parts = event.get("segs", [])
        text = "".join(part.get("utf8", "") for part in parts).strip()
        if not text or not event.get("dDurationMs") or not normalized(text):
            continue
        start, duration = int(event.get("tStartMs", 0)), int(event["dDurationMs"])
        words = []
        for i, part in enumerate(parts):
            tokens = part.get("utf8", "").split()
            if not tokens:
                continue
            offset = int(part.get("tOffsetMs", duration * i / max(1, len(parts))))
            end = int(parts[i + 1].get("tOffsetMs", duration)) if i + 1 < len(parts) else duration
            end = max(offset + 1, end)
            for j, token in enumerate(tokens):
                words.append(WordTiming(text=token, startMs=start + offset + int((end-offset)*j/len(tokens)),
                                        endMs=start + offset + int((end-offset)*(j+1)/len(tokens))))
        segment = LyricsSegment(id=str(uuid4()), startMs=start, endMs=start + duration, text=text, words=words)
        # JSON3 can repeat the same rolling caption while refreshing the window.
        if segments and normalized(segments[-1].text) == normalized(text) and start < segments[-1].endMs:
            segments[-1].endMs = max(segments[-1].endMs, segment.endMs)
            continue
        segments.append(segment)
    segments.sort(key=lambda row: row.startMs)
    return NormalizedLyrics(language=language, source={"provider": "youtube-captions"}, segments=segments)


def youtube_caption_candidates(video_id: str) -> list[NormalizedLyrics]:
    import yt_dlp
    with yt_dlp.YoutubeDL({"quiet": True, "no_warnings": True, "skip_download": True,
                          "socket_timeout": 8, "retries": 0, "extractor_retries": 0}) as ydl:
        info = ydl.extract_info("https://www.youtube.com/watch?v=" + video_id, download=False)
    automatic, manual = info.get("automatic_captions") or {}, info.get("subtitles") or {}
    original = next((key for key in automatic if key.endswith("-orig")), None)
    if not original:
        for key, tracks in automatic.items():
            for track in tracks:
                query = parse_qs(urlparse(track.get("url", "")).query)
                if query.get("lang", [None])[0] == key and not query.get("tlang"):
                    original = key
                    break
            if original:
                break
    language = original or info.get("language")
    manual_languages = [key for key in manual if key != "live_chat"]
    if not language and len(manual_languages) == 1:
        language = manual_languages[0]
    if not language:
        return []
    base = language.removesuffix("-orig")
    result, errors = [], []
    for kind, tracks in [("manual", manual.get(base) or []),
                         ("automatic", automatic.get(language) or automatic.get(base) or [])]:
        track = next((row for row in tracks if row.get("ext") == "json3"), None)
        if not track:
            continue
        try:
            with urlopen(Request(track["url"], headers={"User-Agent": "Mozilla/5.0"}), timeout=8) as response:
                data = json.loads(response.read(5_000_000).decode("utf-8"))
            lyrics = parse_json3(data, base)
            lyrics.source.update(kind=kind, videoDuration=info.get("duration"), language=base)
            if lyrics.segments:
                result.append(lyrics)
        except Exception as exc:
            errors.append(str(exc))
    if not result and errors:
        raise RuntimeError("No se pudieron leer los subtítulos: " + "; ".join(errors))
    return result


def youtube_captions(video_id: str) -> NormalizedLyrics | None:
    return next(iter(youtube_caption_candidates(video_id)), None)

