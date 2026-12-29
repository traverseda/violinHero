# Design

**The governing rule: the game must stay readable while you play.** You are
holding a violin and a bow. You can only glance at the screen, and you cannot
touch it in the middle of a phrase. Each choice below follows from that.

## What is on screen

- **Highway.** One lane per string, ordered G D A E from left to right, the
  same way you see them looking down the violin. The lane tells you the
  string and the number tells you the finger. Those are the two things you
  decide for every note, so they get the largest marks. Colours match the
  fingers on the hand.
- **Hand.** The fingerboard and a see-through left hand in 3D (`src/hand3d.ts`, three.js),
  seen from above and slightly to the G side, with the nut far away. A flat
  drawing can't show whether a finger is pressing or hovering, which is the
  thing a beginner most needs to see. In 3D each finger arches over the
  strings and drops onto its tip. A lifted finger hovers about a centimetre
  above the string it will play and casts a shadow on the board. The camera
  sits on the G side so the fingertips face you and the palm and knuckles,
  on the E side as when you hold the violin, stay behind them. The finger
  for the next note moves over its spot before the note and presses when it
  starts. Lower fingers stay down behind the playing finger, as a teacher
  would ask. A resting finger sits where the song last used it, so in a key
  with C natural the 2nd finger rests low. The pale bands at 1, high 2 and
  3 stand in for the tapes beginners put on the fingerboard.
- **Bow.** The bridge seen from the chin. The bow lies tangent to the arch
  of the bridge at the string being played. That is the real reason string
  crossings mean changing the height of your arm, and the picture shows it.
  A marker shows where on the bow you should be, between frog and tip.
- **Tuner strip.** Cents away from the target note. Playing in tune is most
  of the difficulty, so the strip is always visible.
- **String tuner** (`src/tuner.ts`, `src/tunerView.ts`). Opens over the
  highway, because you tune with the violin off the shoulder and can look at
  the screen properly. It gives advice in words: tighten or loosen, and peg
  or fine tuner. A beginner knows the pitch is low but not which way to turn
  what. A string must stay within 5 cents for 0.6 s to be ticked off, so
  sweeping through the right pitch does not count. The A4 reference is a
  URL setting, and it moves every pitch in the game, not only the tuner.

## Hearing the violin

The game detects pitch with YIN (`src/pitch.ts`). A violin's upper partials
are often louder than its fundamental, so picking the loudest FFT peak
reports the wrong octave. YIN measures the period of the waveform instead.
It analyses a 2048-sample window, about 43 ms at 48 kHz, which is three
periods of the open G. A median over the last five frames removes single
bad frames from bow changes and scratches.

The browser's echo cancellation, noise suppression and automatic gain are
turned off. All three are built for speech, and they duck or pump a held
note.

### What the first real recording showed (December 2026)

The first Capture take, on a real violin played by a complete beginner,
changed four things (`tools/analyze-capture.ts` replays a take through the
detector):

- **The microphone had a DC offset of −0.10 of full scale.** That is ten
  times the level of the violin, so the silence gate (an RMS threshold)
  never closed. The signal now passes an 80 Hz high-pass filter before the
  detector. This also removes mains hum (59 Hz was present) and rumble.
  Recordings keep the raw signal.
- **The violin is quiet.** With the offset removed, the room measured about
  0.0008 RMS, quiet bowing about 0.005, plucks up to 0.1. The gate dropped
  from 0.01 to 0.003.
- **Plucked notes jumped up an octave** as their fundamental faded, reading
  as their own second harmonic for up to 8 frames. The detector no longer
  looks above 1100 Hz, just above B5, the top of first position. The
  smoother folds a sudden exact-octave jump back for up to 10 frames. A real
  octave leap holds longer than that and is then believed.
- **The finger slide tracked smoothly** from A4 up to E5 and back, with no
  dropouts while the bow was moving. That is the case finger feedback
  depends on.

The tuner now remembers each string as the median of its last half second,
not the last frame, which is often the bow leaving the string.

## Where your finger actually is

