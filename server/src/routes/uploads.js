import { Router } from 'express';
import multer from 'multer';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { dbQuery } from '../db.js';
import { asyncHandler } from '../async.js';
import { MAX_UPLOAD_BYTES, UPLOADS_DIR } from '../config.js';

const router = Router();

// Map accepted image and audio types to a safe file extension. Deriving the
// extension from the detected type (instead of the original filename) means an
// uploaded file can never be stored with an .html/.js extension.
const ALLOWED_TYPES = new Map([
  ['image/png', '.png'],
  ['image/jpeg', '.jpg'],
  ['image/gif', '.gif'],
  ['image/webp', '.webp'],
  ['image/avif', '.avif'],
  ['image/bmp', '.bmp'],
  ['audio/webm', '.webm'],
  ['audio/ogg', '.ogg'],
  ['audio/mpeg', '.mp3'],
  ['audio/mp4', '.m4a'],
  ['audio/aac', '.aac'],
  ['audio/wav', '.wav'],
  ['audio/x-wav', '.wav'],
  ['audio/flac', '.flac'],
]);

function baseMimeType(mimetype = '') {
  return mimetype.split(';')[0].trim().toLowerCase();
}

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, UPLOADS_DIR),
  filename: (req, file, cb) => {
    const ext = ALLOWED_TYPES.get(baseMimeType(file.mimetype)) || '.bin';
    cb(
      null,
      `${Date.now()}-${crypto.randomBytes(6).toString('hex')}${ext}`
    );
  },
});

const upload = multer({
  storage,
  limits: { fileSize: MAX_UPLOAD_BYTES },
  fileFilter: (req, file, cb) => {
    if (ALLOWED_TYPES.has(baseMimeType(file.mimetype))) {
      cb(null, true);
    } else {
      const error = new Error(
        'Only images (PNG, JPG, GIF, WebP, AVIF, BMP) and audio recordings (WebM, OGG, MP3, M4A, WAV) are allowed.'
      );
      error.status = 400;
      cb(error);
    }
  },
});

router.post(
  '/',
  upload.single('file'),
  asyncHandler(async (req, res) => {
    if (!req.file) {
      return res.status(400).json({ error: 'No file was uploaded.' });
    }

    const mimetype = baseMimeType(req.file.mimetype);
    const originalName = req.file.originalname || req.file.filename;

    try {
      const result = await dbQuery(
        `INSERT INTO dbo.attachments (filename, original_name, mimetype, size)
         OUTPUT INSERTED.id
         VALUES (@filename, @originalName, @mimetype, @size)`,
        {
          filename: req.file.filename,
          originalName,
          mimetype,
          size: req.file.size,
        }
      );

      res.status(201).json({
        id: result.recordset[0].id,
        filename: req.file.filename,
        original_name: originalName,
        mimetype,
        size: req.file.size,
        url: `/uploads/${req.file.filename}`,
      });
    } catch (error) {
      // Do not leave a stray file behind when the insert fails.
      try {
        fs.unlinkSync(path.join(UPLOADS_DIR, req.file.filename));
      } catch {
        /* file already gone */
      }
      throw error;
    }
  })
);

export default router;
