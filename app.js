// === Konfigurasi IndexedDB untuk Penyimpanan File Asli ===
const DB_NAME = 'CloudBucketStorageDB';
const DB_VERSION = 1;
const ALLOWED_EXTENSIONS = ['pdf', 'docx', 'xlsx', 'jpg', 'jpeg', 'png'];
let db;

// State aplikasi
let state = {
    buckets: [],
    activeBucket: 'bucket-akademik',
    currentPath: '', // '' berarti root bucket, misal 'Data_Mahasiswa/' berarti di dalam folder
    searchQuery: ''
};

// Inisialisasi data default sesuai ketentuan soal UAS
const DEFAULT_BUCKETS = [
    { name: 'bucket-akademik', folders: ['Data_Mahasiswa', 'Data_Nilai', 'Kartu_Rencana_Studi', 'Transkrip_Nilai'] },
    { name: 'bucket-dosen', folders: ['Data_Dosen', 'RPS', 'Materi_Pengajaran'] },
    { name: 'bucket-materi', folders: ['Modul_Kuliah', 'Slide_Presentasi', 'Referensi'] },
    { name: 'bucket-administrasi', folders: ['Surat_Menyurat', 'Keuangan', 'Kalender_Akademik'] },
    { name: 'bucket-arsip', folders: ['Arsip_2024', 'Arsip_2025', 'Arsip_2026'] }
];

function openDB() {
    return new Promise((resolve, reject) => {
        const req = indexedDB.open(DB_NAME, DB_VERSION);
        req.onupgradeneeded = (e) => {
            const database = e.target.result;
            if (!database.objectStoreNames.contains('buckets')) {
                database.createObjectStore('buckets', { keyPath: 'name' });
            }
            if (!database.objectStoreNames.contains('items')) {
                const store = database.createObjectStore('items', { keyPath: 'id', autoIncrement: true });
                store.createIndex('bucket', 'bucket', { unique: false });
            }
        };
        req.onsuccess = (e) => resolve(e.target.result);
        req.onerror = (e) => reject(e.target.error);
    });
}

async function seedDefaultData() {
    const tx = db.transaction(['buckets', 'items'], 'readonly');
    const bucketCount = await new Promise((res, rej) => {
        const r = tx.objectStore('buckets').count();
        r.onsuccess = () => res(r.result);
        r.onerror = () => rej(r.error);
    });

    if (bucketCount === 0) {
        const writeTx = db.transaction(['buckets', 'items'], 'readwrite');
        const bStore = writeTx.objectStore('buckets');
        const iStore = writeTx.objectStore('items');

        DEFAULT_BUCKETS.forEach((b) => {
            bStore.add({ name: b.name, createdAt: Date.now() });
            b.folders.forEach((folderName) => {
                iStore.add({
                    bucket: b.name,
                    path: '',
                    name: folderName,
                    type: 'folder',
                    size: 0,
                    createdAt: Date.now()
                });
            });
        });

        await new Promise((res, rej) => {
            writeTx.oncomplete = () => res();
            writeTx.onerror = () => rej(writeTx.error);
        });
    }
}

async function loadStateAndRender() {
    const tx = db.transaction(['buckets', 'items'], 'readonly');
    const buckets = await new Promise((res, rej) => {
        const r = tx.objectStore('buckets').getAll();
        r.onsuccess = () => res(r.result);
        r.onerror = () => rej(r.error);
    });
    const allItems = await new Promise((res, rej) => {
        const r = tx.objectStore('items').getAll();
        r.onsuccess = () => res(r.result);
        r.onerror = () => rej(r.error);
    });

    state.buckets = buckets;
    if (!buckets.find((b) => b.name === state.activeBucket) && buckets.length > 0) {
        state.activeBucket = buckets[0].name;
        state.currentPath = '';
    }

    renderSidebar(allItems);
    renderMainContent(allItems);
}

