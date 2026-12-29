from app.youtube import extract_video_id


def test_extracts_youtube_id():
    assert extract_video_id("https://youtu.be/dQw4w9WgXcQ?t=1") == "dQw4w9WgXcQ"
    assert extract_video_id("not a valid video") is None
