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

loadStats();
loadItems('photos');

navBtns.forEach(btn => {
  btn.addEventListener('click', () => {
    navBtns.forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    currentType = btn.dataset.type;
    const label = currentType.charAt(0).toUpperCase() + currentType.slice(1);
    uploadCompartment.textContent = label;
    galleryCompartment.textContent = label;
    loadItems(currentType);
  });
});

uploadForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const file = fileInput.files[0];
  if (!file) return;

  uploadBtn.disabled = true;
  uploadBtn.textContent = 'Uploading...';
  uploadMessage.textContent = '';

  const formData = new FormData();
  formData.append('file', file);
async function loadStats() {
  try {
    const response = await fetch(`${API_BASE}/api/stats`);
    const stats = await response.json();
    const parts = Object.entries(stats).map(([type, data]) =>
      type + ': ' + data.count
    );
    statsEl.textContent = parts.join('  |  ');
  } catch (err) {
    console.error('Failed to load stats:', err);
  }
}

async function loadItems(type) {
  gallery.innerHTML = '<div class="empty-state">Loading...</div>';
  try {
    const response = await fetch(`${API_BASE}/api/items/${type}`);
    const items = await response.json();
    renderGallery(items, type);
  } catch (err) {
    gallery.innerHTML = '<div class="empty-state">Failed to load items.</div>';
    console.error(err);
  }
}

function renderGallery(items, type) {
  gallery.innerHTML = '';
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
      mediaHtml = '<img src="' + item.url + '" alt="' + item.original_name + '" class="gallery-item-photo" loading="lazy">';
    } else if (type === 'music') {
      mediaHtml = '<audio controls><source src="' + item.url + '" type="' + item.mime_type + '">Your browser does not support audio.</audio>';
    } else if (type === 'books') {
      mediaHtml = '<div class="book-thumbnail">📖</div>';
    }

    itemEl.innerHTML = mediaHtml +
      '<div class="gallery-item-info">' +
      '<h3>' + escapeHtml(item.original_name) + '</h3>' +
      '<p>' + formatBytes(item.size) + '</p>' +
      (item.description ? '<p class="description">' + escapeHtml(item.description) + '</p>' : '') +
      '<button class="btn-danger" onclick="event.stopPropagation(); deleteItem(' + item.id + ', \'' + type + '\')">Delete</button>' +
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
    '<h2>' + escapeHtml(item.original_name) + '</h2>' +
    '<p><strong>Type:</strong> ' + type + '</p>' +
    '<p><strong>Size:</strong> ' + formatBytes(item.size) + '</p>' +
    '<p><strong>Uploaded:</strong> ' + new Date(item.upload_date).toLocaleDateString() + '</p>' +
    (item.description ? '<p><strong>Description:</strong> ' + escapeHtml(item.description) + '</p>' : '');

  if (type === 'photos') {
    content += '<img src="' + item.url + '" alt="' + escapeHtml(item.original_name) + '">';
  } else if (type === 'music') {
    content += '<audio controls><source src="' + item.url + '" type="' + item.mime_type + '">Your browser does not support audio.</audio>';
  } else if (type === 'books') {
    content += '<a href="' + item.url + '" download="' + escapeHtml(item.original_name) + '" class="download-btn">Download Book</a>';
  }

  content += '<br><button class="btn-danger" onclick="deleteItem(' + item.id + ', \'' + type + '\')">Delete Item</button>';

  modalBody.innerHTML = content;
  modal.style.display = 'block';
}

closeBtn.onclick = () => { modal.style.display = 'none'; };

window.onclick = (e) => {
  if (e.target === modal) {
    modal.style.display = 'none';
  }
};

async function deleteItem(id, type) {
  if (!confirm('Are you sure you want to delete this item?')) return;
  try {
    const response = await fetch(`${API_BASE}/api/items/${type}/${id}`, {
      method: 'DELETE'
    });
    if (response.ok) {
      loadItems(type);
      loadStats();
      modal.style.display = 'none';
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
  formData.append('description', fileDescription.value);

  try {
    const response = await fetch(`${API_BASE}/api/upload/${currentType}`, {
      method: 'POST',
      body: formData
    });

    if (response.ok) {
      uploadMessage.style.color = '#16a34a';
      uploadMessage.textContent = 'Uploaded successfully!';
      uploadForm.reset();
      loadItems(currentType);
      loadStats();
    } else {
      const error = await response.json();
      uploadMessage.style.color = '#ef4444';
      uploadMessage.textContent = error.error || 'Upload failed';
    }
  } catch (err) {
    uploadMessage.style.color = '#ef4444';
    uploadMessage.textContent = 'Upload failed: ' + err.message;
  } finally {
    uploadBtn.disabled = false;
    uploadBtn.textContent = 'Upload';
  }
});