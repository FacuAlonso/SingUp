from pathlib import Path
from app import config
from app.waiting_music import WaitingMusicLibrary


def test_source_music_next_to_app_and_legacy_data_folder(monkeypatch, tmp_path):
    monkeypatch.delenv('SINGUP_WAITING_MUSIC_DIR', raising=False)
    monkeypatch.delenv('PARTYK_WAITING_MUSIC_DIR', raising=False)
    monkeypatch.setattr(config.sys, 'frozen', False, raising=False)
    monkeypatch.setattr(config, 'ROOT', tmp_path / 'app')
    monkeypatch.setenv('SINGUP_DATA_DIR', str(tmp_path / 'data'))
    assert config.waiting_music_dirs() == (tmp_path / 'app/waiting-music', tmp_path / 'data/waiting-music')


def test_portable_music_uses_executable_folder_not_internal_resources(monkeypatch, tmp_path):
    monkeypatch.delenv('SINGUP_WAITING_MUSIC_DIR', raising=False)
    monkeypatch.setattr(config.sys, 'frozen', True, raising=False)
    monkeypatch.setattr(config.sys, 'platform', 'win32')
    monkeypatch.setattr(config.sys, 'executable', str(tmp_path / 'portable/SingUp.exe'))
    monkeypatch.setattr(config, 'ROOT', tmp_path / 'portable/_internal')
    monkeypatch.setenv('SINGUP_DATA_DIR', str(tmp_path / 'portable/SingUp-data'))
    folders = config.waiting_music_dirs()
    assert folders[0] == tmp_path / 'portable/waiting-music'
    assert tmp_path / 'portable/SingUp-data/waiting-music' in folders


def test_explicit_music_folder_is_exclusive(monkeypatch, tmp_path):
    monkeypatch.setenv('SINGUP_WAITING_MUSIC_DIR', str(tmp_path))
    assert config.waiting_music_dirs() == (tmp_path,)


def test_local_portable_build_keeps_project_music_visible(monkeypatch, tmp_path):
    monkeypatch.delenv('SINGUP_WAITING_MUSIC_DIR', raising=False)
    monkeypatch.setattr(config.sys, 'frozen', True, raising=False)
    monkeypatch.setattr(config.sys, 'platform', 'win32')
    monkeypatch.setattr(config.sys, 'executable', str(tmp_path / 'dist/SingUp/SingUp.exe'))
    monkeypatch.setattr(config, 'ROOT', tmp_path / 'dist/SingUp/_internal')
    monkeypatch.setenv('SINGUP_DATA_DIR', str(tmp_path / 'data'))
    (tmp_path / 'desktop.py').touch()
    assert tmp_path / 'waiting-music' in config.waiting_music_dirs()


def test_music_is_discovered_in_both_locations_and_later_added_folder(tmp_path, monkeypatch):
    app_music, data_music = tmp_path / 'app/waiting-music', tmp_path / 'data/waiting-music'
    library = WaitingMusicLibrary(app_music, tmp_path / 'cache', [data_music, app_music])
    library.start()
    first = app_music / 'first.mp3';first.write_bytes(b'fixture')
    def prepare(file, signature):
        identity = str(len(library._files))
        library._files[identity] = file
        return dict(id=identity, file=library._relative(file), title=file.stem, durationMs=60000, url='/test', converted=False)
    monkeypatch.setattr(library, '_prepare', prepare)
    library.refresh()
    assert len(library.tracks) == 1
    data_music.mkdir(parents=True)
    second = data_music / 'second.mp3';second.write_bytes(b'fixture')
    library.refresh()
    assert len(library.tracks) == 2
    assert {library.file(row['id']) for row in library.tracks} == {first, second}
    assert library.file('../../outside') is None
    assert first.read_bytes() == second.read_bytes() == b'fixture'


def test_user_music_overrides_bundled_defaults_without_duplicate_tracks(tmp_path, monkeypatch):
    user, bundled = tmp_path / 'user', tmp_path / 'bundle/waiting-music'
    user.mkdir(); bundled.mkdir(parents=True)
    original = user / 'same.mp3'; default = bundled / 'same.mp3'
    original.write_bytes(b'user fixture'); default.write_bytes(b'default fixture')
    library = WaitingMusicLibrary(user, tmp_path / 'cache', [bundled])
    prepared = []
    def prepare(file, signature):
        prepared.append(file)
        identity = str(len(prepared)); library._files[identity] = file
        return dict(id=identity, file=library._relative(file), title=file.stem, durationMs=60000, url='/test', converted=False)
    monkeypatch.setattr(library, '_prepare', prepare)
    library.refresh()
    assert prepared == [original] and len(library.tracks) == 1
    assert original.read_bytes() == b'user fixture'
    assert default.read_bytes() == b'default fixture'
    original.unlink()
    library.refresh()
    assert prepared == [original, default] and len(library.tracks) == 1


def test_renamed_portable_app_keeps_the_previous_music_location(monkeypatch, tmp_path):
    current = tmp_path / 'SingUp'
    legacy = tmp_path / 'SingUp-Light'
    monkeypatch.delenv('SINGUP_WAITING_MUSIC_DIR', raising=False)
    monkeypatch.setattr(config.sys, 'frozen', True, raising=False)
    monkeypatch.setattr(config.sys, 'platform', 'win32')
    monkeypatch.setattr(config.sys, 'executable', str(current / 'SingUp.exe'))
    monkeypatch.setattr(config, 'ROOT', current / '_internal')
    monkeypatch.setenv('SINGUP_DATA_DIR', str(legacy / 'SingUp-data'))
    folders = config.waiting_music_dirs()
    assert folders[0] == legacy / 'waiting-music'
    assert current / 'waiting-music' in folders
