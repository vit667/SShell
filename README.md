# SShell

SSH client on Electron with local shell tabs, SFTP, and tunnels.

![SShell preview](./preview.png)

## Development

Requirements:

- Node.js 22
- npm
- Windows: Visual Studio Build Tools with C++ workload if native modules need rebuild

Install dependencies:

```powershell
npm install
```

Run development mode:

```powershell
npm run dev
```

Production build:

```powershell
npm run build
```

## Windows Release

Windows packaging is configured as portable only. No NSIS installer is produced.

Build portable release:

```powershell
npm run pack:win
```

Expected output:

- `release/SShell 1.0.0.exe` or another portable `.exe` artifact in `release/`
- `release/win-unpacked/` with the unpacked application

Notes:

- `node-pty` is patched automatically on Windows to avoid Spectre toolchain failures during rebuild.
- `electron-builder` cache is redirected into `.cache/electron-builder` inside the project.
- If packaging fails on first run, ensure Windows allows network access for downloading Electron Builder helper binaries.

## Scripts

- `npm run dev` - Vite + Electron development mode
- `npm run build` - TypeScript + renderer production build
- `npm run pack:win` - portable Windows release
- `npm run pack:mac` - macOS DMG
- `npm run pack:linux` - Linux packages
