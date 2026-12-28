# The song format

A song is a plain text file with a short header, a line of three dashes,
and then the notes.

```
title: Ode to Joy
tempo: 92        # beats per minute
meter: 4         # beats per bar
---
F#4 F#4 G4 A4 | A4 G4 F#4 E4 | D4 D4 E4 F#4 | F#4:1.5 E4:0.5 E4:2 |
```

## Notes

| Token | Meaning |
| --- | --- |
| `A4` | A above middle C, one beat |
| `F#5`, `Bb4` | Sharps and flats |
| `D4:2`, `E5:0.5`, `F#4:1.5` | Length in beats |
| `r`, `r:2` | Rest |
| `B4_` | Slur: the next note is played in the same bow |
| `A4@4` | Use this finger. `@4` plays A4 with the 4th finger on the D string instead of the open A |
| `\|` | Bar line |
| `# ...` | Comment, when `#` starts the line or follows a space (`C#5` is a note) |

Middle C is C4. The open strings are G3, D4, A4 and E5.

## What the parser checks

- Every note can be played in first position, between G3 and B5.
- Every bar after the first has exactly `meter` beats. A short first bar is
  a pickup.
- A slur leads into a note, not into a rest or off the end of the song.

Errors give the line, the bar and the token, for example
`line 3, bar 5, "C6": out of first position (G3 to B5)`.

## What the game works out for you

- **Fingering.** Each note gets the lowest finger on the highest string that
  can play it. Open strings are used instead of 4th fingers, except on the E
  string, where B5 needs the 4th finger. Use `@` to change this.
- **Bowing.** The first note is a down bow and the bow changes on every note
  except across a slur. Longer notes use more bow. When a stroke would run
  off the end of the bow, it is moved back to fit. This is a beginner's
  guide, not an editorial bowing.
