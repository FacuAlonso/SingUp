from app import config


def test_new_environment_names_take_precedence_without_losing_old_settings(monkeypatch):
    monkeypatch.delenv('SINGUP_ADMIN_PASSWORD', raising=False)
    monkeypatch.setenv('PARTYK_ADMIN_PASSWORD', 'old-secret')
    assert config.env('SINGUP_ADMIN_PASSWORD') == 'old-secret'
    monkeypatch.setenv('SINGUP_ADMIN_PASSWORD', 'new-secret')
    assert config.env('SINGUP_ADMIN_PASSWORD') == 'new-secret'


def test_existing_data_is_reused_without_replacing_it(monkeypatch,tmp_path):
    monkeypatch.setattr(config,'ROOT',tmp_path)
    (tmp_path/'data').mkdir()
    old=tmp_path/'data'/'partyk.db'
    old.write_text('existing party data')
    assert config.data_file('singup.db','partyk.db') == old
    assert old.read_text() == 'existing party data'
    current=tmp_path/'data'/'singup.db'
    current.write_text('new installation')
    assert config.data_file('singup.db','partyk.db') == current
