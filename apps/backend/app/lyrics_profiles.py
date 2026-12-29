"""Permanent operator choices keyed by video, independent of party and queue history."""
import json
from .models import VideoLyricsProfile
from .lyrics_pipeline import entry_bundle, selected_option


def save_profile(db, entry):
    bundle = entry_bundle(entry)
    chosen = selected_option(bundle, entry.lyrics_source_key)
    if not chosen or not json.loads(entry.lyrics_json or '{}').get('segments'):
        return False
    chosen['savedForVideo'] = True
    entry.lyrics_bundle_json = json.dumps(bundle)
    profile = db.get(VideoLyricsProfile, entry.youtube_id)
    if profile is None:
        profile = VideoLyricsProfile(youtube_id=entry.youtube_id)
        db.add(profile)
    profile.lyrics_json = entry.lyrics_json
    profile.bundle_json = entry.lyrics_bundle_json
    profile.source_key = chosen['key']
    profile.offset_ms = entry.lyrics_offset_ms
    profile.mode = entry.lyrics_mode
    profile.preset = None
    return True


def restore_profile(db, entry):
    profile = db.get(VideoLyricsProfile, entry.youtube_id)
    if not profile or not json.loads(profile.lyrics_json).get('segments'):
        return False
    bundle = json.loads(profile.bundle_json or '{}')
    bundle.setdefault('options', [])
    chosen = selected_option(bundle, profile.source_key)
    if not chosen:
        chosen = {'key':'saved-video', 'label':'Letra guardada para este video',
                  'lyrics':json.loads(profile.lyrics_json), 'playable':True}
        bundle['options'].append(chosen)
    chosen['savedForVideo'] = True
    bundle.update(defaultKey=chosen['key'], needsReview=False,
                  summary='Fuente y sincronización guardadas para este video.', errors=[])
    entry.lyrics_bundle_json = json.dumps(bundle)
    entry.lyrics_json = profile.lyrics_json
    entry.lyrics_source_key = chosen['key']
    entry.lyrics_offset_ms = profile.offset_ms
    entry.lyrics_mode = profile.mode
    entry.lyrics_preset = None
    entry.lyrics_line = -1
    entry.preparation_status = 'READY_WITH_LYRICS'
    entry.preparation_message = 'Letra y sincronización guardadas para este video'
    return True
