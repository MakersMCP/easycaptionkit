<img src=".github/assets/icon.svg" alt="" width="72" height="72">

# easycaptionkit

Burn captions into a video in the product's own fonts and colors, word by word or line by line, kept clear of the buttons each app puts over a video. easycaptionkit also writes the SRT, VTT and ASS files to go with it.

```json
{"video": "demo.mp4", "words": "transcript.json", "fonts": "easyfontkit-acme.com", "brand": "easybrandkit-acme.com"}
```

```bash
npx easycaptionkit@latest --params-once job.json
```

The parameters go as one JSON object in a file, here job.json, which `--params-once` reads and, once easycaptionkit takes the parameters, removes before any other work (a file it refuses, as a video given there by mistake, stays as it was, and the refusal says so), so the names of your files and your options stay off every command line, where other users of the machine can read them and a shell would act on them; the same line runs in bash, PowerShell and cmd.exe, as the file's name is yours. The absolute paths of your video and of the output folder still stand on the command lines of the ffprobe and ffmpeg it runs, which take files by their paths: whole paths, or ./name in the picture's own folder for a picture past 1023 bytes, which ffmpeg 4.4 to 7 cut; Chrome's profile folder in the system's temp folder stands on Chrome's, and no font's name stands on fontconfig's, which read it from a file of the run's own. An assistant writes that file with its own file tool and never types a value from you, a page or a file into a shell. Each option is the member named by its flag without the two dashes, as `words` for `--words` or `"box": true` for `--box`; `video` is the video, and `command` is `subtitles` or `styles` for the other runs. People typing their own file names can give the same as flags, as Use it from the command line shows.

