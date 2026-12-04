
const DB_NAME = "ebb_asset_pack_v1";
const LEGACY_DB_NAMES = ["ib_device_asset_pack_v1"]; // LEGACY-KEEP
const DB_VERSION = 2;
const STORE_ASSETS = "assets";
const STORE_BLOBS = "blobs";
const STORE_META = "meta";
const META_KEY = "install_state_v1";
const MANIFEST_URL = "./assets/asset_manifest.json";
const MANIFEST_FETCH_TIMEOUT_MS = 1600;

function getAppBasePathname() {
  const loc = globalThis.location;
  const p = loc && typeof loc.pathname === "string" ? loc.pathname : "";
  if (!p || p === "/") return "/";
  return p.endsWith("/") ? p : p.replace(/\/[^/]*$/, "/");
}

export function normalizeAssetPath(rawUrl) {
  if (!rawUrl || typeof rawUrl !== "string") return "";
  let s = rawUrl.trim();
  if (!s || s.startsWith("blob:") || s.startsWith("data:") || s.startsWith("procedural:")) {
    return s;
  }
  try {
    if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(s)) {
      const parsed = new URL(s);
      s = parsed.pathname || "";
    }
  } catch {
  }
  const qIdx = s.indexOf("?");
  if (qIdx >= 0) s = s.slice(0, qIdx);
  const hIdx = s.indexOf("#");
  if (hIdx >= 0) s = s.slice(0, hIdx);

  const baseDir = getAppBasePathname();
  if (baseDir !== "/" && s.startsWith(baseDir)) {
    s = s.slice(baseDir.length);
  }
  s = s.replace(/^(\.\/)+/, "").replace(/^\/+/, "");
  const assetsIdx = s.indexOf("assets/");
  if (assetsIdx > 0) {
    s = s.slice(assetsIdx);
  }
  return s;
}

export function resolveRelativeAssetUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== "string") return "";
  const trimmed = rawUrl.trim();
  if (
    !trimmed ||
    trimmed.startsWith("blob:") ||
    trimmed.startsWith("data:") ||
    trimmed.startsWith("procedural:")
  ) {
    return trimmed;
  }
  const norm = normalizeAssetPath(trimmed);
  if (norm && norm.startsWith("assets/")) {
    return `./${norm}`;
  }
  return trimmed;
}

function inferImageMime(normPath, recMime) {
  if (recMime && typeof recMime === "string" && recMime !== "application/octet-stream") {
    return recMime;
  }
  const lower = String(normPath || "").toLowerCase();
  if (lower.endsWith(".webp")) return "image/webp";
  if (lower.endsWith(".png")) return "image/png";
  if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
  if (lower.endsWith(".svg")) return "image/svg+xml";
  return "application/octet-stream";
}

function extractArrayBuffer(data) {
  if (!data) return null;
  if (data instanceof ArrayBuffer) {
    return data.byteLength > 0 ? data : null;
  }
  if (Object.prototype.toString.call(data) === "[object ArrayBuffer]") {
    return data.byteLength > 0 ? data : null;
  }
  if (
    ArrayBuffer.isView(data) ||
    (data.buffer && typeof data.byteOffset === "number" && typeof data.byteLength === "number")
  ) {
    if (data.byteLength <= 0) return null;
    return data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength);
  }
  return null;
}

export class DeviceAssetStore {
  constructor() {
    this.db = null;
    this._initPromise = null;
    this.manifest = null;
    this.installedHashes = {};
    this.installedBytes = 0;
    this.isNativeBundle = Boolean(
      typeof globalThis.location !== "undefined" &&
        (globalThis.location.protocol === "ebbapp:" || globalThis.location.protocol === "file:")
    );
    this.objectUrlCache = new Map(); // Zero-pinned-Blob invariant: stays empty (`size === 0`)
    this._pendingImageBinds = [];
    this._imageBatchScheduled = false;
    this._installInFlight = null;
    this.telemetry = {
      deviceHits: 0,
      networkFetches: 0,
      bytesReadFromDevice: 0,
      bytesDownloadedToDevice: 0,
      lastInstallError: null,
    };
  }

  get hasIndexedDB() {
    return Boolean(!this.isNativeBundle && typeof globalThis.indexedDB !== "undefined" && globalThis.indexedDB);
  }

