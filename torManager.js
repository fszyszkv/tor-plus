const { app } = require('electron');
const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');
const os = require('os');
const net = require('net');

let torProcess = null;
let tempDataDir = null;
let activeControlPort = 19051;

function getBinDir() {
  return app.isPackaged
    ? path.join(process.resourcesPath, 'bin')
    : path.join(__dirname, 'bin');
}

function startTor(socksPort = 19050, onProgress = () => {}, options = {}) {
  return new Promise((resolve, reject) => {
    stopTor();

    const binDir = getBinDir();
    const torExe = path.join(binDir, 'tor', 'tor.exe');
    const geoipFile = path.join(binDir, 'data', 'geoip');
    const geoip6File = path.join(binDir, 'data', 'geoip6');

    if (!fs.existsSync(torExe)) {
      return reject(new Error(`Nie znaleziono tor.exe w: ${torExe}`));
    }

    tempDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tor-plus-'));
    activeControlPort = options.controlPort || 19051;

    const args = [
      '--SocksPort', `127.0.0.1:${socksPort}`,
      '--ControlPort', `127.0.0.1:${activeControlPort}`,
      '--CookieAuthentication', '1',
      '--DataDirectory', tempDataDir
    ];

    if (options.upstreamSocks5) {
      args.push('--Socks5Proxy', options.upstreamSocks5);
    }

    if (fs.existsSync(geoipFile)) args.push('--GeoIPFile', geoipFile);
    if (fs.existsSync(geoip6File)) args.push('--GeoIPv6File', geoip6File);

    torProcess = spawn(torExe, args, { windowsHide: true });
    let ready = false;

    torProcess.stdout.on('data', (data) => {
      const text = data.toString();
      const match = text.match(/Bootstrapped (\d+)% \(([^)]+)\)/);
      if (match) {
        const percent = parseInt(match[1], 10);
        onProgress(percent, match[2]);
        if (percent === 100 && !ready) {
          ready = true;
          resolve();
        }
      }
    });

    torProcess.stderr.on('data', (data) => {
      console.error('[Tor stderr]', data.toString());
    });

    torProcess.on('close', (code) => {
      if (!ready) reject(new Error(`Tor zakończył działanie z kodem ${code}`));
    });
  });
}

function newTorIdentity() {
  return new Promise((resolve, reject) => {
    if (!tempDataDir) return reject(new Error('Tor nie jest uruchomiony.'));
    const cookiePath = path.join(tempDataDir, 'control_auth_cookie');
    if (!fs.existsSync(cookiePath)) {
      return reject(new Error('Brak pliku autoryzacji ControlPort.'));
    }

    const cookieHex = fs.readFileSync(cookiePath).toString('hex');
    const socket = net.createConnection({ host: '127.0.0.1', port: activeControlPort }, () => {
      socket.write(`AUTHENTICATE ${cookieHex}\r\nSIGNAL NEWNYM\r\nQUIT\r\n`);
    });

    let settled = false;
    const finish = (fn, val) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      socket.destroy();
      fn(val);
    };

    const timer = setTimeout(() => finish(reject, new Error('Timeout ControlPort Tor.')), 3000);

    let response = '';
    socket.on('data', (chunk) => {
      response += chunk.toString();
      const okCount = (response.match(/250 OK/g) || []).length;
      if (okCount >= 2) finish(resolve, true);
    });
    socket.on('end', () => {
      if (response.includes('250 OK')) finish(resolve, true);
      else finish(reject, new Error('Nie udało się odświeżyć obwodu Tor.'));
    });
    socket.on('error', (err) => finish(reject, err));
  });
}

function stopTor() {
  if (torProcess) {
    torProcess.kill();
    torProcess = null;
  }
  if (tempDataDir && fs.existsSync(tempDataDir)) {
    fs.rmSync(tempDataDir, { recursive: true, force: true });
    tempDataDir = null;
  }
}

module.exports = { startTor, stopTor, newTorIdentity };
