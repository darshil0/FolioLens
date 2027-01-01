import type { BookmarkedPassage, DocumentSummary, PdfDocumentMeta } from '../types';

const DB_NAME = 'foliolens_local_db_v1';
const DB_VERSION = 1;

const STORE_DOCUMENTS = 'documents';
const STORE_SUMMARIES = 'summaries';
const STORE_BOOKMARKS = 'bookmarks';

export interface StoredDocumentRecord {
  id: string;
  meta: PdfDocumentMeta;
  rawBytes: ArrayBuffer;
}

let dbPromise: Promise<IDBDatabase> | null = null;

function isIndexedDbAvailable(): boolean {
  return typeof window !== 'undefined' && typeof window.indexedDB !== 'undefined';
}

function openDb(): Promise<IDBDatabase> {
  if (!isIndexedDbAvailable()) {
    return Promise.reject(new Error('IndexedDB is unavailable in this environment.'));
  }
  if (dbPromise) return dbPromise;

  dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
    const request = window.indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_DOCUMENTS)) {
        db.createObjectStore(STORE_DOCUMENTS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_SUMMARIES)) {
        db.createObjectStore(STORE_SUMMARIES, { keyPath: 'documentId' });
      }
      if (!db.objectStoreNames.contains(STORE_BOOKMARKS)) {
        db.createObjectStore(STORE_BOOKMARKS, { keyPath: 'id' });
      }
    };

    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => {
        db.close();
        dbPromise = null;
      };
      db.onclose = () => {
        dbPromise = null;
      };
      resolve(db);
    };

    request.onerror = () => {
      dbPromise = null;
      reject(request.error ?? new Error('Failed to open local database.'));
    };
  });

  return dbPromise;
}

function promisifyRequest<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('IndexedDB operation failed.'));
  });
}

function waitForTransaction(tx: IDBTransaction): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB transaction failed.'));
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted.'));
  });
}

export async function saveStoredDocument(record: StoredDocumentRecord): Promise<boolean> {
  if (!isIndexedDbAvailable()) return false;
  try {
    const db = await openDb();
    const tx = db.transaction(STORE_DOCUMENTS, 'readwrite');
    tx.objectStore(STORE_DOCUMENTS).put({
      id: record.id,
      meta: record.meta,
      rawBytes: record.rawBytes.slice(0),
    });
    await waitForTransaction(tx);
    return true;
  } catch {
    return false;
  }
}

export async function updateStoredDocumentMeta(meta: PdfDocumentMeta): Promise<boolean> {
  if (!isIndexedDbAvailable()) return false;
  try {
    const db = await openDb();
    const tx = db.transaction(STORE_DOCUMENTS, 'readwrite');
    const store = tx.objectStore(STORE_DOCUMENTS);
    const existing = (await promisifyRequest(store.get(meta.id))) as
      | StoredDocumentRecord
      | undefined;
    if (existing) {
      store.put({
        id: existing.id,
        meta,
        rawBytes: existing.rawBytes,
      });
    }
    await waitForTransaction(tx);
    return true;
  } catch {
    return false;
  }
}

export async function loadAllStoredDocuments(): Promise<StoredDocumentRecord[]> {
  if (!isIndexedDbAvailable()) return [];
  try {
    const db = await openDb();
    const tx = db.transaction(STORE_DOCUMENTS, 'readonly');
    const rows = (await promisifyRequest(
      tx.objectStore(STORE_DOCUMENTS).getAll()
    )) as StoredDocumentRecord[];
    return (rows ?? [])
      .filter((r) => r && typeof r.id === 'string' && r.meta && r.rawBytes instanceof ArrayBuffer)
      .sort((a, b) => a.meta.addedAt - b.meta.addedAt);
  } catch {
    return [];
  }
}

export async function deleteStoredDocument(docId: string): Promise<boolean> {
  if (!isIndexedDbAvailable()) return false;
  try {
    const db = await openDb();
    const tx = db.transaction([STORE_DOCUMENTS, STORE_SUMMARIES], 'readwrite');
    tx.objectStore(STORE_DOCUMENTS).delete(docId);
    tx.objectStore(STORE_SUMMARIES).delete(docId);
    await waitForTransaction(tx);
    return true;
  } catch {
    return false;
  }
}

export async function saveStoredSummary(summary: DocumentSummary): Promise<boolean> {
  if (!isIndexedDbAvailable()) return false;
  try {
    const db = await openDb();
    const tx = db.transaction(STORE_SUMMARIES, 'readwrite');
    tx.objectStore(STORE_SUMMARIES).put(summary);
    await waitForTransaction(tx);
    return true;
  } catch {
    return false;
  }
}

export async function deleteStoredSummary(docId: string): Promise<boolean> {
  if (!isIndexedDbAvailable()) return false;
  try {
    const db = await openDb();
    const tx = db.transaction(STORE_SUMMARIES, 'readwrite');
    tx.objectStore(STORE_SUMMARIES).delete(docId);
    await waitForTransaction(tx);
    return true;
  } catch {
    return false;
  }
}

export async function loadAllStoredSummaries(): Promise<Record<string, DocumentSummary>> {
  if (!isIndexedDbAvailable()) return {};
  try {
    const db = await openDb();
    const tx = db.transaction(STORE_SUMMARIES, 'readonly');
    const rows = (await promisifyRequest(
      tx.objectStore(STORE_SUMMARIES).getAll()
    )) as DocumentSummary[];
    const map: Record<string, DocumentSummary> = {};
    for (const row of rows ?? []) {
      if (row && typeof row.documentId === 'string' && typeof row.overview === 'string') {
        map[row.documentId] = row;
      }
    }
    return map;
  } catch {
    return {};
  }
}

export async function saveStoredBookmark(bookmark: BookmarkedPassage): Promise<boolean> {
  if (!isIndexedDbAvailable()) return false;
  try {
    const db = await openDb();
    const tx = db.transaction(STORE_BOOKMARKS, 'readwrite');
    tx.objectStore(STORE_BOOKMARKS).put(bookmark);
    await waitForTransaction(tx);
    return true;
  } catch {
    return false;
  }
}

export async function deleteStoredBookmark(bookmarkId: string): Promise<boolean> {
  if (!isIndexedDbAvailable()) return false;
  try {
    const db = await openDb();
    const tx = db.transaction(STORE_BOOKMARKS, 'readwrite');
    tx.objectStore(STORE_BOOKMARKS).delete(bookmarkId);
    await waitForTransaction(tx);
    return true;
  } catch {
    return false;
  }
}

export async function clearStoredBookmarks(): Promise<boolean> {
  if (!isIndexedDbAvailable()) return false;
  try {
    const db = await openDb();
    const tx = db.transaction(STORE_BOOKMARKS, 'readwrite');
    tx.objectStore(STORE_BOOKMARKS).clear();
    await waitForTransaction(tx);
    return true;
  } catch {
    return false;
  }
}

export async function loadAllStoredBookmarks(): Promise<BookmarkedPassage[]> {
  if (!isIndexedDbAvailable()) return [];
  try {
    const db = await openDb();
    const tx = db.transaction(STORE_BOOKMARKS, 'readonly');
    const rows = (await promisifyRequest(
      tx.objectStore(STORE_BOOKMARKS).getAll()
    )) as BookmarkedPassage[];
    return (rows ?? [])
      .filter((b) => b && typeof b.id === 'string' && b.match && typeof b.match.snippet === 'string')
      .sort((a, b) => b.savedAt - a.savedAt);
  } catch {
    return [];
  }
}