  get isServiceWorkerControlled() {
    return Boolean(globalThis.navigator?.serviceWorker?.controller);
  }

  isAssetInstalled(rawUrl) {
    const norm = normalizeAssetPath(rawUrl);
    if (!norm) return false;
    if (this.isNativeBundle) return true;
    return Boolean(
      this.installedHashes &&
        Object.prototype.hasOwnProperty.call(this.installedHashes, norm) &&
        this.installedHashes[norm]
    );
  }

  async init() {
    if (this._initPromise) return this._initPromise;
    this._initPromise = this._doInit();
    return this._initPromise;
  }

  async _doInit() {
    if (this.isNativeBundle || !this.hasIndexedDB) {
      return this.getStatus();
    }

    try {
      if (globalThis.navigator?.storage?.persist) {
        globalThis.navigator.storage.persist().catch(() => {});
      }
    } catch {
    }

    try {
      // The pre-Ebbsworn asset pack is re-downloadable: drop it rather than migrate it.
      for (const legacyDb of LEGACY_DB_NAMES) globalThis.indexedDB?.deleteDatabase?.(legacyDb);
    } catch {}
    try {
      this.db = await new Promise((resolve, reject) => {
        const req = globalThis.indexedDB.open(DB_NAME, DB_VERSION);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(STORE_ASSETS)) {
            db.createObjectStore(STORE_ASSETS, { keyPath: "path" });
          }
          if (!db.objectStoreNames.contains(STORE_BLOBS)) {
            db.createObjectStore(STORE_BLOBS, { keyPath: "path" });
          }
          if (!db.objectStoreNames.contains(STORE_META)) {
            db.createObjectStore(STORE_META, { keyPath: "key" });
          }
        };
        req.onsuccess = () => {
          const db = req.result;
          if (db) {
            db.onversionchange = () => {
              try {
                db.close();
              } catch {
              }
              this.db = null;
              this._initPromise = null;
            };
            db.onclose = () => {
              this.db = null;
              this._initPromise = null;
            };
          }
          resolve(db);
        };
        req.onerror = () => reject(req.error || new Error("IndexedDB open failed"));
      });

