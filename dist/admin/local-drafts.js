import { randomUUID } from './uuid.js';

// One record per editing session. Concurrent tabs keep independent recovery copies.
let database;
function open() {
  if (!database)
    database = new Promise((resolve, reject) => {
      const request = indexedDB.open("fieldnotes-writing", 1);
      request.onupgradeneeded = () => {
        request.result
          .createObjectStore("drafts", { keyPath: "id" })
          .createIndex("path", "path");
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => {
        database = null;
        reject(request.error);
      };
    });
  return database;
}
export async function draftsFor(path) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const request = db
      .transaction("drafts")
      .objectStore("drafts")
      .index("path")
      .getAll(path);
    request.onsuccess = () => {
      const records = request.result.sort((a, b) => b.time - a.time);
      let own;
      try {
        own = sessionStorage.getItem("writing:" + path);
      } catch {}
      resolve(
        records.sort((a, b) => Number(b.id === own) - Number(a.id === own)),
      );
    };
    request.onerror = () => reject(request.error);
  });
}
async function mutate(operation) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction("drafts", "readwrite");
    tx.oncomplete = resolve;
    tx.onabort = () => reject(tx.error);
    operation(tx.objectStore("drafts"));
  });
}
export function draftSession(path, version, recovered) {
  const id = randomUUID();
  let previous = recovered;
  function removePrevious(store, copy) {
    if (!copy) return;
    const request = store.get(copy.id);
    request.onsuccess = () => {
      if (request.result?.time === copy.time) store.delete(copy.id);
    };
  }
  return {
    async write(doc, images) {
      const copy = previous;
      const row = { id, path, version, time: Date.now(), doc, images };
      await mutate((store) => {
        store.put(row);
        removePrevious(store, copy);
      });
      previous = null;
      try {
        sessionStorage.setItem("writing:" + path, id);
      } catch {}
    },
    async clear() {
      const copy = previous;
      await mutate((store) => {
        store.delete(id);
        removePrevious(store, copy);
      });
      previous = null;
      try {
        sessionStorage.removeItem("writing:" + path);
      } catch {}
    },
  };
}
