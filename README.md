# Glist Studio

Glist Studio is a lightweight desktop IDE for Glist Engine projects, built with Electron and TypeScript.

![Glist Studio with a small Glist project open: the explorer with the engine under Dependencies, C++ code in Glist Engine's style colored by clangd, and a finished build in the Output panel](docs/images/editor.png)

## Features

- Project explorer: files and folders are made, renamed, copied, moved by dragging and deleted, several at a time, and what is dropped from the system's file manager is copied in. The engine and the plugins the project uses are under Dependencies, and work the same way
- C/C++ editor powered by Monaco, with code intelligence from clangd: diagnostics, completion, go to definition, references, rename and quick fixes. A tab dragged to the side, or Split Right, puts two editors side by side
- Formatting in Glist Engine's own style (tabs, braces on the same line, `if(` without a space) or by the project's `.clang-format`: Reformat File for a whole file, and on saving only the lines changed, with `#include`s left where they are. Settings, under General, chooses the style
- Search Everywhere (Shift twice), Find in Files (Ctrl+Shift+F) and a command palette (Ctrl+Shift+P)
- Images open as pictures, fitted to their tab. One that holds an animation's frames opens as a sprite sheet too: its frames marked on it and played beside it, at the size, spacing and rate set there, and the code that draws it with `gImage::drawSub` copied with a click; in a project, Split into Frames writes each frame to a file of its own, beside it, and copies the code that plays them with `gSpriteAnimation`
- Shaders (`.glsl`, `.vert`, `.frag` and the like) colored as GLSL, Glist Engine's `VERTEX`, `FRAGMENT`, `GLES` and `VULKAN` blocks among them, with completion of GLSL's built-in names. With glslangValidator, mistakes are underlined as you type, found in every way the engine compiles the file: each stage it has blocks for, as desktop OpenGL, and as OpenGL ES and Vulkan where it has blocks for them, run through the engine's own shader preprocessor first
- SQLite databases open in a tab of their own. A table of translations as Glist Engine's `gLocalization` reads it, a `Key` column and one column per language, opens as a grid of languages: how much of each is translated and what is not, texts written in place, keys and languages added, renamed and deleted, the keys the project's code looks up with `localizeWord("...")` that the table lacks added in one go, and what the engine would read wrongly told of. A database in `assets/databases` offers a new one
- Build, run and stop with live output, where file locations open the file at that line; the program's arguments and environment variables are set in Settings
- A build cache: the engine and plugins, which each project compiles for itself, are compiled once and reused by every project, and by Clean Build. The first build downloads [ccache](https://ccache.dev), about 2 MB, checked against a SHA-256 pinned in `src/ccache-builds.json`; what it keeps, up to 1 GB, is in Glist Studio's folder. A project's own files are never shared with another. Settings, under Build, turns it off, and Help > Repair IDE resets it. Web builds do not use it
- With Show all targets on in Settings, a list beside Run of every CMake target, the engine's and plugins' too, as CLion has; Build, Run and Debug use the one chosen
- Run > Profile with Tracy builds the project with Glist Engine's Tracy profiling in (`ENABLE_TRACY`, in `_build/Profile`, apart from the Release build) and runs it with Tracy's viewer connected. The viewer is the version the engine builds in, read from its `engine/CMakeLists.txt`, downloaded from Tracy's release on GitHub and checked against a pinned SHA-256 (`src/tracy-viewers.json`), from Settings, under Run and Debug, or when asked
- Run > Run Web Version builds the project for the web with Emscripten, as Glist Engine's web builds are made, through the gipWebGL plugin (added to the plugins for this build only, in `_build/Web`), packs its assets into the page, and runs it in a tab of the studio, served from this computer. What the app prints goes to the Output panel, and buttons start it over or open it in the browser. It pauses while another tab is in front of it, as in a browser, and stops when its tab closes. Emscripten installs into Glist Studio's folder when asked, about 1 GB; one that `EMSDK` names, or one in Glist's folder, is used too. gipWebGL installs from the Plugins view, or when asked
- Run > Share Online gives the web version a public link, for others to try it on a computer or a phone with nothing to download. A tab of its own says what that means before anything is shared, shows the link with a code to point a phone at, and ends it with one button, or when it closes. The link comes from [Cloudflare's quick tunnels](https://developers.cloudflare.com/tunnel/get-started/quick-tunnels/), for testing only: no account, a new address each time, and the app runs from this computer as long as Glist Studio is open. Only a copy of the app's page and its files is shared, from a port of its own, and the studio checks that the page is served there, and that the tunnel leads to that port and nowhere else, before it shows the link. The web version run again is under the same link. The first time, the Cloudflare CLI, [cloudflared](https://github.com/cloudflare/cloudflared), is installed, 20 to 56 MB, checked against a SHA-256 pinned in `src/cloudflared-builds.json`
- What downloads, such as an update of the studio, a plugin or Emscripten, has a notice in the corner that stays until it is done and shows how far it is; hidden, it goes on in the background
- Run > Export makes the project into something to give to others, in its `_export` folder. For this computer's system: an `.app` on macOS, or a folder with the program on Windows and Linux, with the assets and every library the app and its plugins load that is not part of the system, and a `.zip` (`.tar.gz` on Linux) of it. For the web: the page Run Web Version makes, ready to upload to a site such as itch.io. A form sets the app's name, ID, version, build number and icon, saved with the project in `export.json`. The program is built apart, in `_build/Export`, and starts in its own folder, so it finds its assets however it is opened; the project's files stay as they are
- On a Mac, the app runs on every Mac from macOS 12 on, with Intel or Apple silicon. What Homebrew or MacPorts installed is for that Mac's own processor and often its own macOS, so the studio downloads [MacPorts](https://www.macports.org)' ready-made packages for both processors the first time, about 110 MB with [MoltenVK](https://github.com/KhronosGroup/MoltenVK), checks MacPorts' signature on each and makes one library of every two; MacPorts need not be installed. When a plugin has a library for one processor only, the studio says which, and exports for Macs like that one instead
- For Android, Run > Export makes an `.apk` to put on phones and, signed with a key of your own, an `.aab` for Google Play. The form adds how the phone is held, the status bar, the permissions the app may ask for and the key, which it can make; the key's file and alias are remembered on this computer, its password is not. The app is built through the gipAndroid plugin with Google's own tools, the ones Android Studio installs, in a Gradle project in `_build/Android` that Android Studio opens too; what is missing of them, such as the NDK, Gradle downloads the first time
- For iOS, on a Mac with Xcode, Run > Export makes an app for a simulator and starts it there, an `.ipa` for your own iPhones and iPads, or one for the App Store. The form adds the orientation, the status bar, what the app uses the camera, the microphone or the location for, and the Apple developer team that signs it. The app is built through the gipIOS plugin in an Xcode project in `_build/iOS`, which a button opens in Xcode; the project's own files stay as they are.
- After an export, a tab says what was made, what it is no use for, and what comes next, with a button for each step: a simulator's app to an export for your own iPhone or for TestFlight, one for the App Store into Xcode's Organizer, which uploads it, an `.apk` onto the phones connected by cable (through the Android SDK's `adb`), an `.aab` to the Play Console, a web version to Share Online or itch.io. The Export dialog leads back to it later, and notices a build number that already went to a store, as stores take each only once
- A debugger with breakpoints, stepping, variables and the call stack. While paused, pointing at a variable shows its value, with structs and pointers to open as a tree, and a crash stops on the line where it happened, naming the signal or exception
- A terminal in the project folder, or in any folder from the explorer's Show in menu, with the same tools on `PATH` as builds
- Git, off until turned on, laid out as in JetBrains IDEs: a Commit view, diffs in the editor, the log and its graph, branches, remotes, stashes, blame and conflict resolution, also for the engine's and plugins' own repositories, with pushed commits and protected branches kept from being rewritten
- Coding agents (Claude Code, Codex, Gemini CLI, Antigravity) in an Agent tab, off until turned on, with Glist Engine's own tools (below)
- A Plugins view listing GlistPlugins' plugins, and AITIAL's OpenWhiz: one click installs one into `glistplugins`, another adds it to the project, and clicking it shows its README. Updates from where it came from are offered as they come, keeping any work of your own on a stash or a branch. gipDebug is left out, since the studio installs its own debugger
- Plugin sources of your own, from the + in the Plugins view: a user, a group or one project on a GitLab server or on GitHub. From a user or a group, only projects whose names start with gip are listed, and they install and update as the others do. A GitLab server that needs a sign-in is read with an access token with the scopes `read_api` and `read_repository`. Git's credential store keeps the token; it is never written to a Glist Studio file, a command line or a plugin's Git settings
- An Engine view: the engine the project uses, its branch and commit, and GlistEngine's new commits, brought in the way plugins' are. An engine or plugin cloned from your own fork gets the original as `upstream`, to update from
- Automatic CMake source-list updates when files are created, renamed, or removed
- CMake configures again on its own when a CMake file changes, so code intelligence follows new files and plugins without a build
- C++ class generation with matching header and source files
- A GUI designer for Glist Engine's GUI: a file ending in `.glistui` opens as the frame, a grid of slots at its proportions with sizers in sizers, its controls (buttons, text, text boxes, checkboxes, sliders, switches, progress bars, number boxes, list boxes and radio buttons) drawn as the engine draws them; controls are dragged onto a slot from the palette or clicked and placed, moved by dragging, and changed beside the frame. Every change is saved, with a C++ header beside the design, named after its class, that builds the frame with `gGUIFrame`, `gGUISizer` and the `gGUI` controls: a canvas includes it, calls `setup(root)`, and compares event ids with its controls' `getId()`; Copy Usage Code gives those lines. A header of that name written by hand is left as it is, and the designer says so
- New projects from the bundled GlistApp, GlistConsoleApp and GlistGUIApp templates
- Installing Glist Engine itself, with its own installer, when it is missing
- On Windows, Microsoft Defender can be told to leave the Glist folder alone, which can make builds faster: offered after the first build and in Settings, under Build. Windows asks for an administrator, the command that runs is shown first and can be copied for whoever looks after the computer, and the same place undoes it
- A project that cannot be built where it is, such as one unzipped into Downloads, says so when it opens and instead of failing in CMake, and one click copies it into `myglistapps` and opens the copy. A name builds cannot work with, or a folder OneDrive or iCloud syncs, is pointed out too
- Help > Repair IDE checks what could be wrong and fixes what it can: background work that stopped answering, code help that stopped, a lock Git left behind. It resets the build cache when asked, and says what to do about the rest
- English, Turkish and French, with git's and the compilers' messages in the same language where they have it; themes including imported VS Code themes, font choices, and a scale setting up to 300% for projectors

## Installing

Each release carries a universal `.dmg` for macOS, a setup `.exe` for Windows on x64 and arm64, and an AppImage for Linux on x86_64 and aarch64.

- macOS: the app is signed with a Developer ID and notarized by Apple, so it opens like any other. Drag it from the disk image into Applications, and start it from there: run from the disk image, it cannot update itself.
- Windows: the installer is not signed yet, so SmartScreen shows "Windows protected your PC" once; choose More info, then Run anyway.
- Linux: make the AppImage executable (`chmod +x`) and run it. It runs natively on Wayland when the session sets `XDG_SESSION_TYPE=wayland`, as Hyprland does; elsewhere pass `--ozone-platform=wayland`. On tiling compositors such as Hyprland, sway and i3 the window has no buttons of its own.

After that, Glist Studio updates itself from the published releases: it downloads a new version in the background, checks it against GitHub's checksum, and installs it when it restarts. Settings, under Updates, turns this off, or takes previews too: builds of every change, before a release. A preview takes previews from its first start, so one downloaded by hand keeps updating to newer previews. Where it cannot replace itself, such as an app in a folder this user cannot write to, it links to the release instead.

Glist Studio expects Glist where its install scripts put it: `C:\dev\glist` on Windows, with the toolchain in `zbin`, and `~/dev/glist` on macOS and Linux. When it is not there, the studio offers to run the current installer from [GlistEngine/InstallScripts](https://github.com/GlistEngine/InstallScripts). The studio keeps its settings in `GlistStudio` in that folder. Agents installed from Settings go there too, with their own Node.js, and change nothing else on the computer.

## Glist Engine's tools for agents

`mcp/glist-mcp.js` is an MCP server that gives coding agents what they need to write Glist code without guessing: a guide to how a Glist app is laid out and written, the engine's classes and functions searched and read from its own headers with their documentation, its sample apps, the plugins installed and used, the open project, and a build that answers with each error's file and line. For an agent Glist Studio started it also says what the editor shows, as IDE integrations do: the file in front, the cursor, the lines selected and their text, and the files open in tabs, so "this function" needs no pasting. It needs Node.js 18 or later and nothing else.

Claude Code, Codex and Gemini CLI started from the Agent tab get it by themselves, without anything of their own settings changed: Claude Code through `--mcp-config`, Codex through `-c` settings on its command line, and Gemini CLI through its settings in Glist Studio's folder, only when Glist Studio installed it. Settings, under Agents, turns this off.

Glist Studio keeps a copy at `mcp/glist-mcp.js` in its folder (`~/dev/glist/GlistStudio`, or `C:\dev\glist\GlistStudio`), for any other MCP client. Started from a project's folder, it finds the engine and the plugins beside it; `GLIST_PROJECT`, `GLIST_ENGINE`, `GLIST_PLUGINS`, `GLIST_CMAKE` and `GLIST_GENERATOR` say otherwise. What the editor shows comes only with `GLIST_EDITOR`, the file Glist Studio writes it to while an agent of its own runs. With Claude Code, for example:

```sh
claude mcp add glist -- node ~/dev/glist/GlistStudio/mcp/glist-mcp.js
```

## Usage data

The first time it starts, Glist Studio asks whether it may send anonymous usage data, and sends nothing unless the answer is yes. Settings, under General, changes the answer at any time. It goes to [PostHog](https://posthog.com)'s US cloud, from installed copies only: never from the browser build or from a copy run from source.

What it sends, as events with short words and numbers only (`src/metrics.ts` drops any other value, such as a path or a message):

- With every event: the Glist Studio version and whether it is a preview, the system (macOS, Windows or Linux), its version and architecture, the Electron version, the number of processor cores and the memory in whole gigabytes
- On starting: how long the first window took to show, how many windows opened, whether hardware acceleration is on, and the version used before, after an update
- For each window: how long it took to be ready, the interface language, the theme (a built-in one by name, an imported one only as custom), the scale, and whether Git, formatting on save, automatic updates and previews are on, and which code style is used
- On opening or creating a project: whether its engine is GlistEngine's own and, if so, its commit and branch (main, master, develop or dev, any other only as other); the plugins it uses that GlistPlugins publishes, and AITIAL's OpenWhiz, by name, recognized by their Git remote; how many others it uses, such as those from plugin sources of your own, and how many are missing; the template a new project came from
- For each build: what it was for (build, clean build, run, debug, profile or web), Debug or Release, how it ended, how long configuring and building took, whether it configured from nothing, how many jobs ran, whether a target was chosen, and whether it used the build cache
- When a program the studio ran ends: how long it ran and whether it exited, failed, crashed or was stopped
- Whether a debugger started, which kind, and whether clangd started
- Which of the studio's calls between its window and its background work were made and how often, by name only, such as `buildProject` or `searchText`, every half hour; and a call that took over two seconds when it should not, with how long
- The kind of an error nothing caught, such as `TypeError`, never its message, and the exit code of background work that stopped by itself

It never sends code, file or project names, paths, what was typed, Git names or emails, or anything from the computer's environment. Events carry a random id, kept in `metrics.json` in Glist Studio's folder, which says only that they come from the same install; it is not tied to the person, and answering no deletes it. PostHog is asked not to look up a location from the address the events come from.

## Other tools it uses

- **clangd** for code intelligence, from `PATH`, and on Windows from Glist's `clang64\bin` first. It reads the compile flags a build writes, so it finds the engine headers once the project has been built. Without clangd the editor only highlights syntax.
- **A debugger** that speaks the Debug Adapter Protocol:
  - macOS: `lldb-dap` from Xcode or its command line tools, from version 16, which needs macOS 14.5. The Glist installer updates the command line tools when theirs has none.
  - Linux: `lldb-dap` from LLVM (also named `lldb-vscode`), or GDB 14 or newer.
  - Windows: Glist's tools have none, so Settings, under Debugger, installs GDB from MSYS2, the source of Glist's compilers, with every file checked against a checksum pinned in `src/debugger-packages.json`. It is the only debugger used on Windows: others found there, such as the gipDebug plugin's, cannot find their own files. If it does not start, the studio offers to install it again.
- **glslangValidator**, to check shaders, from `PATH` or the Vulkan SDK that `VULKAN_SDK` names: the Vulkan SDK on any system, Homebrew's `glslang` on macOS, the `glslang-tools` package on Linux. Without it, shaders are only colored.
- **Tracy's viewer**, to profile: installed by the studio, as above. Tracy publishes one for Windows with every release, and for Apple silicon Macs and x86_64 Linux from 0.14 on; on other computers, an engine pinning another version, or an Intel Mac, has none to install.
- **ccache**, for the build cache, installed by the studio with the first build, as above. When it cannot be downloaded or does not start, projects build without it.
- **cloudflared**, for Share Online, installed by the studio when an app is first shared, as above.
- **MacPorts' ready-made libraries and MoltenVK**, for apps that run on every Mac, downloaded by the studio with the first such export, as above. Without them it exports for Macs like the one it runs on.
- **Emscripten**, for Run Web Version, installed by the studio with Git (and, on macOS and Linux, Python 3, which `emsdk` runs on), as above.
- **Git**, only once it is turned on: Xcode's command line tools on macOS, the `git` package on Linux, and [Git for Windows](https://git-scm.com/).

Builds, runs, the debugger, clangd and the terminal get a `PATH` of the studio's own, not the one it was started with: Glist's tools and CMake from `zbin`, Windows' own folders and Git for Windows on Windows; Homebrew's, MacPorts' (which the installer uses on Intel Macs), the system's and Xcode's folders on macOS; the system's folders on Linux. On Windows, the DLL folders of the plugins a project uses, `libs\bin` and `prebuilts\bin`, are added at the end, as those plugins' READMEs ask Eclipse users to do by hand. Settings, under PATH, lists every folder in the order they are searched, and takes more folders, which go last. Agents are still looked for on the computer's own `PATH`, and the Glist installer runs with it.

Passwords, for the Glist installer or a git remote, and an SSH key's passphrase, are asked for by a dialog of the system's own, never typed into the studio. On Linux that dialog is zenity, kdialog or ssh-askpass; without one, the installer asks in its terminal instead. On Windows, Git Credential Manager asks for HTTPS logins, and a PowerShell dialog for an SSH key's passphrase. GitHub takes a personal access token, not the account password.

## Development

```powershell
npm ci
npm start
```

Run the checks:

```powershell
npm test
npm run lint
npx tsc --noEmit
```

`npm run web` serves the IDE to a browser instead: it runs the same backend in Node and prints a link with an access token. It listens on `127.0.0.1:8787`; reach it from elsewhere through a tunnel or reverse proxy. Anyone with the link can build and run code on the host, so share it accordingly. It reads these environment variables:

- `GLIST_STUDIO_PORT`: port to listen on
- `GLIST_STUDIO_PROJECTS`: the `myglistapps` folder to use while no project is open
- `GLIST_STUDIO_TOKEN`: a fixed access token instead of a new one per run

`GLIST_STUDIO_HOME`, in either build, puts the studio's own folder (its settings, debugger and agents) elsewhere, which keeps trials away from your own.

`GLIST_STUDIO_METRICS_HOST`, in the app, sends usage data (once the answer is yes) to that server instead of PostHog, also when run from source, to see what it sends: PostHog's `/batch/` requests, with the key `test`.

`npm run make` builds the installers for the machine you are on, unsigned. `.github/workflows/release.yml` builds every installer on GitHub: releases are numbered by year: a tag such as `v26.2.0` drafts release 26.2 (all three numbers, as Glist Studio 26.2 and older cannot update to a `v26.2` on a Mac) to check and publish, the year's second; a new year starts again at `.1`. `planned` in `scripts/next-version.mjs` names the next release when it should be another, such as 27.0 in December 2026, and counts until that release is tagged. Every push to `main` publishes a prerelease of the release to come, numbered by `main`'s commits since the last one, such as `26.2.0-dev.17`, which the studio shows as **26.2 Preview 17**, for those who take previews, and removes the one before it, keeping its tag (`scripts/next-version.mjs` works the number out). The macOS app is signed and notarized there when the repository has the signing secrets the workflow names, and sends usage data when it has `POSTHOG_KEY`, PostHog's project key, which a build takes from that environment variable.

## Project layout

- `src/index.ts`: the Electron main process
- `src/studio.ts`: the backend (files, builds, processes), independent of Electron; `src/git-service.ts` runs git for it
- `src/api.ts`: the calls the interface can make, carried over IPC by `src/preload.ts` in Electron and over a WebSocket by `src/web/` and `scripts/web.ts` in the browser
- `src/renderer.ts`, `src/index.html` and `src/index.css`: the interface; the other files in `src/` are its parts, named after what they do
- `src/locales/`: every word the studio shows, one JSON file per language (`en.json`, `tr.json`, `fr.json`); a language is added by translating `en.json` and naming it in `src/languages.ts`, and `tests/locales.test.mjs` checks it has every word with the same placeholders
- `glistapp-template/`: the new-project templates
- `android/`: the Gradle wrapper exports for Android start Gradle with
- `tests/`: the unit tests `npm test` runs, most with jiti, since they import the TypeScript sources

Node.js access is disabled in the interface; files and processes are reached only through the API.

## License

Apache License 2.0, see `LICENSE`. The icons are from Codicons and Seti, the fonts on Windows and Linux are Inter and JetBrains Mono, and exports for Android start with the Gradle Wrapper, see `THIRD_PARTY_NOTICES.md`.
