// Arrangement profiles: the ways a MIDI file can be turned into notes for the 5 motors.
// "Compare all profiles" in the Convert card adds one copy of the song per profile, so they can
// be compared by ear. The one the card starts with is SETTINGS.defaultProfile (settings.js).
//
// "classic" is the original converter (byte-identical to midi_to_stepper.py). The other
// profiles run in optimizer.js with the rules below; a rule that is left out takes the value
// from DEFAULT_RULES. The motors are identical, so no rule is specific to one motor, and no
// motor is given a fixed part (that would make one motor and its driver run hot).
// After a change: run tools\prepare_firmware.ps1 and flash the ESP8266 (the page is built in).

const DEFAULT_RULES = Object.freeze({
  // ---- when all 5 motors are busy
  //   'drop'          skip the new note: a playing note is never cut (long notes play out)
  //   'stealOldest'   stop the note that has been playing the longest, play the new one
  //   'stealSoonest'  stop the note with the least time left, play the new one
  whenFull: 'drop',
  //   'stealFaded'    piano-like: stop the note a piano would have let fade the most (see below)
  protectMs: 0,                // a note that started less than this ago is never stopped
                               //   (if all are that young, the new note is skipped)
  maxLateStartMs: 0,           // all busy, but one motor finishes within this: start the new
                               //   note then (a little late) instead of skipping or stopping

  // ---- only for 'stealFaded' (piano-like)
  fadeMsAtMiddleC: 2500,       // a piano note around middle C fades in about this long; twice
                               //   as long two octaves lower, half as long two octaves higher
  protectOuterMs: 1500,        // the melody (highest) and bass (lowest) playing notes are kept
  protectOuterShare: 0.75,     //   until they have played this long, or this share of their length
  minStealerMs: 60,            // a new note shorter than this never stops a playing note

  // ---- note range (the card's "Keep notes in range" sets range; maxNote always applies)
  range: null,                 // { low, high } MIDI notes, or null = as written
  maxNote: 90,                 // the GT2560 plays at most ~1500 Hz (MIDI 90); higher notes are
                               //   moved down an octave here, so the change shows in the report

  // ---- notes that sound bad on these motors (one list for all, they are identical)
  badNotes: [],                // MIDI note numbers, e.g. [52, 53, 54] = E3, F3, F#3
  badNoteFixes: ['octaveUp', 'octaveDown', 'drop'],  // tried in this order

  // ---- note length (articulation), applied to the written length of every note
  lengthScale: 1,              // share of the written length that sounds (0.6 = "detached")
  maxNoteMs: 0,                // no note longer than this (0 = off; 220 = "plucked")
  fadeCapMsAtMiddleC: 0,       // no note longer than a piano would sound it: this long around
                               //   middle C, twice as long two octaves lower, half two higher (0 = off)
  articulationMinMs: 80,       // shortening never goes below this

  // ---- clean-up
  dedupeUnisons: true,         // the same note started twice at once: keep the longer one
  minNoteMs: 10,               // shorter notes are lengthened to this
  retriggerGapMs: 0,           // silence before the same note on the same motor (a new "attack")

  // ---- report only: a motor stays switched on this long after its note (GT2560 release time)
  releaseMs: 400,
});

const STEPPER_PROFILES = [
  // The "Rotate" family: each new note goes to the next motor in turn, skipping motors that are
  // still playing, so every motor plays every kind of note and the work is shared evenly. They
  // differ only in what happens when all 5 motors are busy.
  {
    id: 'rotate',
    name: 'Rotate · never cut',
    tag: 'Rotate',
    description: 'Every motor plays every note, in turn. When all 5 are busy the new note is skipped: a playing note always plays to its end.',
    rules: { whenFull: 'drop', retriggerGapMs: 20, minNoteMs: 20 },
  },
  {
    id: 'rotateoldest',
    name: 'Rotate · cut the longest playing',
    tag: 'Oldest',
    description: 'Every motor plays every note, in turn. When all 5 are busy the note that has been playing the longest stops, so the new note can play (what most synthesizers do).',
    rules: { whenFull: 'stealOldest', retriggerGapMs: 20, minNoteMs: 20 },
  },
  {
    id: 'rotatesoonest',
    name: 'Rotate · cut the shortest',
    tag: 'Soonest',
    description: 'Every motor plays every note, in turn. When all 5 are busy the note with the least time left stops, so the new note can play and the least music is lost.',
    rules: { whenFull: 'stealSoonest', retriggerGapMs: 20, minNoteMs: 20 },
  },
  {
    id: 'rotatenatural',
    name: 'Rotate · natural (piano-like)',
    tag: 'Natural',
    description: 'Every motor plays every note, in turn. When all 5 are busy: a note waits up to 40 ms for a motor to finish; otherwise the note a piano would already have let fade the most stops (high notes fade sooner), but never the melody or bass too early, and never a note younger than 150 ms.',
    rules: {
      whenFull: 'stealFaded', protectMs: 150, maxLateStartMs: 40,
      retriggerGapMs: 20, minNoteMs: 20,
    },
  },
  // Note-length styles, after a video of a stepper guitar: short,
  // separate notes with small gaps, long notes still ringing for a while (see
  // docs/research/note_stealing.md). They use the "natural" rules when all 5 are busy.
  {
    id: 'plucked',
    name: 'Rotate · plucked (short notes)',
    tag: 'Plucked',
    description: 'Every note is short, like a plucked string: at most 0.22 s, whatever its written length. Clear and rhythmic; long notes become short.',
    rules: {
      whenFull: 'stealFaded', protectMs: 150, maxLateStartMs: 40, retriggerGapMs: 20, minNoteMs: 20,
      maxNoteMs: 220,
    },
  },
  {
    id: 'detached',
    name: 'Rotate · detached (60 % length)',
    tag: 'Detached',
    description: 'Every note sounds 60 % of its written length (at least 0.08 s, at most 1.2 s), so there is a small gap before the next one; long notes stay long.',
    rules: {
      whenFull: 'stealFaded', protectMs: 150, maxLateStartMs: 40, retriggerGapMs: 20, minNoteMs: 20,
      lengthScale: 0.6, maxNoteMs: 1200,
    },
  },
  {
    id: 'fading',
    name: 'Rotate · fading (piano-like length)',
    tag: 'Fading',
    description: 'Notes as written, but a long note ends the way a piano note fades: about 1.2 s around middle C, longer for low notes, shorter for high ones.',
    rules: {
      whenFull: 'stealFaded', protectMs: 150, maxLateStartMs: 40, retriggerGapMs: 20, minNoteMs: 20,
      fadeCapMsAtMiddleC: 1200,
    },
  },
  {
    id: 'classic',
    name: 'Classic',
    tag: 'Classic',
    description: 'The original converter: the motor is chosen by pitch (note % 5, or the next free one), so each motor mostly plays its own notes; when all 5 are busy the note that ends soonest is cut.',
    engine: 'classic',
  },
];
