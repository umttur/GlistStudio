# What Glist Studio does

**English** | [Türkçe](features.tr.md)

Glist Studio is a free, lightweight desktop IDE for games and apps made with [Glist Engine](https://github.com/GlistEngine/GlistEngine), for Windows, macOS and Linux. **[Download the latest release](https://github.com/umttur/GlistStudio/releases/latest)**

![Glist Studio with a small Glist project open: the explorer with the engine under Dependencies, C++ code in Glist Engine's style colored by clangd, and a finished build in the Output panel](images/editor.png)

- **Start here**: [Getting started](#getting-started)
- **Write code**: [Projects](#projects), [Code editor](#code-editor), [Formatting](#formatting), [Search](#search), [Shaders](#shaders)
- **Work with assets**: [Images and sprite sheets](#images-and-sprite-sheets), [3D models, video and sound](#3d-models-video-and-sound), [Databases and translations](#databases-and-translations), [GUI designer](#gui-designer)
- **Build and test**: [Build and run](#build-and-run), [Build cache](#build-cache), [Debugger](#debugger), [Profiling](#profiling), [Run in the browser](#run-in-the-browser)
- **Give it to others**: [Share Online](#share-online), [Export](#export)
- **Work with tools**: [Git](#git), [Terminal](#terminal), [Coding agents](#coding-agents), [Plugins](#plugins), [Glist Engine](#glist-engine)
- **Keep it running well**: [Languages, themes and scale](#languages-themes-and-scale), [Updates and downloads](#updates-and-downloads), [Repair IDE](#repair-ide), [Microsoft Defender](#microsoft-defender)

This page describes the newest version. What yours does not have yet comes with the next release, or right away with Settings > General > Get previews too. Shortcuts are written as on Windows and Linux; on a Mac, the menus show its own.

## Getting started

1. Download the file for your computer from the [latest release](https://github.com/umttur/GlistStudio/releases/latest): the `.dmg` for a Mac, the setup `.exe` for Windows, or the AppImage for Linux. Windows may show "Windows protected your PC" the first time; choose More info, then Run anyway. [More about installing](../README.md#installing)
2. Start Glist Studio. If Glist Engine is not on the computer yet, the studio offers to install it.
3. Choose File > New Project, give it a name, and press F5 to build and run it.

## Projects

- **New projects** start from one of three templates: GlistApp, GlistConsoleApp or GlistGUIApp.
- **The explorer** makes, renames, copies, moves and deletes files and folders, several at a time. Drag to move them, or drop files in from the system's file manager to copy them into the project.
- **Dependencies**, in the explorer, holds the engine and the plugins the project uses. Their files work the same way.
- **New C++ Class** makes a class with its header and source files.
- **CMake looks after itself.** Source files you create, rename or remove are updated in `CMakeLists.txt`. When a CMake file changes, CMake configures again on its own, so code help knows new files and plugins without a build.
- **A project in the wrong place** says so when it opens, instead of failing in CMake. One unzipped into Downloads, for example, is copied into `myglistapps` and opened there with one click. A name that builds cannot work with, or a folder that OneDrive or iCloud syncs, is pointed out too.

## Code editor

The C and C++ editor is Monaco, the one in VS Code, with code help from clangd:

- mistakes underlined as you type, with quick fixes
- completion, go to definition, references and rename
- two editors side by side: drag a tab to the side, or choose Split Right

clangd learns the project from its first build. Without clangd, the editor only colors the code.

## Formatting

Edit > Reformat File formats a whole file or the selected lines. Saving formats only the lines you changed, and leaves the order of `#include` lines as it is.

Choose the style in Settings > Editor: Glist Engine's own (tabs, braces on the same line, `if(` without a space), the project's `.clang-format`, or none.

## Search

- **Search Everywhere**, Shift twice: files, classes, functions and commands
- **Find in Files**, Ctrl+Shift+F: text in the project's files
- **Command Palette**, Ctrl+Shift+P: every command by name

## Shaders

Shader files (`.glsl`, `.vert`, `.frag` and the like) are colored as GLSL, with Glist Engine's `VERTEX`, `FRAGMENT`, `GLES` and `VULKAN` blocks, and complete GLSL's built-in names.

With glslangValidator installed, mistakes are underlined as you type. The studio runs the file through the engine's own shader preprocessor, then checks it every way the engine compiles it: each stage it has blocks for, as desktop OpenGL, and as OpenGL ES and Vulkan where it has blocks for them. [Where glslangValidator comes from](../README.md#other-tools-it-uses)

## Images and sprite sheets

Images open as pictures, fitted to their tab. One that holds an animation's frames opens as a sprite sheet too:

- The frames are marked on the image and played beside it, at the size, margin, spacing and rate you set.
- **Copy Code** gives the code that draws the animation with `gImage::drawSub`.
- **Split into Frames** writes each frame to a file of its own beside the image, and copies the code that plays them with `gSpriteAnimation`.

## 3D models, video and sound

- **3D models** (`.gltf`, `.glb`, `.obj`, `.fbx`, `.dae`, `.stl`, `.ply` and `.3ds`, up to 50 MB) can be turned, moved and zoomed, shown as a wireframe, and played in their animations. Below them is what they are made of: meshes, triangles, vertices, materials and size.
- **Videos** play in a tab, and **sounds** show their waveform; click it to play from there. Both can loop and change speed.

## Databases and translations

SQLite databases open in a tab of their own.

A table of translations, as Glist Engine's `gLocalization` reads it (a `Key` column and one column per language), opens as a grid of languages:

- See how much of each language is translated, and what is missing.
- Write texts in place, and add, rename and delete keys and languages.
- Add the keys your code looks up with `localizeWord("...")` and the table lacks, all in one go.
- Be told what the engine would read wrongly.

A database in `assets/databases` offers to make a new translations table.

## GUI designer

A file whose name ends in `.glistui` opens as the frame it describes, drawn as Glist Engine's GUI draws it.

- **Controls**: buttons, text, text boxes, checkboxes, sliders, switches, progress bars, number boxes, list boxes and radio buttons.
- **Layout**: the frame is a grid of slots, which hold controls or more grids (sizers). Drag a control onto a slot, or click it and then the slot. Its settings are beside the frame.
- **Code**: every change is saved, with a C++ header beside the design that builds the frame with `gGUIFrame`, `gGUISizer` and the `gGUI` controls. **Copy Usage Code** gives the lines a canvas needs: including the header, calling `setup(root)`, and telling events apart by the controls' `getId()`.

The header is named after the design's class. If you already wrote a header of that name by hand, the studio leaves it as it is and says so.

## Build and run

Build (Ctrl+Shift+B), run (F5) and stop (Shift+F5) from the title bar or the Run menu. Output appears as it is written, and clicking a file location in it opens the file at that line.

- The program's arguments are in Settings > Run and Debug, and its environment variables in Settings > Environment.
- With **Show all targets** on in Settings > Build, a list beside Run holds every CMake target, the engine's and plugins' too. Build, Run and Debug use the one chosen.

## Build cache

Every project compiles the engine and its plugins for itself. With the cache they are compiled once, then reused by every project and by Clean Build. A project's own files are never shared with another.

It is on from the start. The first build downloads [ccache](https://ccache.dev), about 2 MB, and the cache takes up to 1 GB in Glist Studio's folder. Settings > Build turns it off, and Help > Repair IDE empties it. Web builds do not use it.

## Debugger

Click beside a line number to set a breakpoint, then press F6. While the program is paused:

- Step over, into and out of functions, and see the variables and the call stack.
- Point at a variable to see its value; structs and pointers open as a tree.

A crash stops on the line where it happened, and names the signal or exception.

On Windows, the studio installs the debugger (GDB) for you. [What it uses on macOS and Linux](../README.md#other-tools-it-uses)

## Profiling

Run > Profile with Tracy shows where each frame's time goes. It builds the project with Glist Engine's [Tracy](https://github.com/wolfpld/tracy) profiling in, apart from the normal build (in `_build/Profile`), and runs it with Tracy's viewer connected.

The studio downloads the viewer that fits your engine when it is first needed, or from Settings > Run and Debug. Tracy does not publish one for every computer: Intel Macs, for example, have none.

## Run in the browser

Run > Run Web Version builds the project for the web and runs it in a tab of the studio.

- What the app prints goes to the Output panel.
- Buttons start it over, or open it in your browser.
- It pauses while another tab is in front of it, and stops when its tab closes.

The build uses Emscripten and the gipWebGL plugin. Both install when asked; Emscripten takes about 1 GB in Glist Studio's folder. One that `EMSDK` names, or one in Glist's folder, is used too. The plugin is added for this build only, in `_build/Web`, so the project stays as it is.

## Share Online

Run > Share Online gives the web version a public link, so others can try it on a computer or a phone with nothing to download.

1. The tab says what sharing means before anything goes online.
2. Start Sharing builds the app and shows the link, with a code to point a phone at.
3. Stop Sharing, or closing the tab, ends it.

Good to know:

- It is for testing. The address is new each time, and the app runs from your computer, only while Glist Studio is open.
- Anyone with the link can open the app until you stop. Only a copy of the app's page and its files is shared, nothing else on the computer. The studio checks that the link leads there and nowhere else before it shows it.
- Run the web version again, and the same link gives the new one.
- The link comes from [Cloudflare's quick tunnels](https://developers.cloudflare.com/tunnel/get-started/quick-tunnels/), with no account needed. The first time, the Cloudflare CLI ([cloudflared](https://github.com/cloudflare/cloudflared)) is installed, 20 to 56 MB.

For something that stays online, [export the web version](#export-for-the-web).

## Export

Run > Export makes something to give to others, in the project's `_export` folder. Choose where it should run:

| Export for | What you get | What it needs |
| --- | --- | --- |
| [Windows, macOS or Linux](#export-for-this-computer) | The app with everything it needs, and a `.zip` or `.tar.gz` of it | A computer with that system |
| [The web](#export-for-the-web) | A page to upload | Emscripten and gipWebGL |
| [Android](#export-for-android) | An `.apk`, and an `.aab` for Google Play | Android Studio's tools and gipAndroid |
| [iOS](#export-for-ios) | An app for a simulator, your own devices or the App Store | A Mac with Xcode, and gipIOS |

A form sets the app's name, ID, version, build number and icon, and keeps them in the project's `export.json`. The export is built apart, so your normal build stays as it is.

### Export for this computer

You get an `.app` on a Mac, or a folder with the program on Windows and Linux, and a `.zip` (`.tar.gz` on Linux) of it. The assets are in it, and every library the app and its plugins load that is not part of the system. The program finds its assets however it is opened.

To export for another system, open the project in Glist Studio on that system.

### Export for every Mac

An app exported on a Mac runs on Intel and Apple silicon alike, from macOS 12 on.

Libraries that Homebrew or MacPorts installed fit only the Mac they are on. So the first time, the studio downloads [MacPorts](https://www.macports.org)' ready-made packages for both processors and [MoltenVK](https://github.com/KhronosGroup/MoltenVK), about 110 MB, checks MacPorts' signature on each, and joins them. MacPorts itself need not be installed.

If a plugin has a library for one processor only, the studio says which, and can export for Macs like yours instead.

### Export for the web

You get the page that [Run Web Version](#run-in-the-browser) makes, ready to upload to a site such as itch.io.

### Export for Android

You get an `.apk` to put on phones. Signed with a key of your own, you also get an `.aab` for Google Play.

- The form adds how the phone is held, the status bar, the permissions the app may ask for, and the key. The studio can make the key. It remembers the key's file and alias on this computer, but never its password.
- The app is built through the gipAndroid plugin with Google's own tools, the ones Android Studio installs. Gradle downloads what is missing, such as the NDK, the first time.
- `_build/Android` is a Gradle project that Android Studio opens too.

### Export for iOS

On a Mac with Xcode, choose one of three:

- **A simulator on this Mac**: the app starts there right away.
- **My own iPhones and iPads**: an `.ipa` for the devices registered with your team.
- **The App Store and TestFlight**: an `.ipa`, and an archive that Xcode uploads. This needs a paid membership in the Apple Developer Program.

The form adds the orientation, the status bar, what the app uses the camera, the microphone or the location for, and the team that signs it. The app is built through the gipIOS plugin in an Xcode project in `_build/iOS`, which a button opens in Xcode.

### After an export

A tab says what was made, where it does not work, and what comes next, with a button for each step:

- **A simulator's app**: export it for your own iPhone or for TestFlight.
- **An App Store build**: open it in Xcode's Organizer, which uploads it.
- **An `.apk`**: install it on the phones connected by cable.
- **An `.aab`**: open the Play Console.
- **A web version**: share it online for a while, or put it on itch.io.

The Export dialog leads back to this tab later. It also notices a build number that already went to a store, as stores take each only once.

## Git

Git is off until you turn it on in Settings > Git. It is laid out as in JetBrains IDEs:

- a Commit view beside the explorer, and diffs in the editor
- the log with its graph, branches, remotes and stashes
- blame beside the lines, and conflict resolution

It works for the engine's and the plugins' own repositories too. Pushed commits and protected branches are kept from being rewritten.

## Terminal

A terminal in the project folder, or in any folder through Show in, in the explorer's menu. It finds the same tools as builds do. Settings > Environment chooses the shell.

## Coding agents

Claude Code, Codex, Gemini CLI and Antigravity run in an Agent tab, in the open project. They are off until you turn them on in Settings > Agents. All but Antigravity can be installed there too, into Glist Studio's folder, with nothing else on the computer changed.

### Glist Engine's tools for agents

Claude Code, Codex and Gemini CLI get tools of Glist Engine's own, so they need not guess how to write Glist code:

- a guide to how a Glist app is laid out and written
- the engine's classes and functions, searched and read from its own headers
- the engine's sample apps, and the plugins installed and used
- the open project, and a build that answers with each error's file and line
- what the editor shows: the file in front, the cursor, the selected lines and the open tabs, so "this function" needs no pasting

They get these from the Agent tab by themselves, without their own settings being changed; Gemini CLI does when Glist Studio installed it. Settings > Agents turns this off.

### Using the tools elsewhere

The tools are an MCP server, `mcp/glist-mcp.js`, that needs only Node.js 18 or later. Glist Studio keeps a copy in its folder (`~/dev/glist/GlistStudio`, or `C:\dev\glist\GlistStudio` on Windows) for any other MCP client. With Claude Code, for example:

```sh
claude mcp add glist -- node ~/dev/glist/GlistStudio/mcp/glist-mcp.js
```

Started from a project's folder, it finds the engine and the plugins beside it. `GLIST_PROJECT`, `GLIST_ENGINE`, `GLIST_PLUGINS`, `GLIST_CMAKE` and `GLIST_GENERATOR` say otherwise. What the editor shows comes only with `GLIST_EDITOR`, the file Glist Studio writes it to while an agent of its own runs.

## Plugins

The Plugins view lists GlistPlugins' plugins and AITIAL's OpenWhiz.

- One click installs a plugin into `glistplugins`, and another adds it to the project. Click a plugin to read its README.
- Updates are offered as they come. Work of your own in a plugin is kept, on a stash or a branch.

gipDebug is not listed, since the studio installs its own debugger.

### Plugin sources

The + in the Plugins view adds a source of your own: a user, a group or one project, on GitHub or a GitLab server. From a user or a group, only projects whose names start with `gip` are listed. They install and update like the others.

A GitLab server that needs a sign-in is read with an access token with the scopes `read_api` and `read_repository`. Git's credential store keeps the token; it is never written to a Glist Studio file, a command line or a plugin's Git settings.

## Glist Engine

- **Installing**: when Glist Engine is missing, the studio installs it with the engine's own installer.
- **Updating**: the Engine view shows the engine the project uses, its branch and commit, and GlistEngine's new commits, which one click brings in. Work of your own is kept.
- **Forks**: an engine or plugin cloned from your own fork gets the original as `upstream`, to update from.

## Languages, themes and scale

- The studio is in English, Turkish and French. Git's and the compilers' messages come in the same language where they have it.
- Settings > Appearance has the themes and the fonts, and imports VS Code themes.
- Settings > General scales everything up to 300%, for projectors.

## Updates and downloads

- Glist Studio updates itself: it downloads a new version in the background and installs it when it restarts. Settings > General turns this off, or takes previews too, which are built from every change before a release.
- Anything that downloads, such as an update, a plugin or Emscripten, has a notice in the corner that shows how far it is until it is done. Hidden, it goes on in the background.
- What the studio downloads to run, such as ccache, cloudflared or Tracy's viewer, is checked against a checksum before it is used.

## Repair IDE

Help > Repair IDE checks what could be wrong and fixes what it can: background work that stopped answering, code help that stopped, or a lock Git left behind. It empties the build cache when asked, and says what to do about the rest.

## Microsoft Defender

On Windows, Microsoft Defender reads every file a build writes, which slows builds down. The studio can tell it to leave the Glist folder alone. It offers this after the first build, and in Settings > Build.

Windows asks for an administrator. The command that runs is shown first, and can be copied for whoever looks after the computer. The same place undoes it.
