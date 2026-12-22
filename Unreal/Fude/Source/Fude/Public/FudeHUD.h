#pragma once

#include "CoreMinimal.h"
#include "GameFramework/GameModeBase.h"
#include "GameFramework/HUD.h"
#include "GameFramework/SaveGame.h"
#include "FudeGame.h"
#include "FudeHUD.generated.h"

class UTexture2D;

UCLASS()
class FUDE_API AFudeGameMode : public AGameModeBase
{
    GENERATED_BODY()

public:
    AFudeGameMode();
};

UCLASS()
class FUDE_API UFudeSave : public USaveGame
{
    GENERATED_BODY()

public:
    UPROPERTY(SaveGame)
    FString Progress;

    UPROPERTY(SaveGame)
    int64 Revision = 0;
};

UCLASS()
class FUDE_API AFudeHUD : public AHUD
{
    GENERATED_BODY()

public:
    virtual void DrawHUD() override;

protected:
    virtual void BeginPlay() override;
    virtual void EndPlay(const EEndPlayReason::Type EndPlayReason) override;

private:
    UPROPERTY(Transient)
    TArray<TObjectPtr<UTexture2D>> Textures;

    Fude::Game Game;
    FString LoadError;
    int64 Revision = 0;
    bool bWriteBackup = false;
    bool bReady = false;

    void RestoreProgress();
    void SaveProgress();
};
