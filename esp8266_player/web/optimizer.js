// Arrangement engine: turns a parsed MIDI file into .stepper events following one profile from
// profiles.js. The "classic" profile is the original converter (StepperConverter.convert); the
// other profiles run these passes, tuned by the profile's rules:
//
//   1. notes      StepperConverter.extractNotes (speed, selected instruments, transpose)
//   2. clean-up   duplicate notes removed, very short notes lengthened
//   3. range      the card's range (by octaves), nothing above maxNote (the GT2560's limit)
//   4. bad notes  octave up / down / drop for the listed notes
//      length     articulation: notes shorter than written (plucked, detached, fading)
//   5. motors     each note goes to the next motor in turn that is free; when all 5 are busy
//                 the profile decides: skip the new note, or stop the oldest playing note, or
//                 the one with the least time left (never one younger than protectMs)
//
// The result says what was changed (report), so the profiles can be compared.
// Public API (window.StepperOptimizer): convert(midi, options, profile), profileById(id).
(function (global) {
  'use strict';

  const NUM_MOTORS = StepperConverter.NUM_MOTORS;
  const MAX_DURATION_MS = 0xffff;  // the .stepper format stores durations as uint16
  const SAME_ONSET_MS = 20;         // notes starting this close together form one chord

  function profileById(id) {
    return STEPPER_PROFILES.find(profile => profile.id === id) || STEPPER_PROFILES[0];
  }

  // Counters for the report shown in the Convert card.
  function newReport(inputNotes) {
    return {
      inputNotes,
      keptNotes: 0,
      droppedBusy: 0,        // all motors were busy
      droppedDuplicate: 0,   // the same note twice at once
      droppedBadNote: 0,     // a bad note that no octave could rescue
      stolen: 0,             // playing notes stopped early to make room for a new one
      startedLate: 0,        // notes that waited (up to maxLateStartMs) for a motor to finish
      shortened: 0,          // notes played shorter than written (articulation)
      rangeShifted: 0,       // notes moved by octaves into the range or under maxNote
      badNoteShifted: 0,     // bad notes moved an octave
      maxAtOnce: 0,
      motorShare: [],        // per motor: share of the song it was switched on (0..1)
    };
  }

  // ======================================================================= 2. clean-up

  // Groups of notes starting within SAME_ONSET_MS of the first one (notes sorted by time).
  function onsetGroups(notes) {
    const groups = [];
    for (const note of notes) {
      const group = groups[groups.length - 1];
      if (group && note.startMs - group[0].startMs <= SAME_ONSET_MS) group.push(note);
      else groups.push([note]);
    }
    return groups;
  }

  // The same pitch started twice at once (e.g. two instruments in unison): keep the longest.
  function removeDuplicates(notes, report) {
    const keep = [];
    for (const group of onsetGroups(notes)) {
      const byPitch = new Map();
      for (const note of group) {
        const other = byPitch.get(note.note);
        if (!other || note.endMs - note.startMs > other.endMs - other.startMs) byPitch.set(note.note, note);
      }
      report.droppedDuplicate += group.length - byPitch.size;
      keep.push(...byPitch.values());
    }
    return keep;
  }

  // ======================================================================= 3. range

  function foldByOctaves(note, low, high) {
    if (high - low < 11) return note;  // narrower than an octave: cannot fold
    while (note > high) note -= 12;
    while (note < low) note += 12;
    return note;
  }

  function applyRange(notes, rules) {
    for (const note of notes) {
      const before = note.note;
      if (rules.range) note.note = foldByOctaves(note.note, rules.range.low, rules.range.high);
      while (note.note > rules.maxNote) note.note -= 12;
      note.note = Math.max(0, note.note);
      if (note.note !== before) note.rangeMoved = true;
    }
  }

  // ======================================================================= 4. bad notes

  function rescueBadNotes(notes, rules, report) {
    if (!rules.badNotes.length) return notes;
    const bad = new Set(rules.badNotes);
    const low = rules.range ? rules.range.low : 0;
    const high = Math.min(rules.range ? rules.range.high : 127, rules.maxNote);
    const keep = [];
    for (const note of notes) {
      if (!bad.has(note.note)) {
        keep.push(note);
        continue;
      }
      let fixed = false;
      for (const fix of rules.badNoteFixes) {
        const candidate = fix === 'octaveUp' ? note.note + 12 : fix === 'octaveDown' ? note.note - 12 : null;
        if (candidate === null) break;  // 'drop'
        if (candidate >= low && candidate <= high && !bad.has(candidate)) {
          note.note = candidate;
          note.badNoteMoved = true;
          fixed = true;
          break;
        }
      }
      if (fixed) keep.push(note);
      else report.droppedBadNote++;
    }
    return keep;
  }

  // ======================================================================= articulation

  // How long each note really sounds, compared with its written length: a share of it
  // (lengthScale < 1 leaves a small gap before the next note, "detached"), at most maxNoteMs
  // ("plucked"), and at most a piano-like fade time for its pitch (fadeCapMsAtMiddleC: long
  // notes end the way a piano note fades, high notes sooner). Never shorter than
  // articulationMinMs (or the written length, if that is shorter).
  function articulate(notes, rules, report) {
    for (const note of notes) {
      const written = note.endMs - note.startMs;
      let length = written * rules.lengthScale;
      if (rules.maxNoteMs) length = Math.min(length, rules.maxNoteMs);
      if (rules.fadeCapMsAtMiddleC) length = Math.min(length, rules.fadeCapMsAtMiddleC * Math.pow(2, -(note.note - 60) / 24));
      length = Math.max(length, Math.min(written, rules.articulationMinMs));
      if (length < written) {
        note.endMs = note.startMs + Math.round(length);
        report.shortened++;
      }
    }
  }

  // ======================================================================= 5. motors

  // Within one chord the notes are handed out top note first, then the bottom note, then the
  // inner ones: if not all of them find a free motor, the melody and the bass are kept.
  function chordOrder(notes) {
    const ordered = [];
    for (const group of onsetGroups(notes)) {
      const highest = Math.max(...group.map(note => note.note));
      const lowest = Math.min(...group.map(note => note.note));
      const rank = note => (note.note === highest ? 0 : note.note === lowest ? 1 : 2);
      ordered.push(...group.slice().sort((a, b) => rank(a) - rank(b) || b.note - a.note));
    }
    return ordered;
  }

  // Share of the song each motor is switched on: from a note's start until releaseMs after its
  // end (the GT2560 releases a silent motor after that time). For the report.
  function motorShares(events, releaseMs) {
    const onUntil = new Array(NUM_MOTORS).fill(0);
    const onMs = new Array(NUM_MOTORS).fill(0);
    let songEndMs = 0;
    for (const [time, motor, , duration] of events) {
      const until = time + duration + releaseMs;
      onMs[motor] += Math.max(0, until - Math.max(time, onUntil[motor]));
      onUntil[motor] = Math.max(onUntil[motor], until);
      songEndMs = Math.max(songEndMs, until);
    }
    return onMs.map(ms => (songEndMs > 0 ? ms / songEndMs : 0));
  }

  // All 5 motors are busy: which playing note is stopped to make room, or null to skip the new
  // note. A note that started less than protectMs ago is never stopped, and never one of the
  // same chord (started within SAME_ONSET_MS): an extra chord note is skipped instead.
  //   'drop'          never stop a playing note
  //   'stealOldest'   stop the note that has been playing the longest
  //   'stealSoonest'  stop the note with the least time left
  //   'stealFaded'    piano-like: see chooseFadedNote
  function chooseNoteToCut(motors, note, rules) {
    if (rules.whenFull === 'drop') return null;
    const youngest = Math.max(rules.protectMs, SAME_ONSET_MS + 1);
    const candidates = motors.filter(m => note.startMs - m.event[0] >= youngest);
    if (!candidates.length) return null;
    if (rules.whenFull === 'stealFaded') return chooseFadedNote(motors, candidates, note, rules);
    if (rules.whenFull === 'stealOldest') {
      return candidates.reduce((best, m) => (m.event[0] < best.event[0] ? m : best));
    }
    return candidates.reduce((best, m) => (m.endMs < best.endMs ? m : best));  // 'stealSoonest'
  }

  // How long a piano note of this pitch takes to fade clearly (about 20 dB): ~5 s in the bass,
  // ~2.5 s around middle C, under 1 s at the top (rough figures from piano acoustics research,
  // see the research notes). Halves every two octaves up.
  function pianoFadeMs(note, rules) {
    return rules.fadeMsAtMiddleC * Math.pow(2, -(note - 60) / 24);
  }

  // Piano-like choice (from piano acoustics and synthesizer voice stealing):
  //  - a very short new note is not worth stopping anything for: skip it
  //  - the same pitch already playing is struck again on its motor (as a pianist would)
  //  - the melody (highest) and bass (lowest) playing notes are kept, unless they have already
  //    played protectOuterMs or protectOuterShare of their written length
  //  - of the rest, the note a piano would have let fade the most stops (time played divided by
  //    the piano fade time of its pitch: high notes fade faster); least time left breaks ties
  function chooseFadedNote(motors, candidates, note, rules) {
    if (note.endMs - note.startMs < rules.minStealerMs) return null;
    const samePitch = candidates.find(m => m.event[2] === note.note);
    if (samePitch) return samePitch;
    const playing = motors.map(m => m.event[2]);
    const highest = Math.max(...playing), lowest = Math.min(...playing);
    const playedMs = m => note.startMs - m.event[0];
    const writtenMs = m => m.event.source.endMs - m.event.source.startMs;
    const mayStop = m => {
      const outer = m.event[2] === highest || m.event[2] === lowest;
      return !outer || playedMs(m) >= rules.protectOuterMs || playedMs(m) >= rules.protectOuterShare * writtenMs(m);
    };
    const allowed = candidates.filter(mayStop);
    if (!allowed.length) return null;
    const faded = m => playedMs(m) / pianoFadeMs(m.event[2], rules);
    return allowed.reduce((best, m) => {
      const difference = faded(m) - faded(best);
      return difference > 0 || (difference === 0 && m.endMs < best.endMs) ? m : best;
    });
  }

  // All 5 are busy, but one finishes within maxLateStartMs: start the new note when it does
  // (slightly late, shortened by the same amount) instead of skipping or stopping anything.
  // The ear judges the start of notes, so a few tens of milliseconds late is barely heard.
  function motorFreeSoon(motors, note, rules) {
    if (!rules.maxLateStartMs) return null;
    const soonest = motors.reduce((best, m) => (m.endMs < best.endMs ? m : best));
    const lateMs = soonest.endMs - note.startMs;
    return lateMs <= rules.maxLateStartMs && note.endMs - soonest.endMs >= rules.minNoteMs ? soonest : null;
  }

  // Hands the notes out in turn: each note goes to the next motor after the one that got the
  // previous note, skipping motors that are still playing. So every motor plays every kind of
  // note and the work (and heat) is shared evenly.
  function assignInTurn(notes, rules, report) {
    const motors = Array.from({ length: NUM_MOTORS }, (_, index) => ({ index, event: null, endMs: 0 }));
    const events = [];
    let nextMotor = 0;
    for (const note of chordOrder(notes)) {
      let motor = null;
      for (let k = 0; k < NUM_MOTORS && !motor; k++) {
        const candidate = motors[(nextMotor + k) % NUM_MOTORS];
        if (candidate.endMs <= note.startMs) motor = candidate;
      }
      if (!motor) {  // all 5 busy
        motor = motorFreeSoon(motors, note, rules);
        if (motor) {
          note.startMs = motor.endMs;  // starts a little late, ends as written
          report.startedLate++;
        } else {
          motor = chooseNoteToCut(motors, note, rules);
          if (!motor) {
            report.droppedBusy++;
            continue;
          }
          motor.event[3] = Math.max(1, note.startMs - motor.event[0]);
          report.stolen++;
        }
      }
      nextMotor = (motor.index + 1) % NUM_MOTORS;
      // The same note again on the same motor gets a short silence first, so it is heard as a
      // new note (the motor would otherwise just keep turning).
      if (rules.retriggerGapMs && motor.event && motor.event[2] === note.note
          && motor.endMs > note.startMs - rules.retriggerGapMs) {
        const shortened = note.startMs - rules.retriggerGapMs - motor.event[0];
        if (shortened >= rules.minNoteMs) motor.event[3] = shortened;
      }
      const event = [note.startMs, motor.index, note.note, Math.min(note.endMs - note.startMs, MAX_DURATION_MS)];
      event.source = note;  // for the report (not written to the file)
      events.push(event);
      motor.event = event;
      motor.endMs = note.startMs + event[3];
      const playingNow = motors.filter(m => m.endMs > note.startMs).length;
      report.maxAtOnce = Math.max(report.maxAtOnce, playingNow);
    }
    return events;
  }

  // ======================================================================= entry point

  // options as for StepperConverter.convert (speed, keep, transpose, low/high from the card).
  // Returns { events: [[timeMs, motor, note, durationMs]], stats: { stolen, maxAtOnce }, report }.
  function convert(midi, options, profile) {
    options = options || {};
    if (!profile || profile.engine === 'classic') {
      return Object.assign(StepperConverter.convert(midi, options), { report: null });
    }
    const rules = Object.assign({}, DEFAULT_RULES, profile.rules);
    if (options.low != null && options.high != null) rules.range = { low: options.low, high: options.high };
    let notes = StepperConverter.extractNotes(midi, { speed: options.speed, keep: options.keep, transpose: options.transpose });
    const report = newReport(notes.length);
    if (rules.dedupeUnisons) notes = removeDuplicates(notes, report);
    applyRange(notes, rules);
    notes = rescueBadNotes(notes, rules, report);
    articulate(notes, rules, report);
    for (const note of notes) note.endMs = Math.max(note.endMs, note.startMs + rules.minNoteMs);
    const events = assignInTurn(notes, rules, report);
    events.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    report.keptNotes = events.length;
    report.rangeShifted = events.filter(e => e.source.rangeMoved && !e.source.badNoteMoved).length;
    report.badNoteShifted = events.filter(e => e.source.badNoteMoved).length;
    report.motorShare = motorShares(events, rules.releaseMs);
    return { events, stats: { stolen: report.stolen, maxAtOnce: report.maxAtOnce }, report };
  }

  global.StepperOptimizer = { convert, profileById };
})(typeof window !== 'undefined' ? window : globalThis);
