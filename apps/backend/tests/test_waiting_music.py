import hashlib
import shutil
import subprocess
import wave
import pytest
from app.waiting_music import WaitingMusicLibrary, ffmpeg_executable


@pytest.fixture
def audio(tmp_path):
    source=tmp_path/"source.wav"
    with wave.open(str(source),"wb") as out:
        out.setnchannels(1);out.setsampwidth(2);out.setframerate(16000)
        out.writeframes(b"\0\0"*16000)
    return source


def encode(source, output):
    subprocess.run([ffmpeg_executable(),"-nostdin","-hide_banner","-loglevel","error",
                    "-y","-threads","1","-i",str(source),"-threads","1",str(output)],
                    check=True,capture_output=True)


@pytest.mark.parametrize("extension",[".mp3",".wav",".flac",".m4a",".ogg",".opus",".wma",".aiff"])
def test_common_formats_are_served_as_browser_audio_and_originals_preserved(tmp_path,audio,extension):
    folder=tmp_path/"waiting-music";folder.mkdir()
    source=folder/("Tema de prueba"+extension)
    if extension==".wav":shutil.copyfile(audio,source)
    else:encode(audio,source)
    original=hashlib.sha256(source.read_bytes()).hexdigest()
    library=WaitingMusicLibrary(folder,tmp_path/"cache");library.start();library.refresh()
    state=library.payload()
    assert not state["errors"] and len(state["tracks"])==1
    track=state["tracks"][0]
    assert track["durationMs"]>900
    assert library.file(track["id"]).suffix==".mp3"
    assert track["converted"]==(extension!=".mp3")
    assert hashlib.sha256(source.read_bytes()).hexdigest()==original
    cached=WaitingMusicLibrary(folder,tmp_path/"cache");cached.start()
    cached._run=lambda *args,**kwargs:pytest.fail("Unchanged audio should use cache")
    cached.refresh()
    assert cached.payload()["tracks"]==state["tracks"]


def test_recursive_playlist_refresh_preserves_current_position_and_skips_bad_files(tmp_path,audio,monkeypatch):
    # A one-second fixture can end while FFmpeg runs on a busy CI machine.
    # Test preserving the cursor independently of conversion wall-clock time.
    from types import SimpleNamespace
    monkeypatch.setattr("app.waiting_music.time", SimpleNamespace(time=lambda:1000.0))
    folder=tmp_path/"waiting-music";(folder/"subcarpeta").mkdir(parents=True)
    encode(audio,folder/"B.mp3")
    encode(audio,folder/"subcarpeta"/"C.MP3")
    (folder/"rota.wav").write_bytes(b"not audio")
    (folder/"LEEME.txt").write_text("No es música")
    library=WaitingMusicLibrary(folder,tmp_path/"cache");library.start();library.refresh()
    before=library.payload()
    assert [row["file"] for row in before["tracks"]]==["B.mp3","subcarpeta/C.MP3"]
    assert len(before["errors"])==1 and before["errors"][0]["file"]=="rota.wav"
    current=before["tracks"][0]
    library.epoch_ms-=300
    encode(audio,folder/"A.mp3");library.refresh()
    state=library.payload()
    selected,pos=library.current(state["tracks"],state["epochMs"],1000000)
    assert selected["id"]==current["id"] and pos>=300
    (folder/"B.mp3").unlink();library.refresh()
    assert library.file(current["id"]) is None
    assert [row["file"] for row in library.payload()["tracks"]]==["A.mp3","subcarpeta/C.MP3"]
    assert library.file("../../outside") is None


def test_empty_folder_and_playlist_boundaries(tmp_path):
    library=WaitingMusicLibrary(tmp_path/"waiting-music",tmp_path/"cache")
    library.start();library.refresh()
    assert library.payload()["tracks"]==[]
    rows=[{"id":"a","durationMs":1000},{"id":"b","durationMs":2000}]
    assert library.current(rows,10000,10999)==(rows[0],999)
    assert library.current(rows,10000,11000)==(rows[1],0)
    assert library.current(rows,10000,13000)==(rows[0],0)


def test_music_clock_freezes_during_the_song_and_resumes_without_skipping(tmp_path,monkeypatch):
    from app import waiting_music
    library=WaitingMusicLibrary(tmp_path/"waiting",tmp_path/"cache")
    library.epoch_ms=10000
    monkeypatch.setattr(waiting_music.time,"time",lambda:12)
    library.set_active(False)
    assert library.payload()["frozenAtMs"]==12000
    monkeypatch.setattr(waiting_music.time,"time",lambda:30)
    library.set_active(True)
    assert library.payload()["epochMs"]==28000
    assert library.payload()["frozenAtMs"] is None
