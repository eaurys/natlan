const API_BASE = '';
let currentType = 'photos';

const navBtns = document.querySelectorAll('.nav-btn');
const uploadForm = document.getElementById('upload-form');
const fileInput = document.getElementById('file-input');
const fileDescription = document.getElementById('file-description');
const uploadBtn = document.getElementById('upload-btn');
const uploadMessage = document.getElementById('upload-message');
const uploadCompartment = document.getElementById('upload-compartment');
const galleryCompartment = document.getElementById('gallery-compartment');
const gallery = document.getElementById('gallery');
const statsEl = document.getElementById('header-stats');
const modal = document.getElementById('modal');
const closeBtn = document.querySelector('.modal-close');
const modalBody = document.getElementById('modal-body');
const itemCount = document.getElementById('item-count');
const fileInputWrapper = document.querySelector('.file-input-wrapper');
const fileInputTitle = document.querySelector('.file-input-title');
const fileInputText = document.querySelector('.file-input-text');

const compartmentConfig = {
  photos: {
    label: 'Photos',
    accept: 'image/jpeg,image/png,image/gif,image/webp,image/svg+xml'
  },
  books: {
    label: 'Books',
    accept: '.pdf,.epub,.mobi,.azw3,.txt,application/pdf'
  },
  music: {
    label: 'Music',
    accept: '.mp3,.wav,.ogg,.flac,.aac,.m4a,audio/*'
  }
};

loadStats();
loadItems('photos');

navBtns.forEach(btn => {
  btn.addEventListener('click', () => {
    navBtns.forEach(b => b.classList.remove('active'));
    navBtns.forEach(b => b.removeAttribute('aria-current'));
    btn.classList.add('active');
    btn.setAttribute('aria-current', 'page');
    currentType = btn.dataset.type;
    const label = currentType.charAt(0).toUpperCase() + currentType.slice(1);
    uploadCompartment.textContent = label;
    galleryCompartment.textContent = label;
    fileInput.value = '';
    fileInput.accept = compartmentConfig[currentType].accept;
    fileInputTitle.textContent = 'Choose a file';
    fileInputText.textContent = 'or drag and drop here';
    uploadBtn.disabled = true;
    uploadMessage.textContent = '';
    uploadMessage.className = 'message';
    loadItems(currentType);
  });
});

fileInput.addEventListener('change', updateSelectedFile);

['dragenter', 'dragover'].forEach(eventName => {
  fileInputWrapper.addEventListener(eventName, event => {
    event.preventDefault();
    fileInputWrapper.classList.add('dragging');
  });
});

['dragleave', 'drop'].forEach(eventName => {
  fileInputWrapper.addEventListener(eventName, event => {
    event.preventDefault();
    fileInputWrapper.classList.remove('dragging');
  });
});

fileInputWrapper.addEventListener('drop', event => {
  if (!event.dataTransfer.files.length) return;
  if (typeof DataTransfer !== 'undefined') {
    const transfer = new DataTransfer();
    Array.from(event.dataTransfer.files).forEach(file => transfer.items.add(file));
    fileInput.files = transfer.files;
  }
  updateSelectedFile();
});

function updateSelectedFile() {
  const file = fileInput.files[0];
  uploadBtn.disabled = !file;
  if (!file) {
    fileInputTitle.textContent = 'Choose a file';
    fileInputText.textContent = 'or drag and drop here';
    return;
  }
  fileInputTitle.textContent = file.name;
  fileInputText.textContent = formatBytes(file.size);
  uploadMessage.textContent = '';
  uploadMessage.className = 'message';
}

uploadForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const file = fileInput.files[0];
  if (!file) return;

  uploadBtn.disabled = true;
  uploadBtn.textContent = 'Uploading...';
  uploadMessage.textContent = '';

  const formData = new FormData();
  formData.append('file', file);
  formData.append('description', fileDescription.value);

  try {
    const response = await fetch(`${API_BASE}/api/upload/${currentType}`, {
      method: 'POST',
      body: formData
    });

    if (response.ok) {
      uploadMessage.className = 'message success';
      uploadMessage.textContent = 'Uploaded successfully!';
      uploadForm.reset();
      fileInputTitle.textContent = 'Choose a file';
      fileInputText.textContent = 'or drag and drop here';
      uploadBtn.disabled = true;
      loadItems(currentType);
      loadStats();
    } else {
      const error = await response.json();
      uploadMessage.className = 'message error';
      uploadMessage.textContent = error.error || 'Upload failed';
    }
  } catch (err) {
    uploadMessage.className = 'message error';
    uploadMessage.textContent = 'Upload failed: ' + err.message;
  } finally {
    uploadBtn.disabled = !fileInput.files[0];
    uploadBtn.textContent = 'Upload';
  }
});

