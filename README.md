# Arthur Kimura — Portfólio

Site pessoal feito com Next.js e React.

## Rodar localmente

```bash
npm install
npm run dev
```

O servidor de desenvolvimento fica disponível em `http://localhost:3000`.
As páginas React atualizam automaticamente durante a edição. O Editor de PDF,
que fica em `public/`, também recarrega sozinho no modo de desenvolvimento ao
salvar alterações nos arquivos.

## Adicionar projetos

Edite a lista `projects`, no início de `src/App.jsx`. Cada projeto pode ter:

```js
{
  name: "Nome do projeto",
  category: "Categoria",
  description: "Uma descrição curta.",
  tags: ["React", "Next.js"],
  url: "https://exemplo.com",
  symbol: "✳"
}
```

Os campos `tags`, `url` e `symbol` são opcionais. Quando a lista estiver vazia,
o site mostra uma mensagem na seção de projetos.

## Ferramentas

A página `/ferramentas/` lista as ferramentas disponíveis. O Editor de PDF está
em `/ferramentas/editor-de-pdf/`; a aplicação original permanece como arquivos
estáticos em `public/ferramentas/editor-de-pdf/`.

O editor carrega `pdf-lib`, `fontkit` e `pako` pelos CDNs definidos no HTML.
Esses recursos externos precisam estar acessíveis para exportar PDFs e importar
algumas fontes.

## Build e publicação

Execute `npm run build` para gerar a aplicação e `npm start` para iniciar o
servidor de produção. A Vercel detecta Next.js automaticamente.
