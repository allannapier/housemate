/** Photos are kept on this device in IndexedDB, because localStorage is too small. */

/** The long edge of a photo as kept and sent. */
const EDGE = 2048;

const loadImage = (src: string) =>
  new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = reject;
    el.src = src;
  });

/** Draw an image as a JPEG, its long edge at most `edge` pixels. */
function jpeg(img: HTMLImageElement, edge: number): string {
  const scale = Math.min(1, edge / Math.max(img.width, img.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(img.width * scale);
  canvas.height = Math.round(img.height * scale);
  canvas.getContext("2d")!.drawImage(img, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/jpeg", 0.9);
}

const readFile = (file: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });

/**
 * Any picture the browser can open, redrawn as a JPEG no bigger than Gemini needs.
 * Redrawing also drops what the camera wrote into the file, such as where it was taken.
 */
export async function toJpeg(src: string, edge = EDGE): Promise<string> {
  return jpeg(await loadImage(src), edge);
}

export async function pictureSize(src: string): Promise<{ width: number; height: number }> {
  const { width, height } = await loadImage(src);
  return { width, height };
}

/** A picture of a thing to add, small enough to send. Throws if the browser can't open it. */
export const itemPhoto = async (file: File): Promise<string> => toJpeg(await readFile(file), 1024);

/** A photo from a file, ready to keep. Throws if the browser can't open it. */
export const filePhoto = async (file: File): Promise<string> => toJpeg(await readFile(file));

let database = "housemate";

/** A demo's photos are kept apart from the real ones. Choose before reading or saving any. */
export function choosePhotoStore(demo: boolean) {
  database = demo ? "housemate-demo" : "housemate";
}

function withStore<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open(database, 1);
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
