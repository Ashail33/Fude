#pragma once

#include "FudeLesson.h"
#include <map>

namespace Fude
{
// The HUD and the optional playtest harness consume the same 1280x720 display list.
// Sprites use pixel source rectangles. Colours are sRGB 0xRRGGBB.
struct Surface
{
    virtual ~Surface() = default;
    virtual void Box(float x, float y, float w, float h, unsigned rgb, float opacity) = 0;
    virtual void Image(int id, float x, float y, float w, float h,
                       float sx, float sy, float sw, float sh, unsigned rgb, float opacity) = 0;
};

struct Chapter
{
    int Id = 0, Width = 0, Height = 0, StartX = 0, StartY = 0;
    int TeacherX = 0, TeacherY = 0, BossX = 0, BossY = 0, Scroll = -1;
    std::string Name, Japanese, Solid, Guardian;
    std::vector<int> Lessons;
};

struct Deck
{
    int Area = 0;
    double Bonus = 1;
    std::string Id, Title;
    std::vector<Word> Words;
};

struct Glyph { int X, Y, Width, Advance; };
struct Button { float X, Y, W, H; int Action; };
enum class Page { Title, Field, Book, Study, Result, Fight, Victory, Defeat, Pause };

class Game
{
public:
    bool Load(const std::string& book);
    bool Restore(const std::string& save);
    std::string Save() const;
    void Update(float delta, int dx, int dy);
    void Draw(Surface& target);
    void Key(int code);
    void Click(float x, float y);

    bool Dirty = false, Quit = false, Fullscreen = false;
    int Sound = 0;
    Page Screen() const { return Mode; }
    const Lesson& Active() const { return Trial; }
    int Experience() const { return Xp; }
    int Region() const { return Area; }
    int Hits() const { return BossHits; }
    int AnswerIndex() const { return BossCorrect; }
    bool Saved = true;
private:
    std::vector<Deck> Decks;
    std::vector<Chapter> World;
    std::map<std::string,Glyph> Font;
    std::vector<Button> Buttons;
    Lesson Trial;
    Reward Earned;
    Page Mode = Page::Title, Behind = Page::Field;
    int Area = 0, Current = 0, Xp = 0, Shards = 0, Cursor = 0;
    int X = 0, Y = 0, Face = 0, Walk = 0, Journal = 0, Draft = -1;
    int BossHits = 0, Life = 4, BossCorrect = 0, Pick = -1;
    int Fought = 0, Scrolls = 0;
    float OriginX = 0, OriginY = 0;
    std::vector<int> Route;
    int BossOptions[3] = {};
    int BossQuestion = 0;
    std::vector<int> Stars;
    unsigned Seed = 123;
    float Time = 0, Delay = 0, SlideX = 0, SlideY = 0;
    bool Moving = false;
    void Enter(int index);
    void Show(Page screen);
    int NextLesson(int region) const;
    void ContinueJourney();
    void Begin(int index);
    void Challenge();
    void Ask();
    void Confirm(int option);
    void Act(int action);
    void Scene(Surface& target, bool title);
    void Content(Surface& target);
    void Panel(Surface& t,float x,float y,float w,float h,unsigned edge=0x465276);
    void Label(Surface& t,const std::string& text,float x,float y,float size,
               unsigned colour=0xfff6df,int align=0,float maxWidth=1250) const;
    void Option(Surface& t, int action, const std::string& text, float x,float y,float w,float h,
                bool focus=false,int state=0);
};
}
