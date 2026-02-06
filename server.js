const express = require('express');
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const app = express();
app.use(express.json({ limit: '2mb' }));

const ROOT = path.resolve(__dirname);
const WORKSPACE = path.join(ROOT, 'workspace');
if (!fs.existsSync(WORKSPACE)) fs.mkdirSync(WORKSPACE, { recursive: true });

// Serve frontend
app.use(express.static(path.join(ROOT, 'public')));

const ALLOWED_EXT = ['.js', '.ts', '.py', '.html', '.css', '.sh', '.rb', '.php', '.pl', '.java', '.go', '.rs', '.c', '.cpp', '.json', '.md', '.txt'];

function safeName(name) {
  if (!name) return null;
  if (name.includes('..') || path.basename(name) !== name) return null;
  const ext = path.extname(name).toLowerCase();
  if (!ALLOWED_EXT.includes(ext)) return null;
  return name;
}

app.get('/files', (req, res) => {
  try {
    const items = fs.readdirSync(WORKSPACE).filter(f => ALLOWED_EXT.includes(path.extname(f).toLowerCase()));
    res.json(items);
  } catch (err) { res.status(500).json({ message: 'Failed to list workspace' }); }
});

app.get('/load', (req, res) => {
  const name = safeName(req.query.filename);
  if (!name) return res.status(400).send('Invalid filename');
  const p = path.join(WORKSPACE, name);
  if (!fs.existsSync(p)) return res.status(404).send('File not found');
  res.sendFile(p);
});

app.post('/save', (req, res) => {
  const name = safeName(req.query.filename);
  if (!name) return res.status(400).json({ message: 'Invalid filename' });
  const content = req.body.content || '';
  const p = path.join(WORKSPACE, name);
  try {
    fs.writeFileSync(p, content, 'utf8');
    res.json({ ok: true, file: name });
  } catch (err) {
    res.status(500).json({ message: 'Failed to save file' });
  }
});

function getRunnerCommand(ext, filepath) {
  // Return either { shell: true, cmd: '...' } or { shell: false, cmd: 'cmd', args: [...] }
  switch (ext) {
    case '.js': return { shell: false, cmd: 'node', args: [filepath] };
    case '.ts': return { shell: false, cmd: 'ts-node', args: [filepath] }; // requires ts-node
    case '.py': return { shell: false, cmd: 'python3', args: [filepath] };
    case '.sh': return { shell: false, cmd: 'bash', args: [filepath] };
    case '.rb': return { shell: false, cmd: 'ruby', args: [filepath] };
    case '.php': return { shell: false, cmd: 'php', args: [filepath] };
    case '.pl': return { shell: false, cmd: 'perl', args: [filepath] };
    case '.go': return { shell: false, cmd: 'go', args: ['run', filepath] };
    case '.java': return { shell: true, cmd: `javac ${filepath} && java ${path.basename(filepath, '.java')}` };
    case '.c': return { shell: true, cmd: `gcc ${filepath} -o run_binary && ./run_binary` };
    case '.cpp': return { shell: true, cmd: `g++ ${filepath} -o run_binary && ./run_binary` };
    case '.rs': return { shell: true, cmd: `rustc ${filepath} -o run_binary && ./run_binary` };
    default: return null;
  }
}

function runFile(filepath) {
  return new Promise((resolve) => {
    const ext = path.extname(filepath).toLowerCase();
    const runner = getRunnerCommand(ext, path.basename(filepath));
    if (!runner) return resolve({ output: 'Execution not supported for this file type', code: 1 });

    const TIMEOUT = 15000;
    const MAX_OUTPUT = 300 * 1024; // 300KB
    let out = '';
    let proc;
    const finish = (code) => { resolve({ output: out, code }); };

    try {
      if (runner.shell) {
        proc = spawn(runner.cmd, { cwd: WORKSPACE, shell: true });
      } else {
        proc = spawn(runner.cmd, runner.args, { cwd: WORKSPACE });
      }
    } catch (err) { return resolve({ output: String(err), code: 1 }); }

    const timer = setTimeout(() => { try { proc.kill('SIGKILL'); } catch (e){}; out += '\n[Error] Process killed after timeout'; finish(1); }, TIMEOUT);

    proc.stdout.on('data', (d) => { out += d.toString(); if (out.length > MAX_OUTPUT) { try { proc.kill('SIGKILL'); } catch (e){}; out = out.slice(0, MAX_OUTPUT) + '\n[Output truncated]'; } });
    proc.stderr.on('data', (d) => { out += d.toString(); if (out.length > MAX_OUTPUT) { try { proc.kill('SIGKILL'); } catch (e){}; out = out.slice(0, MAX_OUTPUT) + '\n[Output truncated]'; } });

    proc.on('close', (code) => { clearTimeout(timer); finish(code); });
    proc.on('error', (err) => { clearTimeout(timer); finish(1); out += '\n' + String(err); });
  });
}




