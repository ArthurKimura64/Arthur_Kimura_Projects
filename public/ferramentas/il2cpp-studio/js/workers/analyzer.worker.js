import { MetadataParser } from '../metadata/MetadataParser.js';
import { PeParser } from '../binary/PeParser.js';
import { RegistrationFinder } from '../binary/RegistrationFinder.js';
import { TypeResolver } from '../metadata/TypeResolver.js';
import { SymbolIndex } from '../decompiler/SymbolIndex.js';
import { decompileMethod } from '../decompiler/X64Decompiler.js';
import { emitCSharpForType } from '../decompiler/CSharpEmitter.js';
import { DotNetAssembly } from '../dotnet/DotNetParser.js';
import { decompileDotNetMethod } from '../dotnet/CilDecompiler.js';
import { DeepSearchIndex } from '../dotnet/DeepSearchIndex.js';
import { ZipWriter } from '../export/ZipWriter.js';

let activeMode = null;
let activeMetadata = null;
let activePeParser = null;
let activeSymbolIndex = null;
let activeDotNetAssemblies = new Map();
let activeStrings = [];
let deepIndex = new DeepSearchIndex();
const MAX_DECOMPILE_CACHE = 60;
const decompileCache = new Map();

self.onmessage = (event) => {
  const { action } = event.data;

  if (action === 'analyzeIl2Cpp') handleAnalyzeIl2Cpp(event.data);
  else if (action === 'analyzeDotNet') handleAnalyzeDotNet(event.data);
  else if (action === 'decompileType') handleDecompileType(event.data);
  else if (action === 'inspectMethodDisasm') handleInspectMethodDisasm(event.data);
  else if (action === 'deepSearch') handleDeepSearch(event.data);
  else if (action === 'exportProjectZip') handleExportProjectZip(event.data);
  else if (action === 'exportDumpCs') handleExportDumpCs(event.data);
};

function handleAnalyzeDotNet({ files }) {
  const logs = [];
  const log = (msg) => {
    const line = `${new Date().toLocaleTimeString('pt-BR')} ${msg}`;
    logs.push(line);
    self.postMessage({ type: 'status', text: msg });
  };

  try {
    const t0 = performance.now();
    activeMode = 'dotnet';
    decompileCache.clear();
    activeDotNetAssemblies = new Map();
    activePeParser = null;
    activeSymbolIndex = null;
    activeStrings = [];

    const allTypes = [];
    const allImages = [];
    const peSummaries = [];
    const sharedEnums = new Map();
    const sharedValueTypes = new Set();
    let totalMethods = 0;
    let totalFields = 0;
    let globalTypeIndex = 0;

    const usedAsmNames = new Map();
    for (const file of files) {
      const seenCount = usedAsmNames.get(file.name) || 0;
      usedAsmNames.set(file.name, seenCount + 1);
      const uniqueAsmName = seenCount === 0 ? file.name : `${file.name} (${seenCount + 1})`;

      log(`[.NET] Analisando ${uniqueAsmName} (${(file.buffer.byteLength / 1024).toFixed(1)} KB)...`);
      const asm = new DotNetAssembly(file.buffer, uniqueAsmName, log);
      asm.parse();

      activeDotNetAssemblies.set(uniqueAsmName, asm);
      peSummaries.push({ fileName: uniqueAsmName, ...asm.peSummary });

      for (const [eName, eMap] of asm.enumValueMap.entries()) {
        if (!sharedEnums.has(eName)) sharedEnums.set(eName, eMap);
      }
      for (const vt of asm.valueTypeNames) sharedValueTypes.add(vt);

      const typeStart = allTypes.length;
      for (const td of asm.typeDefs) {
        td.index = globalTypeIndex++;
        allTypes.push(td);
      }

      allImages.push({
        index: allImages.length,
        name: uniqueAsmName,
        typeStart,
        typeCount: asm.typeDefs.length
      });

      totalMethods += asm.methods.length;
      totalFields += asm.fields.length;
      for (const s of asm.userStrings) activeStrings.push(s);
    }

    // Compartilha mapa de Enums entre todas as DLLs carregadas
    for (const asm of activeDotNetAssemblies.values()) {
      asm.sharedEnumValueMap = sharedEnums;
      asm.sharedValueTypeNames = sharedValueTypes;
    }

    log('[Busca Profunda] Indexando strings, traits, chamadas e acessos a campos...');
    deepIndex = new DeepSearchIndex();
    const idxStats = deepIndex.buildFromDotNet(activeDotNetAssemblies, allTypes);
    log(
      `[Busca Profunda] ${idxStats.methodsScanned} métodos indexados ` +
      `(${idxStats.strings} strings, ${idxStats.calls} chamadas, ${idxStats.fieldRefs} refs de campos).`
    );

    activeMetadata = {
      version: 'ECMA-335',
      schemaLabel: `.NET / HybridCLR (${files.length} DLL${files.length > 1 ? 's' : ''})`,
      stats: {
        images: allImages.length,
        types: allTypes.length,
        methods: totalMethods,
        fields: totalFields,
        strings: activeStrings.length,
        deepIndexed: idxStats.methodsScanned
      },
      images: allImages,
      types: allTypes
    };

    const elapsed = ((performance.now() - t0) / 1000).toFixed(2);
    log(`[.NET] Tudo pronto em ${elapsed}s!`);

    self.postMessage({
      type: 'done',
      mode: 'dotnet',
      metadata: activeMetadata,
      peSummary: peSummaries.length === 1 ? peSummaries[0] : peSummaries,
      finderSummary: null,
      strings: activeStrings.slice(0, 15000),
      logs
    });
  } catch (err) {
    logs.push(`[ERRO] ${err.message}`);
    self.postMessage({ type: 'error', message: err.message, logs });
  }
}

