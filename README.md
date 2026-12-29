# Violin Hero

A play-along game for learning violin melodies. Notes fall towards a line,
one lane per string. The microphone listens, and the game checks each note
you play against the one under the line. An animated left hand shows where
each finger goes on the fingerboard. A view of the bridge shows the bow:
which string it is on, which way it is moving and which part of the bow you
should be using.

It runs in the browser with no install and no server. Everything stays on
your machine, and the microphone audio is never recorded or sent anywhere.

## Playing

Open the page, pick a song and press **Start** (or Space). Allow the
microphone when the browser asks. **R** restarts the song.

### Tuning

Tune before you play. Press **Tuner** (or **T**), or **Tune first** on the
start card, and bow each open string. The tuner works out which string you
are playing. Click a string to tune only that one. It tells you whether to
tighten or loosen, and whether to use the peg (more than 30 cents out) or
the fine tuner. Each string is ticked off once it has stayed within 5 cents
for just over half a second. **Play reference** sounds the string's pitch,
so you can tune by ear. **A4** sets the tuning reference, 440 Hz by default.
Change it to match an orchestra at 442 or a piano that is a little off.
The new value then applies to the whole game.

- **Wait for me** stops on each note until you play it in tune, then moves
  through the note only while you stay in tune. Start here.
- **Play along** keeps time. Each note is graded on how much of it you held
  in tune.

Either way, the last quarter of a note is optional, so you can change bow or
move on a little early.
- **Listen** plays the melody and shows the fingers and bow. Nothing is scored.

Each note block draws your pitch as you play it: left of centre is flat,
right is sharp, and the pale band is the tolerance. Notes you have played
before show a dashed line where you usually land on them.

While you hold a stopped note, the 3D hand moves the playing finger to
where your pitch says it is, and a gauge under it shows how many millimetres
you are from the spot and which way to move. Tune first: the gauge measures
from your open strings as the tuner last heard them.

**Speed** slows the song down. **Tolerance** sets how far out of tune still
counts as the right note: 40 cents (about 7 mm of finger) is forgiving,
20 cents (about 3 mm) is strict. The green zone on the finger gauge is the
same tolerance. **Demo**
plays the song perfectly for you, so you can try the game without a violin.

On each note block:

| Mark | Meaning |
| --- | --- |
| O, 1–4 | Open string, or the finger to use |
| low / high | Low or high finger position, e.g. low 2 for C natural on the A string |
| ⊓ on a white badge | Down bow: pull, from the frog towards the tip |
| V on a black badge | Up bow: push, from the tip towards the frog |
| bar along the top | How much of the note you have played in tune |
| arc on top | Slurred into the next note, in the same bow |

Each new note needs a bow change (unless it is slurred): wait mode holds
briefly until it hears one, and the bow view flashes "bow change ✓". If it
misses yours, the note goes on after a moment, marked "same bow". Untick
**Bow changes** to turn it off.

After each run you get stars, tips in words (for example "your 2 on A was
14¢ flat: place it about 2 mm towards the bridge"), your hardest notes, and a
comparison with your previous runs of the song, with a chart and your
practice streak. The history stays in your browser. **Export history** saves
it to a file.

**Review this run**, or **Replays** for the last 25 runs, plays your run
back against the song as a piano roll, with every mistake listed: wrong
notes, notes out of tune (and how many mm to move), and time spent looking
for a note. Click a mistake to hear it, as you played it or as the song
wanted it.

**Progress** charts your skills over time: time in tune and intonation (on
fingered notes), timing, right notes, finding notes, steadiness and bow
changes, each with a level and its trend. While you play, every note is added to the list beside the highway;
click one to open the replay there.

**Practice** in the header is a timer: 15, 25 or 45 minutes of practice,
then a 5-minute break (15 after every fourth block), with a chime and a
note when each ends. It counts your blocks for the day and shows the time
left in the tab title. Click to pause; × resets it.

**Import from a recording…** (under *Your own songs*) turns an audio or
video file, or a recording you make there, into a song. It runs Basic
Pitch, Spotify's open-source note transcriber, in your browser; nothing is
uploaded. You choose which tracks go in (the top line is usually the
violin), how much to clean up, and the tempo, and can play the recording
against the result before saving it. Recording to its metronome gives the
tempo and bar lines exactly, which is the easy way for a teacher to make an
exercise: play it, save it, and send the student the `.song` file.

Your own songs are kept in the browser (♪ in the song list). Any song can be
downloaded as a `.song` file, and **Export your data** (on the Progress and
results screens) saves your runs, replays and songs to one file; **Import
data** merges such a file back in, keeping what is already there.

**Note guide** opens a real-size guide to print: cut it out and slide it
under the strings, or use its ruler to put tapes on the fingerboard. Set
your string length (nut to bridge) first. The 3D fingerboard shows the same
lines.

All songs are in first position, from open G (G3) to 4th finger on the E
string (B5).

Every setting, including A4, is in the page URL, so you can bookmark a
song at your practice speed.

### Microphone tips

Use a quiet room and put the device within a metre or two of the violin.
The game turns off the browser's call processing (echo cancellation, noise
suppression and automatic gain), since those treat a held note as noise.
Headphones help in Listen mode, so the reference tone does not reach the
microphone.

## Test recordings

**Capture** walks you through five short exercises on a real violin. They
need no playing ability: room silence, bowed and plucked open strings, a
finger slide, and three finger spots. Capture records the raw microphone and
a frame-by-frame log of what the pitch detector heard. The dev server saves
both to `recordings/`, which git ignores. On the deployed site the browser
downloads them instead. Use these recordings to check and tune the
detector against a real instrument.

On the dev server, **Record runs** (on by default there) saves every run's
microphone audio as FLAC, plus a log of what the game heard and decided, to
`recordings/`. A red REC marker shows while it records.

## Your own songs

Open **Your own songs** below the game to write a song or open a `.song`
file. [docs/song-format.md](docs/song-format.md) describes the format. To
add a song to the site, put a file in `songs/`. The site loads every
`songs/*.song` file at build time.

Files in `songs/local/` are loaded the same way, but git ignores them. Keep
transcriptions there that you can practise with but must not publish, such
as music that is still under copyright. GitHub Actions builds the deployed
site from the repository, so local songs never reach it. A build you make
yourself with `npm run build` does include them, so do not upload that
`dist/` anywhere public.

## Development

You need Node.js 24. On Nix, run `nix-shell` first.

```sh
npm ci
npm run dev:local   # http://localhost:5180, the microphone works on localhost
npm run dev         # https://azrael.lan:8444 for a phone or tablet on the LAN
npm test
npm run build
```

Browsers only allow the microphone on `https://` or `localhost`. `npm run
dev` therefore makes a self-signed certificate in `~/.cache/violinhero/`.
Accept it once on each device. Set `DEV_DOMAIN` and `PORT` to change the
host name and port.

[docs/design.md](docs/design.md) explains how the game works and why it
works that way.

## Deploying

Pushes to `main` run `.github/workflows/pages.yml`. It runs the tests,
builds the site with the repository name as its base path and publishes it
to GitHub Pages. In the repository settings, under **Pages**, set the
source to **GitHub Actions**.

## Licence

AGPL-3.0-or-later. See [LICENSE](LICENSE). The bundled songs are
traditional or long out of copyright.
