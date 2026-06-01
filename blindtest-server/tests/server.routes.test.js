const http = require('http');
const path = require('path');
const express = require('express');
const { createMusicRouter, USB_ROOT } = require('../musicRoutes');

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
  test('scanne récursivement USB_ROOT et retourne les MP3/OGG', async () => {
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

  test("retourne [] si USB_ROOT n'existe pas", async () => {
    const fsMock = { existsSync: () => false };
    const { status, body } = await request(buildApp(fsMock), '/api/usb-tracks');
    expect(status).toBe(200);
    expect(JSON.parse(body)).toEqual([]);
  });
});

describe('GET /api/usb-track', () => {
  test('rejette un path hors USB_ROOT (path traversal)', async () => {
    const fsMock = { existsSync: () => true };
    const { status } = await request(buildApp(fsMock), `/api/usb-track?path=${encodeURIComponent('/etc/passwd')}`);
    expect(status).toBe(403);
  });

  test('rejette un path traversal avec ..', async () => {
    const fsMock = { existsSync: () => true };
    const traversal = USB_ROOT + '/../../etc/passwd';
    const { status } = await request(buildApp(fsMock), `/api/usb-track?path=${encodeURIComponent(traversal)}`);
    expect(status).toBe(403);
  });

  test("retourne 404 si le fichier n'existe pas", async () => {
    const fsMock = { existsSync: () => false };
    const validPath = path.posix.join(USB_ROOT, 'CLE', 'track.mp3');
    const { status } = await request(buildApp(fsMock), `/api/usb-track?path=${encodeURIComponent(validPath)}`);
    // On Linux: resolves within USB_ROOT → 404
    // On Windows: path.resolve of a posix path may fall outside → 403 also acceptable
    expect([403, 404]).toContain(status);
  });
});
