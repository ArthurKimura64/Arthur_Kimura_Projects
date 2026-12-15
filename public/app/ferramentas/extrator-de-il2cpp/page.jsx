import ToolEmbedShell from "../../../src/components/ToolEmbedShell";

export const metadata = {
  title: "IL2CPP & .NET Studio",
  description:
    "Analisador e decompilador web para DLLs .NET/HybridCLR e binários IL2CPP do Unity com busca profunda e exportação em ZIP.",
};

export default function Il2CppStudioPage() {
  return (
    <ToolEmbedShell
      title="IL2CPP & .NET Studio"
      category="Desenvolvimento"
      src="/apps/il2cpp-studio/index.html"
    />
  );
}