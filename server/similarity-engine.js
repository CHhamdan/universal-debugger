'use strict';
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

let pixelmatch, PNG;
try { pixelmatch = require('pixelmatch'); PNG = require('pngjs').PNG; } catch (e) {}

class SimilarityEngine {
  static computeDomHash(html) {
    if (!html) return 'empty';
    const stripped = html
      .replace(/<script[\s\S]*?<\/script>/gi, '')
      .replace(/<style[\s\S]*?<\/style>/gi, '')
      .replace(/>[^<]*</g, '><')
      .replace(/\s*(src|href|style|data-[^=]*)="[^"]*"/gi, '');
    return crypto.createHash('md5').update(stripped.slice(0, 8000)).digest('hex').slice(0, 16);
  }

  static async computeImageSimilarity(imgPath1, imgPath2) {
    if (!pixelmatch || !PNG) return 0;
    try {
      const img1 = PNG.sync.read(fs.readFileSync(imgPath1));
      const img2 = PNG.sync.read(fs.readFileSync(imgPath2));

      if (img1.width !== img2.width || img1.height !== img2.height) return 0;

      const diff = new Uint8Array(img1.width * img1.height * 4);
      const diffPixels = pixelmatch(img1.data, img2.data, diff, img1.width, img1.height, { threshold: 0.1 });
      const totalPixels = img1.width * img1.height;
      return Math.round((1 - diffPixels / totalPixels) * 100);
    } catch (e) { return 0; }
  }

  static isSimilar(hash1, hash2) {
    return hash1 === hash2;
  }
}

module.exports = SimilarityEngine;
// Named exports for index.js destructuring
module.exports.computeDomHash = SimilarityEngine.computeDomHash;
module.exports.computeImageSimilarity = SimilarityEngine.computeImageSimilarity;
