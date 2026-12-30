import json
from fastapi.testclient import TestClient
from app import main, youtube
from app.models import StageSettings
from test_playback import db_factory


def test_mode_changes_query_ranking_and_cache_without_mixing_results(db_factory, monkeypatch):
    rows = [
        {"videoId": "fanvideo000", "title": "Artist - Song", "channel": "Fan"},
        {"videoId": "karaoke0000", "title": "Artist - Song (Karaoke)", "channel": "Karaoke", "channelVerified": True},
        {"videoId": "official000", "title": "Artist - Song", "channel": "ArtistVEVO"},
    ]
    calls = []
    def provider(query, limit, mode="official"):
        calls.append((query, mode))
        return rows
    monkeypatch.setattr(main, "search_videos", provider)
    with TestClient(main.app) as client:
        headers = {"Authorization": "Bearer " + main.issue_token()}
        assert client.get('/api/search', params={'query': 'Artist Song'}).json()[0]['videoId'] == 'official000'
        assert client.patch('/api/stage-settings', headers=headers, json={'searchMode': 'karaoke', 'showQrDuringSongs': True}).status_code == 200
        assert client.get('/api/search', params={'query': 'Artist Song'}).json()[0]['videoId'] == 'karaoke0000'
        assert calls[-1] == ('Artist Song karaoke', 'karaoke')
        assert client.patch('/api/stage-settings', headers=headers, json={'searchMode': 'relevance'}).status_code == 200
        assert [r['videoId'] for r in client.get('/api/search', params={'query': 'Artist Song'}).json()] == [r['videoId'] for r in rows]
        assert client.get('/api/state').json()['stage']['showQrDuringSongs']
        assert client.patch('/api/stage-settings', headers=headers, json={'searchMode': 'official'}).status_code == 200
        assert client.get('/api/search', params={'query': 'Artist Song'}).json()[0]['videoId'] == 'official000'
        assert len(calls) == 3
        assert client.patch('/api/stage-settings', headers=headers, json={'searchMode': 'unknown'}).status_code == 422
        assert client.patch('/api/stage-settings', json={'showQrDuringSongs': False}).status_code == 401
    with db_factory() as db:
        assert json.loads(db.get(StageSettings, 1).config_json)['showQrDuringSongs'] is True


def test_karaoke_metadata_keeps_song_and_artist_for_lyrics():
    for title in ['Artist - Song (Karaoke Version)', 'Artist - Song - Instrumental', 'Karaoke - Artist - Song', 'Artist - Song [Sin voz]', 'Artist - Song - Sin voz', 'Artist - Song - Sin voces']:
        assert main.title_parts(title) == ('Song', 'Artist')
    assert youtube.search_query('Song karaoke', 'karaoke') == 'Song karaoke'
    assert youtube.search_query('Song', 'relevance') == 'Song'
    rows = [{'videoId': 'a', 'title': 'Song', 'channel': 'Fan'}, {'videoId': 'b', 'title': 'Song', 'channel': 'ArtistVEVO'}]
    assert youtube.rank_results(rows + rows, 'relevance') == rows


def test_each_search_can_choose_a_mode_without_changing_the_party(db_factory, monkeypatch):
    calls = []
    def provider(query, limit, mode="official"):
        calls.append((query, mode))
        return [{"videoId": "testvideo00", "title": mode, "channel": "Test"}]
    monkeypatch.setattr(main, "search_videos", provider)
    with TestClient(main.app) as client:
        for mode in ["karaoke", "official", "relevance", "karaoke"]:
            response = client.get('/api/search', params={'query': 'Artist Song', 'mode': mode})
            assert response.status_code == 200
            assert response.json()[0]['title'] == mode
        assert calls == [('Artist Song karaoke', 'karaoke'), ('Artist Song', 'official'), ('Artist Song', 'relevance')]
        assert client.get('/api/state').json()['stage']['searchMode'] == 'official'
        assert client.get('/api/search', params={'query': 'Artist Song', 'mode': 'bad'}).status_code == 422
