#include "FudeHUD.h"

#include "Engine/Canvas.h"
#include "Engine/Texture2D.h"
#include "Engine/World.h"
#include "FudeChime.h"
#include "GameFramework/GameUserSettings.h"
#include "GameFramework/PlayerController.h"
#include "ImageUtils.h"
#include "InputCoreTypes.h"
#include "Kismet/GameplayStatics.h"
#include "Kismet/KismetSystemLibrary.h"
#include "Misc/FileHelper.h"
#include "Misc/Paths.h"

namespace
{
const FString PrimarySlot = TEXT("Fude");
const FString BackupSlot = TEXT("FudeBackup");

FLinearColor Tint(unsigned RGB, float Opacity)
{
    FLinearColor Color = FLinearColor::FromSRGBColor(FColor(
        static_cast<uint8>(RGB >> 16), static_cast<uint8>(RGB >> 8), static_cast<uint8>(RGB)));
    Color.A = Opacity;
    return Color;
}

// Game coordinates are always 1280x720. Drawing and pointer input share one transform.
class FFudeSurface final : public Fude::Surface
{
    AHUD& Hud;
    const TArray<TObjectPtr<UTexture2D>>& Images;
    float Scale, Left, Top;

public:
    FFudeSurface(AHUD& Owner, const TArray<TObjectPtr<UTexture2D>>& Textures, float Width, float Height)
        : Hud(Owner), Images(Textures), Scale(FMath::Min(Width / 1280.f, Height / 720.f)),
          Left((Width - Scale * 1280.f) * 0.5f), Top((Height - Scale * 720.f) * 0.5f) {}

    void Box(float X, float Y, float W, float H, unsigned RGB, float Opacity) override
    {
        Hud.DrawRect(Tint(RGB, Opacity), Left + X * Scale, Top + Y * Scale, W * Scale, H * Scale);
    }

    void Image(int Id, float X, float Y, float W, float H, float SX, float SY, float SW, float SH,
               unsigned RGB, float Opacity) override
    {
        if (!Images.IsValidIndex(Id)) return;
        UTexture2D* Texture = Images[Id].Get();
        const float TW = static_cast<float>(Texture->GetSizeX());
        const float TH = static_cast<float>(Texture->GetSizeY());
        Hud.DrawTexture(Texture, Left + X * Scale, Top + Y * Scale, W * Scale, H * Scale,
                        SX / TW, SY / TH, SW / TW, SH / TH, Tint(RGB, Opacity), BLEND_Translucent,
                        1.f, false, 0.f, FVector2D::ZeroVector);
    }

    void Click(Fude::Game& Game, float MouseX, float MouseY) const
    {
        const float X = (MouseX - Left) / Scale;
        const float Y = (MouseY - Top) / Scale;
        if (X >= 0 && X < 1280 && Y >= 0 && Y < 720) Game.Click(X, Y);
    }

