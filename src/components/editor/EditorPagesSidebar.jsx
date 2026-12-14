"use client";

import { Plus } from "lucide-react";

export default function EditorPagesSidebar() {
  return (
    <aside className="sidebar-l" id="pagesSidebar" aria-label="Páginas do documento">
      <header className="side-hd">
        <button
          id="btnAddPage"
          type="button"
          className="gs-new-slide-btn"
          title="Adicionar nova página / slide"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          <span>Nova página</span>
        </button>
        <span id="pagesCount" className="gs-pages-count">1</span>
      </header>
      <div id="pagesList" className="pages-list" />
    </aside>
  );
}
