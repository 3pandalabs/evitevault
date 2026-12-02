# Panda voiceover background music

One royalty-free MP3 per occasion category, named after the category slug
(the keys of `ANIMATED_BG_VARIANTS` in `src/plugins/r2.ts`):

    wedding.mp3  baby.mp3  birthday.mp3  festival.mp3  housewarming.mp3
    party.mp3  business.mp3  thanksgiving.mp3  christmas.mp3  newyear.mp3

`lib/pandaVoice/compose.ts` loops the track under the voiceover at low volume
(default 0.15), sidechain-ducked while the voice speaks. **A category with no
file here simply exports voice-only** — so this folder can fill up gradually.

Keep tracks short (15–60 s loops are fine — the mixer loops them), soft, and
actually royalty-free (CC0 / Pixabay-license or similar; keep the source URL
in a comment in the commit message for attribution checks).

The current ten tracks are the soundtracks of our own Muse-generated panda
clips (each category's `panda-1` original, loudnorm I=-18), so they match the
occasion's mood and carry no third-party license. Each is four passes of the
10 s source crossfaded 1 s into each other (~37 s), so the loop seam the
mixer's `-stream_loop` produces comes round a quarter as often.
