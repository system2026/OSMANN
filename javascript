const DB_NAME = 'warehouse_offline_db';
const DB_VERSION = 1;

function openDB() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = (event) => {
      const db = event.target.result;

      if (!db.objectStoreNames.contains('rolls')) {
        const rollsStore = db.createObjectStore('rolls', { keyPath: 'serial_number' });
        rollsStore.createIndex('updated_at', 'updated_at', { unique: false });
      }

      if (!db.objectStoreNames.contains('sync_queue')) {
        const queueStore = db.createObjectStore('sync_queue', {
          keyPath: 'id',
          autoIncrement: true,
        });
        queueStore.createIndex('status', 'status', { unique: false });
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

// حفظ أو تحديث لفة ورق محلياً + إضافتها لطابور المزامنة
export async function saveRollOffline(rollData, action = 'upsert') {
  const db = await openDB();
  const record = {
    ...rollData,
    updated_at: new Date().toISOString(),
    synced: false,
  };

  return new Promise((resolve, reject) => {
    const tx = db.transaction(['rolls', 'sync_queue'], 'readwrite');
    tx.objectStore('rolls').put(record);
    tx.objectStore('sync_queue').add({
      table: 'rolls',
      action,
      payload: record,
      status: 'pending',
      created_at: new Date().toISOString(),
    });

    tx.oncomplete = () => resolve(record);
    tx.onerror = () => reject(tx.error);
  });
}

// قراءة كل السجلات المحلية
export async function getAllRollsOffline() {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('rolls', 'readonly');
    const req = tx.objectStore('rolls').getAll();
    req.onsuccess = () => resolve(req.result || []);
    req.onerror = () => reject(req.error);
  });
}

// جلب العمليات المنتظرة للمزامنة
export async function getPendingQueue() {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('sync_queue', 'readonly');
    const req = tx.objectStore('sync_queue').getAll();
    req.onsuccess = () => resolve(req.result || []);
    req.onerror = () => reject(req.error);
  });
}

// حذف عملية من الطابور بعد نجاح رفعها إلى Supabase
export async function removeQueueItem(id) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('sync_queue', 'readwrite');
    tx.objectStore('sync_queue').delete(id);
    tx.oncomplete = () => resolve(true);
    tx.onerror = () => reject(tx.error);
  });
}

// مزامنة الطابور مع عميل Supabase الذي تمرره له
export async function syncWithSupabase(supabaseClient, tableName = 'rolls') {
  if (!navigator.onLine || !supabaseClient) return { synced: 0 };

  const queue = await getPendingQueue();
  let syncedCount = 0;

  for (const item of queue) {
    try {
      const { error } = await supabaseClient
        .from(tableName)
        .upsert(item.payload, { onConflict: 'serial_number' });

      if (error) break;

      await removeQueueItem(item.id);
      syncedCount += 1;
    } catch {
      break;
    }
  }

  return { synced: syncedCount };
}
