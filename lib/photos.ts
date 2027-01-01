/** Photos stay on this device: IndexedDB holds them because localStorage is too small. */

export interface Photo {
  base64: string;
  mimeType: string;
  url: string;
}

/** Downscale a photo in the browser so uploads and storage stay small. */
export async function readPhoto(file: File): Promise<Photo> {
  const original = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
  const asPhoto = (url: string, mimeType: string) => ({ url, mimeType, base64: url.split(",")[1] });

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = reject;
      el.src = original;
    });
    const scale = Math.min(1, 1280 / Math.max(img.width, img.height));
    if (scale >= 1 && file.size < 1_000_000) return asPhoto(original, file.type || "image/jpeg");
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(img.width * scale);
    canvas.height = Math.round(img.height * scale);
    canvas.getContext("2d")!.drawImage(img, 0, 0, canvas.width, canvas.height);
    return asPhoto(canvas.toDataURL("image/jpeg", 0.85), "image/jpeg");
  } catch {
    // The browser cannot decode it (e.g. HEIC); send it as it is.
    return asPhoto(original, file.type || "image/jpeg");
  }
}

function withStore<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open("housemate", 1);
    open.onupgradeneeded = () => open.result.createObjectStore("photos");
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction("photos", mode);
      const request = run(tx.objectStore("photos"));
      tx.oncomplete = () => {
        db.close();
        resolve(request.result);
      };
      tx.onabort = tx.onerror = () => {
        db.close();
        reject(tx.error);
      };
    };
  });
}

export const savePhoto = (id: string, url: string) => withStore("readwrite", (s) => s.put(url, id));
export const loadPhoto = (id: string) => withStore<string | undefined>("readonly", (s) => s.get(id));
export const deletePhoto = (id: string) => withStore("readwrite", (s) => s.delete(id));
