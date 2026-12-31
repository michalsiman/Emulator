# Emulator

The radio Baofeng UV-5R Mini with the open firmware [Open UV-5R Mini](https://github.com/MegaTheLEGEND/Open-UV5R-Mini),
in a web browser. It runs the real firmware image: its processor is emulated in WebAssembly. It is meant for trying mini
apps without a radio, for showing the system to others and for making videos with captions.

## Try it

<https://michalsiman.github.io/Emulator/>, or from a copy of this repository:

```
python3 -m http.server -d web 8080
```

Then open <http://localhost:8080>. Opening `index.html` as a file does not work: the browser refuses to load the
WebAssembly that way. `python3 tools/bundle.py` makes `build/emulator.html`, the whole page in one file, which does open
without a server (tested by `node tests/bundle_test.cjs`).

| Key | Does |
| --- | --- |
| digits, `*`, `#`, `=` | the same key of the radio; `=` is the one at the side, under PTT A and B |
| arrows up and down, Enter, Esc | UP, DOWN, MENU, EXIT |
| A, V, L | A/B, V/M, the framed key (lamp) |
| space, held | PTT-A |
| F | the clean shot: only the radio and the caption |

## Six firmwares

`Firmware` on the page switches between them:

| Firmware | Version | Source |
| --- | --- | --- |
| Open UV-5R Mini | v1.0.29 | <https://github.com/MegaTheLEGEND/Open-UV5R-Mini> |
| [SQ3A Edition](https://uv5r.sq3a.pl/), a fork by Artur SQ3A with Multiwatch and Polish menus | v2.1.5 | <https://github.com/kosonowski/Open-UV5R-Mini-SQ3A> |
| Bandit, a fork by Christopher Van Hoose with its own screens and menus | 1.25 | <https://github.com/cvhviz/Open-UV5R-Mini> |
| [Hacked Edition](https://mini.moretes.com/en/), a fork by PU2TQF for amateur radio in Brazil, with its own screens and menus | 0.7 | <https://github.com/fernandofatech/uv5r-mini-hacked> |
| DitOS, a fork by Tyler Robinson with a quick menu, Smart Scan and Spectrum Scan, partly in Rust | 2026-12-24 | <https://github.com/tylr-r/DitOS> |
| Chicago simple, the fork `simple` by Chicago Offline: large channel names and a short menu for a radio lent out | 2026-12-22 | <https://github.com/Chicago-Offline/Open-UV5R-Mini> |

- Each has its own memory: settings, channels and apps of one do not show in the other.
- SQ3A Edition has English and Polish. The language is in the radio's menu: SYSTEM, LANGUAGE.
- v2.1.5 is the newest version with its source on GitHub. The author's page has newer ones.
- The apps are built for each firmware apart, because they give apps different functions from number 212 on
  (Bandit has none after that). Two apps
  that need a newer Open UV-5R Mini, NIGHT VISION and SIMPLE HOME, are not offered in SQ3A Edition, and its app
  REPEATERS is left out because its list is data of a third party.
- In SQ3A Edition the display is switched off with its light, so a picture in the SSTV app loses its upper part when the
  light goes out in the middle of it. DTMF is decoded only after it is switched on in SYSTEM. Both are the firmware's doing.
- In Bandit, HEARD, ZONES (BANKS), THEME, SDR and CHANNELS are part of the firmware. MORSE, PHARE and BITCHAT are not
  offered, because its author switched off what they need. EXIT does not reach an app while it transmits, so RICKROLL is
  stopped with MENU: that is the firmware's doing too. It has English only.
- Hacked Edition is in Portuguese as it comes, and has English and Spanish: MENU, 0, 9, 7. It transmits on amateur bands only.
- DitOS comes without the FM radio, as its author builds it. ALL SETTINGS, 6 in its quick menu, is the whole menu.
- The short menu of Chicago simple has to be switched on: its item SIMPLE MENU shows when `=` is held at power-on.
- A fork gets only the apps its system has the functions for. DMR 1.2, P25 1.5 and AUDIO LINK 1.1 are kept for those older
  than v1.0.28 (all but Hacked Edition): the later ones need the fast clock (160 MHz while an app decodes) or classic Bluetooth.
- SSTV works without the audio wire in all of them, by the input that every radio has inside. The digital voice apps of
  Open UV-5R Mini and Hacked Edition say without the wire who calls, and are silent, as on a radio.
- There is no test signal for YSF, D-STAR, DPMR, M17, P25-P2 and the apps for encrypted calls, so what they decode was not
  tried. The 2.4G apps open but hear nothing: there is no 2.4 GHz band here.
- A daily check looks for newer versions of the forks too (`.github/workflows/forks.yml`): it builds and tests them and
  opens a pull request for each. Of SQ3A Edition it sees only what is on GitHub.

## Stages

| Stage | What | Status |
| --- | --- | --- |
| 1 | processor, start-up, display, keys, PTT, captions and the clean shot | works |
| 2 | both flash chips kept in the browser: settings, channels, apps; a backup file | works |
| 3 | installing and running mini apps | works: the 95 of [UV-5R-Mini-Apps](https://github.com/MegaTheLEGEND/UV-5R-Mini-Apps) and [its fork](https://github.com/michalsiman/UV-5R-Mini-Apps) are in the page, others from a built `.bin` or from an address, also as source |
| 4 | recording a video in the page: radio, caption and sound; wide, tall or square | works. mp4 where the browser can make it, else webm |
| 5 | sound | works: the radio's beeps and tones, receiver noise, and a signal with Morse code or a sound file. To do: FM radio, decoded voice, the sound of what is transmitted |
| 6 | what is on the air: a signal of a chosen level and content, a busy band of made-up stations, APRS packets, DTMF, CTCSS | works for the receiver, the squelch, scanning, the spectrum, APRS and KISS TNC. To do: digital voice, text messages, a computer on the cable |

## What it is not

- The BK4819's radio and Bluetooth are stand-ins. Nothing is sent or received.
- Timing is not exact. Waits take the right time, but how long a calculation takes is a guess.
- It does not prove that a firmware is safe to flash.
- Only a build with its symbols runs, not any `.ufw`: functions that drive missing parts are replaced by their address
  (`tools/pack.py`).
- 486 of the 1171 instruction forms, mostly DSP ones, are not there. The emulator stops and names one if a program uses it.
- The levels, the filter and the noise of the receiver are guesses, not measured on a radio. Apps for digital voice, Bluetooth or a computer on the cable open, but have nothing to work with yet.
- The transmit calibration, the battery's levels and the settings of a new radio are made up, as in the firmware's own emulator. There is no stock firmware, ROM or data of a
  radio in this repository, and none may be added.

## How it is built

| Path | What |
| --- | --- |
| `core/cpu.c` | the pi32v2 processor |
| `core/isa_gen.h` | its decoder's table, generated by `tools/gen_isa.py` |
| `core/board.c` | registers, display, flash chips, and the replaced functions |
| `web/emulator.js` | the radio for JavaScript, without a page |
| `web/app.js`, `index.html`, `style.css` | the page |
| `web/air.js` | the stations and packets around the radio |
| `web/sstv.js` | a picture as SSTV sound, for the radio with the receive-audio wire (a hardware mod, simulated in `core/board.c`) |
| `web/digital.js`, `digital.json` | made-up calls in P25, NXDN48 and DMR for the same wire. `tools/digital.py` makes the second |
| `web/lang.js` | the page's words in 21 languages. The radio's display is the firmware's |
| `.github/workflows/firmware.yml` | looks for a new firmware release once a day, builds and tests it, and proposes it as a pull request |
| `web/sources.js` | apps from an address: a GitHub repository, a folder or file of one, a `.bin`, a page with links to them; and newer versions there |
| `web/make/` | what an app's source is built with in the browser: the builder and the headers of Open UV-5R Mini, copied by `tools/builder.mjs`. The compiler (20 MB) is loaded from that project's page when it is first needed |
| `.github/workflows/forks.yml` | the same for the forks; `tools/forks.py` has the list of them and says what is newer |
| `web/sq3a/`, `web/bandit/`, `web/hacked/`, `web/ditos/`, `web/simple/` | the other firmwares: the image, its mini apps and the headers to build more. `tools/fork.py` builds them |
| `web/fw/` | the firmware, English; in `web/fw/cs/` and so on with its display in another language. `tools/firmware.py` builds them all |
| `web/guide.js` | the guide that opens on the first visit |
| `web/icon.svg`, `icon.png`, `card.png` | the page's icon, and the picture for a link on Facebook and elsewhere. `node tools/pictures.cjs` makes the last two |
| `web/audio.js` | the speaker |
| `web/radio.js` | how the radio looks, on the page and in videos |
| `web/scene.js` | the picture of a video: radio and caption; the recorder |
| `web/shelf.js` | the apps on the outside flash: list, put, remove |
| `web/store.js` | the flash chips in the browser's storage, and the backup file |
| `web/apps/` | the built apps and their list, made by `tools/apps.mjs` |
| `web/fw/` | the firmware image and the addresses of the replaced functions |

`make` builds `web/emu.wasm` (clang with the WebAssembly target and wasm-ld). `make firmware` builds and packs the
firmware, and `make apps` the mini apps: they need checkouts of Open UV-5R Mini and pi32v2-isa beside this one, and the pi32v2-llvm toolchain.

## Tests

| Command | What it checks |
| --- | --- |
| `make check` | each instruction against its model in pi32v2-isa, on random registers and memory |
| `make check-boot` | a whole start of the firmware against the Python emulator of Open UV-5R Mini: registers, flags and pc after each instruction, then the picture on the display |
| `node tests/web_test.mjs` | the WebAssembly build: start, keys, menu, receiving, transmitting, kept settings, apps in and out |
| `node tests/apps_test.mjs` | each app of `web/apps/`: opens from the menu, takes keys, closes |
| `node tests/air_test.mjs` | what the radio receives: level, squelch, DTMF, the spectrum, packets in APRS and KISS TNC, a busy band |
| `node tests/display_test.mjs` | the firmware in each language of its display |
| `node tests/sstv_test.mjs` | the receive-audio wire: SSTV pictures sent on the air and drawn by the SSTV app |
| `node tests/digital_test.mjs` | those calls: the P25, NXDN and DMR apps show who talks and decode the voice |
| `node tests/look_test.cjs` | the colours of the radio, half the size, the dark ground, the panel in one and two columns (needs Playwright) |
| `node tests/guide_test.cjs` | the guide for a first visit, on a desk and a phone (needs Playwright) |
| `node tests/sources_test.cjs` | apps from an address: built, updated, what can't be read (GitHub is played, the compiler is real; needs Playwright) |
| `node tests/apps_test.mjs --fork sq3a`, `bandit`, `hacked`, `ditos`, `simple` | every app of that firmware, opened and left |
| `node tests/fork_test.cjs` | the switch to SQ3A Edition and back, its own memory, its Polish menu, an app built for it from source; Bandit, with an app opened, one built, and its memory; the others (needs Playwright) |
| `node tests/lang_test.cjs` | the languages: complete, chosen by the browser, nothing wider than the panel (needs Playwright) |
| `node tests/video_test.cjs` | recording in Chromium: the four formats, played back: picture and sound (needs Playwright) |
| `node tests/page_test.cjs` | the page in Chromium (needs Playwright) |

## Credit and licence

This is a work made from [Open UV-5R Mini](https://github.com/MegaTheLEGEND/Open-UV5R-Mini) by MegaTheLEGEND and the Open
UV-5R Mini contributors, and has its licence: MIT with the Commons Clause (it may not be sold) and a credit condition,
[LICENSE.md](LICENSE.md). Other people's work in it: [THIRD-PARTY.md](THIRD-PARTY.md).
