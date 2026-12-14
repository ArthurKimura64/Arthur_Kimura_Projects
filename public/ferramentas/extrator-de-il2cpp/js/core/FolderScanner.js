/**
 * FolderScanner.js (Etapa 5)
 * Varre pastas selecionadas pelo usuário lendo apenas o cabeçalho (primeiros 4 KB)
 * de cada arquivo candidato via File.slice() — sem estourar a RAM.
 *
 * Detecta automaticamente:
 * - DLLs .NET / HybridCLR (incluindo arquivos renomeados como .dll.*.bytes)
 * - Par IL2CPP (global-metadata.dat + GameAssembly.dll)
 * - AssetBundles do Unity (UnityFS / UnityRaw / UnityWeb)
 * - Arquivos comprimidos em Zstandard (.zst ou magic 0xFD2FB528)
 */

const IGNORED_EXTENSIONS = /\.(png|jpe?g|webp|bmp|tga|dds|psd|wav|ogg|mp3|mp4|webm|avi|pdb|xml|meta|shader|ttf|otf|fbx|obj|mat|prefab|anim|ress|resource|assets|log|ico|svg|txt|md)$/i;

const ENGINE_OR_SDK_PREFIXES = [
  'unityengine', 'unity.', 'system.', 'mscorlib', 'mono.', 'netstandard',
  'newtonsoft.', 'firebase.', 'googleplaygames', 'besthttp', 'ngui',
  'icsharpcode.', 'htmlagilitypack', 'zstdsharp', 'singularsdk',
  'thinkinganalytics', 'thinkingsdk', 'maxsdk', 'com.rlabrecque',
  'boxophobic', 'amplifycolor', 'fabric.', 'decalsystem', 'purchasing.',
  'ingamedebugconsole', 'nativeshare', 'hybridclr.'
];

export async function scanFolderFiles(fileList, onProgress = () => {}) {
  const files = Array.from(fileList || []);
  const report = {
    totalFilesSeen: files.length,
    inspectedCount: 0,
    dotnetHotUpdate: [], // Tier 1: hot-update (.bytes ou *HotUpdate*) ou Assembly-CSharp
    dotnetStudio: [],    // Tier 2: DLLs próprias do estúdio (NextGames.*, DecaGames.*, etc.)
    dotnetEngine: [],    // Tier 3: UnityEngine.*, System.*, SDKs padrão
    il2cppMetadata: [],  // global-metadata.dat
    il2cppBinaries: [],  // GameAssembly.dll
    assetBundles: [],    // UnityFS / UnityRaw
    zstdFiles: [],       // Arquivos Zstd
    hasHybridClr: false
  };

  for (let i = 0; i < files.length; i++) {
    const file = files[i];
    const relPath = file.webkitRelativePath || file.name;
    const lowerName = file.name.toLowerCase();

    if (i % 150 === 0) {
      onProgress(`Escaneando pasta (${i}/${files.length} arquivos)...`);
    }

    if (lowerName.includes('hybridclr')) {
      report.hasHybridClr = true;
    }

    // Filtra extensões de mídia/assets óbvias antes de tocar no disco
    if (file.size < 64) continue;
    if (IGNORED_EXTENSIONS.test(lowerName) && !lowerName.includes('metadata')) continue;

    // Pula arquivos gigantes que não sejam GameAssembly.dll ou bundles candidatos
    const isLikelyCandidate =
      lowerName.endsWith('.dll') ||
      lowerName.endsWith('.bytes') ||
      lowerName.endsWith('.dat') ||
      lowerName.endsWith('.bundle') ||
      lowerName.endsWith('.ab') ||
      lowerName.endsWith('.zst') ||
      !lowerName.includes('.') ||
      lowerName.includes('hotupdate') ||
      lowerName.includes('metadata') ||
      lowerName.includes('assembly');

    if (!isLikelyCandidate) continue;

    report.inspectedCount++;

    try {
      const sliceLen = Math.min(file.size, 4096);
      const buf = await file.slice(0, sliceLen).arrayBuffer();
      const view = new DataView(buf);
      const bytes = new Uint8Array(buf);

      const magic2 = view.getUint16(0, true);
      const magic4 = view.getUint32(0, true);

      // 1. global-metadata.dat (0xFAB11BAF)
      if (magic4 === 0xFAB11BAF) {
        report.il2cppMetadata.push({ file, relPath, size: file.size });
        continue;
      }

      // 2. Zstandard (0xFD2FB528)
      if (magic4 === 0xFD2FB528) {
        report.zstdFiles.push({ file, relPath, size: file.size });
        continue;
      }

      // 3. AssetBundle (UnityFS / UnityRaw / UnityWeb)
      if (sliceLen >= 7 && bytes[0] === 0x55 && bytes[1] === 0x6E && bytes[2] === 0x69 && bytes[3] === 0x74 && bytes[4] === 0x79) {
        const sig = new TextDecoder('ascii').decode(bytes.subarray(0, 7));
        if (sig === 'UnityFS' || sig === 'UnityRa' || sig === 'UnityWe') {
          report.assetBundles.push({ file, relPath, size: file.size, signature: sig === 'UnityFS' ? 'UnityFS' : 'UnityBundle' });
          continue;
        }
      }

      // 4. PE Windows ('MZ' -> 0x5A4D): verifica se é .NET (CLR) ou binário nativo (GameAssembly.dll)
      if (magic2 === 0x5A4D && sliceLen >= 0x40) {
        let peOff = view.getUint32(0x3C, true);
        let peView = view;
        let peLen = sliceLen;

        // Fallback seguro caso o cabeçalho DOS stub exceda 4 KB
        if (peOff > 0 && peOff + 260 >= sliceLen && peOff < 32768 && file.size > sliceLen) {
          peLen = Math.min(file.size, peOff + 512);
          const extBuf = await file.slice(0, peLen).arrayBuffer();
          peView = new DataView(extBuf);
        }

        if (peOff > 0 && peOff + 24 < peLen && peView.getUint32(peOff, true) === 0x00004550) {
          const optStart = peOff + 24;
          const optMagic = peView.getUint16(optStart, true);
          const is64 = optMagic === 0x20B;
          const numRvaOff = optStart + (is64 ? 108 : 92);

          let isDotNet = false;
          if (numRvaOff + 4 + 15 * 8 <= peLen) {
            const numDirs = peView.getUint32(numRvaOff, true);
            if (numDirs > 14) {
              const clrRva = peView.getUint32(numRvaOff + 4 + 14 * 8, true);
              const clrSize = peView.getUint32(numRvaOff + 4 + 14 * 8 + 4, true);
              isDotNet = clrRva > 0 && clrSize > 0;
            }
          }

          if (isDotNet) {
            const item = { file, relPath, size: file.size, lastModified: file.lastModified || 0 };
            classifyDotNetFile(report, item, lowerName, relPath.toLowerCase());
          } else if (lowerName === 'gameassembly.dll' || lowerName.includes('gameassembly')) {
            report.il2cppBinaries.push({ file, relPath, size: file.size });
          }
        }
      }
    } catch {
      // Ignora arquivos bloqueados/ilegíveis durante a varredura
    }
  }

  // Ordena priorizando os maiores e mais recentes (útil quando há versão antiga na Steam e versão nova no LocalLow)
  const sortNewestLargest = (a, b) => (b.lastModified - a.lastModified) || (b.size - a.size);
  report.dotnetHotUpdate.sort(sortNewestLargest);
  report.dotnetStudio.sort((a, b) => b.size - a.size);
  report.assetBundles.sort((a, b) => b.size - a.size);

  return report;
}

