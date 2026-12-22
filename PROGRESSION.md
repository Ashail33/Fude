# Progression playtest

Start a new game with **Grow with me**. In the first village, choose **Your First Spell** or visit the Elder’s House in the northwest. The first five words are fire, water, tree, dog and cat. Each is introduced before it can appear as an answer. Missing a word leaves its meaning and pronunciation on screen until the player continues.

## What to check

1. Miss three of the five words. A short second round should ask only about missed words. One correct answer now finishes the lesson. Check for one star, 51 XP, level 2 and **Scroll of Kana I**. The first mistakes should still appear in the review history.
2. Start again in a separate save and miss every question, including the second round. The lesson should offer another attempt and keep the earned practice XP. The scroll should stay locked until the player recalls three distinct words.
3. Return to the world and open **Menu → Next trial**. Use **Show me** repeatedly while tracing. Every stroke still needs the right shape and direction. Completed guided work counts toward clearing the trial. Aided recall remains due for practice.
4. Ask the merchant for all three spells. The Elder now teaches the other ten words from the old opening lesson. The first defense draws from those fifteen. Try missing a block, then losing the trial and retrying. The next attempt gives more time.
5. After **Village Whispers**, check the next objective. If the ward still stands, talk to the Kana Oni at the north gate and gather any two of the three supplies. If the ward is open, the game should offer the boss. The next recommended lesson after victory is in the Fields. Village Mastery remains available.
6. Import a save with a previous First Words I clear. Check that the new opening lesson is credited, the original score remains and no XP is paid twice.

## Balance targets

| Level | Previous total XP | New total XP |
| --- | ---: | ---: |
| 2 | 120 | 50 |
| 3 | 300 | 175 |
| 4 | 540 | 450 |
| 5 | 840 | 800 |
| 6 | 1,200 | 1,200 |

From level 6 onward the original curve applies. The automatic language setting still waits for kana knowledge. XP alone cannot clear a trial.

Run `npm test` for the regression suite. The battle simulation uses 300 seeded encounters per region. Its fighter answers 75% correctly and lands critical hits on 40% of correct answers. Arrival levels come from first clears at 75% score, without optional mastery, quests, chests or featured bonuses. The existing target is above 85% wins per region. Bosses, navigation and handwriting have separate tests.

## First session with learners

Give a beginner the game without directions. Observe whether they find the first lesson, how long they take to earn their first star, whether they recover from a miss and where they choose to stop. Ask what they think they should do next. Compare the original and revised versions with different first-time learners so prior exposure does not make the second run easier. Check return visits separately. Simulation only measures game mechanics.
