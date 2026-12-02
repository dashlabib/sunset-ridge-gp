# Sunset Ridge Grand Prix

An original top-down 2D arcade racing game, built for make.fun's
**"Make the best racing game"** bounty (`best-racing-game-20261202-2000`).
Five cars, three laps, two hand-built circuits at golden hour — no library,
no network, no build step: every pixel and sound is made in code.

![Sunset Ridge Grand Prix — five-car pack on a bend](screenshots/1-race.jpg)

## Play it

Serve the `game/` folder with any static HTTP server and open
`game/index.html` in desktop Chrome:

```sh
python3 -m http.server 8080 --directory game
# open http://localhost:8080
```

## The race

- **Two circuits** — Sunset Ridge Circuit (fast main straight, diving
  hairpin, climbing S-bend) and Ember Hollow Loop (short, tight, two
  hairpins). Both are hand-laid Catmull-Rom splines, not generated loops.
- **Five drivers** — you are Comet #7 (amber). Vex #3 is fastest on the
  straights but sloppy in corners, Mira #12 is metronomic, Bolt #27 launches
  hard off the line, Pip #5 is slow and never crashes. Each has its own top
  speed, acceleration, grip, braking skill and racing line, and the field
  rubber-bands gently so it stays a race.
- **Three laps** with checkpoint validation — cutting across the infield
  cannot bank a lap. Countdown start lights, lap counter, position, race
  and best-lap timers, speed readout, boost pads, handbrake drift with skid
  marks and tyre smoke, wall scrapes with sparks, gravel slowdown, soft
  car-to-car contact, a live minimap, pause, and a results table.
- **Attract mode** — an AI race runs behind the main menu.

## Controls

| Key | Action |
| --- | --- |
| ↑ / W | Accelerate |
| ↓ / S | Brake / reverse |
| ← → / A D | Steer |
| Space | Handbrake drift |
| M | Mute |
| R | Restart race |
| Esc / P | Pause |
| Enter | Start (from the menu) |

Mouse: pick a circuit and press the buttons.

## Files

```
game/
  index.html        page + HUD + menu / results overlays
  style.css         dusk theme
  js/
    tracks.js       the two circuits (splines, scenery, boost pads)
    physics.js      car movement, walls, gravel, boosts, collisions
    ai.js           rival drivers + racing line
    race.js         laps, checkpoints, positions, timing, results
    render.js       canvas world, minimap, skid marks, particles
    audio.js        synthesised WebAudio engine / skid / beeps
    input.js        keyboard state
    main.js         boot, state machine, HUD, playtest handle
main.ts             hand-in program: copies game/ + screenshots/ to
                    /output (or $MAKEFUN_OUTPUT_DIR) and writes
                    /output/dossier.json
vendor/
  makefun-game.ts   kit copy, unchanged
screenshots/        4 real renders of the game's own code
```

Run the hand-in locally with:

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
```

## License

MIT — see [LICENSE](LICENSE).
