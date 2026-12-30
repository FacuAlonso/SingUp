from pathlib import Path
from unittest.mock import Mock

import desktop
from app import config
from app.local_stage import LocalStage


def test_portable_data_follows_executable_not_working_directory(monkeypatch, tmp_path):
    monkeypatch.setattr(desktop.sys, "frozen", True, raising=False)
    monkeypatch.setattr(desktop.sys, "executable", str(tmp_path / "SingUp.exe"))
    (tmp_path / "portable.txt").touch()
    assert desktop.default_data_dir() == tmp_path / "SingUp-data"


def test_new_portable_app_reuses_previous_party_without_copying(monkeypatch, tmp_path):
    current = tmp_path / 'SingUp'
    legacy = tmp_path / 'SingUp-Light/SingUp-data'
    current.mkdir(); legacy.mkdir(parents=True)
    (current / 'portable.txt').touch()
    (legacy / 'singup.db').write_bytes(b'party fixture')
    monkeypatch.setattr(desktop.sys, 'frozen', True, raising=False)
    monkeypatch.setattr(desktop.sys, 'executable', str(current / 'SingUp.exe'))
    assert desktop.default_data_dir() == legacy
    assert (legacy / 'singup.db').read_bytes() == b'party fixture'
    assert not (current / 'SingUp-data').exists()


def test_empty_new_data_folder_does_not_mask_previous_installation(tmp_path):
    current, legacy = tmp_path / 'SingUp', tmp_path / 'SingUp-Light'
    current.mkdir(); legacy.mkdir()
    (legacy / '.env').write_text('fixture')
    assert desktop.existing_data_dir(current, legacy) == legacy
    (current / 'singup.db').write_bytes(b'new party fixture')
    assert desktop.existing_data_dir(current, legacy) == current


def test_macos_keeps_existing_light_data_and_new_installs_use_singup(monkeypatch, tmp_path):
    monkeypatch.setattr(desktop.sys, 'platform', 'darwin')
    monkeypatch.setattr(desktop.sys, 'frozen', False, raising=False)
    monkeypatch.setattr(desktop, 'resource_root', lambda: tmp_path / 'source')
    monkeypatch.setattr(desktop.Path, 'home', lambda: tmp_path)
    base = tmp_path / 'Library/Application Support'
    assert desktop.default_data_dir() == base / 'SingUp'
    legacy = base / 'SingUp-Light'; legacy.mkdir(parents=True)
    (legacy / 'singup.db').write_bytes(b'mac party fixture')
    assert desktop.default_data_dir() == legacy


def test_windows_keeps_existing_light_data_and_new_installs_use_singup(monkeypatch, tmp_path):
    monkeypatch.setattr(desktop.sys, 'platform', 'win32')
    monkeypatch.setattr(desktop.sys, 'frozen', False, raising=False)
    monkeypatch.setattr(desktop, 'resource_root', lambda: tmp_path / 'source')
    monkeypatch.setenv('LOCALAPPDATA', str(tmp_path))
    assert desktop.default_data_dir() == tmp_path / 'SingUp'
    legacy = tmp_path / 'SingUp-Light'; legacy.mkdir()
    (legacy / '.env').write_text('fixture')
    assert desktop.default_data_dir() == legacy


def test_user_data_override_keeps_profiles_and_database_outside_bundle(monkeypatch, tmp_path):
    monkeypatch.setenv("SINGUP_DATA_DIR", str(tmp_path))
    assert config.data_file("singup.db", "partyk.db") == tmp_path / "singup.db"
    (tmp_path / "partyk.db").touch()
    assert config.data_file("singup.db", "partyk.db") == tmp_path / "partyk.db"


def test_local_stage_reuses_process_without_launching_duplicate(tmp_path):
    stage = LocalStage(tmp_path, tmp_path)
    stage.process = Mock()
    stage.process.poll.return_value = None
    assert stage.open() == {"ok": True, "alreadyOpen": True}


def test_stage_command_uses_local_server_and_private_data(monkeypatch, tmp_path):
    from app import local_stage as module
    monkeypatch.setattr(module, "find_browser", lambda: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome")
    monkeypatch.setattr(module.shutil, "which", lambda _: "/runtime/node")
    process = Mock()
    process.poll.return_value = None
    spawn = Mock(return_value=process)
    monkeypatch.setattr(module.subprocess, "Popen", spawn)
    stage = LocalStage(tmp_path / "bundle", tmp_path / "user data", 8020)
    stage.open()
    command = spawn.call_args.args[0]
    assert command[command.index("--server") + 1] == "http://127.0.0.1:8020"
    assert command[command.index("--data-dir") + 1] == str(tmp_path / "user data")
    stage.close()
    process.stdin.write.assert_called_once_with(b"quit\n")
    process.wait.assert_called_once_with(timeout=4)
    assert not stage.children