function handleAnalyzeIl2Cpp({ metadataBuffer, binaryBuffer }) {
  const logs = [];
  const log = (msg) => {
    const line = `${new Date().toLocaleTimeString('pt-BR')} ${msg}`;
    logs.push(line);
    self.postMessage({ type: 'status', text: msg });
  };

  try {
    const t0 = performance.now();
    activeMode = 'il2cpp';
    decompileCache.clear();
    activeDotNetAssemblies = new Map();

    log('[Pipeline] Iniciando análise do global-metadata.dat...');
    const metaParser = new MetadataParser(metadataBuffer, log);
    const metadata = metaParser.parse();
    activeMetadata = metadata;
    activeStrings = metadata.stringLiterals || [];
    activePeParser = null;
    activeSymbolIndex = null;

    let peSummary = null;
    let finderSummary = null;

    if (binaryBuffer) {
      log('[Pipeline] Lendo cabeçalhos PE e .pdata de GameAssembly.dll...');
      const pe = new PeParser(binaryBuffer, log);
      peSummary = pe.parse();
      activePeParser = pe;

      const finder = new RegistrationFinder(pe, metadata, log);
      const regResult = finder.run();

      if (regResult.metadataRegistration.found) {
        log('[Pipeline] Resolvendo nomes reais de tipos C# e herança...');
        const resolver = new TypeResolver(metadata, pe, regResult.metadataRegistration.il2cppTypes);
        resolver.resolveAll();
      }

      log('[Pipeline] Construindo índice de símbolos...');
      activeSymbolIndex = new SymbolIndex(metadata, pe);

      finderSummary = {
        modulesMatched: regResult.codeRegistration.modulesMatched,
        methodsLinked: regResult.codeRegistration.methodsLinked,
        pdataMatched: regResult.codeRegistration.pdataMatched,
        metadataRegFound: regResult.metadataRegistration.found,
        metadataRegVa: regResult.metadataRegistration.vaHex || null,
        typesCount: regResult.metadataRegistration.typesCount,
        fieldOffsetsLinked: regResult.metadataRegistration.fieldOffsetsLinked
      };
    }

    deepIndex = new DeepSearchIndex();
    deepIndex.buildFromIl2Cpp(metadata);

    const elapsed = ((performance.now() - t0) / 1000).toFixed(2);
    log(`[Pipeline] Concluído em ${elapsed}s.`);

    self.postMessage({
      type: 'done',
      mode: 'il2cpp',
      metadata: {
        version: metadata.version,
        schemaLabel: metadata.schemaLabel,
        stats: metadata.stats,
        images: metadata.images,
        types: metadata.types
      },
      peSummary,
      finderSummary,
      strings: activeStrings.slice(0, 15000),
      logs
    });
  } catch (err) {
    logs.push(`[ERRO] ${err.message}`);
    self.postMessage({ type: 'error', message: err.message, logs });
  }
}

function handleDeepSearch({ term, category }) {
  const result = deepIndex.query(term, category, 300);
  self.postMessage({ type: 'deepSearchResult', term, category, result });
}

function decompileBodiesForType(typeDef, shouldDecompile, showComments) {
  if (!shouldDecompile) return null;

  if (activeMode === 'dotnet') {
    const asm = activeDotNetAssemblies.get(typeDef.assemblyName);
    if (!asm) return null;
    const bodies = new Map();
    for (const m of typeDef.methods) {
      if (m.rva !== null) {
        try {
          const res = decompileDotNetMethod(asm, m);
          bodies.set(m.index, res.bodyLines);
        } catch (err) {
          bodies.set(m.index, [`// Falha ao decompilar método (.NET): ${err?.message || 'bytecode inválido'}`]);
        }
      }
    }
    return bodies;
  }

  if (activeMode === 'il2cpp' && activePeParser && activeSymbolIndex) {
    const bodies = new Map();
    for (const m of typeDef.methods) {
      if (m.rva !== null) {
        try {
          const res = decompileMethod(activePeParser, activeSymbolIndex, typeDef, m, { showComments });
          bodies.set(m.index, res.bodyLines);
        } catch (err) {
          bodies.set(m.index, [`// Falha ao decompilar método (x64): ${err?.message || 'erro interno'}`]);
        }
      }
    }
    return bodies;
  }

  return null;
}

