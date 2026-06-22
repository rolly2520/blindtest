const express = require('express');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { exec } = require('child_process');

const SOUNDS_DIR = path.join(__dirname, 'public', 'sounds');
const USB_ROOT = `/media/${os.userInfo().username}`;
const USB_MOUNT_SCRIPT = '/usr/local/bin/blindtest-mount-usb';
const AUDIO_EXTS = new Set(['.mp3', '.ogg', '.flac', '.wav', '.m4a', '.aac']);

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

function scanPlaylists(fsLib, usbRoot) {
  // usbRoot = /media/pi → volumes = [CLEUSB, …]
  // Pour chaque volume, les sous-dossiers directs = playlists
  if (!fsLib.existsSync(usbRoot)) return [];
  let volumes;
  try {
    volumes = fsLib.readdirSync(usbRoot, { withFileTypes: true }).filter(e => e.isDirectory());
  } catch {
    return [];
  }

  const playlists = [];

  for (const vol of volumes) {
    const volPath = path.join(usbRoot, vol.name);
    let volEntries;
    try {
      volEntries = fsLib.readdirSync(volPath, { withFileTypes: true });
    } catch {
      continue;
    }

    const rootTracks = volEntries
      .filter(e => e.isFile() && AUDIO_EXTS.has(path.extname(e.name).toLowerCase()))
      .map(e => ({ name: path.basename(e.name, path.extname(e.name)), path: path.join(volPath, e.name) }));
    if (rootTracks.length) playlists.push({ name: 'Racine', tracks: rootTracks });

    for (const entry of volEntries) {
      if (!entry.isDirectory()) continue;
      const dirPath = path.join(volPath, entry.name);
      const tracks = scanDir(fsLib, dirPath)
        .map(fullPath => ({ name: path.basename(fullPath, path.extname(fullPath)), path: fullPath }));
      if (tracks.length) playlists.push({ name: entry.name, tracks });
    }
  }

  return playlists;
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

  router.post('/api/usb-mount', (req, res) => {
    exec(`sudo ${USB_MOUNT_SCRIPT}`, (err, stdout, stderr) => {
      if (err) {
        exec('mount | grep sdb1', (err2, stdout2) => {
          if (stdout2) return res.json({ ok: true, message: 'Déjà montée' });
          return res.status(500).json({ error: 'Impossible de monter la clé USB', detail: stderr });
        });
      } else {
        res.json({ ok: true, message: 'Clé USB montée' });
      }
    });
  });

  router.get('/api/usb-playlists', (req, res) => {
    if (!fsLib.existsSync(USB_ROOT)) return res.json([]);
    try {
      res.json(scanPlaylists(fsLib, USB_ROOT));
    } catch (err) {
      console.error('[USB] Erreur scan playlists:', err.message);
      res.status(500).json({ error: 'Erreur lecture clé USB', detail: err.message });
    }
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
    const MIME = { '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.flac': 'audio/flac', '.wav': 'audio/wav', '.m4a': 'audio/mp4', '.aac': 'audio/aac' };
    const contentType = MIME[ext] || 'audio/mpeg';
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
