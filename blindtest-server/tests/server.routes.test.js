const http = require('http');
const path = require('path');
const express = require('express');
const { createMusicRouter } = require('../musicRoutes');

function buildApp(fsMock) {
  const app = express();
  const router = createMusicRouter(fsMock);
  app.use(router);
  return app;
}

function request(app, url) {
  return new Promise((resolve) => {
    const server = http.createServer(app);
    server.listen(0, () => {
      const port = server.address().port;
      http.get(`http://localhost:${port}${url}`, (res) => {
        let body = '';
        res.on('data', d => body += d);
        res.on('end', () => { server.close(); resolve({ status: res.statusCode, body, headers: res.headers }); });
      });
    });
  });
}

describe('GET /api/local-tracks', () => {
  test('retourne la liste des MP3/OGG dans public/sounds/', async () => {
    const fsMock = {
      existsSync: () => true,
      readdirSync: () => ['song1.mp3', 'song2.ogg', 'readme.txt'],
    };
    const { status, body } = await request(buildApp(fsMock), '/api/local-tracks');
    expect(status).toBe(200);
    const data = JSON.parse(body);
    expect(data).toHaveLength(2);
    expect(data[0]).toMatchObject({ name: 'song1', url: '/sounds/song1.mp3' });
    expect(data[1]).toMatchObject({ name: 'song2', url: '/sounds/song2.ogg' });
  });

  test("retourne [] si le dossier sounds/ n'existe pas", async () => {
    const fsMock = { existsSync: () => false };
    const { status, body } = await request(buildApp(fsMock), '/api/local-tracks');
    expect(status).toBe(200);
    expect(JSON.parse(body)).toEqual([]);
  });
});

describe('GET /api/usb-tracks', () => {
  test('scanne /media/pi/ récursivement et retourne les MP3/OGG', async () => {
    // USB_ROOT in musicRoutes.js is the literal string '/media/pi'.
    // path.join('/media/pi', name) on Windows produces '\media\pi\name' (backslash).
    // We must use path.join to build keys so they match what scanDir will call readdirSync with.
    const USB_ROOT = '/media/pi';
    const k1 = path.join(USB_ROOT, 'CLE_USB');
    const k2 = path.join(USB_ROOT, 'CLE_USB', 'subdir');
    const tree = {
      [USB_ROOT]: [{ name: 'CLE_USB', isDir: true }],
      [k1]: [{ name: 'track1.mp3', isDir: false }, { name: 'subdir', isDir: true }],
      [k2]: [{ name: 'track2.ogg', isDir: false }],
    };

    const fsMock = {
      existsSync: () => true,
      readdirSync: (p) => {
        const entries = tree[p] || [];
        return entries.map(e => ({
          name: e.name,
          isDirectory: () => e.isDir,
        }));
      },
    };

    const { status, body } = await request(buildApp(fsMock), '/api/usb-tracks');
    expect(status).toBe(200);
    const data = JSON.parse(body);
    expect(data).toHaveLength(2);
    expect(data.some(t => t.path.endsWith('track1.mp3'))).toBe(true);
    expect(data.some(t => t.path.endsWith('track2.ogg'))).toBe(true);
  });

  test("retourne [] si /media/pi/ n'existe pas", async () => {
    const fsMock = { existsSync: () => false };
    const { status, body } = await request(buildApp(fsMock), '/api/usb-tracks');
    expect(status).toBe(200);
    expect(JSON.parse(body)).toEqual([]);
  });
});

describe('GET /api/usb-track', () => {
  test('rejette un path hors /media/pi/ (path traversal)', async () => {
    const fsMock = { existsSync: () => true };
    const { status } = await request(buildApp(fsMock), `/api/usb-track?path=${encodeURIComponent('/etc/passwd')}`);
    expect(status).toBe(403);
  });

  test('rejette un path traversal avec ..', async () => {
    const fsMock = { existsSync: () => true };
    const { status } = await request(buildApp(fsMock), `/api/usb-track?path=${encodeURIComponent('/media/pi/../../etc/passwd')}`);
    expect(status).toBe(403);
  });

  test("retourne 404 si le fichier n'existe pas (ou 403 sur Windows où le path résolu sort de /media/pi)", async () => {
    const fsMock = { existsSync: () => false };
    const { status } = await request(buildApp(fsMock), `/api/usb-track?path=${encodeURIComponent('/media/pi/CLE/track.mp3')}`);
    // On Linux: path.resolve('/media/pi/CLE/track.mp3') stays within /media/pi → 404
    // On Windows: path.resolve('/media/pi/CLE/track.mp3') → C:\media\pi\CLE\track.mp3 → fails guard → 403
    expect([403, 404]).toContain(status);
  });
});
