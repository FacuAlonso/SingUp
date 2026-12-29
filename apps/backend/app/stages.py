"""Each connected Stage is an equal rendering client of the server timeline."""
import time
from uuid import uuid4


class StageRegistry:
    def __init__(self):
        self.clients = {}
        self.music_epoch_ms = round(time.time() * 1000)

    def register(self, websocket):
        stage = {"id": str(uuid4()), "ready": False, "error": None,
                 "lastSeen": time.monotonic(), "positionMs": 0, "entryId": None, "revision": -1}
        self.clients[websocket] = stage
        return stage

    def available(self):
        return any(stage["ready"] and not stage["error"] for stage in self.clients.values())

    def media_ready(self, entry_id):
        return any(stage["ready"] and not stage["error"] and
                   (stage.get("engine") != "browser" or
                    (stage.get("mediaEntryId") == entry_id and stage.get("mediaReady")))
                   for stage in self.clients.values())

    def payload(self):
        return [{key: value for key, value in stage.items() if key != "lastSeen"}
                for stage in self.clients.values()]

    def expired(self):
        return [ws for ws, stage in self.clients.items() if time.monotonic() - stage["lastSeen"] > 8]
