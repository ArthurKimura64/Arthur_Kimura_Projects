"use client";

import Link from "next/link";
import {
  ArrowLeft,
  HardDrive,
  Download,
  Eye,
  FolderOpen,
  Moon,
  Play,
  Presentation,
  Sun,
} from "lucide-react";

export default function EditorTopbar({ darkMode = true }) {
  return (
    <header className="topbar">
      {/* Zona Esquerda: Voltar + Ícone Slides + Título + Barra de Menus */}
      <div className="topbar-left">
        <Link
          href="/ferramentas/"
          aria-label="Voltar às ferramentas"
          title="Voltar às ferramentas"
          className="brand gs-icon-btn"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        </Link>

        <div className="gs-app-badge" aria-hidden="true" title="SlidePDF Studio">
          <Presentation className="h-5 w-5" />
        </div>

        <div className="gs-title-stack">
          <div className="gs-title-row">
            <input
              id="docTitle"
              type="text"
              className="doc-title"
              defaultValue="Documento sem título"
              aria-label="Título do documento"
            />
            <button
              id="btnSaveStatusOpenDocs"
              type="button"
              className="gs-save-status"
              title="Abrir Meus Documentos e salvamento contínuo no PC"
            >
              <HardDrive className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <output id="saveTag" className="save-tag" aria-live="polite">
                Salvo
              </output>
            </button>
          </div>

          <nav className="gs-menubar" aria-label="Menus do documento">
            <button
              id="menuFileBtn"
              type="button"
              className="gs-menu-item"
              aria-haspopup="menu"
              aria-expanded="false"
            >
              Arquivo
            </button>
            <button
              id="menuEditBtn"
              type="button"
              className="gs-menu-item"
              aria-haspopup="menu"
              aria-expanded="false"
            >
              Editar
            </button>
            <button
              id="menuInsertBtn"
              type="button"
              className="gs-menu-item"
              aria-haspopup="menu"
              aria-expanded="false"
            >
              Inserir
            </button>
            <button
              id="menuArrangeBtn"
              type="button"
              className="gs-menu-item"
              aria-haspopup="menu"
              aria-expanded="false"
            >
              Organizar
            </button>
            <button
              id="menuToolsBtn"
              type="button"
              className="gs-menu-item"
              aria-haspopup="menu"
              aria-expanded="false"
            >
              Ferramentas
            </button>
            <button
              id="btnShortcuts"
              type="button"
              className="gs-menu-item"
              title="Atalhos de teclado (?)"
            >
              Ajuda
            </button>
          </nav>
        </div>
      </div>

      {/* Zona Direita: Meus Documentos, Tema, Visualizar, Apresentar e Exportar */}
      <div className="topbar-right">
        <button
          id="btnMyDocs"
          type="button"
          className="gs-btn-ghost"
          title="Meus Documentos (Navegador e Salvamento Contínuo no PC)"
        >
          <FolderOpen className="ic" aria-hidden="true" />
          <span className="hide-sm">Documentos</span>
        </button>

        <button
          id="btnTheme"
          type="button"
          className="gs-icon-btn"
          title="Alternar tema claro/escuro"
          aria-label="Alternar tema"
        >
          {darkMode ? (
            <Sun className="ic" aria-hidden="true" />
          ) : (
            <Moon className="ic" aria-hidden="true" />
          )}
        </button>

        <button
          id="btnPreviewPdf"
          type="button"
          className="gs-btn-ghost"
          title="Pré-visualizar PDF, Opções de Exportação e Preflight"
        >
          <Eye className="ic" aria-hidden="true" />
          <span className="hide-sm">Visualizar</span>
        </button>

        <button
          id="btnPresent"
          type="button"
          className="gs-btn-outline"
          title="Apresentar em tela cheia (F5)"
        >
          <Play className="ic" aria-hidden="true" />
          <span className="hide-sm">Apresentar</span>
        </button>

        <button
          id="btnExport"
          type="button"
          className="gs-btn-primary"
          title="Baixar arquivo PDF editável"
        >
          <Download className="ic" aria-hidden="true" />
          <span>Exportar PDF</span>
        </button>
      </div>
    </header>
  );
}
