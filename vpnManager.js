const { app } = require('electron');
const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');
const os = require('os');
const net = require('net');

let vpnProcess = null;
let tempConfPath = null;

function getBinDir() {
  return app.isPackaged
    ? path.join(process.resourcesPath, 'bin')
    : path.join(__dirname, 'bin');
}

function waitForPort(port, timeoutMs = 8000) {
  return new Promise((resolve, reject) => {
    const start = Date.now();
    const check = () => {
      const socket = net.createConnection({ host: '127.0.0.1', port }, () => {
        socket.end();
        resolve();
      });
      socket.on('error', () => {
        if (Date.now() - start > timeoutMs) {
          reject(new Error('Przekroczono czas uruchamiania tunelu WireGuard.'));
        } else {
          setTimeout(check, 200);
        }
      });
    };
    check();
  });
}

function sanitizeWgConfig(raw) {
  const blockedKeys = /^(postup|postdown|preup|predown|table|saveconfig)\s*=/i;
  return (raw || '')
    .split(/\r?\n/)
    .filter((line) => !blockedKeys.test(line.trim()))
    .join('\n')
    .trim();
}

async function startWireGuardVpn(wgConfigText, socksPort = 19060) {
  stopVpn();

  const wireproxyExe = path.join(getBinDir(), 'wireproxy', 'wireproxy.exe');
  if (!fs.existsSync(wireproxyExe)) {
    throw new Error('Brak pliku bin/wireproxy/wireproxy.exe.');
  }

  const cleanConf = sanitizeWgConfig(wgConfigText);
  if (!cleanConf.includes('[Interface]') || !cleanConf.includes('[Peer]')) {
    throw new Error('Nieprawidłowa konfiguracja WireGuard (brak [Interface] lub [Peer]).');
  }

  const fullConf = `${cleanConf}\n\n[Socks5]\nBindAddress = 127.0.0.1:${socksPort}\n`;
  tempConfPath = path.join(os.tmpdir(), `tor-plus-wg-${Date.now()}.conf`);
  fs.writeFileSync(tempConfPath, fullConf, { mode: 0o600 });

  vpnProcess = spawn(wireproxyExe, ['-c', tempConfPath], { windowsHide: true });
  vpnProcess.stderr.on('data', (d) => console.error('[WireProxy]', d.toString()));

  await waitForPort(socksPort);
  return socksPort;
}

function stopVpn() {
  if (vpnProcess) {
    vpnProcess.kill();
    vpnProcess = null;
  }
  if (tempConfPath && fs.existsSync(tempConfPath)) {
    fs.rmSync(tempConfPath, { force: true });
    tempConfPath = null;
  }
}

module.exports = { startWireGuardVpn, stopVpn };
