# Needs a decision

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
