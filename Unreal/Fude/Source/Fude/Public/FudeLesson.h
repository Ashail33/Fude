#pragma once

#include <algorithm>
#include <cmath>
#include <cstdint>
#include <limits>
#include <random>
#include <string>
#include <utility>
#include <vector>

namespace Fude
{
struct Word
{
    std::string Id, Jp, Kana, En, Romaji;
};

struct Reward
{
    int Stars = 0;
    int Xp = 0;
    int Shards = 0;
};

// Match src/engine/rewards.ts. Only the first five thresholds differ from the original curve.
inline int XpForLevel(int Level)
{
    constexpr int Early[] = {0, 50, 175, 450, 800};
    if (Level <= 1) return 0;
    if (Level <= 5) return Early[Level - 1];
    constexpr int Limit = (std::numeric_limits<int>::max)();
    const std::int64_t Product = (Level - 1) * (Level + 2LL);
    return Product > Limit / 30 ? Limit : static_cast<int>(30 * Product);
}

inline int LevelForXp(int Xp)
{
    int Level = 1;
    // A clipped threshold is unreachable, even for the largest representable save.
    while (XpForLevel(Level + 1) < (std::numeric_limits<int>::max)() && XpForLevel(Level + 1) <= Xp) ++Level;
    return Level;
}

// Lesson rewards from recordResult in src/engine/store.ts. PreviousStars is the
// best result, not the last attempt. A failed replay never lowers that best.
inline Reward RewardFor(int Score, int Total, int PreviousStars, double StageBonus = 1.0)
{
    if (Total <= 0 || Score < 0 || Score > Total) return {};
    const double Accuracy = static_cast<double>(Score) / Total;
    const int Stars = Accuracy >= 0.95 ? 3 : Accuracy >= 0.8 ? 2 : Accuracy >= 0.6 ? 1 : 0;
    const double FirstClear = Stars > 0 && PreviousStars == 0 ? 1.5 : 1.0;
    const int Xp = static_cast<int>(std::round((10 + 40 * Accuracy) * StageBonus * FirstClear));
    const int Shards = static_cast<int>(std::round(Xp / 5.0)) + 5 * (std::max)(0, Stars - PreviousStars);
    return {Stars, Xp, Shards};
}

// Input-driven version of src/games/Lesson.tsx. A quiz remains on screen after
// Answer until Next, so the caller can show the correction without a timer.
class Lesson
{
public:
    bool Start(const std::vector<Word>& Words, unsigned Seed, bool Early = true, bool Village = true)
    {
        Lesson Fresh;
        if (!Fresh.Build(Words, Seed, Early, Early && Village)) return false;
        *this = std::move(Fresh);
        return true;
    }

    // Rebuild, then replay only legal inputs. A corrupt or outdated draft cannot
    // replace a working lesson or grant credit for a quiz the player never saw.
    bool Restore(const std::vector<Word>& Words, unsigned Seed, const std::string& Saved,
                 bool Early = true, bool Village = true)
    {
        Lesson Fresh;
        if (!Fresh.Build(Words, Seed, Early, Early && Village)) return false;
        const auto Prefix = Fresh.Log.size();
        if (Saved.compare(0, Prefix, Fresh.Log) != 0) return false;
        for (auto I = Prefix; I < Saved.size(); ++I)
        {
            if (Saved[I] == 'N')
            {
                if (!Fresh.Next()) return false;
            }
            else if (!Fresh.Answer(Saved[I] - '0')) return false;
        }
        *this = std::move(Fresh);
        return true;
    }

    const std::string& Actions() const { return Log; }
    int Total() const { return static_cast<int>(Deck.size()); }
    int Target() const { return (3 * Total() + 4) / 5; } // ceil(60%)
    int Score() const { return Correct; }
    int StepIndex() const { return Cursor; }
    int StepCount() const { return static_cast<int>(Round.size()); }
    int Picked() const { return Selection; }
    bool Done() const { return Cursor >= StepCount(); }
    bool IsRetry() const { return bRetry; }
    bool IsMeet() const { return !Done() && Round[Cursor].Options.empty(); }
    bool JapanesePrompt() const { return !Done() && Round[Cursor].Japanese; }
    int ChoiceCount() const { return Done() ? 0 : static_cast<int>(Round[Cursor].Options.size()); }

