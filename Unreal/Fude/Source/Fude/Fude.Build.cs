using UnrealBuildTool;

public class Fude : ModuleRules
{
    public Fude(ReadOnlyTargetRules Target) : base(Target)
    {
        PCHUsage = PCHUsageMode.UseExplicitOrSharedPCHs;
        PublicDependencyModuleNames.AddRange(new[] { "Core", "CoreUObject", "Engine", "InputCore" });
        // Keep the portable translation units independent of engine macros.
        bUseUnity = false;
    }
}
