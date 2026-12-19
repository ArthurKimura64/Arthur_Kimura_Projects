/**
 * Ponto de entrada único do motor SlidePDF Studio (ES Modules).
 * Importado sob demanda pelo componente React SlidePdfEditor.jsx no navegador.
 */
import { App } from './core/context.js';
import './core/constants.js';
import './core/utils.js';
import './core/state.js';

import './model/table-model.js';
import './model/connector-model.js';
import './model/document-model.js';
import './model/rich-text.js';
import './model/csv-merge.js';

import './services/storage.js';
import './services/fonts.js';
import './services/font-symbols.js';
import './services/zip-pack.js';
import './model/templates.js';

import './engine/geometry.js';
import './render/index.js';
import './engine/pointer.js';
import './engine/color-picker.js';
import './engine/presentation.js';

import './export/pdf-exporter.js';
import './services/pdf-ocr.js';
import './services/docs-manager.js';

import { mount, unmount } from './controllers/lifecycle.js';

export { App, mount, unmount };
