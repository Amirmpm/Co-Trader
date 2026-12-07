/* Small, dependency-free shell enhancements. Trading logic remains in its existing modules. */
(() => {
  'use strict';
  const KEY = 'cot.workspace.v1';
  const $ = (selector, root = document) => root.querySelector(selector);
  const safeRead = () => { try { return JSON.parse(localStorage.getItem(KEY) || '{}'); } catch (_) { return {}; } };
  const state = safeRead();
  const save = patch => {
    Object.assign(state, patch);
    try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (_) { announce('Could not save preferences: browser storage is unavailable.'); }
  };
  const announce = text => {
    const toast = $('#toast');
    if (toast) { toast.textContent = text; toast.hidden = false; setTimeout(() => { toast.hidden = true; }, 2800); }
  };
  const toolbar = $('.tbz-actions');
  if (!toolbar) return;
  if (!['localhost', '127.0.0.1', '::1'].includes(location.hostname)) {
    const adminLink = $('#btnAdminLink');
    if (adminLink) adminLink.hidden = true;
  }

  const layoutSelect = document.createElement('select');
  layoutSelect.id = 'workspaceSelect';
  layoutSelect.setAttribute('aria-label', 'Workspace layout');
  layoutSelect.title = 'Workspace layout';
  layoutSelect.innerHTML = '<option value="trading">Trading Focus</option><option value="analysis">Analysis</option><option value="learning">Learning</option>';
  const paletteButton = document.createElement('button');
  paletteButton.type = 'button'; paletteButton.className = 'iconbtn'; paletteButton.id = 'commandButton';
  paletteButton.textContent = '⌕'; paletteButton.title = 'Commands (Ctrl/Cmd+K)'; paletteButton.setAttribute('aria-label', 'Open commands');
  const themeButton = document.createElement('button');
  themeButton.type = 'button'; themeButton.className = 'iconbtn'; themeButton.id = 'themeButton';
  themeButton.title = 'Toggle light/dark theme'; themeButton.setAttribute('aria-label', themeButton.title);
  toolbar.prepend(layoutSelect, themeButton, paletteButton);

  const applyLayout = name => {
    const layout = ['trading', 'analysis', 'learning'].includes(name) ? name : 'trading';
    document.body.dataset.workspace = layout;
    layoutSelect.value = layout;
    if (layout === 'learning') document.querySelector('.sidetabs [data-tab="trade"]')?.click();
    save({layout});
  };
  layoutSelect.addEventListener('change', () => applyLayout(layoutSelect.value));
  applyLayout(state.layout || 'trading');

  const applyTheme = theme => {
    const mode = ['dark', 'light', 'system'].includes(theme) ? theme : 'dark';
    document.documentElement.dataset.theme = mode;
    themeButton.textContent = mode === 'light' ? '☼' : mode === 'system' ? '◐' : '◑';
    save({theme: mode});
  };
  applyTheme(state.theme || 'dark');
  themeButton.addEventListener('click', () => applyTheme(({dark: 'light', light: 'system', system: 'dark'})[document.documentElement.dataset.theme]));

  const commands = [
    ['Focus chart', () => { document.body.dataset.workspace = 'analysis'; applyLayout('analysis'); }],
    ['Trading Focus layout', () => applyLayout('trading')],
    ['Analysis layout', () => applyLayout('analysis')],
    ['Learning layout', () => applyLayout('learning')],
    ['Toggle trading panel', () => $('#btnSide')?.click()],
    ['Open settings', () => $('#btnSettingsTab')?.click()],
    ['Start / stop replay', () => $('#rpPlay')?.click()],
    ['Random replay session', () => $('#rpRandom')?.click() || $('#btnRandom')?.click()],
    ['Switch light/dark/system theme', () => themeButton.click()]
  ];
  const overlay = document.createElement('div');
  overlay.id = 'commandPalette'; overlay.hidden = true; overlay.setAttribute('role', 'dialog'); overlay.setAttribute('aria-modal', 'true'); overlay.setAttribute('aria-label', 'Command palette');
  overlay.innerHTML = '<div class="command-card"><label for="commandSearch">Search actions</label><input id="commandSearch" type="search" autocomplete="off" placeholder="Type a command…"><div id="commandResults" role="listbox"></div><small>↑ ↓ to navigate · Enter to run · Esc to close</small></div>';
  document.body.append(overlay);
  const search = $('#commandSearch', overlay), results = $('#commandResults', overlay);
  let selected = 0;
  const render = () => {
    const query = search.value.trim().toLowerCase();
    const matches = commands.filter(([label]) => label.toLowerCase().includes(query));
    results.replaceChildren(...matches.map(([label, run], index) => {
      const button = document.createElement('button'); button.type = 'button'; button.role = 'option';
      button.textContent = label; button.setAttribute('aria-selected', String(index === selected));
      button.addEventListener('click', () => { overlay.hidden = true; run(); });
      return button;
    }));
    selected = Math.min(selected, Math.max(0, matches.length - 1));
    [...results.children].forEach((node, index) => node.setAttribute('aria-selected', String(index === selected)));
  };
  const open = () => { overlay.hidden = false; search.value = ''; selected = 0; render(); search.focus(); };
  const close = () => { overlay.hidden = true; paletteButton.focus(); };
  paletteButton.addEventListener('click', open);
  overlay.addEventListener('click', event => { if (event.target === overlay) close(); });
  search.addEventListener('input', () => { selected = 0; render(); });
  search.addEventListener('keydown', event => {
    if (event.key === 'Escape') { close(); return; }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') { event.preventDefault(); selected = Math.max(0, Math.min(results.children.length - 1, selected + (event.key === 'ArrowDown' ? 1 : -1))); render(); }
    if (event.key === 'Enter') results.children[selected]?.click();
  });
  document.addEventListener('keydown', event => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') { event.preventDefault(); open(); }
    if (event.key === 'Escape' && !overlay.hidden) close();
  });

  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    window.addEventListener('load', () => navigator.serviceWorker.register('/service-worker.js').catch(error => console.warn('Offline support unavailable:', error)));
  }
})();