function classifyDotNetFile(report, item, lowerName, lowerPath) {
  const isHotUpdateLike =
    lowerName.endsWith('.bytes') ||
    lowerName.includes('hotupdate') ||
    lowerName.includes('hotfix') ||
    lowerPath.includes('gameassets') ||
    lowerPath.includes('hotupdate');

  if (isHotUpdateLike || lowerName === 'assembly-csharp.dll' || lowerName === 'assembly-csharp-firstpass.dll') {
    item.category = isHotUpdateLike ? 'Hot-Update (HybridCLR)' : 'Assembly Principal';
    item.isHotUpdate = isHotUpdateLike;
    report.dotnetHotUpdate.push(item);
    return;
  }

  const isEngine = ENGINE_OR_SDK_PREFIXES.some((p) => lowerName.startsWith(p));
  if (isEngine) {
    item.category = 'Engine / SDK';
    report.dotnetEngine.push(item);
  } else {
    item.category = 'Estúdio / Jogo';
    report.dotnetStudio.push(item);
  }
}

/**
 * Escolhe o melhor conjunto inicial de arquivos para abrir automaticamente
 * sem duplicar versões antigas da mesma DLL.
 */
export function selectAutoLoadPlan(report) {
  // 1. Se encontrou DLL(s) de Hot-Update (.bytes / *HotUpdate*) ou Assembly-CSharp grande
  if (report.dotnetHotUpdate.length > 0) {
    const picked = [];
    const seenBaseNames = new Set();

    // Remove duplicatas pelo nome base (ex: NMLHotUpdate.dll.hash1.bytes vs hash2 -> fica o mais recente)
    for (const item of report.dotnetHotUpdate) {
      const baseKey = item.file.name.toLowerCase().replace(/\.[0-9a-f]{16,}\.bytes$/i, '.dll');
      if (seenBaseNames.has(baseKey)) continue;
      seenBaseNames.add(baseKey);
      picked.push(item);
    }

    // Inclui até 8 DLLs próprias do estúdio (NextGames.*, etc.) para enriquecer Enums e referências cruzadas
    for (const st of report.dotnetStudio.slice(0, 8)) {
      const baseKey = st.file.name.toLowerCase();
      if (!seenBaseNames.has(baseKey)) {
        seenBaseNames.add(baseKey);
        picked.push(st);
      }
    }

    const hasRealHotUpdate = picked.some((p) => p.isHotUpdate);
    const mainAsm = picked.find((p) => p.file.name.toLowerCase() === 'assembly-csharp.dll');
    const needsLocalLowHint = report.hasHybridClr && !hasRealHotUpdate && mainAsm && mainAsm.size < 150000;

    return {
      mode: 'dotnet',
      files: picked,
      needsLocalLowHint
    };
  }

  // 2. Se encontrou DLLs próprias do estúdio sem Assembly-CSharp
  if (report.dotnetStudio.length > 0) {
    return {
      mode: 'dotnet',
      files: report.dotnetStudio.slice(0, 12),
      needsLocalLowHint: false
    };
  }

  // 3. Se não há DLLs .NET, mas há par IL2CPP (global-metadata.dat + GameAssembly.dll)
  if (report.il2cppMetadata.length > 0) {
    return {
      mode: 'il2cpp',
      metadataItem: report.il2cppMetadata[0],
      binaryItem: report.il2cppBinaries[0] || null,
      needsLocalLowHint: false
    };
  }

  return { mode: 'none', files: [], needsLocalLowHint: false };
}
