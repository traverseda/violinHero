# Needs a decision

- Guide tone (on hold): the laptop plays the note under the line so you hear
  beats against it. Through speakers the microphone hears it, and since it
  is always the right note it would score itself. One way, tried and taken
  out again: measure how loud the tone reaches the microphone during the
  count-in and ignore quieter pitches (it worked on a synthetic test). The
  worry: a quiet violin (0.003–0.05 RMS in the first recordings) could fall
  under the gate and stop counting. Headphones avoid all of it.

- Which lines get tapes on the note guide and the 3D board: now 1, high 2
  and 3 (D and A major). Some teachers also tape low 2 or 4.
- The game assumes a 325 mm string for its millimetre advice; the note
  guide lets you set yours. Should the game take the same setting?
- Bow-change detection hears about 4 in 7 changes between repeated notes
  (13 dB threshold, from one recording). Wait mode now moves on after 0.6 s
  in tune, marking "same bow", so a miss costs a grade, not a hold. If that
  grade loss feels unfair, it is worth trying the stroke's pitch wobble or
  spectrum at the change as a second cue.

- Pitch detection has been checked against one real recording (open strings
  plucked, a finger slide). It still needs checking on sustained bowing and
  fast passages.
- Should the bowing be editable per note (explicit ⊓/V marks in the song
  format), or is the automatic bowing enough?
- Higher positions: worth adding for Minuet-level repertoire and beyond?
- Bow feedback from sound. What the microphone could tell us, roughly from
  most to least feasible:
  - Tone quality: scratchy (too much pressure or too slow) against airy or
    whistling (too little), from how periodic the sound is (YIN clarity)
    and how much of it is noise.
  - Evenness of a stroke: loudness wobbling within one bow means uneven
    bow speed.
  - Bow changes: the transient at each change can be detected, but not its
    direction.
  - Contact point (near the bridge or over the fingerboard): bowing at 1/n
    of the string length suppresses the nth harmonic, so a notch in the
    spectrum gives the distance from the bridge. Brightness correlates too.
    It is noisy with a real room and microphone, so research first.
  - Not possible from sound: where on the bow you are, and how much bow you
    used.
- Telling the string from timbre (the G string is darker than the D string
  playing the same note) would remove the "assume the intended string"
  limit on finger feedback. Needs recordings of a real violin to try.
- The silence gate is a fixed 0.003 RMS, set from one microphone. A
  different microphone or gain may need an adaptive gate that tracks the
  room's noise floor. Decide once a second microphone has been tried.
- Second Capture take needed: the first one has almost no sustained
  bowing. The bowed-open-strings step was skipped after 3 s, and the
  finger spots were plucked. Bowing is what the game is built around.
- The practice calendar counts only time spent in runs. Practice outside
  the game (scales off the highway, tuning, a lesson) does not show. The
  pomodoro timer could log finished blocks per day and the calendar could
  count those too: worth it, or is run time the honest measure?
