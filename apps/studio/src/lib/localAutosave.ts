import { HAYAT_FORMAT_MAGIC, HAYAT_FORMAT_VERSION } from '@hayat2d/sdk';

export const AUTOSAVE_DB_NAME = 'hayat2d-studio-local-db';
export const AUTOSAVE_STORE_NAME = 'autosave_documents';
export const AUTOSAVE_PRIMARY_KEY = 'active-workspace';
export const AUTOSAVE_SCHEMA_VERSION = 1;

export interface LocalAutosaveRecord {
  key: string;
  schemaVersion: number;
  projectId: string;
  documentRevision: number;
  savedAt: string;
  hayatJson: string;
}

export type AutosaveStatusKind =
  | 'idle'
  | 'saving'
  | 'saved'
  | 'recovered'
  | 'unavailable'
  | 'error';

export interface AutosaveStatus {
  kind: AutosaveStatusKind;
  savedAt: string | null;
  detail?: string;
}

export type ProjectFileValidationResult =
  | {
      ok: true;
      projectId: string;
      documentRevision: number;
      formatVersion: number;
    }
  | {
      ok: false;
      reason: string;
    };

/**
 * Pure pre-flight structural validation for native `.hayat` JSON files before handing
 * off to Rust/WASM `HayatEngine.fromDocumentJson` for full mathematical & graph validation.
 */
export function validateHayatEnvelopeHeader(rawJson: string): ProjectFileValidationResult {
  if (typeof rawJson !== 'string' || rawJson.trim().length === 0) {
    return { ok: false, reason: 'Project file is empty.' };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch (err) {
    return {
      ok: false,
      reason: `Malformed JSON: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
  if (!parsed || typeof parsed !== 'object') {
    return { ok: false, reason: 'Project root must be a JSON object.' };
  }
  const obj = parsed as Record<string, unknown>;
  if (obj.magic !== HAYAT_FORMAT_MAGIC) {
    return {
      ok: false,
      reason: `Unrecognized project header '${String(obj.magic ?? '')}' (expected '${HAYAT_FORMAT_MAGIC}').`,
    };
  }
  if (obj.format_version !== HAYAT_FORMAT_VERSION) {
    return {
      ok: false,
      reason: `Unsupported .hayat format version ${String(obj.format_version)} (expected ${HAYAT_FORMAT_VERSION}).`,
    };
  }
  if (typeof obj.project_id !== 'string' || obj.project_id.trim().length === 0) {
    return { ok: false, reason: 'Missing or empty project_id.' };
  }
  if (
    typeof obj.document_revision !== 'number' ||
    !Number.isInteger(obj.document_revision) ||
    obj.document_revision < 1
  ) {
    return { ok: false, reason: 'Invalid document_revision.' };
  }
  return {
    ok: true,
    projectId: obj.project_id,
    documentRevision: obj.document_revision,
    formatVersion: obj.format_version,
  };
}

/**
 * Pure builder for a deterministic IndexedDB autosave record.
 */
export function buildAutosaveRecord(params: {
  projectId: string;
  documentRevision: number;
  hayatJson: string;
  now?: Date;
}): LocalAutosaveRecord {
  return {
    key: AUTOSAVE_PRIMARY_KEY,
    schemaVersion: AUTOSAVE_SCHEMA_VERSION,
    projectId: params.projectId,
    documentRevision: params.documentRevision,
    savedAt: (params.now ?? new Date()).toISOString(),
    hayatJson: params.hayatJson,
  };
}

/**
 * Pure recovery evaluator for an untrusted record retrieved from local storage.
 */
export function inspectAutosaveRecord(
  record: unknown
):
  | { status: 'empty' }
  | { status: 'valid'; record: LocalAutosaveRecord }
  | { status: 'corrupt'; reason: string } {
  if (record === null || record === undefined) {
    return { status: 'empty' };
  }
  if (typeof record !== 'object') {
    return { status: 'corrupt', reason: 'Stored autosave entry is not an object.' };
  }
  const rec = record as Partial<LocalAutosaveRecord>;
  if (rec.schemaVersion !== AUTOSAVE_SCHEMA_VERSION) {
    return {
      status: 'corrupt',
      reason: `Unsupported autosave schema version (${String(rec.schemaVersion)}).`,
    };
  }
  if (typeof rec.hayatJson !== 'string') {
    return { status: 'corrupt', reason: 'Autosave entry is missing serialized project data.' };
  }
  const header = validateHayatEnvelopeHeader(rec.hayatJson);
  if (!header.ok) {
    return { status: 'corrupt', reason: header.reason };
  }
  return {
    status: 'valid',
    record: {
      key: typeof rec.key === 'string' ? rec.key : AUTOSAVE_PRIMARY_KEY,
      schemaVersion: AUTOSAVE_SCHEMA_VERSION,
      projectId: header.projectId,
      documentRevision: header.documentRevision,
      savedAt: typeof rec.savedAt === 'string' ? rec.savedAt : new Date().toISOString(),
      hayatJson: rec.hayatJson,
    },
  };
}

/**
 * Safe sanitized download filename for native `.hayat` project export.
 */
export function buildProjectExportFilename(projectId: string): string {
  const safe = projectId
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-_]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return `${safe || 'hayat-project'}.hayat`;
}

function openAutosaveDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(AUTOSAVE_DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(AUTOSAVE_STORE_NAME)) {
          db.createObjectStore(AUTOSAVE_STORE_NAME, { keyPath: 'key' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function saveLocalAutosave(
  record: LocalAutosaveRecord
): Promise<{ ok: boolean; error?: string }> {
  const db = await openAutosaveDb();
  if (!db) {
    return { ok: false, error: 'IndexedDB unavailable in this browser context.' };
  }
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(AUTOSAVE_STORE_NAME, 'readwrite');
      const store = tx.objectStore(AUTOSAVE_STORE_NAME);
      store.put(record);
      tx.oncomplete = () => {
        db.close();
        resolve({ ok: true });
      };
      tx.onerror = () => {
        const msg = tx.error?.message ?? 'IndexedDB write failed (quota or permissions).';
        db.close();
        resolve({ ok: false, error: msg });
      };
    } catch (err) {
      db.close();
      resolve({
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  });
}

export async function loadLocalAutosave(): Promise<
  | { status: 'empty' }
  | { status: 'valid'; record: LocalAutosaveRecord }
  | { status: 'corrupt'; reason: string }
  | { status: 'unavailable' }
> {
  const db = await openAutosaveDb();
  if (!db) return { status: 'unavailable' };

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(AUTOSAVE_STORE_NAME, 'readonly');
      const store = tx.objectStore(AUTOSAVE_STORE_NAME);
      const req = store.get(AUTOSAVE_PRIMARY_KEY);
      req.onsuccess = () => {
        const result = inspectAutosaveRecord(req.result);
        db.close();
        resolve(result);
      };
      req.onerror = () => {
        db.close();
        resolve({ status: 'corrupt', reason: 'Unable to read IndexedDB autosave record.' });
      };
    } catch (err) {
      db.close();
      resolve({
        status: 'corrupt',
        reason: err instanceof Error ? err.message : String(err),
      });
    }
  });
}

export async function clearLocalAutosave(): Promise<void> {
  const db = await openAutosaveDb();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(AUTOSAVE_STORE_NAME, 'readwrite');
      tx.objectStore(AUTOSAVE_STORE_NAME).delete(AUTOSAVE_PRIMARY_KEY);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
}
