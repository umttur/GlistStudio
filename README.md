# Glist Studio

Glist Studio is a lightweight desktop IDE for Glist Engine projects, built with Electron and TypeScript.

![Glist Studio with a small Glist project open: the explorer with the engine under Dependencies, C++ code in Glist Engine's style colored by clangd, and a finished build in the Output panel](docs/images/editor.png)

## Features

Each one is described in [What Glist Studio does](docs/features.md), also in Turkish: [Glist Studio neler yapar?](docs/features.tr.md)

**Write code**

- [Projects](docs/features.md#projects): templates, an explorer with the engine and plugins in it, and CMake kept up to date for you
- [Code editor](docs/features.md#code-editor): Monaco with clangd's completion, diagnostics, navigation and rename
- [Formatting](docs/features.md#formatting) in Glist Engine's own style, or the project's
- [Search](docs/features.md#search) for files, classes, functions, text and commands
- [Shaders](docs/features.md#shaders) checked the way the engine compiles them

**Work with assets**

- [Images and sprite sheets](docs/features.md#images-and-sprite-sheets), with the code that plays them
- [3D models, video and sound](docs/features.md#3d-models-video-and-sound) in tabs of their own
- [Databases and translations](docs/features.md#databases-and-translations) for `gLocalization`
- [GUI designer](docs/features.md#gui-designer) that writes the C++ for you

**Build and test**

- [Build and run](docs/features.md#build-and-run) with live output, and a [build cache](docs/features.md#build-cache) shared by every project
- [Debugger](docs/features.md#debugger) with breakpoints, stepping, variables and the call stack
- [Profiling](docs/features.md#profiling) with Tracy
- [Run in the browser](docs/features.md#run-in-the-browser), in a tab of the studio

**Give it to others**

- [Share Online](docs/features.md#share-online): a public link to try the app, with nothing to download
- [Export](docs/features.md#export) for Windows, macOS, Linux, the web, Android and iOS

**Work with tools**

- [Git](docs/features.md#git), laid out as in JetBrains IDEs, and a [terminal](docs/features.md#terminal)
- [Coding agents](docs/features.md#coding-agents), with [Glist Engine's own tools](docs/features.md#glist-engines-tools-for-agents) for them
- [Plugins](docs/features.md#plugins) installed, added and updated with a click, also from [sources of your own](docs/features.md#plugin-sources)
- [Glist Engine](docs/features.md#glist-engine) installed and updated from the studio

**Keep it running well**

- [English, Turkish and French](docs/features.md#languages-themes-and-scale), themes, and a scale for projectors
- [Updates](docs/features.md#updates-and-downloads) that install themselves
- [Repair IDE](docs/features.md#repair-ide), and help with [Microsoft Defender](docs/features.md#microsoft-defender) slowing builds down

## Installing

Each release carries a universal `.dmg` for macOS, a setup `.exe` for Windows on x64 and arm64, and an AppImage for Linux on x86_64 and aarch64.

- macOS: the app is signed with a Developer ID and notarized by Apple, so it opens like any other. Drag it from the disk image into Applications, and start it from there: run from the disk image, it cannot update itself.
- Windows: the installer is not signed yet, so SmartScreen shows "Windows protected your PC" once; choose More info, then Run anyway.
- Linux: make the AppImage executable (`chmod +x`) and run it. It runs natively on Wayland when the session sets `XDG_SESSION_TYPE=wayland`, as Hyprland does; elsewhere pass `--ozone-platform=wayland`. On tiling compositors such as Hyprland, sway and i3 the window has no buttons of its own.

After that, Glist Studio updates itself from the published releases: it downloads a new version in the background, checks it against GitHub's checksum, and installs it when it restarts. Settings > General turns this off, or takes previews too: builds of every change, before a release. A preview takes previews from its first start, so one downloaded by hand keeps updating to newer previews. Where it cannot replace itself, such as an app in a folder this user cannot write to, it links to the release instead.

Glist Studio expects Glist where its install scripts put it: `C:\dev\glist` on Windows, with the toolchain in `zbin`, and `~/dev/glist` on macOS and Linux. When it is not there, the studio offers to run the current installer from [GlistEngine/InstallScripts](https://github.com/GlistEngine/InstallScripts). The studio keeps its settings in `GlistStudio` in that folder. Agents installed from Settings go there too, with their own Node.js, and change nothing else on the computer.

## Usage data

The first time it starts, Glist Studio asks whether it may send anonymous usage data, and sends nothing unless the answer is yes. Settings > General changes the answer at any time. It goes to [PostHog](https://posthog.com)'s US cloud, from installed copies only: never from the browser build or from a copy run from source.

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
  - Windows: Glist's tools have none, so Settings > Run and Debug installs GDB from MSYS2, the source of Glist's compilers, with every file checked against a checksum pinned in `src/debugger-packages.json`. It is the only debugger used on Windows: others found there, such as the gipDebug plugin's, cannot find their own files. If it does not start, the studio offers to install it again.
- **glslangValidator**, to check shaders, from `PATH` or the Vulkan SDK that `VULKAN_SDK` names: the Vulkan SDK on any system, Homebrew's `glslang` on macOS, the `glslang-tools` package on Linux. Without it, shaders are only colored.
- **Tracy's viewer**, for [profiling](docs/features.md#profiling): the version the engine builds in, read from its `engine/CMakeLists.txt`, installed by the studio from Tracy's release on GitHub and checked against a SHA-256 pinned in `src/tracy-viewers.json`. Tracy publishes one for Windows with every release, and for Apple silicon Macs and x86_64 Linux from 0.14 on; on other computers, an engine pinning another version, or an Intel Mac, has none to install.
- **ccache**, for the [build cache](docs/features.md#build-cache), installed by the studio with the first build and checked against a SHA-256 pinned in `src/ccache-builds.json`. When it cannot be downloaded or does not start, projects build without it.
- **cloudflared**, for [Share Online](docs/features.md#share-online), installed by the studio when an app is first shared and checked against a SHA-256 pinned in `src/cloudflared-builds.json`.
- **MacPorts' ready-made libraries and MoltenVK**, for [apps that run on every Mac](docs/features.md#export-for-every-mac), downloaded by the studio with the first such export. Without them it exports for Macs like the one it runs on.
- **Emscripten**, for [Run Web Version](docs/features.md#run-in-the-browser), installed by the studio with Git (and, on macOS and Linux, Python 3, which `emsdk` runs on).
- **Git**, only once it is turned on: Xcode's command line tools on macOS, the `git` package on Linux, and [Git for Windows](https://git-scm.com/).

Builds, runs, the debugger, clangd and the terminal get a `PATH` of the studio's own, not the one it was started with: Glist's tools and CMake from `zbin`, Windows' own folders and Git for Windows on Windows; Homebrew's, MacPorts' (which the installer uses on Intel Macs), the system's and Xcode's folders on macOS; the system's folders on Linux. On Windows, the DLL folders of the plugins a project uses, `libs\bin` and `prebuilts\bin`, are added at the end, as those plugins' READMEs ask Eclipse users to do by hand. Settings > Environment lists every folder in the order they are searched, and takes more folders, which go last. Agents are still looked for on the computer's own `PATH`, and the Glist installer runs with it.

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
- `mcp/`: the MCP server with [Glist Engine's tools for agents](docs/features.md#glist-engines-tools-for-agents)
- `android/`: the Gradle wrapper exports for Android start Gradle with
- `docs/`: what each feature does, in English (`features.md`) and Turkish (`features.tr.md`); a change to one goes into both, under the same section names in links
- `tests/`: the unit tests `npm test` runs, most with jiti, since they import the TypeScript sources

Node.js access is disabled in the interface; files and processes are reached only through the API.

## License

Apache License 2.0, see `LICENSE`. The icons are from Codicons and Seti, the fonts on Windows and Linux are Inter and JetBrains Mono, and exports for Android start with the Gradle Wrapper, see `THIRD_PARTY_NOTICES.md`.
