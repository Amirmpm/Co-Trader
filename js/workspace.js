/* workspace.js — persistent workspaces, appearance, resizing and command palette. */
(() => {
  'use strict';
  const KEY='cot.workspace.v2', LEGACY_KEY='cot.workspace.v1';
  const $=(selector,root=document)=>root.querySelector(selector);
  const $$=(selector,root=document)=>[...root.querySelectorAll(selector)];
  const defaults={layout:'trading',theme:'dark',fontScale:1,density:'comfortable',motion:'full',
    sideWidth:350,sideHidden:false,toolsHidden:false,activeTab:'backtest',custom:{},layouts:{}};
  const presets={
    trading:{sideWidth:350,sideHidden:false,toolsHidden:false,activeTab:'trade'},
    analysis:{sideWidth:380,sideHidden:true,toolsHidden:false,activeTab:'ai'},
    learning:{sideWidth:380,sideHidden:false,toolsHidden:true,activeTab:'academy'},
  };
  let state=Object.assign({},defaults), toolbar, layoutSelect, paletteButton, themeButton;

  function read() {
    try {
      const legacy=JSON.parse(localStorage.getItem(LEGACY_KEY) || '{}');
      const saved=JSON.parse(localStorage.getItem(KEY) || '{}');
      state=Object.assign({},defaults,legacy,saved);
      state.custom=saved.custom || legacy.custom || {};
      state.layouts=saved.layouts || legacy.layouts || {};
      for (const key of Object.keys(defaults)) if (saved[key] === undefined && legacy[key] !== undefined) state[key]=legacy[key];
    } catch (_) { state=Object.assign({},defaults); }
  }
  function snapshot() {
    return {sideWidth:state.sideWidth,sideHidden:state.sideHidden,toolsHidden:state.toolsHidden,activeTab:state.activeTab};
  }
  function save(patch={}) {
    Object.assign(state,patch);
    try { localStorage.setItem(KEY,JSON.stringify(state)); }
    catch (_) { announce('Could not save preferences: browser storage is unavailable.'); }
    document.dispatchEvent(new CustomEvent('cot:workspace',{detail:state}));
  }
  function announce(text) {
    if (typeof toast === 'function') toast(text);
  }
  function setTab(name,showPanel=true) {
    const button=$(`.sidetabs button[data-tab="${name}"]`);
    if (!button) return;
    if (showPanel && state.sideHidden) applyPanelState(false);
    $$('.sidetabs button[data-tab]').forEach(item=>{
      const active=item===button; item.classList.toggle('on',active); item.setAttribute('aria-selected',String(active));
    });
    $$('.sidepane').forEach(pane=>pane.classList.toggle('on',pane.id===`tab-${name}`));
    button.click();
  }
  function applyPanelState(hidden) {
    state.sideHidden=!!hidden;
    $('#layout')?.classList.toggle('side-hidden',state.sideHidden);
    $('#btnSide')?.setAttribute('aria-expanded',String(!state.sideHidden));
    syncResizer();
    if (typeof Chart !== 'undefined') Chart.dirty();
  }
  function syncResizer() {
    const resizer=$('#panelResizer'); if (!resizer) return;
    const width=Math.max(280,Math.min(520,+state.sideWidth || 350));
    resizer.setAttribute('aria-hidden',String(state.sideHidden));
    resizer.setAttribute('aria-valuemin','280');
    resizer.setAttribute('aria-valuemax','520');
    resizer.setAttribute('aria-valuenow',String(Math.round(width)));
    resizer.setAttribute('aria-valuetext',`Side panel width ${Math.round(width)} pixels`);
    resizer.tabIndex=state.sideHidden?-1:0;
  }
  function applyAppearance() {
    const root=document.documentElement;
    root.dataset.theme=['dark','light','system'].includes(state.theme)?state.theme:'dark';
    root.dataset.density=state.density==='compact'?'compact':'comfortable';
    root.dataset.motion=state.motion==='reduced'?'reduced':'full';
    root.style.setProperty('--font-scale',String(state.fontScale || 1));
    root.style.setProperty('--side-width',`${Math.max(280,Math.min(520,+state.sideWidth || 350))}px`);
    document.body.classList.toggle('tools-hidden',!!state.toolsHidden);
    if (themeButton) {
      themeButton.textContent=state.theme==='light'?'☼':state.theme==='system'?'◐':'◑';
      themeButton.title=`Theme: ${state.theme}. Click to change.`;
      themeButton.setAttribute('aria-label',themeButton.title);
    }
    const syncSelect=(id,value)=>{ const el=document.getElementById(id); if (el) el.value=String(value); };
    syncSelect('themeSelect',state.theme); syncSelect('fontScale',state.fontScale);
    syncSelect('densitySelect',state.density); syncSelect('motionSelect',state.motion);
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content',state.theme==='light'?'#f3f6fa':'#0a0e17');
    if (typeof Chart !== 'undefined') { Chart.applyTheme?.(); Chart.dirty(); }
    if (typeof Journal !== 'undefined') Journal.renderAll?.();
  }
  function applyLayout(name,options={}) {
    if (!presets[name] && !state.custom[name]) name='trading';
    const same=name===state.layout;
    if (options.remember !== false) state.layouts[state.layout]=snapshot();
    const config=Object.assign({},presets[name] || state.custom[name],state.layouts[name] || {},same?snapshot():{});
    state.layout=name;
    Object.assign(state,config);
    document.body.dataset.workspace=name;
    if (layoutSelect) layoutSelect.value=name;
    applyPanelState(state.sideHidden);
    document.body.classList.toggle('tools-hidden',state.toolsHidden);
    document.documentElement.style.setProperty('--side-width',`${state.sideWidth}px`); syncResizer();
    setTab(state.activeTab,false);
    save({layouts:state.layouts});
  }
  function saveWorkspace(name) {
    name=String(name || '').trim().slice(0,40);
    if (!name) { announce('Enter a workspace name first.'); return false; }
    state.custom[name]=snapshot();
    if (![...layoutSelect.options].some(option=>option.value===name)) {
      const option=document.createElement('option'); option.value=name; option.textContent=name; layoutSelect.append(option);
    }
    save({custom:state.custom}); announce(`Workspace “${name}” saved.`); return true;
  }
  function deleteWorkspace(name) {
    if (!state.custom[name]) return;
    delete state.custom[name]; save({custom:state.custom});
    if (state.layout===name) applyLayout('trading');
    rebuildWorkspaceOptions();
  }
  function rebuildWorkspaceOptions() {
    if (!layoutSelect) return;
    layoutSelect.replaceChildren();
    for (const [value,key] of [['trading','layout.trading'],['analysis','layout.analysis'],['learning','layout.learning']]) {
      const option=document.createElement('option'); option.value=value;
      option.textContent=typeof I18n!=='undefined'?I18n.t(key):key; layoutSelect.append(option);
    }
    for (const name of Object.keys(state.custom)) {
      const option=document.createElement('option'); option.value=name; option.textContent=name; layoutSelect.append(option);
    }
    layoutSelect.value=state.layout;
  }
  function manageWorkspaces() {
    const overlay=document.createElement('div'); overlay.id='commandPalette'; overlay.hidden=false;
    overlay.setAttribute('role','dialog'); overlay.setAttribute('aria-modal','true'); overlay.setAttribute('aria-label','Manage workspaces');
    const card=document.createElement('div'); card.className='command-card';
    const title=document.createElement('h3'); title.textContent='Saved workspaces'; card.append(title);
    const list=document.createElement('div'); list.id='commandResults';
    const names=Object.keys(state.custom);
    if (!names.length) { const p=document.createElement('p'); p.className='hint'; p.textContent='No custom workspaces yet. Use “Save workspace” in Settings.'; list.append(p); }
    for (const name of names) {
      const row=document.createElement('div'); row.className='workspace-manage-row';
      const load=document.createElement('button'); load.type='button'; load.textContent=`Load ${name}`;
      load.onclick=()=>{ overlay.hidden=true; applyLayout(name); };
      const remove=document.createElement('button'); remove.type='button'; remove.className='mini danger'; remove.textContent='Delete';
      remove.onclick=()=>{ deleteWorkspace(name); row.remove(); };
      row.append(load,remove); list.append(row);
    }
    const close=document.createElement('button'); close.type='button'; close.className='ghost'; close.textContent='Close';
    close.onclick=()=>{ overlay.hidden=true; };
    card.append(list,close); overlay.append(card); document.body.append(overlay);
    requestAnimationFrame(()=>close.focus());
  }

  function initResizer() {
    const resizer=$('#panelResizer'), layout=$('#layout');
    if (!resizer || !layout) return;
    let dragging=false;
    const start=event=>{
      if (state.sideHidden) return;
      dragging=true; resizer.setPointerCapture?.(event.pointerId); resizer.classList.add('dragging');
      event.preventDefault();
    };
    const move=event=>{
      if (!dragging) return;
      const rect=layout.getBoundingClientRect();
      const rtl=getComputedStyle(document.documentElement).direction==='rtl';
      const width=rtl?rect.left-event.clientX:rect.right-event.clientX;
      state.sideWidth=Math.max(280,Math.min(520,width));
      document.documentElement.style.setProperty('--side-width',`${state.sideWidth}px`); syncResizer();
    };
    const end=()=>{ if (!dragging) return; dragging=false; resizer.classList.remove('dragging'); save({sideWidth:state.sideWidth}); };
    resizer.addEventListener('pointerdown',start); resizer.addEventListener('pointermove',move);
    resizer.addEventListener('pointerup',end); resizer.addEventListener('pointercancel',end);
    resizer.addEventListener('keydown',event=>{
      if (!['ArrowLeft','ArrowRight'].includes(event.key)) return;
      event.preventDefault();
      const rtl=getComputedStyle(document.documentElement).direction==='rtl';
      const delta=(event.key==='ArrowRight'?1:-1)*(rtl?-20:20);
      state.sideWidth=Math.max(280,Math.min(520,state.sideWidth+delta));
      document.documentElement.style.setProperty('--side-width',`${state.sideWidth}px`); syncResizer(); save({sideWidth:state.sideWidth});
    });
    resizer.addEventListener('dblclick',()=>{ state.sideWidth=presets[state.layout]?.sideWidth || 350; applyAppearance(); save({sideWidth:state.sideWidth}); });
  }

  function initPalette() {
    const overlay=document.createElement('div'); overlay.id='commandPalette'; overlay.hidden=true;
    overlay.setAttribute('role','dialog'); overlay.setAttribute('aria-modal','true'); overlay.setAttribute('aria-label','Command palette');
    overlay.innerHTML='<div class="command-card"><label for="commandSearch">Search commands, symbols and sections</label><input id="commandSearch" type="search" autocomplete="off" role="combobox" aria-expanded="true" aria-controls="commandResults" placeholder="Type a command…"><div id="commandResults" role="listbox"></div><small>↑ ↓ to navigate · Enter to run · Esc to close</small></div>';
    document.body.append(overlay);
    const search=$('#commandSearch',overlay), results=$('#commandResults',overlay);
    let selected=0, matches=[], returnFocus=null;
    const commands=()=>{
      const items=[
        ['Trading Focus layout',()=>applyLayout('trading'),'workspace'],
        ['Analysis layout',()=>applyLayout('analysis'),'workspace'],
        ['Learning layout',()=>applyLayout('learning'),'workspace'],
        ['Toggle side panel',()=>$('#btnSide')?.click(),'panel'],
        ['Toggle drawing toolbar',()=>save({toolsHidden:!state.toolsHidden}),'panel'],
        ['Reset workspace layout',()=>{ state.layouts={}; applyLayout('trading'); announce('Default layout restored.'); },'workspace'],
        ['Open settings',()=>$('#btnSettingsTab')?.click(),'navigation'],
        ['Help and keyboard shortcuts',()=>$('#btnHelp')?.click(),'help'],
        ['Reopen product tour',()=>window.CoTraderOnboarding?.open(),'help'],
        ['Start / pause replay',()=>$('#rpPlay')?.click(),'replay'],
        ['Step forward one candle',()=>$('#rpStep')?.click(),'replay'],
        ['Step backward ten candles',()=>$('#rpBack10')?.click(),'replay'],
        ['Random replay session',()=>$('#btnRandom')?.click(),'replay'],
        ['New backtest',()=>typeof App!=='undefined'&&App.openStartPop(),'backtest'],
        ['Cycle dark / light / system theme',()=>{ const next={dark:'light',light:'system',system:'dark'}; save({theme:next[state.theme]||'dark'}); applyAppearance(); },'appearance'],
        ['Save current workspace',()=>{ const name=prompt('Workspace name'); if (name) saveWorkspace(name); },'workspace'],
        ['Manage saved workspaces',manageWorkspaces,'workspace'],
        ['Cache current market dataset',()=>document.getElementById('btnCacheData')?.click(),'offline'],
      ];
      for (const tf of ['5m','15m','1h','4h','1d']) items.push([`Timeframe: ${tf}`,()=>{ const el=$('#tfSel'); if (el) { el.value=tf; el.dispatchEvent(new Event('change',{bubbles:true})); } },'timeframe']);
      for (const button of $$('.sidetabs button[data-tab]')) items.push([`Open section: ${button.textContent.trim()}`,()=>setTab(button.dataset.tab),'navigation']);
      for (const symbol of DataStore.manifest?.symbols || []) {
        const meta=Market.instrument(symbol.short);
        items.push([`Symbol: ${meta?.nameEn || symbol.sym} (${symbol.sym})`,()=>{ const el=$('#symbolSel'); if (el) { el.value=symbol.short; el.dispatchEvent(new Event('change',{bubbles:true})); } },'symbol']);
      }
      return items.filter(([,run])=>typeof run==='function');
    };
    const render=()=>{
      const query=search.value.trim().toLowerCase();
      matches=commands().filter(([label])=>label.toLowerCase().includes(query));
      selected=Math.max(0,Math.min(selected,matches.length-1));
      results.replaceChildren(...matches.map(([label],index)=>{
        const button=document.createElement('button'); button.type='button'; button.id=`command-option-${index}`;
        button.setAttribute('role','option'); button.setAttribute('aria-selected',String(index===selected));
        button.textContent=label;
        button.addEventListener('click',()=>{ close(); matches[index][1](); });
        return button;
      }));
      search.setAttribute('aria-activedescendant',matches.length?`command-option-${selected}`:'');
    };
    const open=()=>{ returnFocus=document.activeElement; overlay.hidden=false; search.value=''; selected=0; render(); requestAnimationFrame(()=>search.focus()); };
    const close=()=>{ overlay.hidden=true; if (returnFocus?.isConnected) returnFocus.focus(); };
    paletteButton.addEventListener('click',open);
    overlay.addEventListener('click',event=>{ if (event.target===overlay) close(); });
    search.addEventListener('input',()=>{ selected=0; render(); });
    search.addEventListener('keydown',event=>{
      if (event.key==='Escape') { event.preventDefault(); close(); return; }
      if (event.key==='ArrowDown'||event.key==='ArrowUp') {
        event.preventDefault(); selected=Math.max(0,Math.min(matches.length-1,selected+(event.key==='ArrowDown'?1:-1))); render();
        $(`#command-option-${selected}`,overlay)?.scrollIntoView({block:'nearest'});
      }
      if (event.key==='Enter' && matches[selected]) { event.preventDefault(); close(); matches[selected][1](); }
    });
    document.addEventListener('keydown',event=>{
      if ((event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==='k') { event.preventDefault(); overlay.hidden?open():close(); }
    });
  }

  function init() {
    read();
    toolbar=$('.tbz-actions'); if (!toolbar) return;
    if (!['localhost','127.0.0.1','::1'].includes(location.hostname)) $('#btnAdminLink')?.setAttribute('hidden','');
    // Controls are present in the initial HTML so first paint reserves their
    // space; inserting them after load shifts the entire workspace.
    layoutSelect=$('#workspaceSelect'); paletteButton=$('#commandButton'); themeButton=$('#themeButton');
    if (!layoutSelect || !paletteButton || !themeButton) return;
    layoutSelect.setAttribute('aria-label',typeof I18n!=='undefined'?I18n.t('layout.label'):'Workspace layout');
    rebuildWorkspaceOptions();
    layoutSelect.addEventListener('change',()=>applyLayout(layoutSelect.value));
    themeButton.addEventListener('click',()=>{ const next={dark:'light',light:'system',system:'dark'}; save({theme:next[state.theme]||'dark'}); applyAppearance(); });
    applyAppearance(); applyLayout(state.layout,{remember:false}); applyPanelState(state.sideHidden);
    window.matchMedia?.('(prefers-color-scheme: dark)').addEventListener?.('change',()=>{ if (state.theme==='system') applyAppearance(); });
    document.body.classList.toggle('tools-hidden',state.toolsHidden);
    initResizer(); initPalette();

    $('#btnSide')?.addEventListener('click',()=>{ applyPanelState(!$('#layout').classList.contains('side-hidden')); save({sideHidden:state.sideHidden}); });
    $$('.sidetabs button[data-tab]').forEach(button=>{
      button.addEventListener('click',()=>save({activeTab:button.dataset.tab}));
      button.addEventListener('keydown',event=>{
        if (!['ArrowLeft','ArrowRight','Home','End'].includes(event.key)) return;
        event.preventDefault();
        const tabs=$$('.sidetabs button[data-tab]');
        const current=tabs.indexOf(button);
        const next=event.key==='Home'?0:event.key==='End'?tabs.length-1:(current+(event.key==='ArrowRight'?1:-1)+tabs.length)%tabs.length;
        tabs[next].focus(); setTab(tabs[next].dataset.tab);
      });
    });
    const bind=(id,event,fn)=>document.getElementById(id)?.addEventListener(event,fn);
    bind('themeSelect','change',event=>{ save({theme:event.target.value}); applyAppearance(); });
    bind('fontScale','change',event=>{ save({fontScale:+event.target.value}); applyAppearance(); });
    bind('densitySelect','change',event=>{ save({density:event.target.value}); applyAppearance(); });
    bind('motionSelect','change',event=>{ save({motion:event.target.value}); applyAppearance(); });
    bind('btnSaveWorkspace','click',()=>saveWorkspace($('#workspaceName')?.value));
    bind('btnManageWorkspaces','click',manageWorkspaces);
    bind('btnResetWorkspace','click',()=>{ state.layouts={}; applyLayout('trading',{remember:false}); announce('Default layout restored.'); });
    if (typeof StorageManager!=='undefined') StorageManager.migrate();
  }
  document.addEventListener('DOMContentLoaded',init);
})();
