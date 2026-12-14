(() => {
  'use strict';

  const App = (window.SlidePDF = window.SlidePDF || {});
  const { CONST, model } = App;

  // =========================================================================
  // 1. PALETAS DE TEMA EM 1 CLIQUE (ESTILO GOOGLE SLIDES)
  // =========================================================================
  const THEME_PRESETS = [
    {
      id: 'google-blue',
      name: 'Google Azul',
      primary: '#1a73e8',
      accent: '#188038',
      titleFont: 'Jost',
      bodyFont: 'Inter',
      pageBg: '#ffffff',
    },
    {
      id: 'emerald-clean',
      name: 'Esmeralda',
      primary: '#059669',
      accent: '#0d9488',
      titleFont: 'Poppins',
      bodyFont: 'Inter',
      pageBg: '#ffffff',
    },
    {
      id: 'slate-editorial',
      name: 'Editorial',
      primary: '#1e293b',
      accent: '#3b82f6',
      titleFont: 'Playfair Display',
      bodyFont: 'Lato',
      pageBg: '#fafaf9',
    },
    {
      id: 'amber-warm',
      name: 'Âmbar',
      primary: '#d97706',
      accent: '#ea580c',
      titleFont: 'Montserrat',
      bodyFont: 'Open Sans',
      pageBg: '#fffbeb',
    },
    {
      id: 'violet-modern',
      name: 'Violeta',
      primary: '#6366f1',
      accent: '#ec4899',
      titleFont: 'Jost',
      bodyFont: 'Inter',
      pageBg: '#ffffff',
    },
    {
      id: 'midnight-dark',
      name: 'Noturno',
      primary: '#38bdf8',
      accent: '#a78bfa',
      titleFont: 'Montserrat',
      bodyFont: 'Inter',
      pageBg: '#0f172a',
    },
  ];

  // =========================================================================
  // 2. CONSTRUTORES DE MODELOS PRONTOS (DOCUMENTOS, SLIDES E FORMULÁRIOS)
  // =========================================================================
  function makeSlidePage(bg = '#ffffff') {
    const p = model.blankPage();
    p.preset = 'SLIDE169';
    p.orientation = 'landscape';
    p.w = CONST.PRESETS.SLIDE169.w;
    p.h = CONST.PRESETS.SLIDE169.h;
    p.bg = bg;
    return p;
  }

  function makeA4Page(landscape = false, bg = '#ffffff') {
    const p = model.blankPage();
    p.preset = 'A4';
    p.orientation = landscape ? 'landscape' : 'portrait';
    p.w = landscape ? CONST.PRESETS.A4.h : CONST.PRESETS.A4.w;
    p.h = landscape ? CONST.PRESETS.A4.w : CONST.PRESETS.A4.h;
    p.bg = bg;
    return p;
  }

  function buildPitchDeck() {
    const doc = model.blankDoc();
    doc.title = 'Apresentação de Projeto';
    doc.theme = { primary: '#1a73e8', accent: '#188038', titleFont: 'Jost', bodyFont: 'Inter' };

    // Slide 1 — Capa
    const s1 = makeSlidePage('#ffffff');
    s1.bookmarkTitle = 'Capa';
    s1.notes = 'Boas-vindas! Apresente o objetivo central do projeto em até 1 minuto antes de passar para os tópicos.';
    s1.elements = [
      model.createEl('shape', {
        shape: 'rect', x: 0, y: 0, w: 18, h: s1.h,
        fill: '#1a73e8', strokeTransparent: true, strokeWidth: 0, themeFill: 'primary', repeatAllPages: true,
      }),
      model.createEl('shape', {
        shape: 'rounded-rect', borderRadius: 12, x: 56, y: 74, w: 130, h: 24,
        fill: '#e8f0fe', strokeTransparent: true, strokeWidth: 0,
        text: 'APRESENTAÇÃO 2026', fontSize: 9.5, bold: true, color: '#1a73e8', themeText: 'primary', themeFont: 'body',
      }),
      model.createEl('text', {
        x: 56, y: 112, w: 560, h: 96,
        text: 'Título do Projeto\nem Destaque', fontSize: 38, bold: true, color: '#0f172a',
        lineHeight: 1.12, themeFont: 'title',
      }),
      model.createEl('text', {
        x: 56, y: 218, w: 480, h: 52,
        text: 'Subtítulo claro explicando a proposta de valor, o público-alvo e o resultado esperado.',
        fontSize: 14, color: '#475569', lineHeight: 1.45, themeFont: 'body',
      }),
      model.createEl('text', {
        x: 56, y: 344, w: 300, h: 24,
        text: 'Apresentado por Seu Nome  •  {{date}}', fontSize: 10.5, color: '#64748b', themeFont: 'body',
      }),
      model.createEl('text', {
        x: 616, y: 368, w: 76, h: 20,
        text: '{{page}} / {{totalPages}}', fontSize: 9.5, color: '#94a3b8', align: 'right',
        repeatAllPages: true, themeFont: 'body',
      }),
    ];

    // Slide 2 — Conteúdo em 2 colunas
    const s2 = makeSlidePage('#ffffff');
    s2.bookmarkTitle = 'Principais Pontos';
    s2.notes = 'Destaque primeiro o problema na coluna esquerda e depois apresente a solução prática na direita.';
    s2.elements = [
      model.createEl('text', {
        x: 56, y: 36, w: 580, h: 42,
        text: 'Principais Pontos do Projeto', fontSize: 26, bold: true, color: '#0f172a', themeFont: 'title',
      }),
      model.createEl('shape', {
        shape: 'rounded-rect', borderRadius: 12, x: 56, y: 98, w: 295, h: 240,
        fill: '#f8fafc', stroke: '#e2e8f0', strokeWidth: 1,
      }),
      model.createEl('text', {
        x: 74, y: 114, w: 260, h: 28,
        text: '01. Cenário Atual', fontSize: 15, bold: true, color: '#1a73e8', themeText: 'primary', themeFont: 'title',
      }),
      model.createEl('text', {
        x: 74, y: 148, w: 260, h: 170,
        text: 'Processos manuais consomem tempo\nFalta de padronização visual\nDificuldade para compartilhar resultados',
        fontSize: 12.5, color: '#334155', lineHeight: 1.55, listType: 'bullet', themeFont: 'body',
      }),
      model.createEl('shape', {
        shape: 'rounded-rect', borderRadius: 12, x: 372, y: 98, w: 295, h: 240,
        fill: '#f0fdf4', stroke: '#bbf7d0', strokeWidth: 1,
      }),
      model.createEl('text', {
        x: 390, y: 114, w: 260, h: 28,
        text: '02. Nossa Solução', fontSize: 15, bold: true, color: '#188038', themeText: 'accent', themeFont: 'title',
      }),
      model.createEl('text', {
        x: 390, y: 148, w: 260, h: 170,
        text: 'Fluxo simples direto no navegador\nModelos reutilizáveis e limpos\nExportação rápida em PDF editável',
        fontSize: 12.5, color: '#334155', lineHeight: 1.55, listType: 'bullet', themeFont: 'body',
      }),
    ];

    // Slide 3 — Encerramento
    const s3 = makeSlidePage('#f8fafd');
    s3.bookmarkTitle = 'Próximos Passos';
    s3.notes = 'Abra espaço para perguntas e confirme o prazo da próxima entrega com o time.';
    s3.elements = [
      model.createEl('text', {
        x: 60, y: 132, w: 600, h: 56,
        text: 'Obrigado!', fontSize: 42, bold: true, color: '#1a73e8', align: 'center',
        themeText: 'primary', themeFont: 'title',
      }),
      model.createEl('text', {
        x: 110, y: 196, w: 500, h: 48,
        text: 'Dúvidas, sugestões ou próximos passos?\nEntre em contato: seuemail@exemplo.com',
        fontSize: 14, color: '#475569', align: 'center', lineHeight: 1.5, themeFont: 'body',
      }),
    ];

    doc.pages = [s1, s2, s3];
    return doc;
  }

  function buildA4Document() {
    const doc = model.blankDoc();
    doc.title = 'Relatório Executivo';
    doc.theme = { primary: '#1a73e8', accent: '#0f172a', titleFont: 'Jost', bodyFont: 'Inter' };

    const p1 = makeA4Page(false, '#ffffff');
    p1.bookmarkTitle = 'Resumo Executivo';
    p1.elements = [
      model.createEl('shape', {
        shape: 'rect', x: 0, y: 0, w: p1.w, h: 8,
        fill: '#1a73e8', strokeTransparent: true, strokeWidth: 0, themeFill: 'primary', repeatAllPages: true,
      }),
      model.createEl('text', {
        x: 48, y: 40, w: 499, h: 20,
        text: 'RELATÓRIO  •  {{date}}', fontSize: 9.5, bold: true, color: '#1a73e8', themeText: 'primary', themeFont: 'body',
      }),
      model.createEl('text', {
        x: 48, y: 62, w: 499, h: 42,
        text: 'Título do Documento Profissional', fontSize: 24, bold: true, color: '#0f172a', themeFont: 'title',
      }),
      model.createEl('text', {
        x: 48, y: 108, w: 499, h: 36,
        text: 'Um resumo objetivo sobre o escopo do documento, decisões tomadas e principais indicadores acompanhados neste período.',
        fontSize: 11.5, color: '#475569', lineHeight: 1.45, themeFont: 'body',
      }),
      model.createEl('shape', {
        shape: 'line', x: 48, y: 152, w: 499, h: 8, stroke: '#e2e8f0', strokeWidth: 1,
      }),
      model.createEl('text', {
        x: 48, y: 174, w: 499, h: 24,
        text: '1. Visão Geral', fontSize: 14, bold: true, color: '#0f172a', themeFont: 'title',
      }),
      model.createEl('text', {
        x: 48, y: 204, w: 499, h: 110,
        text: 'Escreva aqui os detalhes do seu documento. Você pode selecionar qualquer palavra dentro desta caixa para aplicar negrito, itálico, cor ou marca-texto usando a barra flutuante.\n\nUse variáveis como {{page}}, {{totalPages}} ou {{date}} para manter cabeçalhos e rodapés sempre atualizados.',
        fontSize: 11, color: '#334155', lineHeight: 1.55, themeFont: 'body',
      }),
      model.createEl('text', {
        x: 48, y: 332, w: 499, h: 24,
        text: '2. Principais Entregas', fontSize: 14, bold: true, color: '#0f172a', themeFont: 'title',
      }),
      model.createEl('text', {
        x: 48, y: 362, w: 499, h: 110,
        text: 'Primeira entrega concluída dentro do prazo previsto\nMelhoria de usabilidade validada com usuários\nPróximo marco planejado para a semana seguinte',
        fontSize: 11, color: '#334155', lineHeight: 1.6, listType: 'bullet', themeFont: 'body',
      }),
      model.createEl('text', {
        x: 48, y: p1.h - 36, w: 300, h: 18,
        text: '{{title}}', fontSize: 9, color: '#94a3b8', repeatAllPages: true, themeFont: 'body',
      }),
      model.createEl('text', {
        x: p1.w - 148, y: p1.h - 36, w: 100, h: 18,
        text: 'Página {{page}} de {{totalPages}}', fontSize: 9, color: '#94a3b8', align: 'right',
        repeatAllPages: true, themeFont: 'body',
      }),
    ];

    doc.pages = [p1];
    return doc;
  }

  function buildInteractiveForm() {
    const doc = model.blankDoc();
    doc.title = 'Ficha Cadastral Interativa';
    doc.theme = { primary: '#1a73e8', accent: '#188038', titleFont: 'Jost', bodyFont: 'Inter' };

    const p1 = makeA4Page(false, '#ffffff');
    p1.bookmarkTitle = 'Formulário de Cadastro';
    p1.elements = [
      model.createEl('shape', {
        shape: 'rounded-rect', borderRadius: 10, x: 42, y: 34, w: 511, h: 66,
        fill: '#1a73e8', strokeTransparent: true, strokeWidth: 0, themeFill: 'primary',
      }),
      model.createEl('text', {
        x: 60, y: 46, w: 360, h: 28,
        text: 'Ficha de Cadastro Interativa', fontSize: 20, bold: true, color: '#ffffff', themeFont: 'title',
      }),
      model.createEl('text', {
        x: 60, y: 74, w: 380, h: 18,
        text: 'Preencha os campos diretamente no PDF e salve o arquivo', fontSize: 10.5, color: '#e8f0fe', themeFont: 'body',
      }),
      model.createEl('text', { x: 42, y: 122, w: 200, h: 16, text: 'Nome Completo', fontSize: 10, bold: true, color: '#334155', themeFont: 'body' }),
      model.createEl('textfield', {
        x: 42, y: 140, w: 511, h: 28, fieldName: 'nome_completo', placeholder: '',
        fill: '#f8fafc', stroke: '#cbd5e1', strokeWidth: 1, tabOrder: 1,
      }),
      model.createEl('text', { x: 42, y: 184, w: 240, h: 16, text: 'E-mail', fontSize: 10, bold: true, color: '#334155', themeFont: 'body' }),
      model.createEl('textfield', {
        x: 42, y: 202, w: 310, h: 28, fieldName: 'email', placeholder: '',
        fill: '#f8fafc', stroke: '#cbd5e1', strokeWidth: 1, tabOrder: 2,
      }),
      model.createEl('text', { x: 368, y: 184, w: 185, h: 16, text: 'Data (DD/MM/AAAA)', fontSize: 10, bold: true, color: '#334155', themeFont: 'body' }),
      model.createEl('textfield', {
        x: 368, y: 202, w: 185, h: 28, fieldName: 'data_cadastro', placeholder: '',
        maxLength: 10, comb: true, fill: '#f8fafc', stroke: '#cbd5e1', strokeWidth: 1, tabOrder: 3,
      }),
      model.createEl('text', { x: 42, y: 248, w: 240, h: 16, text: 'Categoria / Departamento', fontSize: 10, bold: true, color: '#334155', themeFont: 'body' }),
      model.createEl('dropdown', {
        x: 42, y: 266, w: 245, h: 28, fieldName: 'departamento',
        options: ['Administrativo', 'Comercial', 'Tecnologia', 'Financeiro'], placeholder: 'Administrativo',
        fill: '#f8fafc', stroke: '#cbd5e1', strokeWidth: 1, tabOrder: 4,
      }),
      model.createEl('text', { x: 310, y: 248, w: 220, h: 16, text: 'Preferências', fontSize: 10, bold: true, color: '#334155', themeFont: 'body' }),
      model.createEl('checkbox', { x: 310, y: 271, w: 16, h: 16, fieldName: 'aceite_contato', stroke: '#64748b', tabOrder: 5 }),
      model.createEl('text', { x: 334, y: 271, w: 210, h: 18, text: 'Autorizo receber atualizações', fontSize: 10.5, color: '#334155', themeFont: 'body' }),
      model.createEl('text', { x: 42, y: 314, w: 200, h: 16, text: 'Observações', fontSize: 10, bold: true, color: '#334155', themeFont: 'body' }),
      model.createEl('textfield', {
        x: 42, y: 332, w: 511, h: 110, fieldName: 'observacoes', multiline: true,
        fieldSizeMode: 'fixed', fieldFontSize: 11, fill: '#f8fafc', stroke: '#cbd5e1', strokeWidth: 1, tabOrder: 6,
      }),
      model.createEl('button', {
        x: 413, y: 468, w: 140, h: 32, fieldName: 'btn_limpar', buttonLabel: 'Limpar Formulário',
        buttonAction: 'reset', fill: '#1a73e8', stroke: '#1557b0', fieldColor: '#ffffff', themeFill: 'primary',
      }),
    ];

    doc.pages = [p1];
    return doc;
  }

  function buildBudgetTable() {
    const doc = model.blankDoc();
    doc.title = 'Orçamento Comercial';
    doc.theme = { primary: '#1e293b', accent: '#1a73e8', titleFont: 'Jost', bodyFont: 'Inter' };

    const p1 = makeA4Page(false, '#ffffff');
    p1.bookmarkTitle = 'Orçamento';

    const tbl = model.createEl('table', {
      x: 42, y: 148, w: 511, h: 168, rows: 5, cols: 4,
      colWidths: [0.46, 0.14, 0.2, 0.2],
      headerRow: true, headerBg: '#1e293b', headerColor: '#ffffff',
      zebraOn: true, zebraColor: '#f8fafc', themeFill: 'primary',
    });
    const headers = ['Descrição do Serviço / Item', 'Qtd.', 'Valor Unit.', 'Subtotal'];
    headers.forEach((h, i) => { tbl.cells[0][i].text = h; });
    tbl.cells[1][0].text = 'Desenvolvimento de Interface Web'; tbl.cells[1][1].text = '1'; tbl.cells[1][2].text = 'R$ 1.500,00'; tbl.cells[1][3].text = 'R$ 1.500,00';
    tbl.cells[2][0].text = 'Integração e Otimização de Performance'; tbl.cells[2][1].text = '1'; tbl.cells[2][2].text = 'R$ 850,00'; tbl.cells[2][3].text = 'R$ 850,00';
    tbl.cells[3][0].editable = true; tbl.cells[3][0].fieldName = 'item_extra_desc';
    tbl.cells[3][1].editable = true; tbl.cells[3][1].fieldName = 'item_extra_qtd';
    tbl.cells[3][2].editable = true; tbl.cells[3][2].fieldName = 'item_extra_unit';
    tbl.cells[3][3].editable = true; tbl.cells[3][3].fieldName = 'item_extra_sub';
    tbl.cells[4][0].text = 'Prazo estimado: 10 dias úteis';

    p1.elements = [
      model.createEl('text', { x: 42, y: 40, w: 320, h: 34, text: 'ORÇAMENTO', fontSize: 26, bold: true, color: '#1e293b', themeText: 'primary', themeFont: 'title' }),
      model.createEl('text', { x: 370, y: 44, w: 183, h: 32, text: 'Data: {{date}}\nValidade: 15 dias', fontSize: 10.5, color: '#64748b', align: 'right', themeFont: 'body' }),
      model.createEl('text', { x: 42, y: 92, w: 511, h: 36, text: 'Cliente: {{cliente}}\nProjeto: Proposta comercial personalizada com cálculo automático no PDF.', fontSize: 11, color: '#334155', lineHeight: 1.5, themeFont: 'body' }),
      tbl,
      model.createEl('text', { x: 320, y: 340, w: 110, h: 22, text: 'Item 1 (R$):', fontSize: 10.5, color: '#475569', align: 'right', vAlign: 'middle' }),
      model.createEl('textfield', { x: 438, y: 338, w: 115, h: 24, fieldName: 'valor_a', placeholder: '1500', fieldAlign: 'right', fill: '#f8fafc', stroke: '#cbd5e1' }),
      model.createEl('text', { x: 320, y: 370, w: 110, h: 22, text: 'Item 2 (R$):', fontSize: 10.5, color: '#475569', align: 'right', vAlign: 'middle' }),
      model.createEl('textfield', { x: 438, y: 368, w: 115, h: 24, fieldName: 'valor_b', placeholder: '850', fieldAlign: 'right', fill: '#f8fafc', stroke: '#cbd5e1' }),
      model.createEl('text', { x: 320, y: 404, w: 110, h: 26, text: 'TOTAL (R$):', fontSize: 12, bold: true, color: '#0f172a', align: 'right', vAlign: 'middle' }),
      model.createEl('textfield', {
        x: 438, y: 402, w: 115, h: 28, fieldName: 'total_geral', formula: '= SUM(valor_a, valor_b)',
        numDecimals: 2, readOnly: true, bold: true, fieldAlign: 'right', fill: '#e8f0fe', stroke: '#1a73e8', fieldColor: '#1a73e8',
      }),
    ];

    doc.pages = [p1];
    return doc;
  }

  function buildCertificate() {
    const doc = model.blankDoc();
    doc.title = 'Certificado de Conclusão';
    doc.theme = { primary: '#1a73e8', accent: '#d97706', titleFont: 'Playfair Display', bodyFont: 'Inter' };

    const p1 = makeA4Page(true, '#ffffff');
    p1.bookmarkTitle = 'Certificado';
    p1.elements = [
      model.createEl('shape', {
        shape: 'rect', x: 24, y: 24, w: p1.w - 48, h: p1.h - 48,
        fillTransparent: true, stroke: '#1a73e8', strokeWidth: 3, themeFill: 'none',
      }),
      model.createEl('shape', {
        shape: 'rect', x: 34, y: 34, w: p1.w - 68, h: p1.h - 68,
        fillTransparent: true, stroke: '#d97706', strokeWidth: 1,
      }),
      model.createEl('text', {
        x: 80, y: 88, w: p1.w - 160, h: 24,
        text: 'CERTIFICADO DE CONCLUSÃO', fontSize: 13, bold: true, letterSpacing: 3,
        color: '#d97706', align: 'center', themeText: 'accent', themeFont: 'body',
      }),
      model.createEl('text', {
        x: 80, y: 126, w: p1.w - 160, h: 28,
        text: 'Certificamos com orgulho que', fontSize: 14, color: '#475569', align: 'center', themeFont: 'body',
      }),
      model.createEl('text', {
        x: 80, y: 170, w: p1.w - 160, h: 64,
        text: '{{nome}}', fontSize: 38, bold: true, color: '#0f172a', align: 'center', themeFont: 'title',
      }),
      model.createEl('shape', {
        shape: 'line', x: p1.w / 2 - 160, y: 244, w: 320, h: 8, stroke: '#cbd5e1', strokeWidth: 1.2,
      }),
      model.createEl('text', {
        x: 110, y: 268, w: p1.w - 220, h: 72,
        text: 'concluiu com êxito o programa {{curso}}, cumprindo integralmente a carga horária prevista e demonstrando excelência nas atividades propostas.',
        fontSize: 13.5, color: '#334155', align: 'center', lineHeight: 1.55, themeFont: 'body',
      }),
      model.createEl('text', {
        x: 110, y: 388, w: p1.w - 220, h: 24,
        text: 'Emitido em {{date}}', fontSize: 11, color: '#64748b', align: 'center', themeFont: 'body',
      }),
      model.createEl('shape', {
        shape: 'line', x: p1.w / 2 - 110, y: 472, w: 220, h: 8, stroke: '#475569', strokeWidth: 1,
      }),
      model.createEl('text', {
        x: p1.w / 2 - 130, y: 482, w: 260, h: 24,
        text: 'Coordenação Responsável', fontSize: 11, bold: true, color: '#1e293b', align: 'center', themeFont: 'body',
      }),
    ];

    doc.pages = [p1];
    return doc;
  }

  function buildBlankSlide() {
    const doc = model.blankDoc();
    doc.title = 'Apresentação sem título';
    const s1 = makeSlidePage('#ffffff');
    s1.elements = [
      model.createEl('text', {
        x: 70, y: 120, w: 580, h: 64,
        text: 'Clique para adicionar um título', fontSize: 34, bold: true, color: '#0f172a', align: 'center', themeFont: 'title',
      }),
      model.createEl('text', {
        x: 110, y: 196, w: 500, h: 42,
        text: 'Clique para adicionar um subtítulo', fontSize: 16, color: '#64748b', align: 'center', themeFont: 'body',
      }),
    ];
    doc.pages = [s1];
    return doc;
  }

  const DOC_TEMPLATES = [
    {
      id: 'slides-pitch',
      name: 'Apresentação 16:9',
      badge: '3 slides',
      category: 'Slides',
      accent: '#1a73e8',
      desc: 'Capa, 2 colunas com tópicos, encerramento e notas do apresentador.',
      build: buildPitchDeck,
    },
    {
      id: 'slide-blank',
      name: 'Slide 16:9 Limpo',
      badge: '16:9',
      category: 'Slides',
      accent: '#6366f1',
      desc: 'Estrutura clássica de título e subtítulo para começar do zero.',
      build: buildBlankSlide,
    },
    {
      id: 'a4-doc',
      name: 'Relatório A4',
      badge: 'A4',
      category: 'Documento',
      accent: '#059669',
      desc: 'Layout editorial com numeração automática de páginas no rodapé.',
      build: buildA4Document,
    },
    {
      id: 'acroform-ficha',
      name: 'Ficha Interativa PDF',
      badge: 'AcroForm',
      category: 'Formulário',
      accent: '#7c3aed',
      desc: 'Campos de texto, modo Comb, lista suspensa, checkbox e botão limpar.',
      build: buildInteractiveForm,
    },
    {
      id: 'orcamento-tabela',
      name: 'Orçamento com Cálculo',
      badge: 'Tabela + fx',
      category: 'Negócios',
      accent: '#0f172a',
      desc: 'Tabela nativa editável combinada com fórmula automática SUM no PDF.',
      build: buildBudgetTable,
    },
    {
      id: 'certificado-csv',
      name: 'Certificado (Mala Direta)',
      badge: 'A4 Paisagem',
      category: 'CSV',
      accent: '#d97706',
      desc: 'Moldura clássica com {{nome}} e {{curso}} prontos para lote CSV.',
      build: buildCertificate,
    },
  ];

  App.templates = {
    THEME_PRESETS,
    DOC_TEMPLATES,
  };
})();