![A vertical launch film captioned for TikTok, Instagram Reels and YouTube Shorts, under each app's buttons](.github/assets/safe-zones.png)

Many people watch a feed with the sound off, so the words have to be on the picture. Caption tools draw them in a handful of looks of their own, know nothing of where an app's like button or the post's description will cover them, and often bring their own speech model. easycaptionkit takes the words from the files your tools already write, draws them in the fonts the product's site really uses, places them inside the space TikTok, Reels, Shorts, YouTube, X and LinkedIn leave free, and shows you a frame under each app's buttons so you can see it before you post.

The words and their times can come from a speech-to-text model, and [Wiro](https://wiro.ai/explore/speech-to-text) has several.

## Use it with nothing to install

easycaptionkit is one of the kits of [MakersMCP](https://github.com/MakersMCP/makersmcp), one MCP server that brings them all to your agent. MakersMCP is also hosted at `https://mcp.makersmcp.com/v1`, where easycaptionkit's tools, `caption_video`, `make_subtitles` and `list_caption_styles`, run on makersmcp.com with nothing to install. Add that address to your AI app as a remote MCP server, which some apps call a custom connector. The first time, the app opens the MakersMCP sign-in in your browser: sign in with Google, GitHub or a code by email and allow the app, and if you are new, the same steps make your free account. There the tools take no paths on your computer: give them a file at a public https address or one an earlier job made, and they hand back links to the files they make, which anyone with the link can download for a limited time after the job ends, so save what you need right away. On makersmcp.com it runs on Ubuntu 24.04 with Google Chrome 159 and ffmpeg 9.0.2. The hosted MakersMCP has a Free plan and Pro, a paid plan with higher limits, and [makersmcp.com/setup](https://makersmcp.com/setup/) says which apps can sign in and what a free account gives. On your own machine easycaptionkit stays free and open source, with no account and no key, as below.

## What you get

```
easycaptionkit-demo/
  captioned.mp4            the video with the captions burned in, every frame and the sound kept
  captions.srt             the same captions as text, for places that take a captions file
  captions.vtt             the same in WebVTT, for the web's <track> and most players
  captions.ass             the same with the font, the colors and the place, for players that read ASS
  words.json               the words as read, with their times
  captions.json            every caption with its time in seconds and frames, the layout and the reading speed
  sheet.png                up to 24 captions on their frames, spread over the video
  safe-zones.png           a frame under each app's buttons, like the picture above
  CAPTIONS.md              what was made, where the captions sit and why, how fast they read, the font's license
  captioned.timeline.json  for a launch-film film: its timeline, so launch-film check finds the cuts
```

- Three styles: `karaoke` shows each caption whole and lights the word being spoken, `line` shows each caption whole in one color, `word` shows one word at a time, lit.
- With easyfontkit's `fonts.css`, the captions are drawn with the site's own font files, the ones in its folder, its heading font first. Chrome reports which font drew each letter, and CAPTIONS.md says so: a Japanese or Arabic caption over a Latin-only brand font is drawn partly in a system font, and the file tells you how much. A letter Chrome finds no font for on the machine is drawn as a box, as Japanese is on a server with no Japanese font; on Linux, where fontconfig can tell, CAPTIONS.md names those letters and says to install a font that has them, such as Noto Sans CJK, or to give `--fonts` an easyfontkit folder whose font has them.
- With an easybrandkit folder, the spoken word is lit in the brand's button, link or logo color. A color too dark to read as letters on the outline (a deep green, a navy) lights the word on a rounded patch of it instead. Without `--fonts` or `--font`, the brand's heading font is asked for by name, which this machine may not have; CAPTIONS.md says which font drew the letters wherever Chrome or fontconfig can tell.
- Captions are cut at sentence ends, commas and pauses, into at most two lines of what fits the safe width, up to 42 characters, by default (`--lines` and `--max-chars` change both), and held a little longer when they would flash by. In Japanese no caption or line starts with a particle or a small kana, or splits a word, when another break fits.
- The sound is copied as it is, so its loudness does not change. Sound that MP4 players do not take, like a camera's PCM in a MOV, becomes AAC at the same rate.
- Rotated phone videos are captioned upright, a video with pixels that are not square is made square first, an odd width or height loses its last row or column, and a variable frame rate keeps every frame at its own time. The captions show on the video's own frames, so where a video holds a frame for long, as a screen recording that writes a frame only when the picture changes does, has few frames a second, as a still picture over a podcast's sound can, starts after its sound or ends before it, captioned.mp4 is written at a steady rate instead, the video's own or a usual one such as 24 or 30 fps, each frame repeated until the next comes, and CAPTIONS.md says so. A caption that still shows on no frame is named there too.
- The captions run as long as the video's sound where the sound runs on past its picture, in the subtitle files too, and as long as its frames where it states no length, as a WebM a browser recorded does. A file whose frames and sound all end well before the length it states, as an interrupted download leaves it, is captioned as far as its frames go, and CAPTIONS.md says so.
- CAPTIONS.md carries the license facts easyfontkit read for the font that was burned in, and the closest free font when it is not open. Whether to use it is your call. When the font has none of the letters, as a Latin font has no Japanese, CAPTIONS.md says that no letter of it is in the video and names the fonts of the machine that drew them.

## Requirements

- Node.js 22 or newer.
- ffmpeg and ffprobe 4.4 or newer, Ubuntu 22.04's 4.4.2 included. To burn the captions, ffmpeg needs an H.264 encoder: libx264, the one every test has used, or VideoToolbox, OpenH264 or Media Foundation, which no test has run with. `--libass` needs it built with libass as well, which Homebrew's default ffmpeg is not, and for the WOFF2 files easyfontkit saves, a FreeType that reads WOFF2, which the static builds of BtbN's FFmpeg-Builds lack; `subtitles` needs none of them, and with `--video` it uses ffprobe alone. Apart from libass's ass filter, the filters it uses are ffmpeg's own, and so is the AAC encoder. `brew install ffmpeg` and `winget install ffmpeg` give a new enough one, and so does `sudo apt install ffmpeg` on Ubuntu 22.04, Debian 12 or newer. Set `FFMPEG_PATH` to use another build, as a whole path or a name on your PATH, and `FFPROBE_PATH` for an ffprobe that is not next to ffmpeg or on your PATH; a relative path in either is refused, as the folder a program starts in would read it. Before any work, a run checks that ffmpeg and ffprobe start and answer as ffmpeg and ffprobe, ffprobe alone in `subtitles --video`; one that does not stops the run with what the system or the program said, and how to get one. When the system is short of open files, processes or memory to start one, the run says so and what to do. Then, before it draws anything, a run that burns captions checks ffmpeg's version number, its H.264 encoder and, for `--libass`, libass, and says what is missing; an ffmpeg that fails or is stopped when asked for its encoders or its filters stops the run with how it ended. With `--libass`, a file of a fonts.css font that libass cannot use, or that easycaptionkit does not give it, as one past 64 MB, stops the run before it draws, with what libass said or why and what to do, where captions.ass sets letters in that font and fonts.css gives that file for the weight and style of those letters, and an ffmpeg that fails or is stopped when libass is asked stops it with how it ended. An ffmpeg or ffprobe that gives no answer in two minutes when asked, as on a machine short of memory, stops the run too, and the message says to run it again. It checks no version number of ffprobe's.
- Google Chrome or Chromium, which draws the captions; `subtitles` starts none. Chrome runs in its sandbox unless easycaptionkit runs as root, where the sandbox does not start: on Linux, Google Chrome's own package sets the sandbox up, and a container has to let it start, as Docker does with `--security-opt seccomp=unconfined`. Chrome asks no DNS over HTTPS server by itself, as its profile's Local State turns DNS over HTTPS off, `--disable-features` names `DnsOverHttpsUpgrade` and `--host-resolver-rules` fails every name and address it would reach; with easycaptionkit 0.1.5, where the machine's resolver was one Chrome knows a DNS over HTTPS server for, such as Google's, Cloudflare's, Quad9's, OpenDNS's or an ISP's like Comcast's, over IPv4 or IPv6, Chrome 155 asked that resolver for the server's address from about 5 seconds after it started and made requests to that server that go past the proxy that keeps it offline. It has been tested with Google Chrome only: 155 on Ubuntu 26.04, 157 on Ubuntu 22.04 and the ones GitHub's ubuntu-22.04, ubuntu-24.04 and ubuntu-latest runners come with. No test has run with Chromium, or with Edge or Brave, which easycaptionkit also takes. It looks for all four on your PATH and where macOS installs them; on Windows it looks only where Chrome and Edge install themselves. Set `CHROME_PATH` to use another build, as a whole path or a name on your PATH; a relative path is refused. A name, a program's own or one of these, is looked for in your PATH's absolute folders only, never in the folder you run easycaptionkit from, which Windows looks in first and `.`, an empty entry or another relative entry of PATH stands for, and every program, fc-list and fc-match among them, is started by the whole path found, with only those whole folders on its PATH, or `/usr/bin` and `/bin` off Windows where PATH has none, so a wrapper in a program's place, as Ubuntu's google-chrome is, finds no program by its name through `.`, an empty entry or a relative one. Chrome starts in a folder of the run's own as well, so neither it nor such a wrapper starts a program from the folder you run easycaptionkit from. Before any work, a run that draws with Chrome checks that it starts and gives a version number when asked with `--version`, except on Windows, where Chrome prints none, and one that does not stops the run in the same way. With `--libass` ffmpeg draws the captions instead, and a run with no browser, or with one that does not start or gives no version number, makes plainer sheet.png and safe-zones.png.
- A font that has the letters of your captions, on the machine or in `--fonts`. A letter no font has is drawn as a box, as Japanese is on a server with no Japanese font; `fonts-noto-cjk` gives Debian and Ubuntu one.
- Linux, where it is tested: on Ubuntu 22.04 with its ffmpeg 4.4.2, on Ubuntu 24.04 with its ffmpeg 6.1 and on GitHub's ubuntu-latest runner, on every push and before every release. This release has also run on Ubuntu 26.04 with ffmpeg 8.0. It is written for macOS and Windows as well, but it has not been run on either.
- Room on the disk for the files of a run and those of the run before it, as the earlier files stay until the new ones are in place. captioned.mp4 is a new encode of the whole video and can come out larger than the video given. Until a run ends, it also keeps the pictures Chrome drew of the captions, a PNG of each state and an animated PNG of them all, in its hidden folder in the out folder. In the karaoke style, at the default letter size and two lines, they take about 75 KB a word on a 1080x1920 video, 150 KB on a 1920x1080 one and 360 KB on a 3840x2160 one, some 1.5 GB for an hour of speech at 1920x1080. With the largest letters and the most lines the options allow, `--size 20` and `--lines 3`, they take about twice as much, and in the line and word styles and with `--box` less. Each Chrome that easycaptionkit starts keeps a profile of 3 to 7 MB in the temp folder.
- Memory for ffmpeg's encode, more for a video of more pixels, more again for an HDR one, which stays in 10 bits, and on a machine with more cores. For a 1920x1080 or 1080x1920 video, ffmpeg took about 0.6 GB on 2 cores and 1.5 GB on 24, as much for ten minutes of video as for 30 seconds, and 1 GB and 2.4 GB for one in HDR. For a 3840x2160 video it took about 2 GB on 2 cores and 5 GB on 24, and 3.6 GB and 8.6 GB for one in HDR. The cores are the ones ffmpeg may run on, and a CPU quota does not lower their count: in a systemd scope held to 2 CPUs by CPUQuota=200% on a 24 core machine, where `nproc` said 2, the encode of a 1920x1080 video took as much as on all 24 cores, and 0.6 GB once `taskset` held it to 2 cores. A container held to 2 CPUs by `docker run --cpus=2` or by a Kubernetes CPU limit is held by such a quota, while `docker run --cpuset-cpus` holds it to cores, as taskset does. Ubuntu 22.04's ffmpeg 4.4.2 counts every core of the machine for its own decoding, whatever it is held to, and only x264 follows taskset and cpuset there. Chrome takes about 0.3 GB while it draws, before the encode and after it, and Node.js about 0.1 GB.
- A run needs no network access and no API key: easycaptionkit reads files on your disk, the browser runs offline with the font files there, and nothing leaves your machine. Installing it needs the network, and `npx easycaptionkit@latest` asks npm for the newest version each time it runs. There are no npm dependencies, and `subtitles` without `--video` needs Node.js alone.

## Use it with your agent

easycaptionkit ships as an [Agent Skill](https://agentskills.io). Install it once and your agent runs it by itself when a video needs captions:

```bash
npx skills add MakersMCP/easycaptionkit
```

That covers Claude Code, Codex, Cursor and the other agents the [`skills`](https://github.com/vercel-labs/skills) CLI supports. In Claude Code you can add it as a plugin instead:

```
/plugin marketplace add MakersMCP/easycaptionkit
/plugin install easycaptionkit@easycaptionkit
```

or from your shell:

```bash
claude plugin marketplace add MakersMCP/easycaptionkit
claude plugin install easycaptionkit@easycaptionkit
```

In Codex, add the repo as a plugin marketplace and install easycaptionkit from it:

```bash
codex plugin marketplace add MakersMCP/easycaptionkit
codex plugin add easycaptionkit@easycaptionkit
```

In GitHub Copilot CLI it takes the same two steps:

```bash
copilot plugin marketplace add MakersMCP/easycaptionkit
copilot plugin install easycaptionkit@easycaptionkit
```

Then ask as usual:

> Caption launch.mp4 for TikTok and Reels from transcript.json, in acme.com's fonts

The skill carries its own script, so it installs nothing else and needs no API key, and has your agent run it with `--params-once`, as above: the parameters in a file it writes with its own file tool, never a name of yours in a shell command. It gives the user a command that must name one of their files, as an ffmpeg conversion, to run, and has them move or remove their files.

## Use it from the command line

```
npx easycaptionkit@latest <video> --words <file> [options]
npx easycaptionkit@latest subtitles <words> [options]
npx easycaptionkit@latest styles [--json]
npx easycaptionkit@latest --params - | --params-once <file> | --params <file>

  --words <file>      the words and their times (see below)
  --style <name>      karaoke, line or word (default: karaoke)
  --for <places>      tiktok, reels, shorts, youtube, x, linkedin or square, several
                      with commas (default: picked from the video's shape)
  --brand <dir|file>  an easybrandkit folder or its brand.json: the spoken word in its color,
                      and its heading font by name when there is no --fonts or --font
  --fonts <dir|file>  easyfontkit's folder or its fonts.css: the site's own font files
  --font <family>     the font family to use, from fonts.css or this machine
  --highlight <color> the color of the spoken word, like #ffd23f
  --position <where>  bottom, middle or top of the safe space (default: bottom)
  --lines <n>         lines a caption can take, 1 to 3 (default: 2)
  --max-chars <n>     characters a line can take, 8 to 80 (default: what fits, at most 42)
  --size <n>          letter size in percent of the phone's width or the frame's
                      short side, 2 to 20 (default: 6.5, or 9.5 for word)
  --box               a dark box behind the words instead of an outline
  --libass            draw with ffmpeg's libass instead of Chrome
  --out <dir>         where to save (default: ./easycaptionkit-<video name>, with
                      -2 and on when that holds another video's captions)
  --dry-run           check the options and say what would be made
  --json              print captions.json instead of a summary
```

The options can come as one JSON object instead, alone on the command line: `--params -` reads it from stdin, `--params-once <file>` from a file it removes once it takes the parameters, before any other work, and leaves as it was when it refuses them, as the refusal then says wherever a file was there to leave, and `--params <file>` from a file it keeps, as a job file of your own. Its members are `command` (`caption`, `subtitles` or `styles`, a caption when left out), `video` and `words`, the video and the words file of either run, and each other option by its flag's name without the two dashes, a value as text, `lines`, `max-chars` and `size` as a number too, `for` as text with commas or as a list, and a switch as true or false, so `{"video": "reel.mp4", "words": "words.json", "for": ["tiktok", "reels"], "lines": 1, "box": true}` is `reel.mp4 --words words.json --for tiktok,reels --lines 1 --box`, and `{"command": "subtitles", "words": "transcript.json", "video": "film.mp4"}` is `subtitles transcript.json --video film.mp4`. A value of the parameters is a value, never an option, so a file named `--help` or `-x.mp4` and a font that starts with `--` are taken as given. A member no option has, `help`, `version` and a value of another kind are refused with exit code 2, in the words the flag's own refusal uses, on one line with no usage after it, as are, before the text is parsed, a text that is not UTF-8, anything but an object at its top, an object nested more than 8 levels deep, one of more than 64 members and one of more than 65,536 values in all, which no parameters reach; asked for JSON, by `--json` or `"json": true`, a refusal of an argument goes to stdout as `{"ok": false, "error": ...}` too, as every later one does, but a refusal of the file of parameters or of its text, made before the object is read, goes to stderr only, as its `json` is not read then. stdin is read to its end within 120 s and 64 MiB, and never from a terminal; a file only as a regular file of 64 MiB at most, not a link, owned by the user who runs easycaptionkit (on Windows the owner is not checked); and a `--params-once` file that has a second name (a hard link), that is replaced or written anew while it is read, or that cannot be removed refuses the run, and is left as it was, or, where its name was taken again meanwhile, or on a disk without hard links (FAT, exFAT), where it cannot be linked back, beside it under the private name the refusal gives. A file named `.<name>.params-` and 32 hex digits beside a file of parameters, `<name>` its name or the start of a long one, holds the parameters of a run killed in the instant of their removal, and is safe to remove; "has another name too" means the file has a second name, a hard link elsewhere or, on NTFS, the short DOS name Windows gives a long name: write the parameters to a new file, or keep this one with `--params`. A path is held to 4096 bytes and the places of `--for` to 1024 bytes, given with flags too. `--` ends the options on the command line: every word after it is a file, so a video named `-x.mp4`, or one named `styles` or `subtitles`, follows it. Before it, a name that starts with a dash is refused as an option easycaptionkit does not know, and the first word that is neither an option nor an option's value is the command when it is `subtitles` or `styles`, so `--for tiktok subtitles talk.json` makes subtitles too, while after a file it is one more file.

easycaptionkit reads files, not addresses: a video or words given as `https://...` is refused, so download it first. `--brand` and `--fonts` take what easybrandkit and easyfontkit make from a site, so a site's address there is refused with words that name the kit to make it with.

`subtitles` writes captions.srt, captions.vtt and captions.ass from the words alone, with words.json, captions.json and CAPTIONS.md, and changes no video; `--video` gives it a video's size and length, and without it a demo's captions end where its steps.json says the video does. captions.ass is laid out for that frame, its lines cut to what fits across it at the letter size, so it can have more captions than captions.srt and captions.vtt, whose lines take up to 42 characters unless `--max-chars` gives another number. `styles` lists the styles, the options and every place's margins with their sources; it checks the values of the other options it is given and leaves them out, as it reads no file and writes none, so the options of a run can go to it as they are.

Without `--out`, a run goes to `easycaptionkit-<video name>`, or to `easycaptionkit-<video name>-2` and on when that folder holds the captions of another video by the same name, such as a second `demo.mp4`. A subtitles run goes to `easycaptionkit-subtitles-<video name>`, or `easycaptionkit-subtitles-<words name>` without `--video`, with `-2` and on in the same way. The name is the file's in lower case, its letters and digits in any script with a dash for anything else, and accents taken off Latin letters only; a name longer than 60 letters or 180 bytes is cut and ends in a short hash of the whole name. A run replaces the files an earlier run wrote in its folder, says so when that run was made from another file, and leaves anything else there alone. Each run's captions.json and words.json name the other files it wrote, with their sizes and SHA-256. A run stops before any work when the folder holds a file by one of the names it writes that they do not name, or that has changed since, such as another tool's words.json, a sheet.png of your own or a link, or one of the files the run reads, and says to pick another `--out`. A subtitles run also stops at a folder that holds the captioned video of an earlier run, which its new files would no longer match. The one file read and written over is a words.json from an earlier run, fixed by hand; if the edit breaks the JSON, the run says at which line and column. Once its words are fixed, a run that reads other words, such as the first command again, stops rather than replace them, and says how to keep them or start over. A file that comes in by one of the names while a run is going, or one there whose content changes, stays as it is: the run leaves the folder as it was and puts its own files in `easycaptionkit-new` inside it. A path is held to what a system takes once a run's own files are in it, as a whole path from the folder the run starts in: the folder a run writes in, given or made by default, to 3792 bytes, as a run makes files up to 303 bytes deeper in it (3789 for one made by default, which can take -2 to -99 after its name), `--brand` to 4078 bytes and `--fonts` to 4084, as a run reads brand/brand.json and fonts.json in them, and the video and the words to 4095; each name in a path to 255 bytes. A longer one is refused before any work, a dry run too, and a `--params-once` file is left as it was.

Some runs, as a person types them with flags:

```bash
npx easycaptionkit@latest reel.mp4 --words words.json --for tiktok,reels,shorts
npx easycaptionkit@latest film.mp4 --words captions.srt --style line --box --for youtube
npx easycaptionkit@latest demo.mp4 --words steps.json --fonts easyfontkit-acme.com --style word
npx easycaptionkit@latest subtitles transcript.json --video film.mp4
```

Installed globally (`npm install -g easycaptionkit`), the command is `easycaptionkit`. npx keeps the copy an earlier run fetched, so `npx easycaptionkit@latest` is how you get a newer version.

Once a misheard word is fixed in words.json, CAPTIONS.md gives the run that makes the captions again from it, the whole run with the video and every option the run had, as its parameters: a JSON object to write to a new file and run with `--params-once`, which reads that file and removes it once it takes the parameters, before any other work. The free font CAPTIONS.md names for a font under a commercial license is given the same way, and so are the runs of the refusals that keep words fixed by hand, and launch-film's check of the captioned video, `{"command": "check", "film": "./<folder>/captioned.mp4"}`, made with `npx -y launch-film@0.4.0 --params-once <that file>`. Their paths are from the folder the run was started in, each after `./`, or `../` where it leads out of that folder, so make them from there. CAPTIONS.md says once how a run is made, starting as you can start easycaptionkit on your own machine: on Linux and macOS, `easycaptionkit` for a global install and `npx easycaptionkit` for a project's copy that npx or an npm script ran, which on Windows, where npm's shims give node the script's path, give `npx easycaptionkit@<version>`; `node` and the script's path from that folder for the skill or a checkout; and `npx easycaptionkit@<version>`, with the version that wrote it, for any other copy under a node_modules folder, npx's own and the ones makersmcp and the hosted MakersMCP run among them. No name of an input, an output or a folder a run made stands in a command it gives, so nothing in such a name acts in bash, PowerShell or cmd, where 0.1.7 put names in quotes that cmd does not take. The one path a command it gives can hold is the program's own, the script of the skill or the checkout where you put it, quoted for the shell: on Windows in double quotes, or in single quotes where a shell there would still read something inside double quotes, such as a `%`, a `$` or a backtick, which PowerShell and Git Bash take as they are. cmd takes no single quotes and puts a variable's value in place of a name between two `%` signs, inside double quotes too, so start a skill or a checkout whose path holds a `%` from PowerShell or Git Bash, or move it to a folder whose path has none.

## Where the words come from

`--words` takes the words with their times from any of these, told apart by what is in the file, saved as UTF-8 or UTF-16:

- speech-to-text JSON with word times: OpenAI's `verbose_json`, whisper.cpp (`-ojf`, or `-oj` with `-ml 1`), WhisperX and faster-whisper, ElevenLabs, Deepgram, AssemblyAI, NeMo, Parakeet, Hugging Face transformers' `chunks`, AWS Transcribe and Google Speech-to-Text. OpenAI sends its words without punctuation, so each takes its punctuation and letter case from the text OpenAI sends with them, and captions still end where sentences do. whisper.cpp's `-ml 1` cuts a rare word into pieces and puts punctuation on its own; they are read back as one word
- speech-to-text JSON with times for whole lines, such as whisper.cpp's `-oj`: each line's time is spread over its words by their length
- an SRT or WebVTT file, such as the captions a voice-over tool writes from its script; each cue's time is spread over its words by their length, and YouTube's automatic captions keep the word times they carry. As SRT, those captions repeat each line in the next cue; each line is read once, and CAPTIONS.md counts the lines left out. A file is read that way only when it shows that pattern, cues of a few milliseconds that repeat the line before or nearly every cue starting with it, so a film's dialogue keeps every line. A cue still up when the next comes on ends there, so the words of two cues never mix
- easyscreenshotkit's `steps.json`, for a demo with no voice: each step's note shows while the step plays
- a plain list of `{ "text", "start", "end" }`, or the `words.json` this kit wrote, so a misheard word can be fixed there and the run made again

## Where the captions go

The captions sit inside the space every place you name leaves free, centered, at the bottom of that space unless you pick `--position middle` or `top`. Several places give one file that is safe on all of them. A video of another shape is fitted into a phone's screen the way the app shows it, so a 16:9 clip posted to TikTok gets captions big enough for a phone.

| Place | Margins | From |
| --- | --- | --- |
| tiktok | 240 top, 660 bottom, 120 at the sides of 1080x1920; the buttons take 180 from 840 down | TikTok's safe zone file for In-Feed ads, as [Socialync](https://www.socialync.io/tools/safe-zones/tiktok) reads it (read 2026-10-11) |
| reels | 14% top, 35% bottom, 6% at the sides; the buttons take 227 from 1152 down | Meta's ad specs for Instagram Reels, as [Socialync](https://www.socialync.io/tools/safe-zones/instagram-reels) quotes them (read 2026-10-11); the button column is [adkit.so](https://adkit.so/tools/safe-zones/instagram)'s figure (read 2026-11-07) |
| shorts | 288 top, 672 bottom, 48 left, 192 right of 1080x1920 | Google's [Universal Video Ad Safe Zones](https://services.google.com/fh/files/misc/universalsafezones-youtube.pdf) (read 2026-11-07) |
| youtube | 166 top, 143 bottom, 152 at the sides of 1920x1080 | the same Google file, horizontal; its square layout for square videos |
| x | 7% top, 12% bottom, 5% at the sides of a 16:9 frame | an estimate from X's player; [adkit.so](https://adkit.so/tools/safe-zones/x)'s figures for square and vertical video |
| linkedin | 7% top, 12% bottom, 5% at the sides of a 16:9 frame | an estimate from LinkedIn's player; LinkedIn's guide for vertical video as [adkit.so](https://adkit.so/tools/safe-zones/linkedin) reads it |
| square | 80 on every side of 1080x1080 | adkit.so's figures for square posts |

Only ads have published margins, and apps move their buttons. Each figure carries its source and the day it was read, and safe-zones.png draws them over your own frame. Check one post on a phone before you post many.

## How it works

1. Reads the words, cleans their times (a word with none goes between its neighbors) and cuts them into captions by dynamic programming: a caption ends best at a sentence end, then at a comma or a pause, and worst inside a phrase. Lines are broken where they balance, with Intl.Segmenter for scripts written without spaces.
2. Works out each place's margins in the video's own pixels, the size of the letters for the screen the video plays on, and how many characters fit across.
3. Chrome draws every state of the captions once, on a see-through page the size of the video, in the brand's font files: a caption, or a caption with one word lit. Each state is a PNG of the band the captions sit in.
4. The PNGs go into one animated PNG, each for exactly as long as its state lasts, to the millisecond. ffmpeg reads it as one stream and lays it over the video in a single encode, H.264 with x264 at CRF 18 where ffmpeg has x264, with every frame at its own time, or at a steady rate where the video has too few frames for the captions, as above. On an SDR video the caption colors are converted with the video's own color matrix, so a brand color lands on the same color. A picture stored as RGB, as PNG or QuickTime Animation in a MOV is, or coded in YCgCo, is converted to the matrix players take for its size first, and captioned.mp4 names the matrix it holds.
5. Writes the subtitle files, takes frames of up to 24 captions from the result for sheet.png, draws safe-zones.png, and moves everything into the folder at once. A run that fails, or is stopped, leaves the folder as it was. A run killed outright (`kill -9`, or the system when memory runs out) cannot tidy up: its hidden `.easycaptionkit-work-` folder stays in the out folder, where an ffmpeg it started can go on writing captioned.mp4 to the end, and the Chrome profile it was drawing with stays in the temporary folder. The next run into that folder removes the work folder, and a later run of the same user that starts Chrome removes the profile once no process names it and it has not changed for a day, except on Windows, where it stays in the temporary folder until Windows or you clear it.

With `--libass`, ffmpeg draws the captions itself from captions.ass with its ass filter, and where Chrome is missing or cannot start, ffmpeg makes plainer pictures too, and CAPTIONS.md says why. That needs an ffmpeg built with libass, which Homebrew's default ffmpeg is not. The kit gives the ass filter libass's complex shaping, which joins Arabic letters and forms the conjuncts of Devanagari and Bengali as Chrome does. ffmpeg's subtitles filter shapes them simply and draws Arabic in a font without its presentation forms, such as Noto Kufi Arabic, as boxes, so to burn captions.ass yourself, use `ass=captions.ass:shaping=complex`. When its font comes from fonts.css, give libass the folder of that file too, easyfontkit's `files`, as its fontsdir, as `ass=captions.ass:fontsdir=<that folder>:shaping=complex` does run in the captions' folder, or libass draws another font in its place; CAPTIONS.md names that folder from the captions' folder, such as `../easyfontkit-acme.com/files`. libass draws another font in the place of a file it cannot open as well, as one whose FreeType reads no WOFF2 cannot open the WOFF2 files easyfontkit saves, and of one whose names it cannot read, and says so only in a warning, so where captions.ass sets letters in the font, a run asks it first about every file fonts.css gives for the weight and style of those letters, whatever letters the file's unicode-range holds, and stops before it draws when libass cannot use one, or when easycaptionkit cannot give it one, as it gives libass no file past 64 MB. captions.ass names the video's color matrix and range in its YCbCr Matrix line, as TV.709 for most HD videos, so players and ffmpeg 8's ass filter convert its colors as the video's own; for a video in BT.2020's matrix, as HDR video is, one stored as RGB, and one in YCgCo or another matrix ASS has no name for, it says None, with which they take the video's matrix. Older ass filters, such as 4.4's, convert every color as BT.601 does, so the kit gives them the colors that come out as the video's own, and a full range picture in the one form they draw full range colors on, so its white is white; a color BT.601 cannot reach that way, such as a pure green on an HD video, is drawn as the nearest one it can, and CAPTIONS.md says so. libass lays every line out from the left unless the style's Encoding is -1, so captions in Arabic, Hebrew or another script written from the right have -1 there, and libass, like Chrome, takes each line's direction from its first letter, so a line of Arabic has its full stop at the left. libass finds a font file in the kit's folder by the family name in the file, which fonts.css can give otherwise (easyfontkit calls InterVariable Inter), so captions.ass names it as the file does. libass draws a variable font at its default weight rather than the bold, and CAPTIONS.md says so; a highlight too dark for letters becomes a thick border of that color instead of a patch. libass draws no color emoji either, so the video shows a box for an emoji this machine has no black and white font for, and for any letter no font on it has. CAPTIONS.md says which on Linux, where fontconfig can tell, with what to do, and elsewhere names the emoji as ones that can show as boxes. libass makes a font as tall as its OS/2 heights rather than its em, so captions.ass gives the font the size whose em is the letter size CAPTIONS.md names. libass measures no letters either, so a line whose width, added up from the widths of its letters in the font, puts it past the safe space is drawn smaller, and captions.ass draws it smaller the same way, as capitals often need. The heights and widths come from the font file where the kit knows it: the one fonts.css names, or on Linux the one fontconfig gives for the name. libass draws a letter that font lacks, as a Latin font lacks Japanese, with another font, sized by that font's own heights, so on Linux captions.ass sets such letters in the font fontconfig gives for them, and an Arabic letter in the first Arabic family Chrome is given that this machine has, such as Noto Sans Arabic, at the size that makes them as big as the others. Elsewhere the numbers are Arial Bold's, and a letter the font does not have is guessed, so such a line can still reach past the safe space. Where Chrome drew the captions, captions.ass takes the size Chrome measured. Without `--libass`, a run with no Chrome, or with one that cannot start here (in a container without its sandbox, say), stops before the encode and says so.

Text from outside, the words and the names of files, folders and fonts, reaches no terminal and no file the run writes with a control character or a character that does not show, such as a bidi control, a zero width character or a Unicode tag, which could clear a terminal, set its title or turn a caption around: the words leave them out and keep the letters they were written with, a name shows each as a space or a `?` on the terminal, in CAPTIONS.md and in the subtitle files, and JSON writes them as `\u` escapes, which read back the same. A font name that holds one is no font name, and launch-film's timeline is copied with them escaped. 0.1.7 printed and wrote them as they were. CAPTIONS.md writes each name and word with a backslash before each character that would start Markdown of its own, a link, an image, emphasis, code, HTML, a comment, a heading, a list or a table's cell, so the file renders as the kit wrote it.

## Limits

- It does not listen. The words come from a speech-to-text model, a script or the steps of a demo; an SRT gives times for whole lines, so the lit word can be a little early or late.
- It does not look at the picture: a caption can land over text or a face the video already has. sheet.png shows up to 24 captions on their frames, captions.json has the time of every caption, and `--position` moves them.
- One look for now: white letters with a black outline or a dark box, the spoken word lit. More looks can come later.
- One file per run, safe on every place named. For a file per place, run once per place with `--out`.
- A run takes at most 100,000 words, some 10 hours of speech, of up to 500 characters each and a million in all. Caption a longer video in parts.
- Checking an existing subtitle file or someone else's captioned video (reading speed, line length, overlaps, captions under the buttons) is not in this version; CAPTIONS.md reports the reading speed of the captions it made.
- It does not read ASS files as words, and says so when given one. It does not show who is speaking.
- captions.ass burned by hand with the folder CAPTIONS.md gives as the ass filter's fontsdir comes out in another font where that ffmpeg's FreeType reads no WOFF2, as in the static builds of BtbN's FFmpeg-Builds, for the WOFF2 files easyfontkit saves, and ffmpeg says so only in a warning. Where captions.ass sets letters in a font of fonts.css, a run with `--libass` asks libass first, and stops where it cannot use a file fonts.css gives for the weight and style of those letters, even one whose unicode-range holds none of the captions' letters, as the file for another script of a family split by unicode-range.
- captioned.mp4 keeps the picture, each sound track with its language and the chapters. It leaves out the file's own tags, such as its title and where and when a phone recorded it, a cover picture, any other video, subtitle or data track, and the files attached to a Matroska file, such as fonts; CAPTIONS.md says which of them the video had.
- captioned.mp4 is H.264 in 4:2:0, 8-bit but for HDR, which every app takes: a video of more bits, of finer color, as 4:2:2 or 4:4:4, or stored as RGB, is written so, and CAPTIONS.md says what it was.
- HDR video stays HDR in 10 bits where ffmpeg's x264 can write them, with the captions' white at the reference white BT.2408 gives for graphics (75% of the signal for HLG, 58% for PQ) rather than the brightest the screen shows. Brand colors are not converted to BT.2020's colors, so on HDR they look stronger than on the site. Look at it on the phone it was shot with.
- It does not check whether you may use the font or the video. It tells you what easyfontkit found about the font.

## See also

- [easyfontkit](https://github.com/MakersMCP/easyfontkit) saves the fonts a website really uses, with their licenses.
- [easybrandkit](https://github.com/MakersMCP/easybrandkit) saves a site's real logo files, colors and fonts as a brand kit.
- [easyscreenshotkit](https://github.com/MakersMCP/easyscreenshotkit) records a demo video of a site, with the steps.json captions can follow.
- [launch-film](https://github.com/MakersMCP/launch-film) turns a site into a short launch film, and its `check` measures any video.
- [musicfit](https://github.com/MakersMCP/musicfit) fits a music track to a video cut and ducks it under a voice.

## License

MIT
