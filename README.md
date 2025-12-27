# Web VS Code (Monaco-based lightweight IDE)

This project provides a lightweight web-based editor using the Monaco Editor (same engine as VS Code) with a Node/Express backend that can save, load, and run JavaScript (Node) and Python files.

Features
- Monaco Editor with dark theme
- Save / Load files to a local `workspace/` directory
- Run JavaScript via `node` and Python via system `python3`
- Terminal-like output panel showing stdout/stderr

Folder structure
- public/index.html — Frontend UI (Monaco integration)
- public/styles.css — Minimal styling
- server.js — Express backend (endpoints: `/files`, `/load`, `/save`, `/run`)
- workspace/ — Local directory where files are stored (auto-created)

Requirements (Ubuntu)
- Node.js (16+ recommended)
- npm
- Python 3 (for running Python files)

Setup & Run
1. In the project root run:

```bash
npm init -y
npm install express
```

2. Start the server:

```bash
node server.js
```

3. Open the web UI at: http://localhost:3000

Usage
- Enter a filename (e.g. `test.js` or `script.py`) or pick from the file dropdown.
- Edit code in the Monaco editor. Click `Save` to write to `workspace/`.
- Click `Run` to save then execute the file; output appears in the terminal panel.

- Command runner: an input in the top bar allows running shell commands inside the `workspace/` directory (click `Run Cmd`). Output and errors are shown in the terminal panel.

Interactive shell (real cmd)
- This project now supports a persistent interactive shell (TTY-like) using Socket.IO and `node-pty` when available. Click `Open Shell` in the UI and type into the terminal input to send keystrokes to the shell. Output streams back live.
- Install additional packages:

```bash
npm install socket.io
npm install node-pty   # optional but recommended for proper TTY behavior
```

If `node-pty` is not installed the server will fall back to `spawn` which provides streaming I/O but lacks full TTY emulation (some programs may behave differently).


Security notes
- This server executes code on the host; do NOT expose it to untrusted networks.

Command execution warning
- The `Run Cmd` feature executes arbitrary shell commands on the host inside the `workspace/` folder. It is intended for local development only. Do NOT run this server on a network-accessible host without proper isolation (containers, VMs) and authentication.

- Filename inputs are sanitized to avoid directory traversal, and only certain extensions are allowed.

Supported languages and execution
- The editor supports many languages (syntax highlighting) provided by Monaco. The language selector lists available languages.
- The server can attempt to run files for several common languages if the corresponding toolchain is installed on the host. Supported runnable extensions include:
	- JavaScript (`.js`) via `node`
	- TypeScript (`.ts`) via `ts-node` (optional)
	- Python (`.py`) via `python3`
	- Shell scripts (`.sh`) via `bash`
	- Ruby (`.rb`) via `ruby`
	- PHP (`.php`) via `php`
	- Perl (`.pl`) via `perl`
	- Go (`.go`) via `go run`
	- Java (`.java`) via `javac` + `java` (requires JDK)
	- C/C++ (`.c`, `.cpp`) via `gcc`/`g++`
	- Rust (`.rs`) via `rustc`

Make sure the relevant compilers/interpreters are installed if you want to run these files. The server will return an error if the runtime is not available.

Next steps (optional)
- Add Socket.IO for real-time collaborative editing.
- Add per-process resource limits or containerized execution for improved security.