async function loadStats() {
  try {
    const response = await fetch(`${API_BASE}/api/stats`);
    if (!response.ok) throw new Error('Could not load library stats');
    const stats = await response.json();
    const parts = Object.entries(stats).map(([type, data]) =>
      `${compartmentConfig[type]?.label || type}: ${data.count}`
    );
    statsEl.textContent = parts.join('  |  ');
  } catch (err) {
    console.error('Failed to load stats:', err);
  }
}

async function loadItems(type) {
  gallery.innerHTML = '<div class="empty-state">Loading...</div>';
  itemCount.textContent = '';
  try {
    const response = await fetch(`${API_BASE}/api/items/${type}`);
    if (!response.ok) throw new Error('Could not load items');
    const items = await response.json();
    if (type === currentType) renderGallery(items, type);
  } catch (err) {
    gallery.innerHTML = '<div class="empty-state">Failed to load items.</div>';
    console.error(err);
  }
}

function renderGallery(items, type) {
  gallery.innerHTML = '';
  itemCount.textContent = `${items.length} ${items.length === 1 ? 'item' : 'items'}`;
  if (items.length === 0) {
    gallery.innerHTML = '<div class="empty-state"><p>No items yet. Upload your first file!</p></div>';
    return;
  }
  items.forEach(item => {
    const itemEl = document.createElement('div');
    itemEl.className = 'gallery-item';
    itemEl.onclick = () => openModal(item, type);

    let mediaHtml = '';
    if (type === 'photos') {
      mediaHtml = '<img src="' + escapeHtml(item.url) + '" alt="' + escapeHtml(item.original_name) + '" class="gallery-item-photo" loading="lazy">';
    } else if (type === 'music') {
      mediaHtml = '<div class="music-thumbnail" aria-hidden="true">&#9835;</div>';
    } else if (type === 'books') {
      mediaHtml = '<div class="book-thumbnail" aria-hidden="true">&#128214;</div>';
    }

    itemEl.innerHTML = mediaHtml +
      '<div class="gallery-item-info">' +
      '<h3>' + escapeHtml(item.original_name) + '</h3>' +
      '<p>' + formatBytes(item.size) + '</p>' +
      (item.description ? '<p class="description">' + escapeHtml(item.description) + '</p>' : '') +
      '<div class="card-actions"><button class="btn-danger" onclick="event.stopPropagation(); deleteItem(' + item.id + ', \'' + type + '\')">Delete</button></div>' +
      '</div>';

    gallery.appendChild(itemEl);
  });
}

function escapeHtml(text) {
  if (!text) return '';
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}

function openModal(item, type) {
  modalBody.innerHTML = '';

  let content =
    '<h2 id="modal-title">' + escapeHtml(item.original_name) + '</h2>' +
    '<p><strong>Type:</strong> ' + type + '</p>' +
    '<p><strong>Size:</strong> ' + formatBytes(item.size) + '</p>' +
    '<p><strong>Uploaded:</strong> ' + new Date(item.upload_date).toLocaleDateString() + '</p>' +
    (item.description ? '<p><strong>Description:</strong> ' + escapeHtml(item.description) + '</p>' : '');

  if (type === 'photos') {
    content += '<img src="' + escapeHtml(item.url) + '" alt="' + escapeHtml(item.original_name) + '">';
  } else if (type === 'music') {
    content += '<audio controls><source src="' + escapeHtml(item.url) + '" type="' + escapeHtml(item.mime_type) + '">Your browser does not support audio.</audio>';
  } else if (type === 'books') {
    content += '<a href="' + escapeHtml(item.url) + '" download="' + escapeHtml(item.original_name) + '" class="download-btn">Download Book</a>';
  }

  content += '<br><button class="btn-danger" onclick="deleteItem(' + item.id + ', \'' + type + '\')">Delete Item</button>';

  modalBody.innerHTML = content;
  modal.classList.add('open');
  closeBtn.focus();
}

closeBtn.onclick = () => {
  modal.classList.remove('open');
};

window.onclick = (e) => {
  if (e.target === modal) {
    modal.classList.remove('open');
  }
};

document.addEventListener('keydown', event => {
  if (event.key === 'Escape') modal.classList.remove('open');
});

async function deleteItem(id, type) {
  if (!confirm('Are you sure you want to delete this item?')) return;
  try {
    const response = await fetch(`${API_BASE}/api/items/${type}/${id}`, {
      method: 'DELETE'
    });
    if (response.ok) {
      loadItems(type);
      loadStats();
      modal.classList.remove('open');
    } else {
      alert('Failed to delete item');
    }
  } catch (err) {
    alert('Error: ' + err.message);
  }
}

function formatBytes(bytes, decimals = 2) {
  if (bytes === 0) return '0 Bytes';
  const k = 1024;
  const dm = decimals < 0 ? 0 : decimals;
  const sizes = ['Bytes', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(dm)) + ' ' + sizes[i];
}