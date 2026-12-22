// g++ -std=c++17 -Wall -Wextra -Werror Unreal/Tests/lesson.cpp -o /tmp/fude-lesson && /tmp/fude-lesson
#include "../Fude/Source/Fude/Public/FudeLesson.h"

#include <cassert>
#include <iostream>
#include <set>

namespace
{
using namespace Fude;

const std::vector<Word> FirstSpell{
    {"hi", "火", "ひ", "fire", "hi"},
    {"mizu", "水", "みず", "water", "mizu"},
    {"ki", "木", "き", "tree", "ki"},
    {"inu", "犬", "いぬ", "dog", "inu"},
    {"neko", "猫", "ねこ", "cat", "neko"},
};

void CheckResume(const Lesson& Original, unsigned Seed)
{
    Lesson Restored;
    assert(Restored.Restore(FirstSpell, Seed, Original.Actions()));
    assert(Restored.Actions() == Original.Actions());
    assert(Restored.Score() == Original.Score() && Restored.Picked() == Original.Picked());
    assert(Restored.StepIndex() == Original.StepIndex() && Restored.StepCount() == Original.StepCount());
    assert(Restored.IsRetry() == Original.IsRetry() && Restored.IsMeet() == Original.IsMeet());
    assert(Restored.JapanesePrompt() == Original.JapanesePrompt() && Restored.Done() == Original.Done());
    assert(Restored.Current().Id == Original.Current().Id);
    assert(Restored.ChoiceCount() == Original.ChoiceCount());
    for (int I = 0; I < Original.ChoiceCount(); ++I)
        assert(Restored.Choice(I).Id == Original.Choice(I).Id);
}

// Exercise all first-round answer patterns. Each learner then either recalls
// every miss on recheck or still needs help with all of them.
void FirstLesson(unsigned Pattern, bool Recover)
{
    Lesson Session;
    assert(Session.Start(FirstSpell, Pattern));
    assert(Session.Total() == 5 && Session.Target() == 3 && Session.StepCount() == 10);
    for (const auto& W : FirstSpell)
    {
        assert(Session.IsMeet() && Session.Current().Id == W.Id);
        assert(!Session.Answer(0) && Session.CorrectIndex() == -1);
        CheckResume(Session, Pattern);
        assert(Session.Next());
    }

    std::set<std::string> Asked, Missed;
    int Initial = 0;
    for (int I = 0; I < 5; ++I)
    {
        assert(!Session.IsMeet() && !Session.IsRetry() && !Session.Next());
        assert(Session.JapanesePrompt() == (I % 2 == 0));
        assert(Session.ChoiceCount() == 3 && Asked.insert(Session.Current().Id).second);
        std::set<std::string> Options;
        for (int J = 0; J < 3; ++J) Options.insert(Session.Choice(J).Id);
        assert(Options.size() == 3 && Options.count(Session.Current().Id) == 1);
        assert(!Session.Answer(-1) && !Session.Answer(3));
        const bool Hit = (Pattern & (1u << I)) != 0;
        if (Hit) ++Initial;
        else Missed.insert(Session.Current().Id);
        const int Pick = (Session.CorrectIndex() + (Hit ? 0 : 1)) % 3;
        assert(Session.Answer(Pick) && !Session.Answer(Session.CorrectIndex()));
        assert(Session.Picked() == Pick && Session.Score() == Initial);
        CheckResume(Session, Pattern);
        assert(Session.Next());
    }
    assert(Session.IsRetry() == (Initial < 3));
    const auto Remaining = Session.StepCount();
    int Retried = 0;
    while (!Session.Done())
    {
        assert(Session.IsRetry() && Session.Score() < 3 && !Session.IsMeet());
        assert(Missed.erase(Session.Current().Id) == 1);
        assert(Session.Answer((Session.CorrectIndex() + (Recover ? 0 : 1)) % 3));
        CheckResume(Session, Pattern);
        assert(Session.Next());
        ++Retried;
    }
    if (Initial < 3) assert(Retried == (Recover ? 3 - Initial : Remaining));
    assert(Session.Score() == (Initial < 3 && Recover ? 3 : Initial));
    assert(!Session.Next() && !Session.Answer(0));
    CheckResume(Session, Pattern);
}

void DraftCompatibility()
{
    Lesson L;
    assert(!L.Start({}, 42));
    assert(!L.Start({FirstSpell[0], FirstSpell[0]}, 42));
    assert(L.Start(FirstSpell, 42));
    for (int I = 0; I < 5; ++I) assert(L.Next());
    // Lock the seed mapping across standard libraries and future releases.
    assert(L.Current().Id == "hi" && L.Choice(0).Id == "hi");
    assert(L.Choice(1).Id == "neko" && L.Choice(2).Id == "inu");
    assert(L.Answer(1));
    const auto Saved = L.Actions();
    auto Other = FirstSpell;
    std::swap(Other[1], Other[2]);
    assert(!L.Restore(Other, 42, Saved));
    assert(!L.Restore(FirstSpell, 43, Saved));
    assert(!L.Restore(FirstSpell, 42, Saved, false));
    assert(!L.Restore(FirstSpell, 42, Saved + "0")); // Cannot answer twice.
    assert(!L.Restore(FirstSpell, 42, Saved + "NN")); // Cannot skip a quiz.
    assert(!L.Restore(FirstSpell, 42, Saved + "N?"));
    assert(L.Actions() == Saved && L.Picked() == 1);
}

void LongerLesson()
{
    // r10-words-4 has 11 words. Its last chunk has one new word and still
    // needs three distinct distractors, taken from words already introduced.
    auto Words = FirstSpell;
    for (const auto* Id : {"tori", "sakana", "hana", "yama", "kawa", "sora"})
        Words.push_back({Id, Id, Id, Id, Id});
    Lesson L;
    assert(L.Start(Words, 123, false, false));
    assert(L.Target() == 7 && L.StepCount() == 22);
    std::set<std::string> Seen, Tested;
    while (!L.Done())
    {
        assert(!L.IsRetry());
        if (L.IsMeet()) Seen.insert(L.Current().Id);
        else
        {
            assert(Tested.insert(L.Current().Id).second && L.ChoiceCount() == 4);
            for (int I = 0; I < 4; ++I) assert(Seen.count(L.Choice(I).Id));
            assert(L.Answer((L.CorrectIndex() + 1) % 4));
        }
        assert(L.Next());
    }
    assert(L.Score() == 0 && Seen == Tested && Seen.size() == Words.size());
    assert(L.Start(Words, 123, true, false)); // Region 2 also offers rechecks.
    while (!L.IsRetry())
    {
        if (!L.IsMeet()) assert(L.ChoiceCount() == 4 && L.Answer((L.CorrectIndex() + 1) % 4));
        assert(L.Next());
    }
    assert(L.StepCount() == 11);
}

void Progression()
{
    const auto First = RewardFor(3, 5, 0);
    assert(First.Xp == 51 && First.Stars == 1 && First.Shards == 15);
    assert(LevelForXp(First.Xp) == 2 && LevelForXp(49) == 1);
    const auto Replay = RewardFor(3, 5, 1);
    assert(Replay.Xp == 34 && Replay.Stars == 1 && Replay.Shards == 7);
    assert(RewardFor(2, 5, 0).Xp == 26 && RewardFor(2, 5, 0).Stars == 0);
    assert(RewardFor(4, 5, 0).Stars == 2 && RewardFor(5, 5, 0).Xp == 75);
    assert(RewardFor(5, 5, 1).Shards == 20 && RewardFor(5, 5, 3).Shards == 10);
    assert(RewardFor(7, 11, 0, 1.2).Xp == 64 && RewardFor(11, 11, 0, 1.2).Xp == 90);
    assert(RewardFor(0, 0, 0).Xp == 0 && RewardFor(6, 5, 0).Xp == 0);
    assert(XpForLevel(3) == 175 && XpForLevel(4) == 450 && XpForLevel(5) == 800);
    for (int Level = 2; Level <= 100; ++Level)
    {
        const int Xp = XpForLevel(Level);
        if (Level >= 6) assert(Xp == 30 * (Level - 1) * (Level + 2));
        assert(LevelForXp(Xp) == Level && LevelForXp(Xp - 1) == Level - 1);
    }
}
} // namespace

int main()
{
    for (unsigned Pattern = 0; Pattern < 32; ++Pattern)
        for (bool Recover : {false, true}) FirstLesson(Pattern, Recover);
    DraftCompatibility();
    LongerLesson();
    Progression();
    std::cout << "Passed 64 first-lesson paths, draft replay, longer lessons and progression.\n";
}
