# When all 5 motors are busy: which note gives way?

Background for the "Rotate" arrangement profiles (`esp8266_player/web/profiles.js`). A song often
has more than 5 notes sounding at once. The converter must then either skip the new note or stop
("steal") one that is playing. Each motor is one voice, and unlike a piano string a motor note
does **not fade**: it stays at full loudness until it stops. Research of 2026-10-08, summarised.

## What a piano does

- A piano note fades in two stages: a fast drop (the "prompt sound", about 8 dB/s in the middle
  register), then a slow tail (under ~2 dB/s) ([Weinreich, KTH lecture](https://www.speech.kth.se/music/5_lectures/weinreic/weinreic.html)).
- Low notes ring far longer than high ones: up to ~20 s in the bass, under ~1 s at the very top
  ([Fletcher et al., JASA](https://pubs.aip.org/asa/jasa/article/32/11_Supplement/1493/742559/Decay-Characteristics-of-Piano-Tones));
  the top octave and a half has no dampers at all because those strings die away by themselves.
  Neighbouring keys can differ a lot ([Wogram, KTH](https://www.speech.kth.se/music/5_lectures/wogram/decay.html)).
- So a long written piano note is only loud at its start; much of a held chord has faded when the
  next notes come. Many long notes only last because of the sustain pedal.

## What listeners notice

- Note starts are timed far more precisely by the ear than note ends (~1 ms vs 5–10 ms), and
  fading notes sound shorter than they are ([Siedenburg 2019](https://www.uni-oldenburg.de/f/6/dept/mediphysik/ag/musik-wahrnehmung/siedenburg2019transients.pdf), [Grassi](https://psychologie.lw.uni-leipzig.de/fechner/generalinfo/PDFs/MGrassi.pdf)).
- Tunes are recognised mainly by their pitches; changes in the top voice are noticed most
  ([high-voice superiority, Trainor lab](https://trainorlab.mcmaster.ca/publications/pdfs/High%20voice%20superiority%20effect%20Hearing%20Research%202014.pdf)).
- On instruments without decay (organ), players deliberately shorten repeated and long notes to
  keep the music clear ([BYU organ tutor](https://organ.byu.edu/organtutor/general_concepts/touch/legato/page4.htm)).

## What synthesizers do when they run out of voices

- **Oldest first** is the common default: Dexed, Surge XT, Mutable Instruments ([Dexed](https://raw.githubusercontent.com/asb2m10/dexed/master/Source/PluginProcessor.cpp), [Surge](https://raw.githubusercontent.com/surge-synthesizer/surge/main/src/common/SurgeSynthesizer.cpp)).
  On a synth the oldest note has mostly faded; on a motor it has not.
- **JUCE** re-uses a voice already playing the same pitch, then steals the oldest, but protects
  the highest and lowest sounding notes ([JUCE Synthesiser](https://raw.githubusercontent.com/juce-framework/JUCE/master/modules/juce_audio_basics/synthesisers/juce_Synthesiser.cpp)).
- **FluidSynth** scores every voice and kills the lowest score; very young voices (e.g. the rest
  of a chord just struck) are almost never stolen ([fluid_voice.c](https://raw.githubusercontent.com/FluidSynth/fluidsynth/master/src/synth/fluid_voice.c)).
- **miditones** (MIDI to Arduino tones) never steals: extra notes are skipped and counted
  ([miditones.c](https://raw.githubusercontent.com/LenShustek/miditones/master/miditones.c)).

No study measures directly whether a missing new note or a shortened old note sounds worse.

## The four Rotate profiles

| Profile | When all 5 are busy |
|---|---|
| Rotate · never cut | skip the new note (as miditones) |
| Rotate · cut the longest playing | stop the oldest playing note (as most synths) |
| Rotate · cut the shortest | stop the note with the least time left |
| Rotate · natural (piano-like) | the rules below |

"Natural" combines the findings (the numbers are starting points, to be tuned by ear):

1. If a motor finishes within 40 ms, the new note waits for it (starts slightly late) instead of
   anything being stopped or skipped.
2. A note younger than 150 ms is never stopped, nor a note of the same chord.
3. A new note shorter than 60 ms never stops a playing note.
4. The same pitch already playing is struck again on its motor.
5. The highest (melody) and lowest (bass) playing notes are kept until they have played 1.5 s
   or 75 % of their written length.
6. Of the rest, the note a piano would have let fade the most stops: time played divided by a
   piano-like fade time of its pitch (about 2.5 s around middle C, twice as long two octaves
   lower, half as long two octaves higher).

## A reference video: a stepper guitar with 5 motors

Analysed on 2026-10-08 (sound and frames of a 38 s clip of 5 NEMA 17 motors on a guitar body):

- The motors **turn** while a note plays (one direction per note, fast for high notes) and
  stand still between notes, the same principle as this player.
- Notes are mostly **short and separate**: about 0.13–0.2 s, a new note or chord every ~0.32 s,
  silence about half the time, and more than 5 notes at once only ~6 % of the time. A few
  notes last 0.5–0.9 s. Each note swells in for ~0.05–0.1 s and dies away; the guitar body
  rings on briefly after it.
- Mostly motors 1–3 play; 4 and 5 rarely move (first-free-motor assignment).

From this come three note-length styles: **plucked** (every note at most 0.22 s),
**detached** (60 % of the written length, at most 1.2 s) and **fading** (as written, but no
longer than a piano-like fade time for its pitch, ~1.2 s around middle C).

The full notes with all sources are kept locally in `research_notes/Note stealing research/`.