On an ideal string the sounding length is inversely proportional to the
frequency. Once the open strings are tuned, a pitch therefore gives the
finger's position exactly: distance from the nut = L·(1 − f₀/f), with L =
325 mm on a full-size violin (`fingerOffsetMm` in `src/violin.ts`). In first
position, 10 cents is about 1.7 mm, so the default ±40¢ tolerance is roughly
±7 mm. Further up the string the same number of cents is a shorter distance.

f₀ is not the nominal pitch. It is where the tuner last measured each open
string (`Tuner.measured`). A string left 3 cents flat therefore does not
make every finger on it look flat.

Pitch alone cannot tell which string you are on, because the same note can
be played on two strings. The game assumes the intended string, and only
believes the estimate while the pitch is within 1.5 semitones of the target.
Further off, you are probably playing a different note, and moving the
finger there would mislead. While a stopped note sounds, the 3D hand draws
the playing finger where the pitch puts it. A band on the string as long as
the tolerance marks the target. A magnified gauge below the view shows the
same thing in millimetres, because a ±2 mm zone is smaller than a drawn
fingertip. The caption says how far to move, and which way.

An open string can't be corrected with a finger, so when one is more than
15¢ off, the caption says to retune.

## Scoring

`src/session.ts` contains no DOM or audio code. The main loop passes it the
time since the last frame and the pitch it heard, and it updates the song
position and the grades. Tests can therefore check timing and scoring
without a browser or a microphone.

A note is never won by a single lucky frame:

- **Play along.** A note's grade is the fraction of its length you were
  within tolerance: perfect from 70%, good from 40%, OK from 10%.
- **Wait for me.** The song waits at each note, and then moves through the
  note only while you are in tune. Finishing a note means playing all of it.
  The grade is how much of the time the note was under the line you were in
  tune. After the first 0.3 s (time to react), searching for the note and
  playing wrong notes count against it. An earlier version left the search
  out, and a beginner who took seconds to find every note still got three
  stars for holding each one once found.
- **Centred, not just inside.** A note held 15–20¢ off is inside a ±40¢
  tolerance but is not perfect: a note averaging more than 10¢ off is at
  best good, more than 20¢ at best OK.
- **Wrong notes.** More than 0.6 of a semitone from the note is a different
  note, not an out-of-tune one. Each wrong note lasting 80 ms or more is
  counted by what was played, so the report can say "most often C5 (low 2
  on A) when the song wanted C#5 (high 2 on A)". Sliding through one on the
  way to the right note is not counted.
- **Grace at the ends.** Players stop a note a little early to change bow
  or move on, and the detector needs about 0.1 s to lock on. The last
  quarter of each note, at most 0.3 s, is optional: in wait mode, letting
  go there finishes the note. In play mode, the first 0.1 s and that tail
  only count when you are in tune.
- **Bow changes.** Each new note is a new stroke unless it is slurred, so it
  needs a bow change. Which direction is not checked, only that the bow
  reversed. `src/bowchange.ts` hears a change as the short dip in loudness
  when the string stops: in the first recording real changes dipped 25–36
  dB and scratches within a stroke 12–17 dB, but in a song, changes between
  repeated notes without stopping dipped only 15–18 dB and some barely at
  all. A missed change costs more than a scratch heard as one, so the
  threshold is 13 dB. Wait mode holds a new note until a change is heard
  ("Change bow" on the highway, the block outlined amber), but only for
  0.6 s of playing it in tune: then it moves on, and the note is marked
  "same bow" and drops a grade. An earlier version held until it heard
  one, and a player in tune on a repeated note was stuck for seconds. In play mode, a note started without one is marked "same bow"
  and drops one grade. The bow view flashes "bow change ✓" when one is
  heard, so you can see it is working. **Bow changes** in the header turns
  all of this off (URL `bows=0`) if it misses yours.
- The streak multiplies points by up to 2× after 20 good notes in a row.

While you play, the highway shows:
- on each note, a bar filling as you play it
- inside each note, the review's trace of your pitch: across the block is
  flat (left, finger towards the scroll) to sharp (right, towards the
  bridge), the pale band is the tolerance, and the trace grows up the block
  as you play. It stays on the block as it scrolls away, so the last few
  notes stay readable. On an open string the trace shows the string's
  tuning, not a finger.