    // Hide any sprites extending past the game bounds on non-16:9 displays.
    void Letterbox(float Width, float Height) const
    {
        if (Left > 0)
        {
            Hud.DrawRect(FLinearColor::Black, 0, 0, Left, Height);
            Hud.DrawRect(FLinearColor::Black, Width - Left, 0, Left, Height);
        }
        if (Top > 0)
        {
            Hud.DrawRect(FLinearColor::Black, 0, 0, Width, Top);
            Hud.DrawRect(FLinearColor::Black, 0, Height - Top, Width, Top);
        }
    }
};

void ReadControls(APlayerController& PC, Fude::Game& Game, const FFudeSurface& Surface, int& DX, int& DY)
{
    const auto Held = [&PC](const FKey& Key) { return PC.IsInputKeyDown(Key); };
    const auto Pressed = [&PC](const FKey& Key) { return PC.WasInputKeyJustPressed(Key); };
    // Leave OS and editor shortcuts, including Alt+Enter, to their owners.
    if (Held(EKeys::LeftAlt) || Held(EKeys::RightAlt) || Held(EKeys::LeftControl) || Held(EKeys::RightControl)
        || Held(EKeys::LeftCommand) || Held(EKeys::RightCommand)) return;

    DX = (Held(EKeys::Right) || Held(EKeys::D)) - (Held(EKeys::Left) || Held(EKeys::A));
    DY = (Held(EKeys::Down) || Held(EKeys::S)) - (Held(EKeys::Up) || Held(EKeys::W));
    float X, Y;
    if (Pressed(EKeys::LeftMouseButton) && PC.GetMousePosition(X, Y)) Surface.Click(Game, X, Y);
    // Backspace also works in Play In Editor, where Escape normally stops play.
    else if (Pressed(EKeys::Escape) || Pressed(EKeys::BackSpace)) Game.Key(11);
    else if (Pressed(EKeys::F)) Game.Key(13);
    else if (Pressed(EKeys::L)) Game.Key(12);
    else if (Pressed(EKeys::Enter) || Pressed(EKeys::SpaceBar) || Pressed(EKeys::E)) Game.Key(10);
    else if (Pressed(EKeys::One) || Pressed(EKeys::NumPadOne)) Game.Key(1);
    else if (Pressed(EKeys::Two) || Pressed(EKeys::NumPadTwo)) Game.Key(2);
    else if (Pressed(EKeys::Three) || Pressed(EKeys::NumPadThree)) Game.Key(3);
    else if (Pressed(EKeys::Four) || Pressed(EKeys::NumPadFour)) Game.Key(4);
    else if (Pressed(EKeys::Left) || Pressed(EKeys::A)) Game.Key(14);
    else if (Pressed(EKeys::Right) || Pressed(EKeys::D)) Game.Key(15);
    else if (Pressed(EKeys::Up) || Pressed(EKeys::W)) Game.Key(16);
    else if (Pressed(EKeys::Down) || Pressed(EKeys::S)) Game.Key(17);
}
}

AFudeGameMode::AFudeGameMode()
{
    DefaultPawnClass = nullptr;
    HUDClass = AFudeHUD::StaticClass();
}

void AFudeHUD::BeginPlay()
{
    Super::BeginPlay();
    if (APlayerController* PC = GetOwningPlayerController())
    {
        FInputModeGameAndUI Mode;
        Mode.SetLockMouseToViewportBehavior(EMouseLockMode::DoNotLock).SetHideCursorDuringCapture(false);
        PC->SetInputMode(Mode);
        PC->SetShowMouseCursor(true);
    }

    const FString Root = FPaths::Combine(FPaths::ProjectContentDir(), TEXT("Data"));
    // Keep the UTF-8 bytes intact even when the TSV has no byte-order mark.
    TArray<uint8> Book;
    if (!FFileHelper::LoadFileToArray(Book, *FPaths::Combine(Root, TEXT("Book.tsv"))) || Book.IsEmpty() ||
        !Game.Load(std::string(reinterpret_cast<const char*>(Book.GetData()), Book.Num())))
    {
        LoadError = TEXT("Kotoba no Mahō could not read Content/Data/Book.tsv. Please verify the game files.");
        return;
    }

    const TCHAR* Sheets[] = { TEXT("letters.png"), TEXT("actors.png"), TEXT("bosses.png") };
    for (int32 Id = 0; Id < 15; ++Id)
    {
        const FString Name = Id < 3 ? FString(Sheets[Id]) : FString::Printf(TEXT("map-%d.png"), Id - 2);
        UTexture2D* Texture = FImageUtils::ImportFileAsTexture2D(FPaths::Combine(Root, Name));
        if (!Texture || Texture->GetSizeX() <= 0 || Texture->GetSizeY() <= 0)
        {
            LoadError = FString::Printf(TEXT("Kotoba no Mahō could not load %s. Please verify the game files."), *Name);
            return;
        }
        Textures.Add(Texture);
        Texture->Filter = Id == 0 ? TF_Bilinear : TF_Nearest;
        Texture->UpdateResource();
    }
    RestoreProgress();
    bReady = true;
}