function handleDecompileType({ typeIndex, shouldDecompile, showComments, scrollToMember }) {
  if (!activeMetadata) return;
  const typeDef = activeMetadata.types[typeIndex];
  if (!typeDef) return;

  const cacheKey = `${typeIndex}:${shouldDecompile ? 1 : 0}:${showComments ? 1 : 0}`;
  let code = decompileCache.get(cacheKey);

  if (code !== undefined) {
    // Atualiza ordem LRU
    decompileCache.delete(cacheKey);
    decompileCache.set(cacheKey, code);
  } else {
    const bodies = decompileBodiesForType(typeDef, shouldDecompile, showComments);
    code = emitCSharpForType(typeDef, bodies, { showComments });
    decompileCache.set(cacheKey, code);
    if (decompileCache.size > MAX_DECOMPILE_CACHE) {
      const oldestKey = decompileCache.keys().next().value;
      decompileCache.delete(oldestKey);
    }
  }

  self.postMessage({ type: 'typeCode', typeIndex, code, scrollToMember: scrollToMember || null });
}

function handleInspectMethodDisasm({ typeIndex, methodIndex, showRawHex }) {
  if (!activeMetadata) return;
  const typeDef = activeMetadata.types[typeIndex];
  const method = typeDef?.methods.find((m) => m.index === methodIndex);
  if (!typeDef || !method) return;

  if (activeMode === 'dotnet') {
    const asm = activeDotNetAssemblies.get(typeDef.assemblyName);
    if (!asm) return;
    let res;
    try {
      res = decompileDotNetMethod(asm, method);
    } catch (err) {
      self.postMessage({ type: 'methodDisasm', text: `// Falha ao inspecionar método (.NET): ${err?.message || 'bytecode inválido'}` });
      return;
    }
    if (!res.ok) {
      self.postMessage({ type: 'methodDisasm', text: res.bodyLines.join('\n') });
      return;
    }

    const lines = [];
    lines.push(`// [.NET CIL] ${typeDef.fullDisplayName || typeDef.name}.${method.name}`);
    lines.push(`// RVA: 0x${method.rva.toString(16).toUpperCase()} | Tamanho IL: ${res.codeSize}B | Locais: ${(res.localTypes || []).length}`);
    lines.push('');
    lines.push('// === 1. C# RECONSTRUÍDO ===');
    for (const l of res.bodyLines) lines.push(l);
    lines.push('');
    lines.push('// === 2. BYTECODE CIL (.NET IL) ===');
    for (const ins of res.ilInstructions) {
      const off = `IL_${ins.ilOffset.toString(16).padStart(4, '0')}`;
      lines.push(`  ${off}: ${ins.mnemonic.padEnd(14, ' ')} ${ins.operandText}`);
    }
    self.postMessage({ type: 'methodDisasm', text: lines.join('\n') });
    return;
  }

  if (!activePeParser || !activeSymbolIndex) {
    self.postMessage({
      type: 'methodDisasm',
      text: '// Carregue GameAssembly.dll para visualizar o Disassembly x86-64 e o CFG.'
    });
    return;
  }

  let result;
  try {
    result = decompileMethod(activePeParser, activeSymbolIndex, typeDef, method, { showComments: true });
  } catch (err) {
    self.postMessage({ type: 'methodDisasm', text: `// Falha ao inspecionar método (x64): ${err?.message || 'erro interno'}` });
    return;
  }
  if (!result.ok) {
    self.postMessage({ type: 'methodDisasm', text: result.bodyLines.join('\n') });
    return;
  }

  const lines = [];
  lines.push(`// [x86-64] ${typeDef.name}.${method.name}`);
  lines.push(`// RVA: 0x${method.rva.toString(16).toUpperCase()} | Tamanho: ${result.byteLength}B | Blocos CFG: ${result.cfg.blocks.length}`);
  lines.push('');
  lines.push('// === 1. C# RECONSTRUÍDO ===');
  for (const bl of result.bodyLines) lines.push(bl);
  lines.push('');
  lines.push('// === 2. DISASSEMBLY x86-64 POR BLOCO ===');
  for (const blk of result.cfg.blocks) {
    lines.push(`\n--- Block ${blk.id} (RVA 0x${blk.startRva.toString(16).toUpperCase()}) ---`);
    for (const insn of blk.instructions) {
      const rvaCol = `0x${insn.rva.toString(16).toUpperCase().padStart(8, '0')}`;
      const hexCol = showRawHex ? ` | ${insn.bytesHex.padEnd(26, ' ')}` : '';
      const asmCol = `${insn.mnemonic.padEnd(9, ' ')} ${insn.opStr}`;
      let comment = '';
      if (insn.targetRva !== null && (insn.isCall || insn.isJump)) {
        const sym = activeSymbolIndex.lookupMethodByRva(insn.targetRva);
        if (sym) comment = `  ; -> ${sym.fullName}()`;
      }
      lines.push(`  ${rvaCol}${hexCol} | ${asmCol}${comment}`);
    }
  }
  self.postMessage({ type: 'methodDisasm', text: lines.join('\n') });
}

