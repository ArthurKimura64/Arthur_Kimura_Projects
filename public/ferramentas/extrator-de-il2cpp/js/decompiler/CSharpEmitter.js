/**
 * CSharpEmitter.js (Etapa 5 — Emissão C# Limpa para TODOS os tipos)
 * Suporta:
 * - Modificadores reais de campos (private, protected, internal, public, static, readonly, const + valor)
 * - Propriedades C# reais (auto-properties `{ get; set; }` e getters/setters customizados)
 * - Eventos C# (`public event Handler OnChanged;`)
 * - Interfaces implementadas (`: BaseClass, IInterface1, IInterface2`)
 * - Delegates (`public delegate void MyHandler(...);`)
 * - Genéricos limpos (`class GridField<T>`, `T GetModel<T>()`) sem sufixo `` `1 ``
 */

const TYPE_VISIBILITY_MASK = 0x00000007;
const TYPE_INTERFACE = 0x00000020;
const TYPE_ABSTRACT = 0x00000080;
const TYPE_SEALED = 0x00000100;

const FIELD_ACCESS_MASK = 0x0007;
const FIELD_STATIC = 0x0010;
const FIELD_INITONLY = 0x0020;
const FIELD_LITERAL = 0x0040;

const METHOD_ACCESS_MASK = 0x0007;
const METHOD_STATIC = 0x0010;
const METHOD_FINAL = 0x0020;
const METHOD_VIRTUAL = 0x0040;
const METHOD_ABSTRACT = 0x0400;

export function getTypeKind(typeDef) {
  if ((typeDef.flags & TYPE_INTERFACE) !== 0) return 'interface';
  if (typeDef.isEnum) return 'enum';
  if (typeDef.isDelegate) return 'delegate';
  if (typeDef.isValueType) return 'struct';
  return 'class';
}

function getTypeModifiers(typeDef, kind) {
  const parts = [];
  const vis = typeDef.flags & TYPE_VISIBILITY_MASK;

  if (vis === 1 || vis === 2) parts.push('public');
  else if (vis === 3) parts.push('private');
  else if (vis === 4) parts.push('protected');
  else if (vis === 5) parts.push('internal');
  else parts.push('internal');

  if (kind === 'class') {
    const isAbs = (typeDef.flags & TYPE_ABSTRACT) !== 0;
    const isSealed = (typeDef.flags & TYPE_SEALED) !== 0;
    if (isAbs && isSealed) parts.push('static');
    else if (isAbs) parts.push('abstract');
    else if (isSealed) parts.push('sealed');
  }

  return parts.join(' ');
}

function getFieldModifiers(flags) {
  if (flags === undefined || flags === null) return 'public';
  const parts = [];
  const access = flags & FIELD_ACCESS_MASK;
  if (access === 6) parts.push('public');
  else if (access === 4) parts.push('protected');
  else if (access === 5) parts.push('protected internal');
  else if (access === 3) parts.push('internal');
  else parts.push('private');

  if (flags & FIELD_LITERAL) {
    parts.push('const');
  } else {
    if (flags & FIELD_STATIC) parts.push('static');
    if (flags & FIELD_INITONLY) parts.push('readonly');
  }
  return parts.join(' ');
}

function getMethodModifiers(flags, isInterface) {
  if (isInterface) return '';
  const parts = [];
  const access = flags & METHOD_ACCESS_MASK;

  if (access === 6) parts.push('public');
  else if (access === 4) parts.push('protected');
  else if (access === 5) parts.push('protected internal');
  else if (access === 3) parts.push('internal');
  else parts.push('private');

  if (flags & METHOD_STATIC) parts.push('static');
  if (flags & METHOD_ABSTRACT) parts.push('abstract');
  else if ((flags & METHOD_VIRTUAL) && !(flags & METHOD_FINAL)) parts.push('virtual');

  return parts.join(' ');
}

function formatConstLiteral(val, typeName) {
  if (val === null || val === undefined) return 'null';
  if (typeof val === 'string') return JSON.stringify(val);
  if (typeof val === 'boolean') return val ? 'true' : 'false';
  if (typeName === 'float') return `${val}f`;
  return String(val);
}

function isSimpleAutoAccessor(bodyLines) {
  if (!bodyLines || bodyLines.length > 2) return false;
  if (bodyLines.length === 1) {
    const l = bodyLines[0].trim();
    return (
      /^return\s+[A-Za-z_][A-Za-z0-9_.]*\.[A-Za-z_][A-Za-z0-9_]*;$/.test(l) ||
      /^[A-Za-z_][A-Za-z0-9_.]*\.[A-Za-z_][A-Za-z0-9_]*\s*=\s*value;$/.test(l)
    );
  }
  return false;
}

