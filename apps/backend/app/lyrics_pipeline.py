"""Discovery, conservative text alignment and persisted, reviewable source choices."""
from concurrent.futures import ThreadPoolExecutor
from difflib import SequenceMatcher
from math import ceil
from statistics import median
import re
import unicodedata
from .contracts import LyricsSegment, NormalizedLyrics
from .lyrics import lrclib_candidates, youtube_caption_candidates


def tokens(text):
    text = "".join(c for c in unicodedata.normalize("NFD", text.casefold()) if not unicodedata.combining(c))
    return re.findall(r"\w+", text)


def align_to_captions(base: NormalizedLyrics, captions: NormalizedLyrics) -> NormalizedLyrics | None:
    """Match ordered words, retaining LRC text but using the video's actual clock.

    Unmatched lines are omitted, never assigned invented times across clip cuts.
    Original sources remain available even when alignment cannot be trusted.
    """
    source_tokens, line_spans = [], []
    for segment in base.segments:
        first = len(source_tokens)
        source_tokens.extend(tokens(segment.text))
        line_spans.append((first, len(source_tokens)))
    video_words = []
    for row in captions.segments:
        if row.words:
            for word in row.words:
                for token in tokens(word.text):
                    video_words.append((token, word.startMs, word.endMs))
        else:
            parts = tokens(row.text)
            for i, token in enumerate(parts):
                step = (row.endMs - row.startMs) / max(len(parts), 1)
                video_words.append((token, round(row.startMs + step*i), round(row.startMs + step*(i+1))))
    video_words.sort(key=lambda word: word[1])
    # Remove overlapping copies of rolling ASR words at the same timestamp.
    deduplicated, seen = [], set()
    for word in video_words:
        key = (word[0], word[1] // 100)
        if key not in seen:
            deduplicated.append(word)
            seen.add(key)
    video_words = deduplicated
    if not source_tokens or not video_words or max(len(source_tokens), len(video_words)) > 10000:
        return None
    matches = {}
    matcher = SequenceMatcher(None, source_tokens, [word[0] for word in video_words], autojunk=False)
    for block in matcher.get_matching_blocks():
        meaningful = any(len(word) >= 3 for word in source_tokens[block.a:block.a+block.size])
        if block.size < 2 or not meaningful:
            continue
        for i in range(block.size):
            matches[block.a+i] = video_words[block.b+i]
    aligned, shifts = [], []
    for row, (first, last) in zip(base.segments, line_spans):
        anchors = [matches[i] for i in range(first, last) if i in matches]
        if not anchors or len(anchors) < max(2, ceil((last-first)*.45)):
            continue
        start = min(word[1] for word in anchors)
        end = min(max(word[2] for word in anchors), start + max(2000, (last-first)*800))
        if aligned and start <= aligned[-1].startMs:
            continue
        aligned.append(LyricsSegment(id=row.id, startMs=start, endMs=max(start+1, end), text=row.text))
        shifts.append(start - row.startMs)
    if len(aligned) < 2:
        return None
    for row, following in zip(aligned, aligned[1:]):
        row.endMs = min(row.endMs, following.startMs)
    coverage = len(aligned) / max(len(base.segments), 1)
    return NormalizedLyrics(language=captions.language, source={
        "provider": "lrclib+youtube", "lrclibId": base.source.get("id"),
        "title": base.source.get("title"), "artist": base.source.get("artist"),
        "captionKind": captions.source.get("kind"), "confidence": round(coverage, 3),
        "matchedLines": len(aligned), "totalLines": len(base.segments),
        "wordCoverage": round(len(matches) / len(source_tokens), 3),
        "omittedLines": len(base.segments)-len(aligned),
        "medianShiftMs": round(median(shifts)) if base.timingPrecision != "none" else None,
        "shiftRangeMs": max(shifts)-min(shifts) if base.timingPrecision != "none" else None,
        "method": "ordered-word-anchors",
    }, segments=aligned)


def option(key, label, lyrics, **extra):
    return {"key": key, "label": label, "lyrics": lyrics.model_dump(), **extra}


def build_bundle(lrcs, captions, errors=None):
    options, aligned_options = [], []
    for caption in captions:
        kind = caption.source.get("kind", "automatic")
        language = caption.language or "und"
        label = "YouTube · " + ("subtítulos manuales" if kind == "manual" else "transcripción automática") + " · " + language
        options.append(option(f"youtube:{kind}:{language}", label, caption,
                              note="Tiempos del video; la transcripción puede tener errores."))
    for lrc in lrcs:
        key = f"lrclib:{lrc.source.get('id')}"
        label = "LRCLIB · " + (lrc.source.get("artist") or "") + " · " + (lrc.source.get("title") or "Letra")
        if lrc.timingPrecision == "none":
            label += " · texto sin tiempos"
        duration = lrc.source.get("duration")
        options.append(option(key, label, lrc, playable=True, manualOnly=lrc.timingPrecision == "none",
            note=f"Tiempos originales del audio{(' · '+str(duration)+' s') if duration else ''}; pueden diferir del videoclip." if lrc.timingPrecision != "none" else "Texto sin tiempos. Disponible con control manual de líneas desde Admin."))
        for caption in captions:
            aligned = align_to_captions(lrc, caption)
            if not aligned:
                continue
            source = aligned.source
            kind = caption.source.get("kind", "automatic")
            key = f"aligned:{lrc.source.get('id')}:{kind}:{caption.language or 'und'}"
            coverage = round(source["confidence"]*100)
            adjusted = option(key, "LRCLIB + tiempos de YouTube · " + (lrc.source.get("title") or "Letra") + " · " + kind,
                aligned, note=f"{coverage}% de líneas localizadas · {source['omittedLines']} sin coincidencia" + (f" · desfase variable {source['shiftRangeMs']} ms" if source['shiftRangeMs'] is not None else " · tiempos tomados del video"),
                coverage=coverage, needsReview=source["confidence"] < .8 or source["wordCoverage"] < .55 or source["matchedLines"] < 3)
            options.append(adjusted)
            # A poorly identified track should not win merely because a chorus matches.
            if not adjusted["needsReview"] and lrc.source.get("confidence", 0) >= .62:
                aligned_options.append(adjusted)
    if aligned_options:
        selected = max(aligned_options, key=lambda row: row["coverage"])
        summary = "Texto de LRCLIB sincronizado con coincidencias de la transcripción del video."
    elif captions:
        selected = options[0]
        summary = "Se usan los tiempos de YouTube; no hubo ajuste de LRCLIB con cobertura suficiente."
    else:
        viable = sorted([row for row in options if row["key"].startswith("lrclib:")], key=lambda row: (row["lyrics"].get("timingPrecision") != "none", row["lyrics"]["source"].get("confidence", 0)), reverse=True)
        selected = viable[0] if viable else None
        summary = "Sólo LRCLIB: tiempos de audio sin verificar contra el videoclip." if selected else "No hay una coincidencia segura; revisá las alternativas o reintentá."
    conflict = bool(lrcs and captions and not aligned_options)
    return {"options": options, "defaultKey": selected["key"] if selected else None,
            "needsReview": conflict or not captions, "summary": summary, "errors": errors or []}


def discover_sources(title, artist, video_id):
    errors, results = [], {"lrclib": [], "youtube": []}
    # Both providers are needed even if LRCLIB succeeds. No audio/video download.
    with ThreadPoolExecutor(max_workers=2, thread_name_prefix="lyrics-source") as executor:
        futures = {"lrclib": executor.submit(lrclib_candidates, title, artist),
                   "youtube": executor.submit(youtube_caption_candidates, video_id)}
        for provider, future in futures.items():
            try:
                results[provider] = future.result()
            except Exception as exc:
                errors.append(f"{provider}: {exc}")
    return build_bundle(results["lrclib"], results["youtube"], errors)


def entry_bundle(entry):
    import json
    if entry.lyrics_bundle_json:
        return json.loads(entry.lyrics_bundle_json)
    if entry.lyrics_json:
        return {"options":[{"key":"legacy", "label":"Letra guardada anteriormente", "lyrics":json.loads(entry.lyrics_json),
                            "note":"Volvé a buscar para comparar con la transcripción de YouTube."}],
                "defaultKey":"legacy", "needsReview":True, "summary":"Fuente anterior sin comparar.", "errors":[]}
    return {"options":[], "defaultKey":None, "needsReview":True, "summary":"Buscá fuentes de letras.", "errors":[]}


def selected_option(bundle, mode):
    key = bundle.get("defaultKey") if mode == "auto" else mode
    return next((row for row in bundle["options"] if row["key"] == key), None)


def selection_summary(entry):
    bundle = entry_bundle(entry)
    chosen = selected_option(bundle, entry.lyrics_source_key)
    return {"mode":entry.lyrics_source_key, "selectedKey":chosen["key"] if chosen else None,
            "savedForVideo":bool(chosen and chosen.get('savedForVideo')),
            "label":chosen["label"] if chosen else "Sin fuente elegida",
            "needsReview":bundle["needsReview"], "summary":bundle["summary"],
            "optionsCount":len(bundle["options"])}
