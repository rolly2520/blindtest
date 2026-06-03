const express = require('express');
const path = require('path');
const fs = require('fs');
const os = require('os');

const SOUNDS_DIR = path.join(__dirname, 'public', 'sounds');
const USB_ROOT = `/media/${os.userInfo().username}`;
const AUDIO_EXTS = new Set(['.mp3', '.ogg']);

function scanDir(fsLib, dir) {
  const results = [];
  if (!fsLib.existsSync(dir)) return results;
  let entries;
  try {
    entries = fsLib.readdirSync(dir, { withFileTypes: true });
  } catch {
    return results;
  }
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...scanDir(fsLib, fullPath));
    } else if (AUDIO_EXTS.has(path.extname(entry.name).toLowerCase())) {
      results.push(fullPath);
    }
  }
  return results;
}

function createMusicRouter(fsLib = fs) {
  const router = express.Router();

  router.get('/api/local-tracks', (req, res) => {
    if (!fsLib.existsSync(SOUNDS_DIR)) return res.json([]);
    const files = fsLib.readdirSync(SOUNDS_DIR)
      .filter(f => AUDIO_EXTS.has(path.extname(f).toLowerCase()))
      .map(f => ({
        name: path.basename(f, path.extname(f)),
        url: `/sounds/${f}`,
      }));
    res.json(files);
  });

  router.get('/api/usb-tracks', (req, res) => {
    if (!fsLib.existsSync(USB_ROOT)) return res.json([]);
    try {
      const files = scanDir(fsLib, USB_ROOT).map(fullPath => ({
        name: path.basename(fullPath, path.extname(fullPath)),
        path: fullPath,
      }));
      res.json(files);
    } catch (err) {
      console.error('[USB] Erreur scan:', err.message);
      res.status(500).json({ error: 'Erreur lecture clé USB', detail: err.message });
    }
  });

  router.get('/api/usb-track', (req, res) => {
    const rawPath = req.query.path || '';
    const resolved = path.resolve(rawPath);
    if (!resolved.startsWith(USB_ROOT + path.sep) && resolved !== USB_ROOT) {
      return res.status(403).json({ error: 'Accès interdit' });
    }
    if (!fsLib.existsSync(resolved)) return res.status(404).json({ error: 'Fichier introuvable' });

    let stat;
    try { stat = fs.statSync(resolved); } catch { return res.status(404).json({ error: 'Fichier introuvable' }); }

    const ext = path.extname(resolved).toLowerCase();
    const contentType = ext === '.mp3' ? 'audio/mpeg' : 'audio/ogg';
    const total = stat.size;

    const range = req.headers.range;
    if (range) {
      const [startStr, endStr] = range.replace(/bytes=/, '').split('-');
      const start = parseInt(startStr, 10);
      const end = endStr ? parseInt(endStr, 10) : total - 1;
      const chunkSize = end - start + 1;
      res.writeHead(206, {
        'Content-Range': `bytes ${start}-${end}/${total}`,
        'Accept-Ranges': 'bytes',
        'Content-Length': chunkSize,
        'Content-Type': contentType,
      });
      fs.createReadStream(resolved, { start, end }).pipe(res);
    } else {
      res.writeHead(200, {
        'Content-Length': total,
        'Content-Type': contentType,
        'Accept-Ranges': 'bytes',
      });
      fs.createReadStream(resolved).pipe(res);
    }
  });

  return router;
}

module.exports = { createMusicRouter, USB_ROOT };
