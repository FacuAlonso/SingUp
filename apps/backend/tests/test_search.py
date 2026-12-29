from app.main import normalized_search_query
from app import main, youtube
from fastapi.testclient import TestClient
from test_playback import db_factory


def test_search_cache_key_normalizes_spacing_and_case():
    assert normalized_search_query("  Azul   de  Cristian  ") == "azul de cristian"


def test_expansion_shares_ranked_cache_and_keeps_channel_signals_ahead_of_titles(db_factory, monkeypatch):
    calls=[]
    def provider(query,limit,mode="official"):
        calls.append((query,limit))
        return [{"videoId":f"video{i:06d}","title":"Official Video" if i==0 else "Song", "channel":"Artist" if i==19 else "Fan uploads", "channelVerified":i==19,"url":f"https://youtu.be/video{i:06d}","thumbnail":"test"} for i in range(limit)]
    monkeypatch.setattr(main,'search_videos',provider)
    with TestClient(main.app) as client:
        first=client.get('/api/search',params={'query':' Some SONG '}).json()
        assert len(first)==10 and first[0]['channelVerified']
        expanded=client.get('/api/search',params={'query':'some   song','limit':20}).json()
        assert len(expanded)==20 and len(calls)==1
        assert {video['videoId'] for video in first}<={video['videoId'] for video in expanded}
        assert len(client.get('/api/search',params={'query':'Some song','limit':30}).json())==30
        assert len(calls)==2 and [count for _,count in calls]==[20,40]
        assert len(client.get('/api/search',params={'query':'Some song','limit':40}).json())==40
        assert len(calls)==2
        for count in [0,9,101]:
            assert client.get('/api/search',params={'query':'Some song','limit':count}).status_code==422
        assert client.get('/api/search',params={'query':'x'*501}).status_code==422


def test_official_ranking_deduplicates_and_does_not_trust_video_title():
    videos=[{'videoId':'fan','channel':'Fan account','title':'OFFICIAL MUSIC VIDEO'},
            {'videoId':'vevo','channel':'ArtistVEVO'}, {'videoId':'verified','channel':'Artist','channelVerified':True},
            {'videoId':'topic','channel':'Artist - Topic'}, {'videoId':'vevo','channel':'ArtistVEVO'}]
    assert [video['videoId'] for video in youtube.prioritize_official(videos)]==['verified','vevo','topic','fan']


def test_ytdlp_search_expands_metadata_only_and_preserves_verified_signal(monkeypatch):
    import sys
    from types import SimpleNamespace
    seen=[]
    class Downloader:
        def __init__(self,options):
            assert options['skip_download'] and options['extract_flat']
        def __enter__(self):return self
        def __exit__(self,*args):pass
        def extract_info(self,query,download):
            seen.append((query,download))
            return {'entries':[{'id':'abcdefghijk','title':'Song','channel':'Fan'}, {'id':'lmnopqrstuv','channel':'Artist','channel_is_verified':True}]}
    monkeypatch.setitem(sys.modules,'yt_dlp',SimpleNamespace(YoutubeDL=Downloader))
    result=youtube.yt_dlp_search('Artist',40)
    assert seen==[('ytsearch40:Artist',False)]
    assert result[0]['videoId']=='lmnopqrstuv' and result[0]['channelVerified']


def test_api_expansion_follows_page_tokens(monkeypatch):
    from urllib.parse import parse_qs,urlparse
    monkeypatch.setenv('SINGUP_SEARCH_BACKEND','api');monkeypatch.setenv('YOUTUBE_API_KEY','test')
    calls=[]
    def response(url):
        params=parse_qs(urlparse(url).query);calls.append(params)
        count=int(params['maxResults'][0]);start=50 if 'pageToken' in params else 0
        return {'items':[{'id':{'videoId':f'video{i:06d}'},'snippet':{'title':'Song','channelTitle':'ArtistVEVO','thumbnails':{'high':{'url':'image'}}}} for i in range(start,start+count)],'nextPageToken':'next' if start==0 else None}
    monkeypatch.setattr(youtube,'_get_json',response)
    assert len(youtube.search_videos('Artist',60))==60
    assert calls[0]['maxResults']==['50'] and calls[1]['pageToken']==['next'] and calls[1]['maxResults']==['10']