async function handleExportProjectZip({ assemblyName, shouldDecompile, showComments, hideCompilerGen }) {
  if (!activeMetadata) return;

  const targetTypes = activeMetadata.types.filter((t) => {
    if (!t.name || t.name === '<Module>') return false;
    if (hideCompilerGen && t.isCompilerGenerated) return false;
    if (assemblyName) return t.assemblyName === assemblyName;
    return true;
  });

  const label = assemblyName || (activeMode === 'dotnet' ? 'Projeto_CSharp' : 'IL2CPP_Reconstructed');
  self.postMessage({ type: 'status', text: `Empacotando ${targetTypes.length} arquivos .cs de "${label}" em .zip...` });

  const zip = new ZipWriter();
  const usedPaths = new Map();

  for (let i = 0; i < targetTypes.length; i++) {
    const t = targetTypes[i];
    if (i > 0 && i % 200 === 0) {
      self.postMessage({ type: 'status', text: `Exportando .zip (${i}/${targetTypes.length} classes)...` });
    }

    const bodies = decompileBodiesForType(t, shouldDecompile, showComments);
    const code = emitCSharpForType(t, bodies, { showComments });

    const asmFolder = sanitizePathPart(t.assemblyName.replace(/\.(dll|bytes)$/i, '') || 'Assembly');
    const nsPath = t.namespace ? t.namespace.split('.').map(sanitizePathPart).join('/') : '_GlobalNamespace';
    const baseName = sanitizePathPart((t.fullDisplayName || t.name).replace(/<.*>$/, ''));

    const key = `${asmFolder}/${nsPath}/${baseName}.cs`;
    const dup = usedPaths.get(key) || 0;
    const fullPath = dup > 0 ? `${asmFolder}/${nsPath}/${baseName}_${dup}.cs` : key;
    usedPaths.set(key, dup + 1);

    zip.addTextFile(fullPath, code);
  }

  self.postMessage({ type: 'status', text: 'Comprimindo ZIP (DEFLATE)...' });
  const zipBytes = await zip.buildCompressedUint8Array((done, total) => {
    self.postMessage({ type: 'status', text: `Comprimindo ZIP (${done}/${total} arquivos)...` });
  });
  const filename = `${sanitizePathPart(label.replace(/\.(dll|bytes)$/i, ''))}_cs.zip`;

  self.postMessage(
    { type: 'zipReady', filename, fileCount: targetTypes.length, buffer: zipBytes.buffer },
    [zipBytes.buffer]
  );
}

function sanitizePathPart(str) {
  return (str || 'Unnamed').replace(/[^a-zA-Z0-9._-]/g, '_');
}

function handleExportDumpCs({ showComments, hideCompilerGen }) {
  if (!activeMetadata) return;

  const targetTypes = activeMetadata.types.filter((t) => {
    if (!t.name || t.name === '<Module>') return false;
    if (hideCompilerGen && t.isCompilerGenerated) return false;
    return true;
  });

  self.postMessage({ type: 'status', text: `Gerando dump.cs (${targetTypes.length} tipos) em segundo plano...` });
  const encoder = new TextEncoder();
  const encodedChunks = [];
  let totalBytes = 0;

  for (let i = 0; i < targetTypes.length; i++) {
    if (i > 0 && i % 1000 === 0) {
      self.postMessage({ type: 'status', text: `Gerando dump.cs (${i}/${targetTypes.length} tipos)...` });
    }
    const text = emitCSharpForType(targetTypes[i], null, { showComments }) + '\n\n';
    const bytes = encoder.encode(text);
    encodedChunks.push(bytes);
    totalBytes += bytes.byteLength;
  }

  const out = new Uint8Array(totalBytes);
  let pos = 0;
  for (const chunk of encodedChunks) {
    out.set(chunk, pos);
    pos += chunk.byteLength;
  }

  self.postMessage(
    { type: 'dumpReady', filename: 'dump.cs', typeCount: targetTypes.length, buffer: out.buffer },
    [out.buffer]
  );
}
