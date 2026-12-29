import json
import pytest
from app.contracts import NormalizedLyrics, LyricsSegment
from app.lyrics import parse_lrc, parse_json3, candidate_score
from app.lyrics_pipeline import align_to_captions, build_bundle, discover_sources
from app import lyrics_pipeline


LINES = ["Sube la estrella violeta", "Cruza despacio por el cielo",
         "Baila conmigo esta noche", "Vuelve mañana con el sol"]


def base():
    return parse_lrc("\n".join(f"[00:{10+i*4:02}]"+line for i,line in enumerate(LINES)),
                     source={"provider":"lrclib","id":42,"title":"Estrella","artist":"Caro","confidence":1})


def transcript(times=None, lines=None):
    times = times or [20000,24000,43000,47000]
    lines = lines or LINES
    return parse_json3({"events":[{"tStartMs":t,"dDurationMs":3000,"segs":[{"utf8":line}]}
                                  for t,line in zip(times,lines)]}, "es")


def test_clip_intro_and_middle_cut_have_independent_corrections():
    result = align_to_captions(base(), transcript())
    assert result is not None
    assert [row.startMs for row in result.segments] == [20000,24000,43000,47000]
    assert [row.text for row in result.segments] == LINES
    assert result.source["shiftRangeMs"] == 15000
    bundle = build_bundle([base()], [transcript()])
    assert bundle["defaultKey"].startswith("aligned:")
    assert not bundle["needsReview"]


def test_transcription_typos_keep_clean_lrclib_text():
    captions = transcript(lines=[line.replace("estrella","estraya").replace("mañana","maniana") for line in LINES])
    result = align_to_captions(base(), captions)
    assert [row.text for row in result.segments] == LINES
    assert result.segments[0].startMs == 20000


def test_repeated_chorus_keeps_monotonic_occurrences():
    repeat = LINES[:2] + LINES[2:] + LINES[:2]
    lrc = parse_lrc("\n".join(f"[00:{i*5:02}]"+line for i,line in enumerate(repeat)),
                    source={"id":2,"confidence":1})
    captions = transcript([10000,15000,30000,35000,50000,55000],repeat)
    result = align_to_captions(lrc,captions)
    assert [row.startMs for row in result.segments] == [10000,15000,30000,35000,50000,55000]


def test_missing_clip_verse_is_not_assigned_invented_timestamps():
    captions = transcript([20000,24000,47000], [LINES[0],LINES[1],LINES[3]])
    result = align_to_captions(base(),captions)
    assert [row.text for row in result.segments] == [LINES[0],LINES[1],LINES[3]]
    assert result.source["omittedLines"] == 1
    bundle = build_bundle([base()],[captions])
    assert bundle["defaultKey"].startswith("youtube:")
    assert bundle["needsReview"]
    assert any(row["key"].startswith("aligned:") for row in bundle["options"])


def test_unrelated_transcript_does_not_retime_lrclib():
    unrelated = transcript(lines=["El presentador habla del cumpleaños", "La cámara muestra la habitación",
                                 "Después cuenta una historia distinta","Termina aquí la entrevista"])
    assert align_to_captions(base(),unrelated) is None
    bundle = build_bundle([base()],[unrelated])
    assert bundle["needsReview"]
    assert len(bundle["options"]) == 2


def test_plain_lyrics_can_gain_video_timings_or_be_used_manually():
    plain = NormalizedLyrics(timingPrecision="none", source={"id":3,"confidence":1},
        segments=[LyricsSegment(id=str(i),startMs=0,endMs=0,text=line) for i,line in enumerate(LINES)])
    bundle = build_bundle([plain],[transcript()])
    assert bundle["defaultKey"].startswith("aligned:")
    assert next(row for row in bundle["options"] if row["key"]=="lrclib:3")["manualOnly"] is True
    assert build_bundle([plain],[])["defaultKey"] == "lrclib:3"


def test_long_clip_duration_does_not_exclude_album_lyrics():
    item = {"trackName":"Estrella","artistName":"Caro","duration":180}
    assert candidate_score(item,"Estrella (Official Video)","Caro",360) == 1


def test_both_providers_are_always_consulted_and_errors_are_independent(monkeypatch):
    calls=[]
    monkeypatch.setattr(lyrics_pipeline,"lrclib_candidates",lambda *args: calls.append("lrc") or [base()])
    monkeypatch.setattr(lyrics_pipeline,"youtube_caption_candidates",lambda *args: calls.append("youtube") or [transcript()])
    assert discover_sources("Estrella","Caro","abcdefghijk")["defaultKey"].startswith("aligned:")
    assert sorted(calls)==["lrc","youtube"]
    def failed(*args):
        raise RuntimeError("Provider offline")
    monkeypatch.setattr(lyrics_pipeline,"youtube_caption_candidates",failed)
    bundle=discover_sources("Estrella","Caro","abcdefghijk")
    assert bundle["defaultKey"]=="lrclib:42"
    assert bundle["errors"]==["youtube: Provider offline"]


def test_caption_word_offsets_are_retained_and_rolling_duplicates_removed():
    row={"tStartMs":10000,"dDurationMs":3000,"segs":[{"utf8":"Sube "},{"utf8":"la ","tOffsetMs":400},
                                               {"utf8":"estrella ","tOffsetMs":650},{"utf8":"violeta","tOffsetMs":1300}]}
    result=parse_json3({"events":[row,{**row,"tStartMs":10100}]},"es")
    assert len(result.segments)==1
    assert result.segments[0].words[2].startMs==10650


def test_original_auto_language_can_be_identified_from_caption_url(monkeypatch):
    import yt_dlp
    from app import lyrics
    info={"automatic_captions":{
        "en":[{"ext":"json3","url":"https://example.test/captions?lang=es&tlang=en"}],
        "es":[{"ext":"json3","url":"https://example.test/captions?lang=es&kind=asr"}],
    }, "subtitles":{}, "language":None}
    class Downloader:
        def __init__(self,*args,**kwargs): pass
        def __enter__(self): return self
        def __exit__(self,*args): pass
        def extract_info(self,*args,**kwargs): return info
    class Response:
        def __enter__(self): return self
        def __exit__(self,*args): pass
        def read(self,*args): return json.dumps({"events":[{"tStartMs":1000,"dDurationMs":3000,"segs":[{"utf8":LINES[0]}]}]}).encode()
    urls=[]
    monkeypatch.setattr(yt_dlp,"YoutubeDL",Downloader)
    monkeypatch.setattr(lyrics,"urlopen",lambda request,**kwargs:urls.append(request.full_url) or Response())
    result=lyrics.youtube_caption_candidates("abcdefghijk")
    assert len(result)==1 and result[0].language=="es"
    assert result[0].source["kind"]=="automatic"
    assert all("tlang=" not in url for url in urls)
