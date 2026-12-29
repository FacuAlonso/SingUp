from app.lyrics import parse_lrc, normalized, candidate_score, parse_json3


def test_parses_lrc_and_sorts_segments():
    lyrics = parse_lrc("[00:10.50]second\n[00:02.000]first")
    assert [segment.text for segment in lyrics.segments] == ["first", "second"]
    assert lyrics.segments[0].startMs == 2000
    assert lyrics.segments[0].endMs == 10500


def test_title_cleanup_and_ranking_accepts_video_suffixes():
    assert normalized("Azul (Official Video) HD") == "azul"
    right = {"trackName":"Azul", "artistName":"Cristian Castro"}
    wrong = {"trackName":"Otra canción", "artistName":"Otro"}
    assert candidate_score(right, "Azul (Official Video)", "Cristian Castro") > .9
    assert candidate_score(wrong, "Azul", "Cristian Castro") < .62


def test_automatic_captions_keep_original_language_and_timing():
    result = parse_json3({"events":[{"tStartMs":2000,"dDurationMs":1600,"segs":[{"utf8":"Una "},{"utf8":"canción"}]}]}, "es")
    assert result.language == "es"
    assert result.segments[0].text == "Una canción"
    assert result.segments[0].startMs == 2000
    assert result.segments[0].endMs == 3600


def test_lrclib_keeps_apostrophe_and_strips_video_packaging(monkeypatch):
    import json
    from io import BytesIO
    from urllib.parse import parse_qs, urlparse
    from app import lyrics, main
    title, artist = main.title_parts("Pet Shop Boys - It's A Sin (Official Video) [HD REMASTERED]")
    assert (title, artist) == ("It's A Sin", "Pet Shop Boys")
    calls = []
    def response(request, **kwargs):
        params = parse_qs(urlparse(request.full_url).query)
        calls.append(params)
        found = [{"id": 1, "trackName": "It's a Sin", "artistName": "Pet Shop Boys", "syncedLyrics": "[00:01]First line\n[00:02]Second line"}] if params.get("track_name") == ["It's A Sin"] else []
        return BytesIO(json.dumps(found).encode())
    monkeypatch.setattr(lyrics, "urlopen", response)
    result = lyrics.lrclib_candidates(title, artist)
    assert result and result[0].source["confidence"] == 1
    assert calls[0]["track_name"] == ["It's A Sin"]
    assert lyrics.clean_title("What Have I Done (To Deserve This?) (Official Video)") == "What Have I Done (To Deserve This?)"


def test_manual_lrclib_search_does_not_filter_by_video_title_and_imports_plain(monkeypatch):
    import json
    from io import BytesIO
    from urllib.parse import parse_qs, urlparse
    from app import lyrics
    record={"id":123,"trackName":"A completely different title","artistName":"Artist","albumName":"Album","duration":220,"plainLyrics":"First line\nSecond line","syncedLyrics":None}
    calls=[]
    def response(request, **kwargs):
        calls.append(request.full_url)
        return BytesIO(json.dumps([record] if '/search?' in request.full_url else record).encode())
    monkeypatch.setattr(lyrics,'urlopen',response)
    results=lyrics.lrclib_text_search("Artist's Album")
    assert results[0]['id']==123 and results[0]['synced'] is False
    assert results[0]['preview']==['First line','Second line']
    assert parse_qs(urlparse(calls[0]).query)=={'q':["Artist's Album"]}
    imported=lyrics.lrclib_get(123)
    assert calls[-1].endswith('/api/get/123')
    assert imported.timingPrecision=='none' and len(imported.segments)==2
    assert imported.source['album']=='Album'


def test_eurovision_title_is_shortened_for_automatic_and_manual_lrclib(monkeypatch):
    import json
    from io import BytesIO
    from urllib.parse import parse_qs, urlparse
    from app import lyrics, main
    video_title='Nemo - The Code (LIVE) | Switzerland 🇨🇭| Winner of Eurovision 2024'
    track,artist=main.title_parts(video_title)
    calls=[]
    record={'id':42,'trackName':'The Code','artistName':'Nemo','syncedLyrics':'[00:01]First line'}
    def response(request,**kwargs):
        params=parse_qs(urlparse(request.full_url).query);calls.append(params)
        match=params.get('track_name')==['The Code'] or params.get('q')==['Nemo - The Code']
        return BytesIO(json.dumps([record] if match else []).encode())
    monkeypatch.setattr(lyrics,'urlopen',response)
    result=lyrics.lrclib_candidates(track,artist)
    assert result[0].source['confidence']==1 and calls==[{'track_name':['The Code'],'artist_name':['Nemo']}]
    calls.clear()
    assert lyrics.lrclib_text_search(video_title)[0]['id']==42
    assert calls==[{'q':['Nemo - The Code']}]


def test_shorter_fallback_keeps_meaningful_song_titles_as_first_choice(monkeypatch):
    import json
    from io import BytesIO
    from urllib.parse import parse_qs,urlparse
    from app import lyrics
    assert lyrics.lrclib_title_variants("What Have I Done (To Deserve This?) (Official Video)")==["What Have I Done (To Deserve This?)","What Have I Done"]
    assert lyrics.lrclib_title_variants("The Code (LIVE) Switzerland Eurovision 2024")==['The Code Switzerland Eurovision 2024','The Code']
    assert lyrics.lrclib_title_variants('The Code [Final performance] ｜ Eurovision')==['The Code']
    calls=[]
    def response(request,**kwargs):
        params=parse_qs(urlparse(request.full_url).query);calls.append(params)
        match=params.get('track_name')==['The Code'] or params.get('q')==['Nemo - The Code']
        return BytesIO(json.dumps([{'id':7,'trackName':'The Code','artistName':'Nemo','syncedLyrics':'[00:01]First'}] if match else []).encode())
    monkeypatch.setattr(lyrics,'urlopen',response)
    assert lyrics.lrclib_candidates('The Code (Winner of Eurovision 2024)','Nemo')[0].source['confidence']==1
    calls.clear()
    assert lyrics.lrclib_text_search('Nemo - The Code (Winner of Eurovision 2024)')[0]['id']==7
    assert len(calls)==2 and calls[-1]=={'q':['Nemo - The Code']}
