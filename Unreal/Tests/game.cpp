// Build from the repository root with FudeGame.cpp and FudeDisplay.cpp and
// -I Unreal/Fude/Source/Fude/Public. Run here or pass the path to Book.tsv.
#include "FudeGame.h"
#include <cassert>
#include <fstream>
#include <iostream>
#include <iterator>

namespace
{
using namespace Fude;

struct MockSurface : Surface
{
    int Boxes = 0, Images = 0, Hearts = 0;
    float ScrollX = -1, ScrollY = -1;
    void Box(float, float, float, float, unsigned, float) override { ++Boxes; }
    void Image(int Id, float X, float Y, float W, float, float SX, float SY, float, float, unsigned, float) override
    {
        assert(Id >= 0 && Id < 15);
        if (Id==1 && SY==96 && SX==48 && W==44)
        {
            ScrollX=X+22;
            ScrollY=Y+22;
        }
        if (Id==1 && SY==96 && SX==16 && W==36) ++Hearts;
        ++Images;
    }
};

void Draw(Game& G)
{
    MockSurface Target;
    G.Draw(Target);
    assert(Target.Images > 0 && Target.Boxes > 0);
}

void Key(Game& G, int Code = 10)
{
    Draw(G); // Rebuild the buttons, just as the HUD does between key presses.
    G.Key(Code);
}

void Reload(Game& G, const std::string& Book)
{
    const auto Save = G.Save();
    const int Xp = G.Experience();
    Game Copy;
    assert(Copy.Load(Book) && Copy.Restore(Save));
    assert(Copy.Save() == Save && Copy.Screen() == Page::Title);
    assert(!Copy.Dirty && Copy.Experience() == Xp);
    G = std::move(Copy);
}

void Navigation(const std::string& Book)
{
    Game G;
    assert(!G.Load("FUDE1\n") && G.Load(Book));
    Draw(G);
    const auto Empty = G.Save();
    G.Click(-1, -1);
    assert(G.Screen() == Page::Title && !G.Dirty);
    Key(G, 13);
    assert(G.Fullscreen);
    Key(G, 12);
    assert(G.Screen() == Page::Book);
    Key(G, 15); // Future regions are locked.
    Key(G, 11);
    assert(G.Screen() == Page::Field && G.Region() == 0);

    G.Dirty = false;
    G.Update(0.1f, 0, -1); // The tile above the village spawn is blocked.
    G.Update(0.1f, 0, 0);
    assert(G.Save() == Empty);
    G.Update(0.1f, 1, 0);
    G.Update(0.1f, 0, 0);
    assert(G.Dirty && G.Save() != Empty);
    Key(G, 11);
    assert(G.Screen() == Page::Pause);
    Key(G, 11);
    assert(G.Screen() == Page::Field);
    Key(G);
    assert(G.Screen() == Page::Study);
    Key(G, 11);
    assert(G.Screen() == Page::Pause);
    Key(G, 11);
    assert(G.Screen() == Page::Study);
    const auto Initial = G.Save();
    assert(!G.Restore("") && !G.Restore("truncated") && !G.Restore(std::string(4097, '0')));
    assert(!G.Restore("F2" + Initial.substr(2)) && !G.Restore(Initial + " extra"));
    assert(!G.Restore(Initial + "0")); // Cannot answer a meet card.
    assert(!G.Restore(Initial.substr(0, Initial.size() - 1)));
    assert(G.Save() == Initial && G.Screen() == Page::Study);
}

void LessonAttempt(Game& G, const std::string& Book, bool Fail)
{
    const int Xp = G.Experience();
    int Questions = 0;
    while (G.Screen() == Page::Study)
    {
        if (!G.Active().IsMeet())
        {
            const int Answer = G.Active().CorrectIndex();
            const int Choice = Fail ? (Answer + 1) % G.Active().ChoiceCount() : Answer;
            Key(G, Choice + 1);
            assert(G.Active().Picked() == Choice && G.Dirty);
            if (++Questions == 1 || (Fail && G.Active().IsRetry()))
            {
                const auto Log = G.Active().Actions();
                Reload(G, Book);
                Key(G);
                assert(G.Screen() == Page::Study && G.Active().Actions() == Log);
                assert(G.Active().Picked() == Choice && G.Active().CorrectIndex() == Answer);
                assert(G.Experience() == Xp);
            }
        }
        Key(G);
    }
    assert(G.Screen() == Page::Result && G.Dirty);
    if (Fail) assert(Questions == 10 && G.Experience() == Xp + 10);
    else assert(Questions == G.Active().Total() && G.Experience() > Xp);
}

void Hit(Game& G, bool Correct)
{
    assert(G.Screen() == Page::Fight);
    const int Choice = (G.AnswerIndex() + (Correct ? 0 : 1)) % 3;
    Key(G, Choice + 1);
    assert(G.Screen() == Page::Fight);
    G.Dirty = false;
    Key(G);
    assert(G.Dirty);
}

void Exploration(const std::string& Book)
{
    Game G;
    assert(G.Load(Book));
    Key(G,17);
    Key(G);
    assert(G.Screen()==Page::Field);
    for(int Area=0; Area<12; ++Area)
    {
        MockSurface Before;
        G.Draw(Before);
        assert(Before.ScrollX>0 && Before.ScrollX<1280 && Before.ScrollY>=130 && Before.ScrollY<584);
        G.Click(Before.ScrollX, Before.ScrollY);
        for(int i=0;i<200;++i) G.Update(0.1f,0,0);
        MockSurface After;
        G.Draw(After);
        assert(After.ScrollX<0 && G.Dirty);
        Reload(G,Book);
        Key(G);
        while(G.Screen()==Page::Study)
        {
            LessonAttempt(G,Book,false);
            Key(G);
        }
        assert(G.Screen()==Page::Fight);
        MockSurface Fight;
        G.Draw(Fight);
        assert(Fight.Hearts==5);
        for(int i=0;i<4;++i) Hit(G,false);
        for(int i=0;i<8;++i) Hit(G,true);
        assert(G.Screen()==Page::Victory);
        Key(G);
        assert(G.Screen()==Page::Field);
    }
    std::cout << "Collected and saved all 12 scrolls. Verified extra hearts and clickable navigation.\n";
}

void Journey(const std::string& Book)
{
    Game G;
    assert(G.Load(Book));
    Key(G);
    int Lessons = 0, Victories = 0;
    for (int Area = 0; Area < 12; ++Area)
    {
        assert(G.Screen() == Page::Study && G.Region() == Area);
        while (G.Screen() == Page::Study)
        {
            LessonAttempt(G, Book, false);
            ++Lessons;
            Reload(G, Book);
            Key(G);
        }
        assert(G.Screen() == Page::Fight && G.Hits() == 0);
        const int Before = G.Experience();
        if (Area == 0)
        {
            // Complete the first phase, then lose the second one.
            for (int I = 0; I < 5; ++I) Hit(G, true);
            for (int I = 0; I < 4; ++I) Hit(G, false);
            assert(G.Screen() == Page::Defeat && G.Hits() == 4 && G.Experience() == Before);
            Draw(G);
            Reload(G, Book);
            Key(G);
            assert(G.Screen() == Page::Fight && G.Hits() == 4);
        }
        const int Left = 8 - G.Hits();
        for (int I = 0; I < Left; ++I) Hit(G, true);
        assert(G.Screen() == Page::Victory && G.Experience() == Before + 120);
        ++Victories;
        Draw(G);
        Reload(G, Book);
        Key(G);
    }
    assert(Lessons == 42 && Victories == 12 && G.Experience() == 4920);
    assert(G.Screen() == Page::Book);
    Draw(G);
    std::cout << "Cleared " << Lessons << " lessons and " << Victories << " guardians, "
              << G.Experience() << " XP. Restored after every clear.\n";
}
} // namespace

int main(int Argc, char** Argv)
{
    std::ifstream File(Argc > 1 ? Argv[1] : "Unreal/Fude/Content/Data/Book.tsv");
    if (!File) { std::cerr << "Cannot open Book.tsv\n"; return 1; }
    const std::string Book(std::istreambuf_iterator<char>{File}, {});
    Navigation(Book);
    Fude::Game Failed;
    assert(Failed.Load(Book));
    Key(Failed);
    LessonAttempt(Failed, Book, true);
    Reload(Failed, Book);
    Key(Failed);
    assert(Failed.Active().Total() == 5 && Failed.Active().Score() == 0);
    Journey(Book);
    Exploration(Book);
}
