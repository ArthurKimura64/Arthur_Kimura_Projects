import ToolEmbedShell from "../../../src/components/ToolEmbedShell";

export const metadata = {
  title: "Editor de Mapa SVG",
  description:
    "Editor visual de grafos e tabuleiros em SVG com Base Central, zonas de interior, entradas, curvas Bézier e exportação em JSON/SVG.",
};

export default function EditorDeMapasPage() {
  return (
    <ToolEmbedShell
      title="Editor de Mapa SVG"
      category="Jogos & Mapas"
      src="/app/ferramentas/editor-de-mapas/index.html"
    />
  );
}
