// Frontend app for VS Code-like UI using Monaco
window.addEventListener('DOMContentLoaded', () => {
  // Monaco loader config already set in index.html
  require(['vs/editor/editor.main'], function() {
    const activityIcons = [ '📄', '🔍', '⚙️' ];

    // DOM refs
    const fileListEl = document.createElement('div');
    fileListEl.className = 'explorer';
    const sidebar = document.querySelector('.sidebar');
    sidebar.appendChild(fileListEl);

    const tabsEl = document.querySelector('.tabs');
    const outputEl = document.getElementById('output');
    const statusLeft = document.getElementById('status-left');
    const statusRight = document.getElementById('status-right');
    const languageSelect = document.getElementById('language');

    // Monaco editor
    const editor = monaco.editor.create(document.getElementById('editor'), {
      value: '', language: 'javascript', theme: 'vs-dark', automaticLayout: true, minimap: { enabled: false }
    });

    // populate language dropdown from monaco
    const langs = monaco.languages.getLanguages().map(l=>l.id).sort();
    langs.forEach(id => {
      const opt = document.createElement('option'); opt.value = id; opt.textContent = id; languageSelect.appendChild(opt);
    });
    languageSelect.value = 'javascript';
    languageSelect.addEventListener('change', () => {
      const model = editor.getModel(); if (!model) return; monaco.editor.setModelLanguage(model, languageSelect.value); updateStatus();
    });

    let openFiles = []; // {name, model, lastSaved, tabEl}

    // robust fetch that handles non-JSON responses
    async function fetchJsonSafe(url, opts) {
      const res = await fetch(url, opts);
      const txt = await res.text();
      try { return { res, json: JSON.parse(txt), text: txt }; }
      catch { return { res, text: txt }; }
    }

    function appendOutput(text) {
      const now = new Date().toISOString().replace('T',' ').split('.')[0];
      outputEl.textContent += `[${now}] ${text}\n`;
      outputEl.parentElement.scrollTop = outputEl.parentElement.scrollHeight;
    }

    function safeExt(name){ const m = name.split('.').pop().toLowerCase(); return ['js','ts','py','html','css','sh','rb','php','pl','java','go','rs','c','cpp','md','txt','json'].includes(m) ? m : null; }

    function markActiveExplorer(activeName){
      const node = fileListEl.querySelectorAll('.file');
      Array.from(node).forEach(el => el.classList.toggle('active', el.textContent === activeName));
    }

    async function refreshExplorer(){
      const r = await fetchJsonSafe('/files');
      const files = r.json || (r.text ? JSON.parse(r.text || '[]') : []);
      fileListEl.innerHTML = '<div style="margin-bottom:8px;display:flex;gap:6px"><input id="newfile" placeholder="newfile.js" style="flex:1"/><button id="create">Create</button></div>';
      files.forEach(f => {
        const item = document.createElement('div'); item.className = 'file'; item.textContent = f;
        item.addEventListener('click', () => { openFile(f); markActiveExplorer(f); });
        fileListEl.appendChild(item);
      });
      // mark current active file
      const current = editor.getModel() ? (openFiles.find(x=>x.model===editor.getModel()) || {}).name : null;
      if (current) markActiveExplorer(current);
      document.getElementById('create').addEventListener('click', async () => {
        const name = document.getElementById('newfile').value.trim();
        if (!name) return alert('Enter filename');
        const ext = safeExt(name);
        if (!ext) return alert('Unsupported extension');
        await fetch('/save?filename=' + encodeURIComponent(name), { method: 'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ content: '' }) });
        await refreshExplorer();
        openFile(name);
        markActiveExplorer(name);
      });
    }

    function addTab(name, model){
      const t = document.createElement('div'); t.className = 'tab';
      const title = document.createElement('span'); title.className = 'title'; title.textContent = name;
      const close = document.createElement('span'); close.className = 'close muted'; close.textContent = '×';
      t.appendChild(title); t.appendChild(close);
      t.addEventListener('click', (e) => { if (e.target === close) return closeTab(name); activateTab(name); });
      tabsEl.appendChild(t);
      openFiles.push({name, model, lastSaved: model.getValue(), tabEl: t});
      // mark dirty on change
      model.onDidChangeContent(() => {
        const f = openFiles.find(x=>x.model===model);
        if (!f) return;
        const dirty = f.lastSaved !== model.getValue();
        t.classList.toggle('dirty', dirty);
        // if this is active model, update language selector to match
        if (editor.getModel() === model) languageSelect.value = model.getModeId();
      });
      activateTab(name);
    }

    function closeTab(name){
      const idx = openFiles.findIndex(x=>x.name===name);
      if (idx === -1) return;
      const file = openFiles[idx];
      // if dirty, confirm
      if (file.lastSaved !== file.model.getValue()){
        if (!confirm('Close without saving ' + name + '?')) return;
      }
      // dispose model
      try { file.model.dispose(); } catch(e){}
      file.tabEl.remove();
      openFiles.splice(idx,1);
      // activate previous tab if any
      if (openFiles.length) activateTab(openFiles[Math.max(0, idx-1)].name);
      else {
        editor.setModel(null);
        document.getElementById('status-left').textContent = 'Ready';
        document.getElementById('status-right').textContent = '';
      }
    }

    function activateTab(name){
      const f = openFiles.find(x=>x.name===name); if(!f) return;
      openFiles.forEach(x=>x.tabEl.classList.toggle('active', x.name===name));
      editor.setModel(f.model);
      languageSelect.value = f.model.getModeId();
      updateStatus();
    }

    function updateStatus(){
      const model = editor.getModel();
      const file = openFiles.find(x=>x.model===model);
      statusLeft.textContent = file ? `${file.name}` : 'untitled';
      const pos = editor.getPosition();
      const lang = model ? model.getModeId() : '';
      statusRight.textContent = pos ? `${lang.toUpperCase()} — Ln ${pos.lineNumber}, Col ${pos.column}` : lang.toUpperCase();
    }

    editor.onDidChangeCursorPosition(updateStatus);

    async function openFile(name){
      const existing = openFiles.find(x=>x.name===name);
      if (existing) return activateTab(name);
      const res = await fetch('/load?filename=' + encodeURIComponent(name));
      if (!res.ok) {
        const txt = await res.text().catch(()=>'(no body)');
        appendOutput('Failed to load ' + name + ': ' + txt);
        return;
      }
      const text = await res.text();
      const lang = (name.endsWith('.py') ? 'python' : name.endsWith('.html') ? 'html' : name.endsWith('.css') ? 'css' : 'javascript');
      const model = monaco.editor.createModel(text, lang);
      addTab(name, model);
      appendOutput('Opened ' + name);
      await refreshExplorer();
      markActiveExplorer(name);
    }

    async function saveCurrent(){
      const model = editor.getModel();
      const file = openFiles.find(x=>x.model===model);
      if (!file) return alert('No file open');
      const content = model.getValue();
      const r = await fetchJsonSafe('/save?filename=' + encodeURIComponent(file.name), { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ content }) });
      if (!r.res.ok) {
        const msg = (r.json && r.json.message) || r.text || r.res.statusText;
        appendOutput('Save failed: ' + msg);
        return;
      }
      file.lastSaved = content;
      file.tabEl.classList.remove('dirty');
      appendOutput('Saved ' + file.name);
      await refreshExplorer();
    }

    async function runCurrent(){
      const model = editor.getModel();
      const file = openFiles.find(x=>x.model===model);
      if (!file) return alert('No file open');
      // save first
      await fetch('/save?filename=' + encodeURIComponent(file.name), { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ content: model.getValue() }) });
      appendOutput('Running ' + file.name + ' ...');
      const r = await fetchJsonSafe('/run', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ filename: file.name }) });
      if (r.json) appendOutput(r.json.output || ('Exit code: ' + r.json.code)); else appendOutput(r.text || 'No output');
    }

    // Activity bar icons
    const act = document.querySelector('.activity-bar');
    activityIcons.forEach((ic, i) => {
      const el = document.createElement('div'); el.className = 'icon'; el.textContent = ic; if (i===0) el.classList.add('active');
      el.addEventListener('click', () => { document.querySelectorAll('.icon').forEach(x=>x.classList.remove('active')); el.classList.add('active'); });
      act.appendChild(el);
    });

    // Interactive shell via Socket.IO
    let socket = null;
    const openShellBtn = document.getElementById('openShell');
    const closeShellBtn = document.getElementById('closeShell');
    const terminalOutputDiv = document.querySelector('.terminal-output');
    let termBuffer = '';
    const hamburger = document.getElementById('hamburger');
    const sidebarEl = document.querySelector('.sidebar');

    function appendTerminal(data){
      outputEl.textContent += data;
      outputEl.parentElement.scrollTop = outputEl.parentElement.scrollHeight;
    }

    async function openShell(){
      if (socket && socket.connected) return;
      if (!window.io) {
        appendTerminal('\nSocket.IO client not loaded; cannot open shell.');
        return;
      }
      socket = io();
      socket.on('connect', () => appendTerminal('\n[Shell connected]\n'));
      socket.on('output', (d) => appendTerminal(d));
      socket.on('disconnect', () => appendTerminal('\n[Shell disconnected]\n'));
    }

    function closeShell(){
      if (!socket) return;
      try { socket.disconnect(); } catch (e) {}
      socket = null; appendTerminal('\n[Shell closed]\n');
    }

    // Capture typing directly in the terminal output area and send on Enter
    if (terminalOutputDiv) {
      const termTypedEl = document.getElementById('term-typed');
      const promptText = document.querySelector('#term-input-line .prompt')?.textContent || '>';
      // focus behavior: add/remove focused class to control cursor blinking
      terminalOutputDiv.addEventListener('click', () => { try { terminalOutputDiv.focus(); terminalOutputDiv.classList.add('focused'); } catch (e) {} });
      terminalOutputDiv.addEventListener('blur', () => { try { terminalOutputDiv.classList.remove('focused'); } catch (e) {} });
      terminalOutputDiv.addEventListener('focus', () => { try { terminalOutputDiv.classList.add('focused'); } catch (e) {} });

      terminalOutputDiv.addEventListener('keydown', async (e) => {
        // printable characters (single length keys)
        if (e.key && e.key.length === 1 && !e.ctrlKey && !e.metaKey) {
          termBuffer += e.key;
          if (termTypedEl) termTypedEl.textContent = termBuffer;
          e.preventDefault();
          return;
        }

        if (e.key === 'Backspace') {
          if (termBuffer.length > 0) {
            termBuffer = termBuffer.slice(0, -1);
            if (termTypedEl) termTypedEl.textContent = termBuffer;
          }
          e.preventDefault();
          return;
        }

        if (e.key === 'Enter') {
          e.preventDefault();
          const cmd = termBuffer;
          // move the typed line into the output history (preserve prompt)
          try {
            outputEl.textContent += promptText + cmd + '\n';
          } catch (e) { outputEl.textContent += cmd + '\n'; }
          outputEl.parentElement.scrollTop = outputEl.parentElement.scrollHeight;
          termBuffer = '';
          if (termTypedEl) termTypedEl.textContent = '';

          if (!cmd.trim()) return;
          if (socket && socket.connected) {
            socket.emit('input', cmd + '\n');
          } else {
            appendTerminal('\n[Running] ' + cmd + '\n');
            try {
              const r = await fetchJsonSafe('/exec', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ command: cmd }) });
              if (r.json) appendTerminal((r.json.output || '') + '\n');
              else appendTerminal((r.text || 'No output') + '\n');
            } catch (err) { appendTerminal('\nExec error: ' + String(err) + '\n'); }
          }
        }
      });

      // ensure the terminal area is focusable by keyboard
      try { terminalOutputDiv.setAttribute('tabindex', '0'); } catch (e) {}
    }

    // Mobile sidebar toggle (hamburger)
    if (hamburger && sidebarEl) {
      let overlayEl = null;
      function openSidebarMobile(){
        sidebarEl.classList.add('mobile-open');
        overlayEl = document.createElement('div'); overlayEl.className = 'sidebar-overlay'; document.body.appendChild(overlayEl);
        overlayEl.addEventListener('click', closeSidebarMobile);
      }
      function closeSidebarMobile(){
        sidebarEl.classList.remove('mobile-open');
        if (overlayEl) { try { overlayEl.removeEventListener('click', closeSidebarMobile); } catch (e) {} overlayEl.remove(); overlayEl = null; }
      }
      hamburger.addEventListener('click', (e) => { e.stopPropagation(); if (sidebarEl.classList.contains('mobile-open')) closeSidebarMobile(); else openSidebarMobile(); });
      // close on escape
      document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && sidebarEl.classList.contains('mobile-open')) closeSidebarMobile(); });
    }

    // Terminal header actions
    const termClear = document.getElementById('term-clear');
    const termMax = document.getElementById('term-max');
    let terminalMaximized = false;
    let terminalPrevHeight = null;
    if (termClear) {
      termClear.addEventListener('click', () => { outputEl.textContent = ''; });
    }
    if (termMax) {
      termMax.addEventListener('click', () => {
        if (!terminalMaximized) {
          // store previous var and maximize to 65vh
          const curVar = getComputedStyle(document.documentElement).getPropertyValue('--terminal-height') || '30vh';
          terminalPrevHeight = curVar.trim();
          document.documentElement.style.setProperty('--terminal-height', '65vh');
          terminalMaximized = true;
          termMax.textContent = 'Restore';
        } else {
          document.documentElement.style.setProperty('--terminal-height', (terminalPrevHeight || '30vh'));
          terminalMaximized = false;
          termMax.textContent = 'Max';
        }
        try { if (editor && editor.layout) editor.layout(); } catch (e) {}
      });
    }

    openShellBtn.addEventListener('click', openShell);
    closeShellBtn.addEventListener('click', closeShell);

    // Resizer: adjust terminal height by dragging
    const resizer = document.querySelector('.resizer');
    if (resizer) {
      let dragging = false;
      const layout = document.querySelector('.layout');
      const statusBar = document.querySelector('.statusbar');
      const statusH = () => (statusBar ? statusBar.getBoundingClientRect().height : 24);

      function setTerminalHeight(newHeight) {
        // Use viewport-height (vh) so layout scales on different devices
        const minVh = 10; // minimum 10vh
        const maxVh = 85; // maximum 85vh
        let newVh = (newHeight / window.innerHeight) * 100;
        if (newVh < minVh) newVh = minVh;
        if (newVh > maxVh) newVh = maxVh;
        document.documentElement.style.setProperty('--terminal-height', newVh + 'vh');

        // Also compute available height for editor and set it explicitly (in px)
        try {
          const topbar = document.querySelector('.topbar');
          const resizerEl = document.querySelector('.resizer');
          const statusBar = document.querySelector('.statusbar');
          const topH = topbar ? topbar.getBoundingClientRect().height : 36;
          const resizerH = resizerEl ? resizerEl.getBoundingClientRect().height : 6;
          const statusH = statusBar ? statusBar.getBoundingClientRect().height : 24;
          const editorWrap = document.querySelector('.editor-wrap');
          const newHeightPx = (newVh / 100) * window.innerHeight;
          const editorAvailable = Math.max(0, window.innerHeight - topH - resizerH - newHeightPx - statusH);
          if (editorWrap) editorWrap.style.height = editorAvailable + 'px';
        } catch (e) {}

        try { if (editor && editor.layout) editor.layout(); } catch (e) {}
      }

      // Use pointer events for better support
      resizer.addEventListener('pointerdown', (e) => {
        dragging = true;
        document.body.style.userSelect = 'none';
        document.body.style.cursor = 'row-resize';
        resizer.setPointerCapture(e.pointerId);
      });

      resizer.addEventListener('pointermove', (e) => {
        if (!dragging) return;
        // newHeight measured from bottom of window excluding status bar
        const y = e.clientY;
        const newHeight = Math.round(window.innerHeight - y - statusH());
        setTerminalHeight(newHeight);
      });

      const stopDrag = (e) => {
        if (!dragging) return;
        dragging = false;
        document.body.style.userSelect = '';
        document.body.style.cursor = '';
        try { if (editor && editor.layout) editor.layout(); } catch (e) {}
      };

      resizer.addEventListener('pointerup', stopDrag);
      window.addEventListener('pointerup', stopDrag);
      window.addEventListener('pointercancel', stopDrag);

      // double click to reset (use default vh)
      resizer.addEventListener('dblclick', () => { document.documentElement.style.setProperty('--terminal-height', '30vh'); try { if (editor && editor.layout) editor.layout(); } catch (e) {} });
    }

    // Sidebar (vertical) resizer: adjust sidebar width by dragging
    const sideResizer = document.querySelector('.sidebar-resizer');
    if (sideResizer) {
      let draggingSide = false;
      const minW = 140;
      const maxW = Math.max(200, Math.floor(window.innerWidth * 0.6));

      function setSidebarWidth(w) {
        if (w < minW) w = minW;
        if (w > maxW) w = maxW;
        document.documentElement.style.setProperty('--sidebar-width', w + 'px');
        try { if (editor && editor.layout) editor.layout(); } catch (e) {}
      }

      sideResizer.addEventListener('pointerdown', (e) => {
        draggingSide = true;
        document.body.style.userSelect = 'none';
        document.body.style.cursor = 'col-resize';
        sideResizer.setPointerCapture(e.pointerId);
      });

      sideResizer.addEventListener('pointermove', (e) => {
        if (!draggingSide) return;
        // Calculate new width as distance from left edge after activity bar
        const activityBarWidth = 48; // fixed
        const x = e.clientX;
        const newW = Math.max(0, x - activityBarWidth);
        setSidebarWidth(newW);
      });

      const stopSide = (e) => {
        if (!draggingSide) return;
        draggingSide = false;
        document.body.style.userSelect = '';
        document.body.style.cursor = '';
        try { if (editor && editor.layout) editor.layout(); } catch (e) {}
      };
      sideResizer.addEventListener('pointerup', stopSide);
      window.addEventListener('pointerup', stopSide);
      window.addEventListener('pointercancel', stopSide);

      // double click to reset sidebar width
      sideResizer.addEventListener('dblclick', () => { document.documentElement.style.setProperty('--sidebar-width', '240px'); try { if (editor && editor.layout) editor.layout(); } catch (e) {} });
    }

    // Wire header controls
    document.getElementById('loadBtn').addEventListener('click', () => { const val = document.getElementById('filename').value.trim(); if (val) openFile(val); });
    document.getElementById('saveBtn').addEventListener('click', saveCurrent);
    document.getElementById('runBtn').addEventListener('click', runCurrent);
    // Command runner
    const cmdInput = document.getElementById('cmdInput');
    const cmdRun = document.getElementById('cmdRun');
    if (cmdRun && cmdInput) {
      cmdRun.addEventListener('click', async () => {
        const cmd = cmdInput.value.trim();
        if (!cmd) return alert('Enter command to run');
        appendOutput('Running command: ' + cmd);
        try {
          const r = await fetchJsonSafe('/exec', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ command: cmd }) });
          if (r.json) appendOutput(r.json.output || ('Exit code: ' + r.json.code)); else appendOutput(r.text || 'No output');
        } catch (err) { appendOutput('Exec error: ' + String(err)); }
      });
    }

    // Editor Select / Copy / Paste buttons
    const editorSelectBtn = document.getElementById('editor-select');
    const editorCopyBtn = document.getElementById('editor-copy');
    const editorPasteBtn = document.getElementById('editor-paste');
    // create hidden textarea fallback
    let editorClipboardEl = document.getElementById('editor-clipboard');
    if (!editorClipboardEl) {
      editorClipboardEl = document.createElement('textarea'); editorClipboardEl.id = 'editor-clipboard'; document.body.appendChild(editorClipboardEl);
    }

    if (editorSelectBtn) {
      editorSelectBtn.addEventListener('click', () => {
        try {
          const model = editor.getModel(); if (!model) return;
          const lastLine = model.getLineCount();
          const lastCol = model.getLineMaxColumn(lastLine);
          const range = new monaco.Range(1,1,lastLine,lastCol);
          editor.setSelection(range);
          editor.focus();
        } catch (e) {}
      });
    }

    if (editorCopyBtn) {
      editorCopyBtn.addEventListener('click', async () => {
        try {
          const model = editor.getModel(); if (!model) return;
          const sel = editor.getSelection();
          let text = model.getValueInRange(sel) || model.getValue();
          if (!text) text = '';
          if (navigator.clipboard && navigator.clipboard.writeText) {
            await navigator.clipboard.writeText(text);
          } else {
            const ta = document.createElement('textarea'); ta.value = text; document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove();
          }
        } catch (e) { try { document.execCommand('copy'); } catch (e) {} }
      });
    }

    if (editorPasteBtn) {
      editorPasteBtn.addEventListener('click', async () => {
        try {
          let txt = '';
          if (navigator.clipboard && navigator.clipboard.readText) {
            txt = await navigator.clipboard.readText();
          }
          if (txt) {
            const sel = editor.getSelection();
            editor.executeEdits('', [{ range: sel, text: txt, forceMoveMarkers: true }]);
            editor.focus();
            return;
          }
        } catch (e) {}
        // fallback: focus hidden textarea and instruct user to paste
        try { editorClipboardEl.focus(); appendOutput('[Tap paste on your device keyboard to insert]'); } catch (e) {}
      });

      // handle paste into fallback textarea
      editorClipboardEl.addEventListener('input', (ev) => {
        try {
          const txt = editorClipboardEl.value || '';
          if (txt) {
            const sel = editor.getSelection();
            editor.executeEdits('', [{ range: sel, text: txt, forceMoveMarkers: true }]);
            editorClipboardEl.value = '';
            editor.focus();
          }
        } catch (e) {}
      });
    }

    // Quick open (Ctrl+P) and close tab (Ctrl+W)
    document.addEventListener('keydown', (e)=>{
      if (e.ctrlKey && e.key.toLowerCase()==='p') { e.preventDefault(); document.getElementById('filename').focus(); document.getElementById('filename').select(); }
      if (e.ctrlKey && e.key.toLowerCase()==='s') { e.preventDefault(); saveCurrent(); }
      if (e.ctrlKey && e.key.toLowerCase()==='w') { e.preventDefault(); const model = editor.getModel(); const file = openFiles.find(x=>x.model===model); if (file) closeTab(file.name); }
    });

    // Ensure Monaco relayouts on window resize
    window.addEventListener('resize', () => { try { if (editor && editor.layout) editor.layout(); } catch (e) {} });

    // Add initial file and refresh
    (async ()=>{
      await refreshExplorer();
      // create and open example.js if not present
      const r = await fetchJsonSafe('/files');
      let files = [];
      if (r.json) files = r.json; else if (r.text) try { files = JSON.parse(r.text); } catch(e) { files = []; }
      if (!files.includes('example.js')) await fetch('/save?filename=' + encodeURIComponent('example.js'), { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ content: 'console.log("Hello from example.js");' }) });
      openFile('example.js');
    })();

    const previewBtn = document.getElementById("previewBtn");
const previewFrame = document.getElementById("previewFrame");

let previewLoaded = false;

if (previewBtn) {
  previewBtn.addEventListener("click", () => {

    const model = editor.getModel();
    const file = openFiles.find(x => x.model === model);

    if (!file) {
      alert("Open an HTML file first");
      return;
    }

    if (!file.name.endsWith(".html")) {
      alert("Preview works only for HTML files");
      return;
    }

    // show preview frame
    previewFrame.style.display = "block";

    // load or refresh preview
    previewFrame.src = "/preview?filename=" + encodeURIComponent(file.name) + "&t=" + Date.now();

    // change button text after first load
    if (!previewLoaded) {
      previewBtn.textContent = "Refresh Preview";
      previewLoaded = true;
    }
  });
}



  });
});
