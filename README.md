<p align="center"><strong>English</strong> · <a href="README.pt-BR.md">Português (Brasil)</a></p>

[![Motion Studio. You direct. AI animates.](docs/assets/cover.png)](https://lucasbonutti.github.io/motion-studio/?lang=en)

<p align="center"><a href="https://lucasbonutti.github.io/motion-studio/?lang=en"><strong>Try the interactive preview</strong></a> · <a href="#run-on-macos">Install on macOS</a> · <a href="#a-first-review">Review a scene</a></p>

**Motion Studio** is a local review room for motion graphics made with code. You direct the piece in a browser. A coding agent such as Codex or Claude Code builds the animation in its own workspace on your Mac.

> “Start the camera move two frames before the word *Saturn*. Keep the rings exactly as they are.”

Pause at that word, circle the rings and write the note. The studio puts the timecode, marked frame and source details into a brief. Paste it into your agent’s chat, then compare the revision at the same instant.

![A director’s annotation on a frame of the Saturn demo in Motion Studio](docs/assets/editor.png)

## Run on macOS

Install Git, Node.js 22.13 or newer, npm, FFmpeg with FFprobe, and Google Chrome. The optional `whisper` command provides local word timings using the `small` model. The first transcription may download the model.

```sh
git clone https://github.com/lucasbonutti/motion-studio.git
cd motion-studio
npm ci
npm run build
npm start
```

Open the **[Saturn demo](http://127.0.0.1:4317/#/editor)** or the [studio](http://127.0.0.1:4317/). The app interface is in Brazilian Portuguese. On subsequent launches, double-click `Open Motion Studio.command` in Finder. Keep the terminal open while working. Press Control+C to stop the server.

## A first review

1. **Set the direction.** Create a channel in **Canais**. Give it a visual identity that a fresh agent can pick up. Add a video, script and voice track. The recording sets the clock.
2. **Approve the storyboard.** In **Storyboard**, copy the request into your agent’s chat. Mark up the stills and approve the look before animation starts.
3. **Review the motion.** In **Prévia**, scrub live HTML, SVG, Canvas or WebGL scenes, or load a rendered clip from Blender or another tool. Select an element where supported. On flattened footage, use arrows, circles or freehand marks.
4. **Send a revision.** **Copiar correções** saves the current preview and copies the pending notes. Choose what to share and when to paste the brief. The studio never starts a chat on its own.
5. **Compare and export.** In **Versões**, compare the two takes side by side or slide the divider across a frame. Review narration, music and effects, then export a local MP4.

[![Two versions of the same shot shown at the same timecode](docs/assets/compare.png)](https://lucasbonutti.github.io/motion-studio/?lang=en#tour)

## Bring your own renderer

Start with a single `preview/video.mp4`. For a live scene, save `preview/index.html` or an ES module such as `preview/scene.js`. Add `preview/manifest.json` to sequence shots and audio. The included [Saturn project](demo/) mixes JavaScript and HTML in one timeline.

| Shortcut | Action |
| --- | --- |
| Space · ← / → | Play or pause · move one frame |
| Shift + ← / → | Move ten frames |
| I · O · L | Set the start and end of a loop · toggle looping |
| V · C · A · D · P | Select · circle · arrow · draw · pin |
| N · F · ? | Add a note · focus on the preview · show shortcuts |

## Local files

The app listens on `127.0.0.1`. Git ignores `channels/`, `references/` and the `.studio/` cache. Each channel has one `SKILL.md` for its identity. A version saves the preview and its narration. Back up your source files separately.

Upgrading an older installation? Stop the local server and back up `Canais/` and `Refs/`. Check the plan with `npm run migrate -- --dry-run`, then run `npm run migrate` before restarting.

The studio has no built-in AI client. Your chosen coding agent runs separately. Reference clips and previous productions only enter the creative brief when you choose to share them.

## Development

Use `npm run dev` for a watched build. Refresh the browser after client changes and restart the process after server changes. Run `npm test` for server tests or `STUDIO_RENDER_CHROME=1 npm test` to include Chrome rendering.

After a build, run `npm run test:editor`, `npm run test:direction`, `npm run test:storyboard` and `npm run test:production`. These use temporary projects. The separate `npm run test:ui` suite also requires a populated local reference catalog.

**Technical guides in Portuguese** · [Channel setup and storyboard](docs/production.md) · [Live preview API](docs/preview.md) · [Direction and export](docs/direction.md)
