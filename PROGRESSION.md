# Beginner playtest

Start from an empty save on a small touch screen. Choose **Quick start · 5 words** to begin at once, or **New Game** to name the mage and follow the story. The quick route uses Mage and Grow with me. Deferred scenes are available through **Menu → Memories**.

## Opening checks

1. Meet fire, water, tree, dog and cat. Miss three of the five words. A short second round should ask only about missed words. One correct answer now finishes the lesson. With no featured bonus expect one star, 51 XP, level 2 and **Scroll of Kana I**. The first mistakes should still appear in the review history. Both the heading and Next should be visible at 360 × 740.
2. On another save, exit during a correction, reload, and resume the same lesson. Check the word and answer order. Finish the lesson. Each answer should appear only once in the review history. An unsuccessful attempt gives practice XP and keeps the scroll locked. Incomplete lessons give no XP.
3. Start the scroll immediately. The character should stay visible without notices. Use **Show me** repeatedly while tracing. Every stroke still needs the right shape and direction. Completed guided work counts toward clearing the trial. Aided recall remains due for practice. Test very quick strokes again in the Fields.
4. Give Mina four incorrect greetings. Then greet her, request all three spells and thank her. At 5/9 the score rounds to 56% and the completed conversation earns one star. Check that running out of hearts before completing the task still fails.
5. The Elder now teaches the other ten words from the old opening lesson. The first defence draws from those fifteen. Miss a few first casts and destroy all eight blocks. Below 60%, answer a fresh question for each rescued block until the threshold is met or the questions run out. Blocks that landed do not earn another chance. After a loss, retry with slower blocks.
6. Visit the well with a faded water card and leave the quiz unanswered for at least six seconds. There should be no new error. In **Village Whispers** miss six of ten words. Two correct rechecks should clear the trial. A second miss should never produce a third attempt at the same prompt. On replay, check that hearts return. Check the next objective. If the ward still stands, talk to the Kana Oni at the north gate and gather any two of the three supplies.
7. Defeat a phase of the Oni, then exit and reopen the battle. Resume with full hearts in the next phase. The first clear is untimed. A checkpoint win gives one star. A full replay starts from the beginning with the normal timer and can earn all three stars. After victory, try deferring the story and check the travel hint once back on the map.
8. The story continues in the Fields. Its vocabulary lessons also offer a second chance. In Speed Casting the enemies take 50% longer to approach before the first clear. The round stays at 60 seconds. Check that an ordinary replay restores standard timing.
9. Import an older save with First Words I cleared. The new opening lesson should be credited, the original score kept and no duplicate XP paid.

## Balance targets

| Level | Original total XP | Current total XP |
| --- | ---: | ---: |
| 2 | 120 | 50 |
| 3 | 300 | 175 |
| 4 | 540 | 450 |
| 5 | 840 | 800 |
| 6 | 1,200 | 1,200 |

From level 6 onward the original curve applies. The automatic language setting still waits for kana knowledge. XP alone cannot clear a trial.

Run `npm test` for the regression suite. The battle test uses 300 seeded encounters per region with a fighter who answers 75% correctly and lands critical hits on 40% of correct answers. Arrival levels come from first clears at 75% score, without optional mastery, quests, chests or featured bonuses. The existing target is above 85% wins per region. Bosses, navigation and handwriting have separate tests.

## First session with learners

Give a beginner the game without directions. Observe whether they find the first lesson, how long they take to earn their first star, whether they recover from a miss and where they choose to stop. After Mina, ask what they think they earned. Compare the original and revised versions with different first-time learners. Check next-day recall and return visits separately. Simulation only measures game mechanics.
