import multer from 'multer';
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

const uploadDirectory = path.resolve('public/temp');
// Ensure Multer's destination exists before it tries to save an upload.
fs.mkdirSync(uploadDirectory, { recursive: true });

const storage = multer.diskStorage({
  destination: function (req, file, cb) {
    cb(null, uploadDirectory)
  },
  filename: function (req, file, cb) {
    // Use a unique name to avoid collisions and unsafe user-supplied filenames.
    const extension = path.extname(file.originalname);
    cb(null, `${randomUUID()}${extension}`)
  }
})

export const upload = multer({
   storage: storage, 
  })