function formatBytes(bytes) {
    if (bytes === 0) return '0 B';
    const k = 1024;
    const sizes = ['B', 'KB', 'MB', 'GB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
}

function renderSidebar(allItems) {
    const list = document.getElementById('bucket-list');
    list.innerHTML = '';

    let totalBytes = 0;
    allItems.forEach((item) => {
        if (item.type === 'file') totalBytes += item.size;
    });

    state.buckets.forEach((bucket) => {
        const fileCount = allItems.filter((i) => i.bucket === bucket.name && i.type === 'file').length;
        const li = document.createElement('li');
        li.className = `bucket-item ${bucket.name === state.activeBucket ? 'active' : ''}`;
        li.innerHTML = `<span>${bucket.name}</span><span class="bucket-count">${fileCount}</span>`;
        li.onclick = () => {
            state.activeBucket = bucket.name;
            state.currentPath = '';
            state.searchQuery = '';
            document.getElementById('search-input').value = '';
            loadStateAndRender();
        };
        list.appendChild(li);
    });

    document.getElementById('storage-summary').textContent =
        `Total terpakai: ${formatBytes(totalBytes)} di ${state.buckets.length} bucket`;
}

function renderMainContent(allItems) {
    const activeNameEl = document.getElementById('active-bucket-name');
    const folderPathEl = document.getElementById('folder-path');
    const dropTargetEl = document.getElementById('drop-target-path');
    const backNav = document.getElementById('back-nav');
    const contentArea = document.getElementById('content-area');

    if (state.buckets.length === 0) {
        activeNameEl.textContent = 'Belum ada bucket';
        folderPathEl.textContent = '';
        dropTargetEl.textContent = '/';
        contentArea.innerHTML = '<div class="empty-state">Silakan buat bucket baru terlebih dahulu.</div>';
        return;
    }

    activeNameEl.textContent = state.activeBucket;
    folderPathEl.textContent = state.currentPath ? ` / ${state.currentPath}` : '';
    dropTargetEl.textContent = `${state.activeBucket}/${state.currentPath}`;
    backNav.classList.toggle('hidden', state.currentPath === '');

    let itemsToShow = allItems.filter((item) => item.bucket === state.activeBucket);

    if (state.searchQuery.trim() !== '') {
        const q = state.searchQuery.toLowerCase();
        itemsToShow = itemsToShow.filter((item) => item.name.toLowerCase().includes(q));
    } else {
        itemsToShow = itemsToShow.filter((item) => item.path === state.currentPath);
    }

    itemsToShow.sort((a, b) =>
        a.type === b.type ? a.name.localeCompare(b.name) : a.type === 'folder' ? -1 : 1
    );

    contentArea.innerHTML = '';
    if (itemsToShow.length === 0) {
        contentArea.innerHTML = `<div class="empty-state">${
            state.searchQuery
                ? 'Tidak ada file/folder yang cocok dengan kata kunci.'
                : 'Folder ini kosong. Unggah file atau buat folder baru.'
        }</div>`;
        return;
    }

    itemsToShow.forEach((item) => {
        const card = document.createElement('div');
        card.className = 'item-card';
        const icon = item.type === 'folder' ? '📁' : getFileIcon(item.name);
        const metaText = item.type === 'folder'
            ? (state.searchQuery ? `Folder di /${item.path}` : 'Folder')
            : `${formatBytes(item.size)} ${state.searchQuery ? `• /${item.path}` : ''}`;

        card.innerHTML = `
            <div class="item-info" title="${item.name}">
                <span class="item-icon">${icon}</span>
                <div class="item-details">
                    <div class="item-name">${item.name}</div>
                    <div class="item-meta">${metaText}</div>
                </div>
            </div>
            <div class="item-actions">
                ${item.type === 'file' ? `<button class="action-btn" onclick="downloadFile(${item.id})">Unduh</button>` : ''}
                <button class="action-btn delete" onclick="deleteItem(${item.id})">Hapus</button>
            </div>
        `;

        if (item.type === 'folder') {
            card.querySelector('.item-info').onclick = () => {
                state.currentPath = `${item.path}${item.name}/`;
                state.searchQuery = '';
                document.getElementById('search-input').value = '';
                loadStateAndRender();
            };
        }

        contentArea.appendChild(card);
    });
}

function getFileIcon(filename) {
    const ext = filename.split('.').pop().toLowerCase();
    if (ext === 'pdf') return '📄';
    if (['doc', 'docx'].includes(ext)) return '📝';
    if (['xls', 'xlsx'].includes(ext)) return '📊';
    if (['jpg', 'jpeg', 'png'].includes(ext)) return '🖼️';
    return '📎';
}

function getExtension(filename) {
    return filename.includes('.') ? filename.split('.').pop().toLowerCase() : '';
}

// === Fungsi Upload File (Drag & Drop / Tombol) ===
async function handleFilesUpload(fileList) {
    if (!state.activeBucket) {
        alert('Buat bucket terlebih dahulu!');
        return;
    }

    const files = Array.from(fileList || []);
    if (files.length === 0) return;

    const validFiles = [];
    const rejectedFiles = [];

    files.forEach((file) => {
        if (ALLOWED_EXTENSIONS.includes(getExtension(file.name))) {
            validFiles.push(file);
        } else {
            rejectedFiles.push(file.name);
        }
    });

    if (validFiles.length === 0) {
        alert('Format file tidak didukung. Gunakan PDF, DOCX, XLSX, atau JPG/PNG.');
        return;
    }

    const dropZone = document.getElementById('drop-zone');
    const originalText = dropZone.innerHTML;
    dropZone.innerHTML = `<p>Mengunggah ${validFiles.length} file ke <strong>${state.activeBucket}/${state.currentPath}</strong>...</p>`;

    try {
        const preparedFiles = await Promise.all(
            validFiles.map(async (file) => ({
                bucket: state.activeBucket,
                path: state.currentPath,
                name: file.name,
                type: 'file',
                mimeType: file.type,
                size: file.size,
                data: new Uint8Array(await file.arrayBuffer()),
                createdAt: Date.now()
            }))
        );

        const tx = db.transaction('items', 'readwrite');
        const store = tx.objectStore('items');
        preparedFiles.forEach((record) => store.add(record));

        await new Promise((resolve, reject) => {
            tx.oncomplete = () => resolve();
            tx.onerror = () => reject(tx.error);
            tx.onabort = () => reject(tx.error || new Error('Transaksi unggah dibatalkan.'));
        });

        try {
            await loadStateAndRender();
        } catch (renderErr) {
            console.error('Render ulang gagal:', renderErr);
        }

        if (rejectedFiles.length > 0) {
            alert(
                `${validFiles.length} file berhasil diunggah.\nFile dilewati (format tidak sesuai): ${rejectedFiles.join(', ')}`
            );
        } else {
            alert(`${validFiles.length} file berhasil diunggah ke ${state.activeBucket}/${state.currentPath}`);
        }
    } catch (err) {
        console.error('Gagal mengunggah file:', err);
        alert(`Gagal menyimpan file: ${err?.message || err}`);
    } finally {
        dropZone.innerHTML = originalText;
    }
}

window.downloadFile = async (id) => {
    const tx = db.transaction('items', 'readonly');
    const item = await new Promise((res) => {
        const r = tx.objectStore('items').get(id);
        r.onsuccess = () => res(r.result);
    });
    if (!item || !item.data) return;
    const blob = new Blob([item.data], { type: item.mimeType || 'application/octet-stream' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = item.name;
    a.click();
    URL.revokeObjectURL(url);
};

window.deleteItem = async (id) => {
    if (!confirm('Yakin ingin menghapus item ini?')) return;
    const tx = db.transaction('items', 'readwrite');
    tx.objectStore('items').delete(id);
    tx.oncomplete = () => loadStateAndRender();
};

// === Modal Helper ===
let modalCallback = null;
function openModal(title, placeholder, onConfirm) {
    document.getElementById('modal-title').textContent = title;
    const input = document.getElementById('modal-input');
    input.value = '';
    input.placeholder = placeholder;
    document.getElementById('modal-overlay').classList.remove('hidden');
    input.focus();
    modalCallback = onConfirm;
}

function closeModal() {
    document.getElementById('modal-overlay').classList.add('hidden');
    modalCallback = null;
}

// === Event Listeners ===
document.getElementById('modal-cancel').onclick = closeModal;
document.getElementById('modal-confirm').onclick = () => {
    const val = document.getElementById('modal-input').value.trim();
    if (val && modalCallback) modalCallback(val);
    closeModal();
};

document.getElementById('btn-create-bucket').onclick = () => {
    openModal('Buat Bucket Baru', 'contoh: bucket-keuangan', (name) => {
        const cleanName = name.toLowerCase().replace(/\s+/g, '-');
        const tx = db.transaction('buckets', 'readwrite');
        tx.objectStore('buckets').add({ name: cleanName, createdAt: Date.now() });
        tx.oncomplete = () => {
            state.activeBucket = cleanName;
            state.currentPath = '';
            loadStateAndRender();
        };
        tx.onerror = () => alert('Nama bucket sudah ada!');
    });
};

document.getElementById('btn-create-folder').onclick = () => {
    if (!state.activeBucket) return;
    openModal('Buat Folder Baru', 'contoh: Data_Mahasiswa', (name) => {
        const tx = db.transaction('items', 'readwrite');
        tx.objectStore('items').add({
            bucket: state.activeBucket,
            path: state.currentPath,
            name: name.replace(/\//g, ''),
            type: 'folder',
            size: 0,
            createdAt: Date.now()
        });
        tx.oncomplete = () => loadStateAndRender();
    });
};

document.getElementById('btn-delete-bucket').onclick = async () => {
    if (!state.activeBucket) return;
    if (!confirm(`Hapus bucket "${state.activeBucket}" beserta seluruh isinya?`)) return;
    const tx = db.transaction(['buckets', 'items'], 'readwrite');
    tx.objectStore('buckets').delete(state.activeBucket);
    const idx = tx.objectStore('items').index('bucket');
    const req = idx.getAllKeys(state.activeBucket);
    req.onsuccess = () => {
        req.result.forEach((key) => tx.objectStore('items').delete(key));
    };
    tx.oncomplete = () => {
        state.activeBucket = '';
        state.currentPath = '';
        loadStateAndRender();
    };
};

document.getElementById('btn-go-back').onclick = () => {
    const parts = state.currentPath.split('/').filter(Boolean);
    parts.pop();
    state.currentPath = parts.length ? parts.join('/') + '/' : '';
    loadStateAndRender();
};

document.getElementById('search-input').oninput = (e) => {
    state.searchQuery = e.target.value;
    loadStateAndRender();
};

document.getElementById('file-upload').onchange = (e) => {
    handleFilesUpload(e.target.files);
    e.target.value = '';
};

// Drag & Drop Events
const dropZone = document.getElementById('drop-zone');
['dragenter', 'dragover'].forEach((evt) => {
    dropZone.addEventListener(evt, (e) => {
        e.preventDefault();
        dropZone.classList.add('dragover');
    });
});
['dragleave', 'drop'].forEach((evt) => {
    dropZone.addEventListener(evt, (e) => {
        e.preventDefault();
        dropZone.classList.remove('dragover');
    });
});
dropZone.addEventListener('drop', (e) => {
    handleFilesUpload(e.dataTransfer.files);
});

// Start App
(async () => {
    db = await openDB();
    await seedDefaultData();
    await loadStateAndRender();
})();