import multer from 'multer';
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { ApiError } from '../utils/ApiError.js';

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
  storage,
  limits: {
    fileSize: 100 * 1024 * 1024,
    files: 2,
    fields: 10,
  },
  // Accept videos and images only for the matching video endpoint fields.
  fileFilter: (req, file, cb) => {
    const isValidType = file.fieldname === "videoFile"
      ? file.mimetype.startsWith("video/")
      : file.fieldname === "thumbnail"
        ? file.mimetype.startsWith("image/")
        : true;

    cb(isValidType ? null : new ApiError(400, "Unsupported upload file type"), isValidType);
  },
});
