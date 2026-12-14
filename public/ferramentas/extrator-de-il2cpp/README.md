# IL2CPP & .NET Studio Web — Etapa 7 (Versão Otimizada)

Ferramenta completa em **HTML + JavaScript puro** (100% offline, zero dependências externas) para analisar e reconstruir código C# de jogos Unity **IL2CPP** e **HybridCLR / .NET**.

## Otimizações e Correções da Etapa 7
1. **Performance e Memória:**
   - **Cache de tokens (`DotNetParser.js`):** evita re-decodificar os mesmos tokens do `#Blob` milhares de vezes durante a Busca Profunda e a decompilação.
   - **Cache LRU no Web Worker (`analyzer.worker.js`):** mantém as últimas 60 classes decompiladas em memória para troca instantânea entre classes.
   - **`dump.cs` movido para o Web Worker:** gera o arquivo completo em segundo plano sem congelar a interface.
   - **Compressão DEFLATE nativa no `ZipWriter.js`:** usa `CompressionStream('deflate-raw')` nativo do navegador (com fallback automático para `STORE`), reduzindo os `.zip` em ~75–85%.
   - **Debounce (120 ms) + `DocumentFragment`** nas buscas de classes, strings e busca dentro do arquivo.
2. **Qualidade do C# e Correções:**
   - **Dobragem de loops `while` e `do...while` (`CilDecompiler.js`):** converte laços com `goto` para trás em `while (cond) { ... }` e `do { ... } while (cond);` (incluindo `continue;`).
   - **Auto-properties `static` (`CSharpEmitter.js`):** propriedades estáticas simples também são exibidas como `{ get; set; }`.
   - **Fallback de PE stub > 4 KB (`FolderScanner.js`)** e **trava de UI contra cliques duplos** durante análises.
3. **Usabilidade:**
   - **Syntax Highlighting C# leve** (`SyntaxHighlighter.js`) com fallback automático para arquivos > 260 KB.
   - **Botão "Copiar C#"**, **Localizar no arquivo** (com contador e `Enter` para próximo) e **preferências salvas no `localStorage`**.