      const savedMeta = await this._idbGet(STORE_META, META_KEY);
      if (savedMeta && typeof savedMeta === "object") {
        this.installedHashes =
          savedMeta.installedHashes && typeof savedMeta.installedHashes === "object"
            ? { ...savedMeta.installedHashes }
            : {};
        this.manifest = savedMeta.manifest || null;
      }
    } catch (err) {
      this.db = null;
      this.telemetry.lastInstallError = String(err?.message || err);
    }

    await this.refreshManifest();

    return this.getStatus();
  }

  async refreshManifest() {
    if (typeof globalThis.fetch !== "function") return this.manifest;
    const AbortCtor = globalThis.AbortController;
    const setTimer = globalThis.setTimeout;
    const clearTimer = globalThis.clearTimeout;
    const controller = typeof AbortCtor === "function" ? new AbortCtor() : null;
    let timer = null;

    try {
      const fetchInit = controller
        ? { cache: "no-cache", signal: controller.signal }
        : { cache: "no-cache" };
      const fetchPromise = fetch(MANIFEST_URL, fetchInit);
      fetchPromise.catch(() => {});

      const resp =
        typeof setTimer === "function"
          ? await Promise.race([
              fetchPromise,
              new Promise((_, reject) => {
                timer = setTimer(() => {
                  try {
                    controller?.abort();
                  } catch {
                  }
                  const err = new Error("Manifest fetch timed out");
                  err.name = "AbortError";
                  reject(err);
                }, MANIFEST_FETCH_TIMEOUT_MS);
              }),
            ])
          : await fetchPromise;

      if (resp && resp.ok) {
        const fresh = await resp.json();
        if (fresh && Array.isArray(fresh.files)) {
          this.manifest = fresh;
          await this._saveMeta();
        }
      }
    } catch {
    } finally {
      if (timer !== null && typeof clearTimer === "function") {
        clearTimer(timer);
      }
    }
    this._recomputeInstalledBytes();
    return this.manifest;
  }

  _recomputeInstalledBytes() {
    if (!this.manifest || !Array.isArray(this.manifest.files)) {
      this.installedBytes = 0;
      return;
    }
    let sum = 0;
    for (const f of this.manifest.files) {
      if (this.installedHashes[f.path] === f.hash) {
        sum += f.bytes || 0;
      }
    }
    this.installedBytes = sum;
  }

  getStatus() {
    if (this.isNativeBundle) {
      return {
        supported: true,
        isNativeBundle: true,
        swControlled: this.isServiceWorkerControlled,
        pinnedBlobCount: this.objectUrlCache.size,
        isFullyInstalled: true,
        installedFiles: this.manifest?.totalFiles || 0,
        totalFiles: this.manifest?.totalFiles || 0,
        installedBytes: this.manifest?.totalBytes || 0,
        totalBytes: this.manifest?.totalBytes || 0,
        percent: 100,
        packVersion: this.manifest?.packVersion || "native-bundle",
        deviceHits: this.telemetry.deviceHits,
        networkFetches: this.telemetry.networkFetches,
      };
    }

    const files = this.manifest?.files || [];
    const totalFiles = files.length;
    const totalBytes = this.manifest?.totalBytes || 0;
    let installedFiles = 0;
    let installedBytes = 0;
    for (const f of files) {
      if (this.installedHashes[f.path] === f.hash) {
        installedFiles += 1;
        installedBytes += f.bytes || 0;
      }
    }
    this.installedBytes = installedBytes;
    const isFullyInstalled = totalFiles > 0 && installedFiles === totalFiles;
    const percent = totalBytes > 0 ? Math.min(100, Math.round((installedBytes / totalBytes) * 1000) / 10) : 0;

    return {
      supported: Boolean(this.db),
      isNativeBundle: false,
      swControlled: this.isServiceWorkerControlled,
      pinnedBlobCount: this.objectUrlCache.size,
      isFullyInstalled,
      installedFiles,
      totalFiles,
      installedBytes,
      totalBytes,
      percent,
      packVersion: this.manifest?.packVersion || null,
      deviceHits: this.telemetry.deviceHits,
      networkFetches: this.telemetry.networkFetches,
    };
  }

  resolveAssetUrlSync(rawUrl) {
    const norm = normalizeAssetPath(rawUrl);
    if (norm && this.objectUrlCache.has(norm)) {
      this.telemetry.deviceHits += 1;
      return this.objectUrlCache.get(norm);
    }
    if (norm && this.isServiceWorkerControlled && this.isAssetInstalled(norm)) {
      this.telemetry.deviceHits += 1;
    }
    return resolveRelativeAssetUrl(rawUrl);
  }

  bindImageElement(imgEl, rawUrl) {
    if (!imgEl || !rawUrl) return;
    const norm = normalizeAssetPath(rawUrl);
    imgEl._ebBoundAssetPath = norm;

    const canCreateRevocableBlob =
      typeof Blob !== "undefined" &&
      typeof URL !== "undefined" &&
      typeof URL.createObjectURL === "function" &&
      typeof URL.revokeObjectURL === "function" &&
      typeof imgEl.addEventListener === "function";

    if (
      this.isServiceWorkerControlled ||
      !this.db ||
      !norm ||
      !this.isAssetInstalled(norm) ||
      !canCreateRevocableBlob
    ) {
      imgEl.src = this.resolveAssetUrlSync(rawUrl);
      return;
    }

    this._pendingImageBinds.push({ imgEl, rawUrl, norm });
    if (!this._imageBatchScheduled) {
      this._imageBatchScheduled = true;
      const schedule =
        typeof queueMicrotask === "function"
          ? queueMicrotask
          : (fn) => Promise.resolve().then(fn);
      schedule(() => {
        this._flushImageBindBatch();
      });
    }
  }

  _flushImageBindBatch() {
    const batch = this._pendingImageBinds;
    this._pendingImageBinds = [];
    this._imageBatchScheduled = false;
    if (!batch.length) return;

    if (!this.db || this.isServiceWorkerControlled) {
      for (const item of batch) {
        if (item.imgEl._ebBoundAssetPath === item.norm) {
          item.imgEl.src = this.resolveAssetUrlSync(item.rawUrl);
        }
      }
      return;
    }

    const storeNames = this._getReadableAssetStores();
    if (storeNames.length === 0) {
      for (const item of batch) {
        if (item.imgEl._ebBoundAssetPath === item.norm) {
          item.imgEl.src = resolveRelativeAssetUrl(item.rawUrl);
        }
      }
      return;
    }

    let tx;
    try {
      tx = this.db.transaction(storeNames.length === 1 ? storeNames[0] : storeNames, "readonly");
    } catch {
      for (const item of batch) {
        if (item.imgEl._ebBoundAssetPath === item.norm) {
          item.imgEl.src = resolveRelativeAssetUrl(item.rawUrl);
        }
      }
      return;
    }

    const hasAssets = storeNames.includes(STORE_ASSETS);
    const hasBlobs = storeNames.includes(STORE_BLOBS);

    const byNorm = new Map();
    for (const item of batch) {
      let list = byNorm.get(item.norm);
      if (!list) {
        list = [];
        byNorm.set(item.norm, list);
      }
      list.push(item);
    }

    for (const [norm, targets] of byNorm.entries()) {
      const deliver = (rec) => {
        const ab = rec ? extractArrayBuffer(rec.data) : null;
        if (!ab) {
          for (const t of targets) {
            if (t.imgEl._ebBoundAssetPath === norm) {
              t.imgEl.src = resolveRelativeAssetUrl(t.rawUrl);
            }
          }
          return;
        }
        const mime = inferImageMime(norm, rec.mime);
        for (const t of targets) {
          if (t.imgEl._ebBoundAssetPath !== norm) continue;
          const blobUrl = URL.createObjectURL(new Blob([ab], { type: mime }));
          this.telemetry.deviceHits += 1;
          this.telemetry.bytesReadFromDevice += ab.byteLength;
          let revoked = false;
          const revokeOnce = () => {
            if (revoked) return;
            revoked = true;
            try {
              URL.revokeObjectURL(blobUrl);
            } catch {
            }
          };
          t.imgEl.addEventListener("load", revokeOnce, { once: true });
          t.imgEl.addEventListener("error", revokeOnce, { once: true });
          t.imgEl.src = blobUrl;
        }
      };

      const queryBlobs = () => {
        if (!hasBlobs) {
          deliver(null);
          return;
        }
        try {
          const req = tx.objectStore(STORE_BLOBS).get(norm);
          req.onsuccess = () => deliver(req.result || null);
          req.onerror = () => deliver(null);
        } catch {
          deliver(null);
        }
      };

      if (hasAssets) {
        try {
          const req = tx.objectStore(STORE_ASSETS).get(norm);
          req.onsuccess = () => {
            const res = req.result;
            if (res && extractArrayBuffer(res.data)) {
              deliver(res);
            } else {
              queryBlobs();
            }
          };
          req.onerror = () => queryBlobs();
        } catch {
          queryBlobs();
        }
      } else {
        queryBlobs();
      }
    }
  }

  async fetchArrayBuffer(rawUrl) {
    const norm = normalizeAssetPath(rawUrl);
    if (this.db && norm.startsWith("assets/")) {
      try {
        const rec = await this._idbGetAsset(norm);
        const ab = rec ? extractArrayBuffer(rec.data) : null;
        if (ab) {
          this.telemetry.deviceHits += 1;
          this.telemetry.bytesReadFromDevice += ab.byteLength;
          return ab;
        }
      } catch {
      }
    }

    if (typeof globalThis.fetch !== "function") {
      throw new Error(`fetch unavailable for ${rawUrl}`);
    }
    const fetchUrl = resolveRelativeAssetUrl(rawUrl);
    const resp = await fetch(fetchUrl);
    if (!resp || !resp.ok) {
      throw new Error(`Failed to fetch ${fetchUrl}: HTTP ${resp ? resp.status : 0}`);
    }
    const ab = await resp.arrayBuffer();
    this.telemetry.networkFetches += 1;

    if (this.db && norm.startsWith("assets/") && ab.byteLength > 0) {
      const manifestEntry =
        this.manifest?.files?.find((f) => f.path === norm) || this.manifest?.onDemand?.find((f) => f.path === norm);
      const cloneForStore = ab.slice(0);
      const targetStore = this._getWritableAssetStore();
      this._idbPut(targetStore, {
        path: norm,
        hash: manifestEntry?.hash || " opportunistic",
        bytes: cloneForStore.byteLength,
        mime: manifestEntry?.mime || "application/octet-stream",
        data: cloneForStore,
      })
        .then(() => {
          if (manifestEntry?.hash) {
            this.installedHashes[norm] = manifestEntry.hash;
          }
        })
        .catch(() => {});
    }

    return ab;
  }

  async installFullPack({ concurrency = 4, onProgress = null } = {}) {
    await this.init();
    if (this.isNativeBundle) {
      const st = this.getStatus();
      onProgress?.({ ...st, phase: "COMPLETE", mbPerSec: 0 });
      return st;
    }
    if (!this.db) {
      throw new Error("IndexedDB storage is disabled or unavailable on this browser.");
    }
    if (this._installInFlight) {
      return this._installInFlight;
    }

    this._installInFlight = (async () => {
      try {
        if (!this.manifest || !Array.isArray(this.manifest.files)) {
          await this.refreshManifest();
        }
        const files = this.manifest?.files || [];
        if (files.length === 0) {
          throw new Error("Asset manifest unavailable.");
        }

        const missing = files.filter((f) => this.installedHashes[f.path] !== f.hash);
        const totalFiles = files.length;
        const totalBytes = this.manifest.totalBytes || files.reduce((acc, f) => acc + (f.bytes || 0), 0);
        let installedFiles = totalFiles - missing.length;
        let completedInstalledBytes = files.reduce(
          (acc, f) => acc + (this.installedHashes[f.path] === f.hash ? f.bytes || 0 : 0),
          0
        );

        const workerCount = Math.max(1, Math.min(concurrency, Math.max(1, missing.length)));
        const inFlightByWorker = new Float64Array(workerCount);
        const startTimeMs = Date.now();
        const baselineBytes = completedInstalledBytes;
        let lastProgressEmitMs = 0;

        const emit = (phase, currentFile = "", force = false) => {
          const nowMs = Date.now();
          if (!force && phase === "DOWNLOADING" && nowMs - lastProgressEmitMs < 75) {
            return;
          }
          lastProgressEmitMs = nowMs;
          let inFlightSum = 0;
          for (let i = 0; i < workerCount; i++) inFlightSum += inFlightByWorker[i];
          const liveBytes = Math.min(totalBytes, completedInstalledBytes + inFlightSum);
          const percent = totalBytes > 0 ? Math.min(100, Math.round((liveBytes / totalBytes) * 1000) / 10) : 100;
          const elapsedSec = Math.max(0.15, (nowMs - startTimeMs) * 0.001);
          const deltaMb = Math.max(0, liveBytes - baselineBytes) / (1024 * 1024);
          const mbPerSec = +(deltaMb / elapsedSec).toFixed(1);
          onProgress?.({
            phase,
            currentFile,
            installedFiles,
            totalFiles,
            installedBytes: liveBytes,
            totalBytes,
            percent,
            mbPerSec,
          });
        };

        if (missing.length === 0) {
          emit("COMPLETE", "", true);
          return this.getStatus();
        }

        emit("DOWNLOADING", missing[0]?.path || "", true);

        const fetchStreamingWithRetry = async (entry, workerIdx) => {
          const delays = [250, 650, 1400, 2600];
          let lastErr = null;
          for (let attempt = 0; attempt <= delays.length; attempt++) {
            inFlightByWorker[workerIdx] = 0;
            try {
              const resp = await fetch(resolveRelativeAssetUrl(entry.path));
              if (!resp || !resp.ok) {
                throw new Error(`HTTP ${resp ? resp.status : 0}`);
              }
              if (resp.body && typeof resp.body.getReader === "function") {
                const reader = resp.body.getReader();
                const chunks = [];
                let received = 0;
                while (true) {
                  const { done, value } = await reader.read();
                  if (done) break;
                  if (value && value.byteLength > 0) {
                    chunks.push(value);
                    received += value.byteLength;
                    inFlightByWorker[workerIdx] = entry.bytes ? Math.min(entry.bytes, received) : received;
                    emit("DOWNLOADING", entry.path, false);
                  }
                }
                const joined = new Uint8Array(received);
                let offset = 0;
                for (const c of chunks) {
                  joined.set(c, offset);
                  offset += c.byteLength;
                }
                return joined.buffer;
              }
              const ab = await resp.arrayBuffer();
              inFlightByWorker[workerIdx] = ab.byteLength;
              return ab;
            } catch (err) {
              lastErr = err;
              inFlightByWorker[workerIdx] = 0;
              if (attempt < delays.length) {
                await new Promise((r) => setTimeout(r, delays[attempt]));
              }
            }
          }
          throw lastErr || new Error(`Failed downloading ${entry.path}`);
        };

        let cursor = 0;
        let unsavedCount = 0;
        const targetStore = this._getWritableAssetStore();

        const runWorker = async (workerIdx) => {
          while (cursor < missing.length) {
            const idx = cursor++;
            const entry = missing[idx];
            if (!entry) break;
            let ab = null;
            try {
              ab = await fetchStreamingWithRetry(entry, workerIdx);
            } catch (err) {
              this.telemetry.lastInstallError = `${entry.path}: ${String(err?.message || err)}`;
              inFlightByWorker[workerIdx] = 0;
              continue;
            }
            inFlightByWorker[workerIdx] = 0;

            await this._idbPut(targetStore, {
              path: entry.path,
              hash: entry.hash,
              bytes: ab.byteLength,
              mime: entry.mime || "application/octet-stream",
              data: ab,
            });

            this.installedHashes[entry.path] = entry.hash;
            this.telemetry.bytesDownloadedToDevice += ab.byteLength;
            installedFiles += 1;
            completedInstalledBytes += entry.bytes || ab.byteLength;
            unsavedCount += 1;

            if (unsavedCount >= 10) {
              unsavedCount = 0;
              await this._saveMeta();
            }
            emit("DOWNLOADING", entry.path, true);
          }
        };

        await Promise.all(Array.from({ length: workerCount }, (_, wIdx) => runWorker(wIdx)));
        await this._saveMeta();
        emit("COMPLETE", "", true);
        return this.getStatus();
      } catch (err) {
        this.telemetry.lastInstallError = String(err?.message || err);
        throw err;
      } finally {
        this._installInFlight = null;
      }
    })();

    return this._installInFlight;
  }

  _getReadableAssetStores() {
    if (!this.db || !this.db.objectStoreNames) return [];
    const stores = [];
    if (this.db.objectStoreNames.contains(STORE_ASSETS)) stores.push(STORE_ASSETS);
    if (this.db.objectStoreNames.contains(STORE_BLOBS)) stores.push(STORE_BLOBS);
    return stores;
  }

  _getWritableAssetStore() {
    if (this.db?.objectStoreNames?.contains(STORE_ASSETS)) return STORE_ASSETS;
    return STORE_BLOBS;
  }

  _idbGetAsset(normPath) {
    return new Promise((resolve, reject) => {
      if (!this.db) return resolve(null);
      const stores = this._getReadableAssetStores();
      if (stores.length === 0) return resolve(null);

      const tx = this.db.transaction(stores.length === 1 ? stores[0] : stores, "readonly");
      const hasAssets = stores.includes(STORE_ASSETS);
      const hasBlobs = stores.includes(STORE_BLOBS);

      const queryBlobs = () => {
        if (!hasBlobs) return resolve(null);
        const blobReq = tx.objectStore(STORE_BLOBS).get(normPath);
        blobReq.onsuccess = () => resolve(blobReq.result || null);
        blobReq.onerror = () => reject(blobReq.error);
      };

      if (hasAssets) {
        const assetReq = tx.objectStore(STORE_ASSETS).get(normPath);
        assetReq.onsuccess = () => {
          const hit = assetReq.result;
          if (hit && extractArrayBuffer(hit.data)) {
            resolve(hit);
          } else {
            queryBlobs();
          }
        };
        assetReq.onerror = () => queryBlobs();
      } else {
        queryBlobs();
      }
    });
  }

  async _saveMeta() {
    if (!this.db) return;
    this._recomputeInstalledBytes();
    try {
      await this._idbPut(STORE_META, {
        key: META_KEY,
        packVersion: this.manifest?.packVersion || null,
        installedHashes: this.installedHashes,
        manifest: this.manifest,
        updatedAt: Date.now(),
      });
    } catch {
    }
  }

  _idbGet(storeName, key) {
    return new Promise((resolve, reject) => {
      if (!this.db) return resolve(null);
      const tx = this.db.transaction(storeName, "readonly");
      const req = tx.objectStore(storeName).get(key);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
  }

  _idbPut(storeName, value) {
    return new Promise((resolve, reject) => {
      if (!this.db) return resolve(false);
      const tx = this.db.transaction(storeName, "readwrite");
      tx.objectStore(storeName).put(value);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => reject(tx.error);
    });
  }
}

export const deviceAssetStore = new DeviceAssetStore();
