# Kotoba no Mahō for Windows and a local SteamPipe preview

The [Unreal 5.6 project](../Fude/Fude.uproject) builds a **Win64 Shipping** game. These tools run locally. They never start SteamCMD, request credentials, upload a depot or set a branch live.

## Package and launch

Run from the repository root on Windows with Unreal Engine 5.6 and its C++ toolchain installed. Epic recommends [Visual Studio 2022 17.14 with Game development with C++ and the Windows SDK](https://dev.epicgames.com/documentation/en-us/unreal-engine/setting-up-visual-studio-development-environment-for-cplusplus-projects-in-unreal-engine?application_version=5.6). Close the editor first. The project already includes the lesson data and art.

```powershell
.\Unreal\Distribution\Package-Windows.ps1 -Smoke
```

The script looks for `C:\Program Files\Epic Games\UE_5.6`. Use `-EngineRoot 'D:\Epic\UE_5.6'` for another installation and `-OutputRoot 'D:\FudeBuilds'` for a shorter output path. Omit `-Smoke` to skip launching. Each invocation gets a fresh archive under `Unreal\Distribution\out\<timestamp-id>\Windows` by default.

The script runs Epic’s [BuildCookRun](https://dev.epicgames.com/documentation/en-us/unreal-engine/build-operations-cooking-packaging-deploying-and-running-projects-in-unreal-engine?application_version=5.6) for the `Fude` target with `/Engine/Maps/Entry`, the project’s game default map. The [Additional Non-Asset Directories to Copy](https://dev.epicgames.com/documentation/en-us/unreal-engine/project-section-of-the-unreal-engine-project-settings?application_version=5.6) setting stages `Data` as loose files. Both executables and every file in `Fude\Content\Data` are checked before launch.

**Smoke test.** On a test Windows account, check the opening screen, Japanese text, map, actors and first lesson. Answer a question, quit normally and relaunch the same `Windows\Fude.exe` to verify progress. The launch uses the game’s normal save location. A successful process start alone cannot confirm these checks.

## Inspect the depot locally

Use Node.js 22.6 or newer. Copy the printed archive path into `$windows`. The commands use only Node’s built-in modules.

```powershell
$windows = 'D:\FudeBuilds\<timestamp-id>\Windows'
node .\Unreal\Distribution\New-SteamPreview.mjs $windows
```

This writes `inventory.json` in a fresh sibling directory named `Preview-*`. It checks the launchers, Pak and IoStore containers and every loose data file against this checkout. Review included paths and byte counts plus the exclusions for debug files, logs and `steam_appid.txt`. Only `Windows` is the proposed depot root. Set the Windows launch executable to `Fude.exe` in Steamworks.

To also generate `app_build.vdf` and `depot_build.vdf`, supply the project’s numeric App ID and Windows Depot ID from Steamworks.

```powershell
$app = Read-Host 'App ID'
$depot = Read-Host 'Windows Depot ID'
node .\Unreal\Distribution\New-SteamPreview.mjs $windows $app $depot
```

The [SteamPipe templates](SteamPipe/) use `"Preview" "1"`, map the sibling `Windows` folder recursively and keep the cache outside it. Move both folders together. The local inventory is a file check. Valve’s [SteamPipe preview](https://partner.steamgames.com/doc/sdk/uploading) would create its own manifests and logs when run separately. Before release, review the [asset checklist](../../STEAM-ASSETS.md) and test [Windows prerequisites](https://partner.steamgames.com/doc/features/common_redist) on a clean PC.

To exercise the generator without a Windows build, run `node Unreal/Distribution/check-preview.mjs`. It creates a temporary fixture with dummy executables and the real data, checks the output and failure paths, then removes only that fixture.
