# Kotoba no Mahō asset checklist for Steam

## Native Unreal Engine 5.6 edition

Stage the `Windows` archive from [the packaging kit](Unreal/Distribution/README.md). Check the generated inventory and the assets below before submitting a release.

| Asset | What to verify |
| --- | --- |
| Game data and artwork | The project exports its vocabulary, progression, outdoor maps, character sprites and guardian art to `Unreal/Fude/Content/Data/`. Stage the complete directory. Check Japanese text, maps and portraits offline. |
| Japanese glyphs | `letters.png` is a bitmap atlas rendered from Noto Sans CJK JP Bold. Keep `Noto-LICENSE.txt` alongside it with the original copyright and [SIL Open Font License 1.1](https://github.com/notofonts/noto-cjk/blob/main/Sans/LICENSE). Retain those terms for the font data if rebuilding the atlas. |
| Engine | Retain Epic and applicable third-party notices. If the game has credits, include Epic’s prescribed trademark and copyright lines with the product name and current year. Check section 7 of the [Unreal Engine EULA for this version](https://www.unrealengine.com/eula/unreal) and the licences in the installed engine. |

**Keep KanjiVG stroke paths out of this project.** The Unreal 5.6 agreement lists CC BY-SA among incompatible licences in section 6(c). For future drawing lessons, use independently authored paths or obtain compatible permission. Confirm the agreement accepted for the project if changing engines or versions. [Epic changed the agreement with UE 5.9](https://www.unrealengine.com/news/whats-changing-in-the-unreal-engine-eula-with-5-9).

Complete the [Steamworks Content Survey](https://partner.steamgames.com/doc/gettingstarted/contentsurvey) for the actual release. Review player-facing AI-assisted content including artwork, narrative, translations and audio. If enabling live generation, describe the safeguards. Use screenshots of the edition being shipped.

## Original web version and optional imports

The following resources are outside the native build. Check these rights before adding any of them or distributing the web edition separately.

- [KanjiVG](https://kanjivg.tagaini.net/) permits commercial use of its stroke paths under [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/legalcode.en). Keep the [attribution and extraction notes](https://github.com/Ashail33/Fude/blob/smoother-progression/src/data/STROKES_LICENSE.md) with the adapted data. Preserve its licence and avoid additional restrictions on copying it.
- The repo has 520 [ElevenLabs](https://elevenlabs.io/docs/help-center/legal/can-i-publish-the-content-i-generate-on-the-platform) MP3s in `public/voice/`. Verify commercial rights for the generation dates, voices and inputs before shipping. The repo does not document the subscription at generation. Free and beta output lack commercial clearance.
- [Higgsfield](https://higgsfield.ai/creator-hub/help-center/account/who-owns-my-generations-and-can-i-use-them-commercially) generally allows commercial output. For each optional illustration, model, prop or texture listed in `art-src/`, verify provenance, rights to input images and likenesses, and any applicable model terms.
- The web stylesheet requests Nunito, M PLUS Rounded 1c and Klee One remotely. If packaging font files, include their copyright and licence notices from the exact [Google Fonts](https://github.com/google/fonts) revision used.
