# 言葉の魔法 · Kotoba no Mahō

A native Unreal Engine 5.6 C++ port of the Kotoba no Mahō vocabulary journey. Fude is the brush spirit and remains the internal project name. This first playable version keeps the 2D pixel art and uses the engine's HUD, keyboard and mouse input, audio and local save slots. It runs offline with the packaged data. There is no browser component in the Unreal game.

## Play

Open [Fude/Fude.uproject](Fude/Fude.uproject) with UE 5.6 and a compatible C++ toolchain. Allow the game module to build. For a Windows source build, see [packaging and prerequisites](Distribution/README.md). If necessary regenerate the project files, build FudeEditor in Development Editor and then open the project.

Press Play or launch Standalone Game. The project uses the engine's empty Entry map. The world appears at runtime through AFudeHUD. The editor viewport is expected to be empty before Play. Use Backspace to pause if the editor captures Escape.

For a quick trial without Unreal, open the separately supplied **Kotoba-no-Maho-Playtest.html** in a desktop browser. It runs the same C++ gameplay, drawing code and art through WebAssembly, with a different host for sound, controls and storage. Save progress lives in that browser when local storage is available. The Unreal version uses Fude and FudeBackup save slots. The preview, web RPG, Android and Unreal saves are independent.

| Action | Controls |
| --- | --- |
| Move | Click a walkable tile or hold WASD / arrow keys |
| Start, confirm, continue | Enter, Space, E or click |
| Answer a question | 1–4, arrows and Enter, or click |
| Open the lesson book on the map | L, click Book or click the teacher |
| Change unlocked chapter in the book | Left and right |
| Pause or go back | Escape, Backspace in the editor, or Menu |
| Toggle fullscreen | F in the browser or a standalone game |
| Quit | Menu → Quit |

Select **Begin your first spell** for five words. A first clear on three correct answers earns 51 XP and level 2. Mistakes wait for acknowledgement. The first two regions recheck misses when needed. A saved lesson resumes at the same prompt. Finish it before starting another. Use Explore to find the golden scroll in each region. It unlocks a fifth heart for that region's guardian. Explore is optional.

Clear the region's lessons to challenge its guardian. Land eight hits without a timer. The fourth confirmed hit saves a checkpoint. Defeating the guardian unlocks the next region. The lesson book lets you replay earlier lessons.

## Scope

- 611 words, 42 vocabulary lessons, the 12 main outdoor maps and the same early lesson reward curve as the smoother-progression branch. The map retains its original collision grid with new teaching and guardian positions.
- All 12 guardians share a new word battle for this edition. The full web RPG's individual boss mechanics, interiors, story scenes, shop conversations, random encounters, drawing, listening, spaced review and remaining mini-games have yet to be ported. The audio is generated feedback tones. No remote AI or external voice service runs.
- The smoke checks below cover portable C++ and the local depot preparation tool. Compiling FudeEditor, running the packaged game on Windows and testing it through Steam remain separate release checks. No Steamworks API is linked. No credentials or App ID are included. See [asset notes](../STEAM-ASSETS.md) before distribution.

## Build and verification

Run the following from the folder containing Unreal with a C++17 compiler and Node 24. Executables in this example are written to a temporary directory.

```sh
S=Unreal/Fude/Source/Fude
g++ -std=c++17 -Wall -Wextra -Werror -fno-exceptions -fno-rtti Unreal/Tests/lesson.cpp -o /tmp/fude-lesson
/tmp/fude-lesson
g++ -std=c++17 -Wall -Wextra -Werror -fno-exceptions -fno-rtti -I "$S/Public" "$S/Private/FudeGame.cpp" "$S/Private/FudeDisplay.cpp" Unreal/Tests/game.cpp -o /tmp/fude-game
/tmp/fude-game
node Unreal/Distribution/check-preview.mjs
```

The lesson test covers both outcomes for each opening answer pattern and draft replay. The game test walks the whole journey, retries after defeat, reloads saves and collects each map reward using the drawing coordinates. The Steam test uses a synthetic archive.

To rebuild the standalone browser playtest, install [WASI SDK 25](https://github.com/WebAssembly/wasi-sdk/releases/tag/wasi-sdk-25) and use Python 3.

```sh
python3 Unreal/Preview/build.py --sdk /path/to/wasi-sdk --out Kotoba-no-Maho-Playtest.html
```

### Updating the curriculum or artwork

Content/Data contains the generated files for the native project. No Node installation or separate font pack is needed to play. To regenerate them, use the [full Fude repository](https://github.com/Ashail33/Fude/tree/unreal-engine) with Node 24, fontconfig and Noto Sans CJK JP Bold installed. Run from the repository root.

```sh
npm ci
node --experimental-strip-types scripts/export-unreal.mjs
node --experimental-strip-types scripts/export-unreal-art.mjs
node scripts/pack-unreal.mjs
```

The exporters read original local game data and sprite code. Book.tsv and letters.png must stay together. The game uses a fixed region and lesson count. When changing the catalogue order or size, update the validation and version the save schema. Verify credits and font licence if replacing art or typefaces.
