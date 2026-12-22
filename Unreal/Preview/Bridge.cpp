// Browser playtest host for the portable game code. No Unreal runtime is linked.
#include "FudeGame.h"

extern "C"
{
__attribute__((import_module("canvas"), import_name("box")))
void DrawBox(float, float, float, float, unsigned, float);

__attribute__((import_module("canvas"), import_name("image")))
void DrawImage(int, float, float, float, float, float, float, float, float, unsigned, float);
}

namespace
{
class Canvas : public Fude::Surface
{
public:
    void Box(float X, float Y, float W, float H, unsigned RGB, float Opacity) override
    {
        DrawBox(X, Y, W, H, RGB, Opacity);
    }

    void Image(int Id, float X, float Y, float W, float H, float SX, float SY, float SW, float SH,
               unsigned RGB, float Opacity) override
    {
        DrawImage(Id, X, Y, W, H, SX, SY, SW, SH, RGB, Opacity);
    }
};

Fude::Game Game;
Canvas Target;
std::string Buffer;
}

// Only the host copies bytes across the WASM boundary. Book and save are UTF-8.
#define EXPOSE(Name) extern "C" __attribute__((export_name(#Name)))
EXPOSE(input) char* Input(unsigned Size)
{
    Buffer.resize(Size);
    return Buffer.data();
}
EXPOSE(load) bool Load() { return Game.Load(Buffer); }
EXPOSE(restore) bool Restore() { return Game.Restore(Buffer); }
EXPOSE(save) const char* Save()
{
    Buffer = Game.Save();
    return Buffer.data();
}
EXPOSE(length) unsigned Length() { return static_cast<unsigned>(Buffer.size()); }
EXPOSE(saved) void Saved(bool Ok) { Game.Saved = Ok; }
EXPOSE(key) void Key(int Code) { Game.Key(Code); }
EXPOSE(click) void Click(float X, float Y) { Game.Click(X, Y); }
EXPOSE(frame) void Frame(float Delta, int DX, int DY)
{
    Game.Update(Delta, DX, DY);
    Game.Draw(Target);
}
EXPOSE(events) int Events()
{
    const int Mask = (Game.Dirty ? 1 : 0) | (Game.Quit ? 2 : 0) | (Game.Fullscreen ? 4 : 0) | (Game.Sound << 3);
    Game.Dirty = Game.Quit = Game.Fullscreen = false;
    Game.Sound = 0;
    return Mask;
}
#undef EXPOSE
