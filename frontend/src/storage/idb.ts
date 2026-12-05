export function openStore(database: string, store: string): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(database, 1)
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(store)) {
        if (store === 'entries' || store === 'queue') request.result.createObjectStore(store, { keyPath: 'id' })
        else request.result.createObjectStore(store)
      }
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

export async function getRecord<T>(database: string, store: string, key: IDBValidKey): Promise<T | undefined> {
  const db = await openStore(database, store)
  return new Promise((resolve, reject) => {
    const request = db.transaction(store).objectStore(store).get(key)
    request.onsuccess = () => resolve(request.result as T | undefined)
    request.onerror = () => reject(request.error)
  })
}

export async function putRecord(database: string, store: string, value: unknown, key?: IDBValidKey): Promise<void> {
  const db = await openStore(database, store)
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(store, 'readwrite')
    if (key === undefined) tx.objectStore(store).put(value)
    else tx.objectStore(store).put(value, key)
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error)
    tx.onabort = () => reject(tx.error)
  })
}

export async function listRecords<T>(database: string, store: string): Promise<T[]> {
  const db = await openStore(database, store)
  return new Promise((resolve, reject) => {
    const request = db.transaction(store).objectStore(store).getAll()
    request.onsuccess = () => resolve(request.result as T[])
    request.onerror = () => reject(request.error)
  })
}

export async function deleteRecord(database: string, store: string, key: IDBValidKey): Promise<void> {
  const db = await openStore(database, store)
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(store, 'readwrite')
    tx.objectStore(store).delete(key)
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error)
  })
}

export async function clearRecords(database: string, store: string): Promise<void> {
  const db = await openStore(database, store)
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(store, 'readwrite')
    tx.objectStore(store).clear()
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error)
  })
}
