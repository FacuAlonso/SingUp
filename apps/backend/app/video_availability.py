"""Short-lived metadata cache. Playback failures never restrict future requests."""
import json
import threading
import time
from fastapi import HTTPException
from .models import VideoAvailability
from .youtube import lookup_video

_locks = [threading.Lock() for _ in range(32)]


def check(factory, video_id):
    with _locks[hash(video_id) % len(_locks)]:
        with factory() as db:
            row = db.get(VideoAvailability, video_id)
            if row and not row.blocked and row.checked_at > time.time() - 1800 and row.metadata_json != "{}":
                return json.loads(row.metadata_json)
        try:
            video = lookup_video(video_id)
        except Exception:
            # The signed-in desktop browser can still play a video whose public
            # metadata endpoint is temporarily unavailable or requires a session.
            return {"videoId": video_id, "url": f"https://www.youtube.com/watch?v={video_id}",
                    "title": "Canción de YouTube", "channel": "YouTube",
                    "thumbnail": f"https://i.ytimg.com/vi/{video_id}/hqdefault.jpg"}
        with factory() as db:
            db.merge(VideoAvailability(youtube_id=video_id, blocked=False, title=video["title"],
                metadata_json=json.dumps(video), checked_at=time.time()))
            db.commit()
        return video
