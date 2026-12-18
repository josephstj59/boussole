/* Boussole — adaptateurs locaux D1/R2 pour le développement Vite et les tests.
   Ce module n’est jamais inclus dans le Worker déployé (voir sites.manifest.json).
   Il reproduit les méthodes D1/R2 utilisées par share/*.js avec node:sqlite et
   un dossier local. */

import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export function createSqliteD1(filename = ':memory:') {
  const db = new DatabaseSync(filename);

  function wrap(statement, params = []) {
    return {
      bind(...nextParams) {
        return wrap(statement, nextParams);
      },
      async first() {
        return statement.get(...params) ?? null;
      },
      async all() {
        return { results: statement.all(...params) };
      },
      async run() {
        const info = statement.run(...params);
        return {
          success: true,
          meta: {
            changes: Number(info.changes) || 0,
            last_row_id: Number(info.lastInsertRowid) || 0,
          },
        };
      },
    };
  }

  return {
    prepare(sql) {
      return wrap(db.prepare(sql));
    },
    async batch(statements) {
      db.exec('BEGIN');
      try {
        const results = [];
        for (const statement of statements) results.push(await statement.run());
        db.exec('COMMIT');
        return results;
      } catch (error) {
        try { db.exec('ROLLBACK'); } catch { /* ignoré */ }
        throw error;
      }
    },
    close() {
      db.close();
    },
  };
}

export function createFsR2(directory) {
  const root = path.join(directory, 'r2');
  fs.mkdirSync(root, { recursive: true });

  const filePath = (key) => {
    const value = String(key);
    if (!/^[A-Za-z0-9/_.-]+$/.test(value) || value.includes('..')) {
      throw new Error('Clé de stockage invalide.');
    }
    return path.join(root, encodeURIComponent(value));
  };
  const metaPath = (key) => `${filePath(key)}.meta.json`;

  async function toBuffer(value) {
    if (value instanceof Uint8Array) return Buffer.from(value.buffer, value.byteOffset, value.byteLength);
    if (value instanceof ArrayBuffer) return Buffer.from(value);
    if (typeof value === 'string') return Buffer.from(value);
    if (value && typeof value.arrayBuffer === 'function') return Buffer.from(await value.arrayBuffer());
    throw new Error('Type de contenu non pris en charge par le stockage local.');
  }

  async function put(key, value, options = {}) {
    const buffer = await toBuffer(value);
    fs.writeFileSync(filePath(key), buffer);
    const meta = {
      size: buffer.byteLength,
      httpMetadata: options.httpMetadata || {},
      customMetadata: options.customMetadata || {},
      uploaded: new Date().toISOString(),
    };
    fs.writeFileSync(metaPath(key), JSON.stringify(meta));
    return { key, size: buffer.byteLength, ...meta };
  }

  async function get(key) {
    let buffer;
    try {
      buffer = fs.readFileSync(filePath(key));
    } catch {
      return null;
    }
    let meta = {};
    try {
      meta = JSON.parse(fs.readFileSync(metaPath(key), 'utf8'));
    } catch {
      meta = {};
    }
    return {
      key,
      size: buffer.byteLength,
      body: buffer,
      httpMetadata: meta.httpMetadata || {},
      customMetadata: meta.customMetadata || {},
      async arrayBuffer() {
        return buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength);
      },
      async text() {
        return buffer.toString('utf8');
      },
    };
  }

  async function head(key) {
    const object = await get(key);
    if (!object) return null;
    return {
      key,
      size: object.size,
      httpMetadata: object.httpMetadata,
      customMetadata: object.customMetadata,
    };
  }

  async function remove(keys) {
    const list = Array.isArray(keys) ? keys : [keys];
    for (const key of list) {
      try {
        fs.rmSync(filePath(key), { force: true });
        fs.rmSync(metaPath(key), { force: true });
      } catch {
        /* clé déjà absente */
      }
    }
  }

  return { put, get, head, delete: remove };
}

/** Crée un environnement local complet pour Vite ou les tests. */
export function createLocalShareEnv(options = {}) {
  const dataDir = options.dataDir || process.env.BOUSSOLE_SHARE_DIR || path.join(os.tmpdir(), 'boussole-share-dev');
  fs.mkdirSync(dataDir, { recursive: true });
  const dbPath = options.dbPath || path.join(dataDir, 'share.sqlite');
  return {
    DB: createSqliteD1(dbPath),
    FILES: createFsR2(dataDir),
    BOUSSOLE_DEV: '1',
    SHARE_DATA_DIR: dataDir,
  };
}
