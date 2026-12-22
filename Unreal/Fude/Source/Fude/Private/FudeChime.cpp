#include "FudeChime.h"
#include "Components/AudioComponent.h"
#include "Engine/World.h"
#include "Kismet/GameplayStatics.h"
#include "Sound/SoundWaveProcedural.h"
#include "TimerManager.h"

void FudeChime(UWorld* World, int Cue)
{
    if (!World || Cue < 1 || Cue > 5 || World->GetNetMode()==NM_DedicatedServer) return;
    static constexpr int32 Rate=24000;
    static constexpr float Notes[5][4] = {
        {523,0,0,0}, {659,988,0,0}, {330,247,0,0}, {523,659,784,1047}, {196,294,392,0}
    };
    const int32 Count=Cue==1 ? 1200 : 2400;
    TArray<int16> Samples;
    for (float Hz : Notes[Cue-1])
    {
        if (Hz==0) break;
        for (int32 I=0; I<Count; ++I)
        {
            const float Envelope=FMath::Min(1.f,I/80.f)*(1.f-static_cast<float>(I)/Count);
            Samples.Add(static_cast<int16>(4400.f*Envelope*FMath::Sin(2.f*PI*I*Hz/Rate)));
        }
    }
    USoundWaveProcedural* Wave=NewObject<USoundWaveProcedural>();
    Wave->SetSampleRate(Rate);
    Wave->NumChannels=1;
    Wave->Duration=static_cast<float>(Samples.Num())/Rate;
    Wave->bLooping=false;
    Wave->QueueAudio(reinterpret_cast<const uint8*>(Samples.GetData()),Samples.Num()*sizeof(int16));
    // A procedural wave can wait for more PCM after its queue runs dry.
    if (UAudioComponent* Audio=UGameplayStatics::SpawnSound2D(World,Wave))
    {
        FTimerHandle StopTimer;
        const TWeakObjectPtr<UAudioComponent> Voice(Audio);
        World->GetTimerManager().SetTimer(StopTimer,[Voice]()
        {
            if (Voice.IsValid()) Voice->Stop();
        }, Wave->Duration+.1f,false);
    }
}
