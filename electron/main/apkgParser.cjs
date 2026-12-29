const JSZip = require('jszip');

let sqlJsModulePromise = null;

async function getSqlJs() {
  if (!sqlJsModulePromise) {
    const initSqlJs = require('sql.js');
    const wasmPath = require.resolve('sql.js/dist/sql-wasm.wasm');
    sqlJsModulePromise = initSqlJs({
      locateFile: () => wasmPath,
    });
  }
  return sqlJsModulePromise;
}

async function parseApkgBuffer(buffer, fallbackName = 'Mazo importado') {
  const zip = await JSZip.loadAsync(buffer);
  const anki21Entry = zip.file('collection.anki21');
  const anki2Entry = zip.file('collection.anki2');
  const anki21bEntry = zip.file('collection.anki21b');

  if (!anki21Entry && !anki2Entry) {
    if (anki21bEntry) {
      throw new Error(
        'Este archivo .apkg usa el formato comprimido moderno de Anki (collection.anki21b). En Anki, vuelve a exportarlo activando "Compatibilidad con versiones anteriores" o expórtalo como texto (.txt / CSV).',
      );
    }
    throw new Error('El archivo .apkg no contiene una base de datos de Anki válida.');
  }

  const entry = anki21Entry || anki2Entry;
  const dbBytes = await entry.async('uint8array');
  const SQL = await getSqlJs();
  const db = new SQL.Database(dbBytes);

  try {
    const colRes = db.exec('SELECT models, decks FROM col LIMIT 1');
    if (!colRes || colRes.length === 0 || colRes[0].values.length === 0) {
      throw new Error('No se encontraron metadatos de modelos en la colección de Anki.');
    }

    const modelsRaw = JSON.parse(String(colRes[0].values[0][0] || '{}'));
    const decksRaw = JSON.parse(String(colRes[0].values[0][1] || '{}'));

    const deckNames = Object.values(decksRaw)
      .map((d) => (d && typeof d.name === 'string' ? d.name : ''))
      .filter((n) => n && n.toLowerCase() !== 'default');
    const deckName = deckNames[0] || fallbackName;

    const modelMetaMap = new Map();
    for (const [mid, m] of Object.entries(modelsRaw)) {
      if (!m || typeof m !== 'object') continue;
      const fields = Array.isArray(m.flds)
        ? m.flds.map((f, idx) => (f && typeof f.name === 'string' ? f.name : `Campo ${idx + 1}`))
        : [];
      modelMetaMap.set(String(mid), {
        id: String(mid),
        name: typeof m.name === 'string' ? m.name : `Modelo ${mid}`,
        fields,
        rows: [],
      });
    }

    const notesRes = db.exec('SELECT mid, flds, tags FROM notes');
    if (notesRes && notesRes.length > 0) {
      for (const row of notesRes[0].values) {
        const mid = String(row[0]);
        const fldsStr = String(row[1] ?? '');
        const tagsStr = String(row[2] ?? '').trim();
        const cols = fldsStr.split('\x1f');

        let modelObj = modelMetaMap.get(mid);
        if (!modelObj) {
          modelObj = {
            id: mid,
            name: `Modelo ${mid}`,
            fields: cols.map((_, idx) => `Campo ${idx + 1}`),
            rows: [],
          };
          modelMetaMap.set(mid, modelObj);
        }
        while (modelObj.fields.length < cols.length) {
          modelObj.fields.push(`Campo ${modelObj.fields.length + 1}`);
        }
        modelObj.rows.push(tagsStr ? [...cols, tagsStr] : cols);
      }
      for (const modelObj of modelMetaMap.values()) {
        if (modelObj.rows.some((r) => r.length > modelObj.fields.length)) {
          modelObj.fields.push('Etiquetas');
        }
      }
    }

    const models = Array.from(modelMetaMap.values()).filter((m) => m.rows.length > 0);
    if (models.length === 0) {
      if (anki21bEntry) {
        throw new Error(
          'Este archivo .apkg almacena sus notas en collection.anki21b (formato zstd de Anki moderno). En Anki, expórtalo con "Compatibilidad con versiones anteriores" o como .txt / CSV.',
        );
      }
      throw new Error('El archivo .apkg no contiene notas para importar.');
    }

    return { deckName, models };
  } finally {
    db.close();
  }
}

module.exports = {
  parseApkgBuffer,
};