- on notes coming up, a dashed line where you tended to be on that note in
  your last three replays of the song ("last time −14¢", or "string was
  −19¢" for open strings), when it was 8¢ or more off
- in wait mode, on a wrong note, what you are playing: on the wrong string,
  which way to move the bow arm (higher for the G side, lower for the E)
- above a note you are near but not on, an arrow and the number of cents
  to move
- in wait mode, what to play and why the song is holding
- each note's grade and which way it leaned, as it finishes

Every note block carries the bowing mark as a round badge: down bow ⊓ on
white and up bow V on black, with an arrow for the direction of the bow
hand. The shapes are the standard notation, and the colours tell them apart
at a glance.

### After a run

`src/report.ts` turns a finished run into feedback:
- stars from overall accuracy
- pitch tendencies grouped by finger placement (e.g. "high 2 on A, −14¢"),
  turned into millimetres to move
- the hardest notes
- how much the pitch wandered while held
- how long notes took to find
- up to three tips in words

The results screen adds a strip of every note coloured by grade (hover for
details), the comparison with your previous runs of the same song and mode,
a chart of those runs, and your practice streak. When a change is worth
trying, it offers it: a slower speed after a weak run, or a stricter
tolerance or Play along after a clean one.

### Replays

Every finished run is also kept as a replay (`src/replay.ts`): the pitch you
played, 20 times a second, and which note the song wanted at that moment.
No audio is kept, only pitch, so a minute of playing is about 15 kB and the
last 25 runs fit easily in localStorage. If storage is full, the oldest are
dropped.

**Review this run** on the results screen, or **Replays** in the header,
opens a piano roll of the run: the song's notes as bands as wide as the
tolerance, your pitch as a line coloured green (in tune), amber (out of
tune) or red (wrong note). A strip below shows the whole run in the same
colours; click it to jump. The list of mistakes is the "diff": each wrong
note, each stretch out of tune (with millimetres to move the finger), each
wait for a note to start, and notes you carried on playing after the song
moved on. Clicking one plays it back with a second either side. Playback
resynthesises your pitch, the song's, or both together, so you can hear
the difference.

### Progress

Each run now also records a handful of skills (`src/progress.ts`): time in
tune and intonation (cents from the centre), both on fingered notes only,
since an open string's pitch is the tuning and not the player; timing (how
late each note starts, play mode); right notes (no wrong string or finger);
time to find a note (wait mode); steadiness while holding; and bow changes
(play mode). A skill a run cannot show is left out for that run, so an
open-strings run measures timing, finding, the right string, steadiness
and bowing. Each
maps to a 0–100% level, where 100% is where a teacher would stop
commenting, so they can be shown side by side and averaged into an overall
level. **Progress** shows a radar chart of the skills (filled: your last three runs; dashed: the three before, so you can see the shape grow), the overall level over time, each skill's level
from your last three runs against the three before, a chart per skill (a
dot per run, hover for the run), your songs and a table of every run.
Runs saved before skills were recorded count in the songs table, not in the skills.

Under the radar chart, a practice calendar in the style of GitHub's contribution
graph: a square per day for the last year, a column per week, shaded by the
time played in runs that day (hover for the minutes and runs). The shades
are fixed steps (under 5, 15 and 30 minutes, then more), not your own
quartiles, so a square means the same in a busy month as in a quiet one.
Only time in runs counts; the practice timer keeps no history.

### The list beside the highway

Every note, as it is graded, is added to the top of a list on the left of
the highway: the note and its fingering, the grade, and what explains it
(how far off and how many mm to move, how long it took to find, wrong notes
played on it, same bow). It scrolls, so the whole run stays there. Click a
line to open the replay at that note, during the run or after. It is
hidden on narrow screens, where the highway needs the room.

### Practice timer

