"""Keep pasted text intact and offer separately reviewable caption alignments."""
import hashlib
from uuid import uuid4
from .contracts import LyricsSegment, NormalizedLyrics
from .lyrics import parse_lrc
from .lyrics_pipeline import align_to_captions, option


def pasted_options(text, captions):
    text = text.strip()
    lines = [line.strip() for line in text.splitlines() if line.strip()]
    if not lines or len(lines) > 500:
        raise ValueError("Pegá entre 1 y 500 líneas de letra.")
    key = "pasted:" + hashlib.sha256(text.encode()).hexdigest()[:20]
    source = {"provider": "pasted", "title": "Letra pegada"}
    base = parse_lrc(text, source=source)
    if not base.segments:
        base = NormalizedLyrics(timingPrecision="none", source=source, segments=[
            LyricsSegment(id=str(uuid4()), text=line, startMs=0, endMs=0) for line in lines])
    options = [option(key, "Letra pegada · original", base, manualImport=True,
                      manualOnly=base.timingPrecision == "none", playable=True,
                      note="Texto completo conservado. Sin tiempos: usá control manual." if base.timingPrecision == "none" else "Tiempos del LRC pegado; revisá el desfase.")]
    for index, caption in enumerate(captions):
        aligned = align_to_captions(base, caption)
        if not aligned:
            continue
        aligned.source.update(provider="pasted+youtube", title="Letra pegada")
        coverage = round(aligned.source["confidence"] * 100)
        omitted = aligned.source["omittedLines"]
        options.append(option(f"{key}:youtube:{index}", f"Letra pegada + YouTube · {coverage}% · {caption.language or 'und'}", aligned,
                              manualImport=True, playable=True, needsReview=True, coverage=coverage,
                              note=f"{coverage}% de líneas localizadas; {omitted} sin coincidencia. Revisá los tiempos antes de aplicar. El original completo sigue disponible."))
    return options