// Preview route (for iframe browser preview)
app.get('/preview', (req, res) => {
  const name = safeName(req.query.filename);
  if (!name) return res.status(400).send('Invalid filename');

  const p = path.join(WORKSPACE, name);
  if (!fs.existsSync(p)) return res.status(404).send('File not found');

  // Only allow preview of safe text/web files
  const ext = path.extname(name).toLowerCase();
  const previewable = ['.html', '.htm', '.css', '.js', '.md', '.txt'];

  if (!previewable.includes(ext)) {
    return res.status(400).send('Preview not supported for this file type');
  }

  res.sendFile(p);
});


app.post('/run', async (req, res) => {
  const name = safeName((req.body && req.body.filename) || '');
  if (!name) return res.status(400).json({ message: 'Invalid filename' });
  const ext = path.extname(name).toLowerCase();
  const lang = (ext === '.js') ? 'javascript' : (ext === '.py') ? 'python' : null;
  if (!lang) return res.status(400).json({ message: 'Run not supported for this file type' });
  const p = path.join(WORKSPACE, name);
  if (!fs.existsSync(p)) return res.status(404).json({ message: 'File not found' });
  const result = await runFile(p, lang);
  res.json(result);
});

// Execute arbitrary shell command in workspace (WARNING: potentially dangerous)
app.post('/exec', async (req, res) => {
  const cmd = (req.body && req.body.command) ? String(req.body.command).trim() : '';
  if (!cmd) return res.status(400).json({ message: 'No command provided' });

  // Limit output size and execution time
  const MAX_OUTPUT = 200 * 1024; // 200KB
  const TIMEOUT_MS = 15000; // 15s

  try {
    const proc = spawn(cmd, { cwd: WORKSPACE, shell: true });
    let out = '';
    let killed = false;
    const timer = setTimeout(() => { killed = true; try { proc.kill('SIGKILL'); } catch (e) {} }, TIMEOUT_MS);
    proc.stdout.on('data', d => { out += d.toString(); if (out.length > MAX_OUTPUT) { try { proc.kill('SIGKILL'); } catch (e) {} } });
    proc.stderr.on('data', d => { out += d.toString(); if (out.length > MAX_OUTPUT) { try { proc.kill('SIGKILL'); } catch (e) {} } });
    proc.on('close', (code) => { clearTimeout(timer); if (out.length > MAX_OUTPUT) out = out.slice(0, MAX_OUTPUT) + '\n[Output truncated]'; if (killed) out += '\n[Process killed: timeout or large output]'; res.json({ output: out, code }); });
    proc.on('error', (err) => { clearTimeout(timer); res.status(500).json({ output: String(err), code: 1 }); });
  } catch (err) {
    res.status(500).json({ message: 'Failed to execute command', error: String(err) });
  }
});

// Create HTTP server and attach Socket.IO for interactive shell
const http = require('http');
const server = http.createServer(app);
let io;
try {
  const { Server } = require('socket.io');
  io = new Server(server, { /* defaults */ });
} catch (err) {
  console.warn('socket.io not installed; interactive shell disabled');
  io = null;
}

// Interactive shell via Socket.IO
if (io) {
  let nodePty = null;
  try { nodePty = require('node-pty'); } catch (e) { nodePty = null; }

  io.on('connection', (socket) => {
    // spawn a shell (prefer PTY for proper TTY behavior)
    let ptyProcess = null;
    if (nodePty) {
      ptyProcess = nodePty.spawn(process.env.SHELL || 'bash', [], {
        name: 'xterm-color', cols: 80, rows: 24, cwd: WORKSPACE, env: process.env
      });
      ptyProcess.onData((d) => socket.emit('output', d));
    } else {
      // fallback to simple spawn
      const sh = spawn(process.env.SHELL || 'bash', [], { cwd: WORKSPACE, stdio: 'pipe' });
      ptyProcess = sh;
      sh.stdout.on('data', (d) => socket.emit('output', d.toString()));
      sh.stderr.on('data', (d) => socket.emit('output', d.toString()));
      sh.on('close', (code) => socket.emit('output', `\n[process exited with ${code}]`));
    }

    socket.on('input', (data) => {
      try {
        if (!ptyProcess) return;
        if (ptyProcess.write) ptyProcess.write(data);
        else if (ptyProcess.stdin && !ptyProcess.stdin.destroyed) ptyProcess.stdin.write(data);
      } catch (e) { /* ignore */ }
    });

    socket.on('resize', ({cols, rows}) => {
      try { if (ptyProcess && ptyProcess.resize) ptyProcess.resize(cols, rows); } catch (e) {}
    });

    socket.on('disconnect', () => {
      try { if (ptyProcess) { if (ptyProcess.kill) ptyProcess.kill(); else if (ptyProcess.dispose) ptyProcess.dispose(); } } catch (e) {}
    });
  });
}

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log(`Server running on http://localhost:${PORT}`));