A pomodoro timer in the header (`src/pomodoro.ts`): a practice block, then
a 5-minute break, a 15-minute one after every fourth block. Breaks matter
more on the violin than most things: the left hand and bow arm tire, and
tired practice builds tension. When a block ends during a run, the note
shows at once but the chime waits until the run stops, so the microphone
does not hear it as playing. After a break the timer waits for you to start
the next block. Its state is kept in the browser so a reload does not lose
a block in progress.

### Importing a recording

`import.html` turns audio into a song. Basic Pitch (Spotify's open-source,
Apache-2.0 transcription model, about 900 kB, run with TensorFlow.js) hears
the notes; it is loaded only on that page. Its output needs cleaning for a
violin (`src/transcribe.ts`), from what it did with a real recording:
- rumble and room noise heard as very low notes, and squeaks as very high
  ones: only first position is kept, after an automatic octave shift
- the violin's strong overtones heard as a quieter note an octave (or an
  octave and a fifth) above: dropped
- a held note split by a bow wobble: short same-pitch fragments are joined

Basic Pitch hears every instrument but does not say which is which, so the
notes are split into the top line (usually the melody) and what is below
it; you choose which go into the song, and can mute either in playback.
The tempo is the one whose beats line up best with the note starts, with a
mild preference for 60–140 BPM since half and double also line up; ½ and ×2
fix that by hand. Notes snap to a grid (½ beat by default), gaps become
rests, and a note crossing a bar line is split and slurred. Free-tempo
playing (a beginner in wait mode) has no beat to find, and the rhythm then
needs fixing by hand; the pitches come through.

Recording on the page is for making exercises: with its metronome, the
clicks give the tempo, the beat and the bar lines exactly. The clicks are
30 ms and above the violin's range, so they are not taken for notes and
speakers are fine. The take can be downloaded as WAV.

### Your songs and your data

Songs you save (from the importer or the editor) are kept in the browser
by title (`src/library.ts`); saving the same title again replaces it. Any
song can be downloaded as a `.song` file. **Export your data** writes one
JSON file with your runs, replays, songs and the editor's text
(`src/backup.ts`). Importing it merges: runs and replays already present
are kept and only new ones added, and a different song with a name already
taken is kept under a new name, so bringing in a backup from another
computer loses nothing. The older history-only export still imports.

### Run history

Past runs live in the browser's localStorage (`src/history.ts`). This is
the one exception to the rule below: a practice record has no other home in
a static site, and the repository cannot rebuild it. **Export history**
writes it to a JSON file. Demo runs are shown but not saved.

### Recording runs

On the dev server, with **Record runs** ticked (the default there), every
run is saved to `recordings/`:
- the raw microphone, as FLAC (the server encodes the WAV with `flac`)
- a JSON log: the settings, the tuning, every frame of detected pitch with
  the song position and whether it matched, and every note's result

`tools/analyze-capture.ts` replays either kind of recording through the
detector. A red REC marker shows while a run is being recorded. Runs
abandoned in under 5 seconds are not kept.

## The note guide

`guide.html` is a printable, real-size guide to the fingerboard
(`src/guide.ts`): a cut-out with a line at every semitone of first position
and the note each string plays there, the beginner tapes (1, high 2, 3) in
their finger's colour, a ruler for placing tapes along the side of the
board, and a 100 mm bar to check the printer did not scale it. The SVG is
sized in millimetres. String length is a setting (`?len=`), since violins
vary and smaller sizes are shorter. The 3D fingerboard in the game draws
the same lines, tapes and note names, so what is on the screen matches what
is on the violin.

## No hidden state

The URL query holds the settings, so a link reproduces a practice session.
Songs are files in `songs/`, and the deployed site is built from the
repository. The browser keeps only what has no other home: the text of the
song you are writing in the **Your own songs** box, your saved songs, your
run history, your replays, and the practice timer. **Export your data**
saves all of it but the timer to a file.

## Out of scope for now

- Positions above first. The fingering and hand drawing assume first
  position. Higher positions would need a shift indicator and a longer
  fingerboard.
- Detecting the bow. A microphone cannot tell which bow direction or which
  part of the bow you used. The bow view is a guide, not a judgement.
- Double stops. YIN detects one pitch at a time.