void AFudeHUD::RestoreProgress()
{
    // Alternate slots so an interrupted write leaves the previous checkpoint intact.
    const auto ReadSlot = [](const FString& Slot)
    {
        return Cast<UFudeSave>(UGameplayStatics::LoadGameFromSlot(Slot, 0));
    };
    const bool bPrimary = UGameplayStatics::DoesSaveGameExist(PrimarySlot, 0);
    const bool bBackup = UGameplayStatics::DoesSaveGameExist(BackupSlot, 0);
    if (!bPrimary && !bBackup) return;
    const UFudeSave* Main = bPrimary ? ReadSlot(PrimarySlot) : nullptr;
    const UFudeSave* Spare = bBackup ? ReadSlot(BackupSlot) : nullptr;
    const auto Restore = [this](const UFudeSave* Slot, bool bFromBackup)
    {
        if (!Slot || Slot->Revision < 1 || Slot->Revision >= MAX_int64 ||
            !Game.Restore(TCHAR_TO_UTF8(*Slot->Progress))) return false;
        Revision = Slot->Revision;
        bWriteBackup = !bFromBackup;
        return true;
    };
    if (Spare && (!Main || Spare->Revision > Main->Revision))
        Game.Saved = Restore(Spare, true) || Restore(Main, false);
    else
        Game.Saved = Restore(Main, false) || Restore(Spare, true);
}

void AFudeHUD::SaveProgress()
{
    if (!bReady || !Game.Dirty) return;
    Game.Dirty = false;
    UFudeSave* Save = NewObject<UFudeSave>();
    const std::string Data = Game.Save();
    Save->Progress = UTF8_TO_TCHAR(Data.c_str());
    Save->Revision = Revision + 1;
    Game.Saved = UGameplayStatics::SaveGameToSlot(Save, bWriteBackup ? BackupSlot : PrimarySlot, 0);
    if (Game.Saved)
    {
        Revision = Save->Revision;
        bWriteBackup = !bWriteBackup;
        // Keep a fallback even if the player leaves immediately after the first save.
        if (Revision == 1) Game.Saved = UGameplayStatics::SaveGameToSlot(Save, BackupSlot, 0);
    }
}

void AFudeHUD::EndPlay(const EEndPlayReason::Type EndPlayReason)
{
    // Releasing movement normally sets Dirty. Also settle a held key on window close.
    if (bReady) Game.Update(0.f, 0, 0);
    SaveProgress();
    Super::EndPlay(EndPlayReason);
}

void AFudeHUD::DrawHUD()
{
    Super::DrawHUD();
    if (!Canvas || Canvas->SizeX <= 0 || Canvas->SizeY <= 0) return;
    const float Width = static_cast<float>(Canvas->SizeX);
    const float Height = static_cast<float>(Canvas->SizeY);
    if (!bReady)
    {
        DrawRect(FLinearColor::Black, 0, 0, Width, Height);
        DrawText(LoadError, FLinearColor::White, 30, 40, nullptr, 1.3f, false);
        return;
    }

    FFudeSurface Surface(*this, Textures, Width, Height);
    APlayerController* PC = GetOwningPlayerController();
    int DX = 0, DY = 0;
    if (PC) ReadControls(*PC, Game, Surface, DX, DY);
    Game.Update(GetWorld()->GetDeltaSeconds(), DX, DY);
    SaveProgress();
    Game.Draw(Surface);
    Surface.Letterbox(Width, Height);

    if (Game.Sound)
    {
        FudeChime(GetWorld(), Game.Sound);
        Game.Sound = 0;
    }
    if (Game.Fullscreen)
    {
        Game.Fullscreen = false;
        UGameUserSettings* Settings = UGameUserSettings::GetGameUserSettings();
        if (Settings && GetWorld()->WorldType != EWorldType::PIE)
        {
            Settings->SetFullscreenMode(Settings->GetFullscreenMode() == EWindowMode::Windowed
                ? EWindowMode::WindowedFullscreen : EWindowMode::Windowed);
            Settings->ApplyResolutionSettings(false);
            Settings->ConfirmVideoMode();
            Settings->SaveSettings();
        }
    }
    if (Game.Quit)
    {
        Game.Quit = false;
        UKismetSystemLibrary::QuitGame(this, PC, EQuitPreference::Quit, false);
    }
}