    const Word& Current() const { return Done() ? Empty : Deck[Round[Cursor].Index]; }
    const Word& Choice(int Index) const
    {
        if (Index < 0 || Index >= ChoiceCount()) return Empty;
        return Deck[Round[Cursor].Options[Index]];
    }

    int CorrectIndex() const
    {
        for (int I = 0; I < ChoiceCount(); ++I)
            if (Round[Cursor].Options[I] == Round[Cursor].Index) return I;
        return -1;
    }

    // True means accepted, including an incorrect pick. Positions are zero-based.
    bool Answer(int Index)
    {
        if (Selection != -1 || Index < 0 || Index >= ChoiceCount()) return false;
        Selection = Index;
        Log += static_cast<char>('0' + Index);
        if (Index == CorrectIndex()) ++Correct;
        else if (bEarly && !bRetry) Missed.push_back(Round[Cursor]);
        return true;
    }

    bool Next()
    {
        if (Done() || (!IsMeet() && Selection == -1)) return false;
        Log += 'N';
        Selection = -1;
        ++Cursor;
        if (bRetry && Correct >= Target()) Cursor = StepCount();
        if (Done() && !bRetry && Correct < Target() && !Missed.empty())
        {
            // Same prompt direction and distractors, shuffled once. Stop on a pass.
            Round = std::move(Missed);
            Shuffle(Round);
            for (auto& Quiz : Round) Shuffle(Quiz.Options);
            bRetry = true;
            Cursor = 0;
        }
        return true;
    }

private:
    struct Step
    {
        int Index;
        bool Japanese;
        std::vector<int> Options; // Empty for the introduction card.
    };

    inline static const Word Empty{};
    std::vector<Word> Deck;
    std::vector<Step> Round, Missed;
    int Cursor = 0, Selection = -1, Correct = 0;
    bool bRetry = false, bEarly = false;
    std::string Log;
    std::minstd_rand Random;

    // std::shuffle is library-specific. Use the same Fisher-Yates sequence on
    // MSVC, libc++ and libstdc++ so a saved choice keeps its meaning on another OS.
    template <class T>
    void Shuffle(std::vector<T>& Values)
    {
        for (auto I = Values.size(); I > 1; --I)
            std::swap(Values[I - 1], Values[Random() % I]);
    }

    bool Build(const std::vector<Word>& Words, unsigned Seed, bool Early, bool Village)
    {
        if (Words.size() < 2) return false;
        Deck = Words;
        bEarly = Early;
        Random.seed(Seed);
        // Version the shuffle rules, seed and ordered curriculum with the input log.
        Log = "1:" + std::to_string(Seed) + (Village ? ":V" : Early ? ":E" : ":L");
        for (int I = 0; I < Total(); ++I)
        {
            const auto& W = Deck[I];
            if (W.Id.empty() || W.Jp.empty() || W.En.empty()) return false;
            for (int J = 0; J < I; ++J)
                if (Deck[J].Id == W.Id) return false;
            Log += ":" + W.Id;
        }
        Log += '|';

        constexpr int Chunk = 5;
        for (int Begin = 0; Begin < Total(); Begin += Chunk)
        {
            const int End = (std::min)(Total(), Begin + Chunk);
            std::vector<int> Questions;
            for (int I = Begin; I < End; ++I)
            {
                Round.push_back({I, true, {}});
                Questions.push_back(I);
            }
            Shuffle(Questions);
            bool Japanese = true;
            const int Limit = Village && Begin == 0 ? 3 : 4;
            for (int AnswerIndex : Questions)
            {
                std::vector<int> Pool;
                for (int I = 0; I < End; ++I) Pool.push_back(I);
                Shuffle(Pool);
                std::vector<int> Options{AnswerIndex};
                for (int Candidate : Pool)
                {
                    if (static_cast<int>(Options.size()) == Limit) break;
                    const auto Ambiguous = [&](int Chosen) {
                        return Deck[Chosen].Jp == Deck[Candidate].Jp || Deck[Chosen].En == Deck[Candidate].En;
                    };
                    if (std::none_of(Options.begin(), Options.end(), Ambiguous)) Options.push_back(Candidate);
                }
                if (Options.size() < 2) return false;
                Shuffle(Options);
                Round.push_back({AnswerIndex, Japanese, std::move(Options)});
                Japanese = !Japanese;
            }
        }
        return true;
    }
};
} // namespace Fude