export function emitCSharpForType(typeDef, decompiledBodies = null, options = {}) {
  const { showComments = false } = options;
  const lines = [];
  const hasNs = Boolean(typeDef.namespace);
  const indent = hasNs ? '    ' : '';
  const kind = getTypeKind(typeDef);
  const modifiers = getTypeModifiers(typeDef, kind);
  const cleanName = typeDef.displayName || (typeDef.name || '').replace(/`\d+$/, '');

  lines.push(`// Assembly: ${typeDef.assemblyName || 'Desconhecido'}`);
  if (typeDef.fullDisplayName && typeDef.fullDisplayName !== cleanName) {
    lines.push(`// Tipo Aninhado: ${typeDef.fullDisplayName}`);
  }
  if (showComments) {
    lines.push(`// TypeDefIndex: ${typeDef.index} | Token: 0x${typeDef.token.toString(16).toUpperCase()}`);
  }
  lines.push('');

  if (hasNs) {
    lines.push(`namespace ${typeDef.namespace}`);
    lines.push('{');
  }

  // --- Delegate ---
  if (kind === 'delegate') {
    const invoke = typeDef.methods.find((m) => m.name === 'Invoke');
    const ret = invoke?.resolvedReturnType || 'void';
    const params = (invoke?.parameters || [])
      .map((p) => `${p.resolvedType || `Type_${p.typeIndex}`} ${p.name}`)
      .join(', ');
    lines.push(`${indent}${modifiers} delegate ${ret} ${cleanName}(${params});`);
    if (hasNs) lines.push('}');
    return lines.join('\n');
  }

  // --- Herança e Interfaces ---
  const baseList = [];
  if (
    kind === 'class' &&
    typeDef.resolvedParentType &&
    typeDef.resolvedParentType !== 'Object' &&
    typeDef.resolvedParentType !== 'object'
  ) {
    baseList.push(typeDef.resolvedParentType);
  }
  if (Array.isArray(typeDef.interfaces) && typeDef.interfaces.length > 0) {
    for (const iface of typeDef.interfaces) {
      if (iface && !baseList.includes(iface)) baseList.push(iface);
    }
  }
  const inheritance = baseList.length > 0 ? ` : ${baseList.join(', ')}` : '';

  lines.push(`${indent}${modifiers} ${kind} ${cleanName}${inheritance}`);
  lines.push(`${indent}{`);

  // --- 1. Campos (oculta backing fields <Prop>k__BackingField quando há propriedades) ---
  const visibleFields = typeDef.fields.filter((f) => !f.isBackingField);
  if (visibleFields.length > 0) {
    if (kind !== 'enum') lines.push(`${indent}    // Campos (${visibleFields.length})`);
    for (const f of visibleFields) {
      const fType = f.resolvedType || `Type_${f.typeIndex}`;

      if (kind === 'enum') {
        if (f.name === 'value__') {
          if (showComments) lines.push(`${indent}    // Tipo subjacente: ${fType}`);
        } else {
          const valSuffix = f.constantValue !== null && f.constantValue !== undefined ? ` = ${f.constantValue}` : '';
          lines.push(`${indent}    ${f.name}${valSuffix},`);
        }
      } else {
        const fMods = getFieldModifiers(f.flags);
        const constAssign =
          (f.flags & FIELD_LITERAL) && f.constantValue !== undefined
            ? ` = ${formatConstLiteral(f.constantValue, fType)}`
            : '';
        const offsetText =
          f.byteOffset !== null && f.byteOffset !== undefined
            ? `Offset: 0x${f.byteOffset.toString(16).toUpperCase()}`
            : '';
        const comment = showComments || offsetText
          ? ` // ${[offsetText, showComments ? `Token: 0x${f.token.toString(16).toUpperCase()}` : ''].filter(Boolean).join(' | ')}`
          : '';

        lines.push(`${indent}    ${fMods} ${fType} ${f.name}${constAssign};${comment}`);
      }
    }
    lines.push('');
  }

  // --- 2. Eventos ---
  if (Array.isArray(typeDef.events) && typeDef.events.length > 0 && kind !== 'enum') {
    lines.push(`${indent}    // Eventos (${typeDef.events.length})`);
    for (const ev of typeDef.events) {
      const refMethod = ev.addMethod || ev.removeMethod;
      const mods = refMethod ? getMethodModifiers(refMethod.flags, kind === 'interface') : 'public';
      lines.push(`${indent}    ${mods ? mods + ' ' : ''}event ${ev.eventType} ${ev.name};`);
    }
    lines.push('');
  }

  // --- 3. Propriedades C# reais ---
  if (Array.isArray(typeDef.properties) && typeDef.properties.length > 0 && kind !== 'enum') {
    lines.push(`${indent}    // Propriedades (${typeDef.properties.length})`);
    for (const prop of typeDef.properties) {
      const primary = prop.getter || prop.setter;
      const mods = primary ? getMethodModifiers(primary.flags, kind === 'interface') : 'public';
      const getBody = prop.getter && decompiledBodies ? decompiledBodies.get(prop.getter.index) : null;
      const setBody = prop.setter && decompiledBodies ? decompiledBodies.get(prop.setter.index) : null;

      const isInterfaceOrAbstract = kind === 'interface' || (primary && (primary.flags & METHOD_ABSTRACT) !== 0);
      const isAuto =
        isInterfaceOrAbstract ||
        ((!prop.getter || isSimpleAutoAccessor(getBody)) && (!prop.setter || isSimpleAutoAccessor(setBody)));

      if (isAuto) {
        const parts = [];
        if (prop.getter) parts.push('get;');
        if (prop.setter) parts.push('set;');
        lines.push(`${indent}    ${mods ? mods + ' ' : ''}${prop.resolvedType} ${prop.name} { ${parts.join(' ')} }`);
      } else {
        lines.push(`${indent}    ${mods ? mods + ' ' : ''}${prop.resolvedType} ${prop.name}`);
        lines.push(`${indent}    {`);
        if (prop.getter) {
          lines.push(`${indent}        get`);
          lines.push(`${indent}        {`);
          for (const bl of (getBody || ['// ...'])) lines.push(`${indent}            ${bl}`);
          lines.push(`${indent}        }`);
        }
        if (prop.setter) {
          lines.push(`${indent}        set`);
          lines.push(`${indent}        {`);
          for (const bl of (setBody || ['// ...'])) lines.push(`${indent}            ${bl}`);
          lines.push(`${indent}        }`);
        }
        lines.push(`${indent}    }`);
      }
    }
    lines.push('');
  }

  // --- 4. Métodos (ignora accessors já exibidos em Propriedades/Eventos) ---
  const visibleMethods = typeDef.methods.filter((m) => !m.isPropertyAccessor && !m.isEventAccessor);
  if (visibleMethods.length > 0 && kind !== 'enum') {
    lines.push(`${indent}    // Métodos (${visibleMethods.length})`);
    const ctorBaseName = (typeDef.name || '').replace(/`\d+$/, '');

    for (const m of visibleMethods) {
      const mods = getMethodModifiers(m.flags, kind === 'interface');
      const retType = m.resolvedReturnType || `Type_${m.returnTypeIndex}`;
      const params = m.parameters
        .map((p) => `${p.resolvedType || `Type_${p.typeIndex}`} ${p.name}`)
        .join(', ');

      if (showComments) {
        const rvaText = m.rva !== null ? `RVA: 0x${m.rva.toString(16).toUpperCase()}` : 'RVA: não vinculado';
        const sizeText = m.byteSize ? ` | Size: ${m.byteSize}B` : '';
        lines.push(`${indent}    // ${rvaText}${sizeText} | Token: 0x${m.token.toString(16).toUpperCase()}`);
      }

      const isCtor = m.name === '.ctor' || m.name === '.cctor';
      const methodGen =
        Array.isArray(m.genericParams) && m.genericParams.length > 0
          ? `<${m.genericParams.filter(Boolean).join(', ')}>`
          : '';
      const cleanMethodName = m.name.replace(/`\d+$/, '');

      const signature = isCtor
        ? `${mods ? mods + ' ' : ''}${ctorBaseName}(${params})`
        : `${mods ? mods + ' ' : ''}${retType} ${cleanMethodName}${methodGen}(${params})`;

      if (kind === 'interface' || (m.flags & METHOD_ABSTRACT) !== 0) {
        lines.push(`${indent}    ${signature};`);
      } else {
        lines.push(`${indent}    ${signature}`);
        lines.push(`${indent}    {`);

        const body = decompiledBodies && decompiledBodies.get(m.index);
        if (body && body.length > 0) {
          for (const bline of body) {
            lines.push(`${indent}        ${bline}`);
          }
        } else if (m.rva !== null) {
          lines.push(`${indent}        // RVA: 0x${m.rva.toString(16).toUpperCase()}`);
        } else {
          lines.push(`${indent}        // Sem corpo nativo vinculado`);
        }

        lines.push(`${indent}    }`);
      }
      lines.push('');
    }
  }

  lines.push(`${indent}}`);
  if (hasNs) lines.push('}');

  return lines.join('\n');
}
