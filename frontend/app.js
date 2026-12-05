const API_BASE = '';
const PREFERENCES_KEY = 'natlan.preferences.v1';
const DEFAULT_PREFERENCES = {
  colorMode: 'system',
  appearance: 'classic',
  fontFamily: 'system',
  fontSize: 16,
  colors: { accent: null, background: null, surface: null, text: null },
  navDensity: 'comfortable',
  showCounts: true,
  controlSize: 'standard',
  galleryDensity: 'standard',
  defaultCompartment: 'photos',
  defaultSort: 'newest',
  showDescriptions: true,
  showStats: true,
  reduceMotion: false,
  privacyMode: false
};
let preferences = loadPreferences();
let currentType = preferences.defaultCompartment;
let currentUser = '';
let currentRole = 'owner';
let viewerAccessEnabled = false;
let signupEnabled = false;
let currentItems = [];
let selectedUploadFiles = [];
let favoritesOnly = false;
let selectedItemIds = new Set();
let visibleItems = [];

const navBtns = document.querySelectorAll('.nav-btn');
const uploadForm = document.getElementById('upload-form');
const fileInput = document.getElementById('file-input');
const fileDescription = document.getElementById('file-description');
const fileTags = document.getElementById('file-tags');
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
const searchInput = document.getElementById('search-input');
const sortSelect = document.getElementById('sort-select');
const authScreen = document.getElementById('auth-screen');
const appShell = document.getElementById('app-shell');
const libraryNav = document.getElementById('library-nav');
const accountActions = document.getElementById('account-actions');
const loginForm = document.getElementById('login-form');
const signupForm = document.getElementById('signup-form');
const signupToggle = document.getElementById('signup-toggle');
const signupBack = document.getElementById('signup-back');
const viewerLoginForm = document.getElementById('viewer-login-form');
const viewerLoginToggle = document.getElementById('viewer-login-toggle');
const setupForm = document.getElementById('setup-form');
const favoritesFilter = document.getElementById('favorites-filter');
const selectionToolbar = document.getElementById('selection-toolbar');
const selectionCount = document.getElementById('selection-count');
const selectAllButton = document.getElementById('select-all-btn');
const clearSelectionButton = document.getElementById('clear-selection-btn');
const bulkDeleteButton = document.getElementById('bulk-delete-btn');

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

initialize();

async function initialize() {
  applyPreferences();
  watchSystemColorScheme();
  sortSelect.value = preferences.defaultSort;
  setActiveNav(currentType);
  try {
    const status = await api('/api/auth/status');
    if (status.setupRequired) {
      if (status.setupCode) document.getElementById('setup-code').value = status.setupCode;
      showAuth(true);
      return;
    }
    viewerAccessEnabled = Boolean(status.viewerEnabled);
    signupEnabled = Boolean(status.signupEnabled);
    if (status.username) {
      showLibrary(status.username, status.role);
      return;
    }
    showAuth(false);
  } catch (error) {
    showAuth(false, `Can't connect to Natlan: ${error.message}`);
  }
}

function loadPreferences() {
  const defaults = {
    ...DEFAULT_PREFERENCES,
    colors: { ...DEFAULT_PREFERENCES.colors }
  };
  try {
    const saved = JSON.parse(localStorage.getItem(PREFERENCES_KEY) || 'null');
    if (!saved || typeof saved !== 'object') return defaults;
    const value = { ...defaults, ...saved, colors: { ...defaults.colors, ...saved.colors } };
    if (!['system', 'light', 'dark'].includes(value.colorMode)) value.colorMode = defaults.colorMode;
    if (!['classic', 'liquid-glass', 'colored-glass'].includes(value.appearance)) value.appearance = defaults.appearance;
    if (!['system', 'serif', 'monospace'].includes(value.fontFamily)) value.fontFamily = defaults.fontFamily;
    if (![14, 16, 18, 20].includes(Number(value.fontSize))) value.fontSize = defaults.fontSize;
    if (!['comfortable', 'compact'].includes(value.navDensity)) value.navDensity = defaults.navDensity;
    if (!['standard', 'large'].includes(value.controlSize)) value.controlSize = defaults.controlSize;
    if (!['compact', 'standard', 'spacious'].includes(value.galleryDensity)) value.galleryDensity = defaults.galleryDensity;
    if (!['photos', 'books', 'music'].includes(value.defaultCompartment)) value.defaultCompartment = defaults.defaultCompartment;
    if (!['newest', 'oldest', 'name-asc', 'name-desc', 'largest'].includes(value.defaultSort)) value.defaultSort = defaults.defaultSort;
    ['accent', 'background', 'surface', 'text'].forEach(key => {
      if (typeof value.colors[key] !== 'string' || !/^#[0-9a-f]{6}$/i.test(value.colors[key])) value.colors[key] = null;
    });
    ['showCounts', 'showDescriptions', 'showStats', 'reduceMotion', 'privacyMode'].forEach(key => {
      value[key] = Boolean(value[key]);
    });
    value.fontSize = Number(value.fontSize);
    return value;
  } catch (error) {
    console.warn('Could not load Natlan appearance preferences:', error);
    return defaults;
  }
}

function applyPreferences() {
  const root = document.documentElement;
  root.dataset.colorMode = preferences.colorMode;
  root.dataset.colorScheme = preferences.colorMode === 'system'
    ? (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')
    : preferences.colorMode;
  root.dataset.appearance = preferences.appearance;
  root.dataset.fontFamily = preferences.fontFamily;
  root.dataset.navDensity = preferences.navDensity;
  root.dataset.showCounts = String(preferences.showCounts);
  root.dataset.controlSize = preferences.controlSize;
  root.dataset.galleryDensity = preferences.galleryDensity;
  root.dataset.showDescriptions = String(preferences.showDescriptions);
  root.dataset.showStats = String(preferences.showStats);
  root.dataset.reduceMotion = String(preferences.reduceMotion);
  const privacyShield = document.getElementById('privacy-shield');
  if (privacyShield) privacyShield.hidden = !preferences.privacyMode;
  root.style.setProperty('--font-size', `${preferences.fontSize}px`);
  const colorProperties = {
    accent: '--primary',
    background: '--bg',
    surface: '--surface',
    text: '--text'
  };
  Object.entries(colorProperties).forEach(([key, property]) => {
    if (preferences.colors[key]) root.style.setProperty(property, preferences.colors[key]);
    else root.style.removeProperty(property);
  });
  const themeColor = getComputedStyle(root).getPropertyValue('--bg').trim();
  document.querySelector('meta[name="theme-color"]').setAttribute('content', themeColor);
}

function setActiveNav(type) {
  navBtns.forEach(button => {
    const active = button.dataset.type === type;
    button.classList.toggle('active', active);
    if (active) button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
  });
}

function watchSystemColorScheme() {
  const query = window.matchMedia('(prefers-color-scheme: dark)');
  const update = () => {
    if (preferences.colorMode !== 'system') return;
    applyPreferences();
    if (document.getElementById('customization-form')) syncCustomizationForm();
  };
  if (query.addEventListener) query.addEventListener('change', update);
  else query.addListener(update);
}

async function api(url, options = {}) {
  const response = await fetch(`${API_BASE}${url}`, {
    credentials: 'same-origin',
    ...options,
    headers: {
      ...(options.body && !(options.body instanceof FormData) ? { 'Content-Type': 'application/json' } : {}),
      ...options.headers
    }
  });
  let result = {};
  try {
    result = await response.json();
  } catch (error) {
    if (response.ok) throw new Error('The server returned an invalid response');
  }
  if (!response.ok) {
    const requestError = new Error(result.error || `Request failed (${response.status})`);
    requestError.status = response.status;
    if (response.status === 401 && !['/api/auth/status', '/api/auth/login', '/api/auth/setup', '/api/auth/signup', '/api/auth/viewer'].includes(url)) {
      showAuth(false, 'Your session expired. Please sign in again.');
    }
    throw requestError;
  }
  return result;
}

function showAuth(setupRequired, errorMessage = '') {
  currentUser = '';
  currentRole = 'owner';
  authScreen.hidden = false;
  appShell.hidden = true;
  libraryNav.hidden = true;
  accountActions.hidden = true;
  document.getElementById('header-stats').hidden = true;
  loginForm.hidden = setupRequired;
  signupForm.hidden = true;
  signupToggle.hidden = setupRequired || !signupEnabled;
  signupBack.hidden = true;
  viewerLoginForm.hidden = true;
  viewerLoginToggle.hidden = setupRequired || !viewerAccessEnabled;
  setupForm.hidden = !setupRequired;
  document.getElementById('auth-title').textContent = setupRequired ? 'Set up your library' : 'Welcome back';
  document.getElementById('auth-description').textContent = setupRequired
    ? 'Create an account to secure your private media library.'
    : 'Sign in to browse and manage your library.';
  if (errorMessage) {
    const target = setupRequired ? document.getElementById('setup-message') : document.getElementById('login-message');
    target.textContent = errorMessage;
    target.className = 'message error';
  }
}

function showLibrary(username, role = 'owner') {
  currentUser = username;
  currentRole = role;
  currentType = preferences.defaultCompartment;
  authScreen.hidden = true;
  appShell.hidden = false;
  libraryNav.hidden = false;
  accountActions.hidden = false;
  statsEl.hidden = false;
  document.getElementById('signed-in-user').textContent = username;
  document.getElementById('view-only-badge').hidden = role !== 'viewer';
  document.getElementById('account-btn').hidden = role !== 'owner';
  document.getElementById('upload-section').hidden = role !== 'owner';
  const label = compartmentConfig[currentType].label;
  uploadCompartment.textContent = label;
  galleryCompartment.textContent = label;
  fileInput.accept = compartmentConfig[currentType].accept;
  sortSelect.value = preferences.defaultSort;
  setActiveNav(currentType);
  if (role === 'viewer') selectedItemIds.clear();
  loadStats();
  loadItems(currentType);
}

loginForm.addEventListener('submit', async event => {
  event.preventDefault();
  const button = loginForm.querySelector('button[type="submit"]');
  const message = document.getElementById('login-message');
  setFormBusy(button, true, 'Signing in…');
  setMessage(message, '');
  try {
    const user = await api('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({
        username: document.getElementById('login-username').value,
        password: document.getElementById('login-password').value
      })
    });
    loginForm.reset();
    showLibrary(user.username, user.role);
  } catch (error) {
    setMessage(message, error.message, 'error');
  } finally {
    setFormBusy(button, false, 'Sign in');
  }
});

viewerLoginToggle.addEventListener('click', () => {
  signupForm.hidden = true;
  signupToggle.hidden = true;
  signupBack.hidden = true;
  loginForm.hidden = true;
  viewerLoginToggle.hidden = true;
  viewerLoginForm.hidden = false;
  document.getElementById('viewer-code-input').focus();
});

document.getElementById('viewer-login-back').addEventListener('click', () => {
  viewerLoginForm.reset();
  viewerLoginForm.hidden = true;
  loginForm.hidden = false;
  signupToggle.hidden = !signupEnabled;
  viewerLoginToggle.hidden = !viewerAccessEnabled;
  document.getElementById('login-username').focus();
});

signupToggle.addEventListener('click', () => {
  loginForm.hidden = true;
  signupToggle.hidden = true;
  viewerLoginToggle.hidden = true;
  signupForm.hidden = false;
  signupBack.hidden = false;
  document.getElementById('signup-username').focus();
});

signupBack.addEventListener('click', () => {
  signupForm.reset();
  signupForm.hidden = true;
  signupBack.hidden = true;
  loginForm.hidden = false;
  signupToggle.hidden = !signupEnabled;
  viewerLoginToggle.hidden = !viewerAccessEnabled;
  document.getElementById('login-username').focus();
});

viewerLoginForm.addEventListener('submit', async event => {
  event.preventDefault();
  const button = viewerLoginForm.querySelector('button[type="submit"]');
  const message = document.getElementById('viewer-login-message');
  setFormBusy(button, true, 'Checking code…');
  setMessage(message, '');
  try {
    const user = await api('/api/auth/viewer', {
      method: 'POST',
      body: JSON.stringify({ code: document.getElementById('viewer-code-input').value })
    });
    viewerLoginForm.reset();
    showLibrary(user.username, user.role);
  } catch (error) {
    setMessage(message, error.message, 'error');
  } finally {
    setFormBusy(button, false, 'View library');
  }
});

setupForm.addEventListener('submit', async event => {
  event.preventDefault();
  const button = setupForm.querySelector('button[type="submit"]');
  const message = document.getElementById('setup-message');
  const password = document.getElementById('setup-password').value;
  if (password !== document.getElementById('setup-confirm-password').value) {
    setMessage(message, 'Passwords do not match', 'error');
    return;
  }
  setFormBusy(button, true, 'Creating account…');
  setMessage(message, '');
  try {
    const user = await api('/api/auth/setup', {
      method: 'POST',
      body: JSON.stringify({
        username: document.getElementById('setup-username').value,
        password,
        setupCode: document.getElementById('setup-code').value
      })
    });
    setupForm.reset();
    showLibrary(user.username, user.role);
  } catch (error) {
    setMessage(message, error.message, 'error');
  } finally {
    setFormBusy(button, false, 'Create account');
  }
});

signupForm.addEventListener('submit', async event => {
  event.preventDefault();
  const button = signupForm.querySelector('button[type="submit"]');
  const message = document.getElementById('signup-message');
  const password = document.getElementById('signup-password').value;
  if (password !== document.getElementById('signup-confirm-password').value) {
    setMessage(message, 'Passwords do not match', 'error');
    return;
  }
  setFormBusy(button, true, 'Creating account…');
  setMessage(message, '');
  try {
    const user = await api('/api/auth/signup', {
      method: 'POST',
      body: JSON.stringify({
        username: document.getElementById('signup-username').value,
        password
      })
    });
    signupForm.reset();
    showLibrary(user.username, user.role);
  } catch (error) {
    setMessage(message, error.message, 'error');
  } finally {
    setFormBusy(button, false, 'Create account');
  }
});

document.getElementById('logout-btn').addEventListener('click', async () => {
  try {
    await api('/api/auth/logout', { method: 'POST' });
  } catch (error) {
    console.error('Sign out failed:', error);
  }
  showAuth(false);
});

document.getElementById('account-btn').addEventListener('click', openAccountSettings);
document.getElementById('settings-btn').addEventListener('click', openSettings);
document.getElementById('privacy-resume-btn').addEventListener('click', () => {
  preferences.privacyMode = false;
  applyPreferences();
  const privacyToggle = document.getElementById('privacy-mode-toggle');
  if (privacyToggle) privacyToggle.checked = false;
  showPreferenceSaveResult('advanced-settings-message');
});

document.addEventListener('keydown', event => {
  if (event.ctrlKey && event.shiftKey && event.key.toLowerCase() === 'p') {
    event.preventDefault();
    preferences.privacyMode = !preferences.privacyMode;
    applyPreferences();
    const privacyToggle = document.getElementById('privacy-mode-toggle');
    if (privacyToggle) privacyToggle.checked = preferences.privacyMode;
    showPreferenceSaveResult('advanced-settings-message');
  }
});

navBtns.forEach(btn => {
  btn.addEventListener('click', () => {
    navBtns.forEach(navBtn => navBtn.classList.remove('active'));
    navBtns.forEach(navBtn => navBtn.removeAttribute('aria-current'));
    btn.classList.add('active');
    btn.setAttribute('aria-current', 'page');
    currentType = btn.dataset.type;
    const label = compartmentConfig[currentType].label;
    selectedItemIds.clear();
    updateSelectionToolbar();
    uploadCompartment.textContent = label;
    galleryCompartment.textContent = label;
    fileInput.value = '';
    selectedUploadFiles = [];
    fileInput.accept = compartmentConfig[currentType].accept;
    updateSelectedFiles();
    setMessage(uploadMessage, '');
    loadItems(currentType);
  });
});

fileInput.addEventListener('change', () => {
  acceptFiles(Array.from(fileInput.files));
});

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
  acceptFiles(Array.from(event.dataTransfer.files));
});

function acceptFiles(files) {
  selectedUploadFiles = files;
  updateSelectedFiles();
}

function updateSelectedFiles() {
  uploadBtn.disabled = selectedUploadFiles.length === 0;
  if (!selectedUploadFiles.length) {
    fileInputTitle.textContent = 'Choose files';
    fileInputText.textContent = 'or drop any number of files here · 100 MB max per file';
    return;
  }
  const totalSize = selectedUploadFiles.reduce((sum, file) => sum + file.size, 0);
  fileInputTitle.textContent = selectedUploadFiles.length === 1
    ? selectedUploadFiles[0].name
    : `${selectedUploadFiles.length} files selected`;
  fileInputText.textContent = `${formatBytes(totalSize)} total`;
  setMessage(uploadMessage, '');
}

uploadForm.addEventListener('submit', async event => {
  event.preventDefault();
  if (!selectedUploadFiles.length) return;

  const files = selectedUploadFiles.slice();
  setFormBusy(uploadBtn, true, files.length > 1 ? `Uploading ${files.length} files…` : 'Uploading…');
  setMessage(uploadMessage, '');

  let uploadedCount = 0;
  try {
    while (uploadedCount < files.length) {
      const chunk = files.slice(uploadedCount, uploadedCount + 10);
      const formData = new FormData();
      chunk.forEach(file => formData.append(chunk.length > 1 ? 'files' : 'file', file));
      formData.append('description', fileDescription.value);
      formData.append('tags', fileTags.value);
      const endpoint = chunk.length > 1 ? `/api/upload/${currentType}/batch` : `/api/upload/${currentType}`;
      await api(endpoint, { method: 'POST', body: formData });
      uploadedCount += chunk.length;
      if (uploadedCount < files.length) {
        setFormBusy(uploadBtn, true, `Uploaded ${uploadedCount} of ${files.length}…`);
      }
    }
    uploadForm.reset();
    selectedUploadFiles = [];
    updateSelectedFiles();
    setMessage(uploadMessage, files.length === 1 ? 'Uploaded successfully!' : `${files.length} files uploaded successfully!`, 'success');
    await Promise.all([loadItems(currentType), loadStats()]);
  } catch (error) {
    selectedUploadFiles = files.slice(uploadedCount);
    updateSelectedFiles();
    const partialMessage = uploadedCount
      ? `${uploadedCount} files uploaded; the remaining files are still selected. `
      : '';
    setMessage(uploadMessage, `${partialMessage}${error.message}`, 'error');
  } finally {
    setFormBusy(uploadBtn, false, 'Upload');
    uploadBtn.disabled = selectedUploadFiles.length === 0;
  }
});

searchInput.addEventListener('input', () => renderGallery(currentItems, currentType));
sortSelect.addEventListener('change', () => renderGallery(currentItems, currentType));
favoritesFilter.addEventListener('click', () => {
  favoritesOnly = !favoritesOnly;
  favoritesFilter.setAttribute('aria-pressed', String(favoritesOnly));
  favoritesFilter.textContent = favoritesOnly ? '★ Favorites' : '☆ Favorites';
  renderGallery(currentItems, currentType);
});
selectAllButton.addEventListener('click', () => {
  const allVisibleSelected = visibleItems.length > 0 && visibleItems.every(item => selectedItemIds.has(item.id));
  visibleItems.forEach(item => {
    if (allVisibleSelected) selectedItemIds.delete(item.id);
    else selectedItemIds.add(item.id);
  });
  renderGallery(currentItems, currentType);
});
clearSelectionButton.addEventListener('click', () => {
  selectedItemIds.clear();
  renderGallery(currentItems, currentType);
});
bulkDeleteButton.addEventListener('click', deleteSelectedItems);

async function loadStats() {
  try {
    const stats = await api('/api/stats');
    const totalCount = Object.values(stats).reduce((sum, group) => sum + group.count, 0);
    const totalSize = Object.values(stats).reduce((sum, group) => sum + group.total_size, 0);
    statsEl.textContent = `${totalCount} ${totalCount === 1 ? 'item' : 'items'} · ${formatBytes(totalSize)}`;
    document.querySelectorAll('.nav-count').forEach(badge => {
      badge.textContent = stats[badge.dataset.count]?.count ?? 0;
    });
  } catch (error) {
    console.error('Failed to load stats:', error);
  }
}

async function loadItems(type) {
  if (type === currentType) {
    gallery.innerHTML = '<div class="empty-state">Loading your library…</div>';
    itemCount.textContent = '';
  }
  try {
    const items = await api(`/api/items/${type}`);
    if (type !== currentType) return;
    currentItems = items;
    renderGallery(items, type);
  } catch (error) {
    if (type === currentType) {
      gallery.innerHTML = '<div class="empty-state">Could not load your library. Try refreshing.</div>';
      itemCount.textContent = '';
    }
    console.error('Failed to load items:', error);
  }
}

function renderGallery(items, type) {
  const query = searchInput.value.trim().toLocaleLowerCase();
  const filtered = items.filter(item =>
    (!favoritesOnly || item.favorite) &&
    `${item.original_name} ${item.description || ''} ${(item.tags || []).join(' ')}`.toLocaleLowerCase().includes(query)
  );
  const sort = sortSelect.value;
  filtered.sort((a, b) => {
    if (sort === 'oldest') return new Date(a.upload_date) - new Date(b.upload_date);
    if (sort === 'name-asc') return a.original_name.localeCompare(b.original_name);
    if (sort === 'name-desc') return b.original_name.localeCompare(a.original_name);
    if (sort === 'largest') return b.size - a.size;
    return new Date(b.upload_date) - new Date(a.upload_date);
  });

  visibleItems = filtered;
  updateSelectionToolbar();
  gallery.replaceChildren();
  itemCount.textContent = query || favoritesOnly
    ? `${filtered.length} of ${items.length} items`
    : `${items.length} ${items.length === 1 ? 'item' : 'items'}`;

  if (!filtered.length) {
    const empty = document.createElement('div');
    empty.className = 'empty-state';
    empty.textContent = favoritesOnly && !query
      ? 'No favorites yet. Tap the star on an item to save it here.'
      : query
        ? 'No matching items. Try another search.'
        : 'No items yet. Upload your first file!';
    gallery.appendChild(empty);
    return;
  }

  filtered.forEach(item => {
    const card = document.createElement('article');
    card.className = 'gallery-item';
    card.tabIndex = 0;
    card.setAttribute('role', 'group');
    card.setAttribute('aria-label', `View ${item.original_name}`);
    card.addEventListener('click', () => openItem(item, type));
    card.addEventListener('keydown', event => {
      if (event.target !== card) return;
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        openItem(item, type);
      }
    });

    const ownerActions = [];
    if (currentRole === 'owner') {
      const select = document.createElement('input');
      select.type = 'checkbox';
      select.className = 'item-select';
      select.checked = selectedItemIds.has(item.id);
      select.setAttribute('aria-label', `Select ${item.original_name}`);
      select.addEventListener('click', event => event.stopPropagation());
      select.addEventListener('change', () => {
        if (select.checked) selectedItemIds.add(item.id);
        else selectedItemIds.delete(item.id);
        updateSelectionToolbar();
      });
      ownerActions.push(select);

      const favorite = document.createElement('button');
      favorite.type = 'button';
      favorite.className = `favorite-toggle${item.favorite ? ' is-favorite' : ''}`;
      favorite.textContent = item.favorite ? '★' : '☆';
      favorite.title = item.favorite ? 'Remove from favorites' : 'Add to favorites';
      favorite.setAttribute('aria-label', favorite.title);
      favorite.setAttribute('aria-pressed', String(Boolean(item.favorite)));
      favorite.addEventListener('click', event => {
        event.stopPropagation();
        toggleFavorite(item, type);
      });
      ownerActions.push(favorite);
    }

    const image = type === 'photos';
    const preview = document.createElement(image ? 'img' : 'div');
    preview.className = image ? 'gallery-item-photo' : `${type === 'music' ? 'music' : 'book'}-thumbnail`;
    if (image) {
      preview.src = item.url;
      preview.alt = item.original_name;
      preview.loading = 'lazy';
    } else {
      preview.setAttribute('aria-hidden', 'true');
      preview.textContent = type === 'music' ? '♫' : '▤';
    }

    const info = document.createElement('div');
    info.className = 'gallery-item-info';
    const title = document.createElement('h3');
    title.textContent = item.original_name;
    const metadata = document.createElement('p');
    metadata.className = 'gallery-item-meta';
    metadata.textContent = `${formatBytes(item.size)} · ${new Date(item.upload_date).toLocaleDateString()}`;
    info.append(title, metadata);
    if (item.description) {
      const description = document.createElement('p');
      description.className = 'description';
      description.textContent = item.description;
      info.appendChild(description);
    }
    if (item.tags && item.tags.length) {
      const tags = document.createElement('div');
      tags.className = 'tag-list';
      item.tags.forEach(tag => {
        const chip = document.createElement('span');
        chip.className = 'tag-chip';
        chip.textContent = tag;
        tags.appendChild(chip);
      });
      info.appendChild(tags);
    }

    if (currentRole === 'owner') {
      const actions = document.createElement('div');
      actions.className = 'card-actions';
      const deleteButton = document.createElement('button');
      deleteButton.className = 'btn-danger';
      deleteButton.type = 'button';
      deleteButton.textContent = 'Delete';
      deleteButton.addEventListener('click', event => {
        event.stopPropagation();
        deleteItem(item.id, type);
      });
      actions.appendChild(deleteButton);
      info.appendChild(actions);
    }
    card.append(...ownerActions, preview, info);
    gallery.appendChild(card);
  });
}

function updateSelectionToolbar() {
  const count = selectedItemIds.size;
  selectionToolbar.hidden = currentRole !== 'owner' || count === 0;
  selectionCount.textContent = `${count} selected`;
  selectAllButton.textContent = visibleItems.length && visibleItems.every(item => selectedItemIds.has(item.id))
    ? 'Deselect visible'
    : 'Select visible';
}

async function toggleFavorite(item, type) {
  const nextValue = !item.favorite;
  try {
    await api(`/api/items/${type}/${item.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ favorite: nextValue })
    });
    item.favorite = nextValue;
    const modalFavorite = document.querySelector('.modal-favorite');
    if (modalFavorite) {
      modalFavorite.textContent = item.favorite ? '★ In favorites' : '☆ Add to favorites';
      modalFavorite.setAttribute('aria-pressed', String(Boolean(item.favorite)));
    }
    renderGallery(currentItems, currentType);
  } catch (error) {
    alert(error.message);
  }
}

async function deleteSelectedItems() {
  const ids = Array.from(selectedItemIds);
  if (!ids.length || !confirm(`Delete ${ids.length} selected ${ids.length === 1 ? 'item' : 'items'} permanently?`)) return;

  const type = currentType;
  bulkDeleteButton.disabled = true;
  let deleted = 0;
  let failure = null;
  try {
    for (const id of ids) {
      try {
        await api(`/api/items/${type}/${id}`, { method: 'DELETE' });
        selectedItemIds.delete(id);
        deleted += 1;
      } catch (error) {
        failure = error;
        break;
      }
    }
    await Promise.all([loadItems(type), loadStats()]);
    if (failure) alert(`${deleted} deleted. Stopped because: ${failure.message}`);
  } finally {
    bulkDeleteButton.disabled = false;
  }
}

function openItem(item, type) {
  modalBody.replaceChildren();
  const title = document.createElement('h2');
  title.id = 'modal-title';
  title.textContent = item.original_name;
  const metadata = document.createElement('p');
  metadata.innerHTML = `<strong>Type:</strong> ${escapeHtml(compartmentConfig[type].label)} &nbsp;·&nbsp; <strong>Size:</strong> ${formatBytes(item.size)}`;
  const uploaded = document.createElement('p');
  uploaded.innerHTML = `<strong>Uploaded:</strong> ${escapeHtml(new Date(item.upload_date).toLocaleString())}`;
  modalBody.append(title, metadata, uploaded);

  if (currentRole === 'owner') {
    const favoriteButton = document.createElement('button');
    favoriteButton.type = 'button';
    favoriteButton.className = 'btn-secondary modal-favorite';
    favoriteButton.textContent = item.favorite ? '★ In favorites' : '☆ Add to favorites';
    favoriteButton.setAttribute('aria-pressed', String(Boolean(item.favorite)));
    favoriteButton.addEventListener('click', () => toggleFavorite(item, type));
    modalBody.appendChild(favoriteButton);
  }

  if (type === 'photos') {
    const image = document.createElement('img');
    image.src = item.url;
    image.alt = item.original_name;
    modalBody.appendChild(image);
  } else if (type === 'music') {
    const audio = document.createElement('audio');
    audio.controls = true;
    audio.preload = 'metadata';
    const source = document.createElement('source');
    source.src = item.url;
    source.type = item.mime_type;
    audio.appendChild(source);
    modalBody.appendChild(audio);
  } else if (currentRole === 'viewer') {
    const isPdf = item.mime_type === 'application/pdf' && item.filename.toLowerCase().endsWith('.pdf');
    if (isPdf) {
      const preview = document.createElement('iframe');
      preview.className = 'book-preview';
      preview.title = `Preview of ${item.original_name}`;
      preview.src = `${item.url}#toolbar=0&navpanes=0`;
      modalBody.appendChild(preview);
    } else {
      const note = document.createElement('p');
      note.textContent = 'Only PDF books can be previewed in view-only mode.';
      modalBody.appendChild(note);
    }
  } else {
    const download = document.createElement('a');
    download.href = item.url;
    download.download = item.original_name;
    download.className = 'download-btn';
    download.textContent = 'Download book';
    modalBody.appendChild(download);
  }

  if (currentRole === 'owner') {
    const editLabel = document.createElement('label');
    editLabel.className = 'description-field modal-description';
    editLabel.htmlFor = 'edit-description';
    editLabel.textContent = 'Description';
    const editDescription = document.createElement('textarea');
    editDescription.id = 'edit-description';
    editDescription.maxLength = 500;
    editDescription.value = item.description || '';
    editDescription.placeholder = 'Add notes or a description';
    const editTagsLabel = document.createElement('label');
    editTagsLabel.className = 'description-field modal-description';
    editTagsLabel.htmlFor = 'edit-tags';
    editTagsLabel.textContent = 'Tags';
    const editTags = document.createElement('input');
    editTags.id = 'edit-tags';
    editTags.type = 'text';
    editTags.maxLength = 400;
    editTags.value = (item.tags || []).join(', ');
    editTags.placeholder = 'Comma-separated, up to 12 tags';
    editTagsLabel.appendChild(editTags);
    const saveDescription = document.createElement('button');
    saveDescription.type = 'button';
    saveDescription.className = 'btn-primary';
    saveDescription.textContent = 'Save details';
    saveDescription.addEventListener('click', () => updateItemDetails(item, type, editDescription.value, editTags.value, saveDescription));
    editLabel.appendChild(editDescription);
    modalBody.append(editLabel, editTagsLabel, saveDescription);
  }

  if (currentRole === 'owner' && type !== 'books') {
    const download = document.createElement('a');
    download.href = item.url;
    download.download = item.original_name;
    download.className = 'download-btn';
    download.textContent = 'Download file';
    modalBody.appendChild(download);
  }
  modal.classList.add('open');
  closeBtn.focus();
}

async function updateItemDetails(item, type, description, tagsText, button) {
  setFormBusy(button, true, 'Saving…');
  try {
    const updated = await api(`/api/items/${type}/${item.id}`, {
      method: 'PATCH',
      body: JSON.stringify({
        description,
        tags: tagsText.split(',').map(tag => tag.trim()).filter(Boolean)
      })
    });
    item.description = description.trim() || null;
    item.tags = updated.tags;
    renderGallery(currentItems, currentType);
    setMessageInModal('Details saved', 'success');
  } catch (error) {
    setMessageInModal(error.message, 'error');
  } finally {
    setFormBusy(button, false, 'Save details');
  }
}

function setMessageInModal(text, type) {
  let message = document.getElementById('modal-message');
  if (!message) {
    message = document.createElement('p');
    message.id = 'modal-message';
    message.className = 'message';
    modalBody.appendChild(message);
  }
  setMessage(message, text, type);
}

function openSettings() {
  modal.classList.add('settings-modal');
  const canManageBackups = !accountActions.hidden && currentRole === 'owner';
  modalBody.innerHTML = `
    <h2 id="modal-title">Settings</h2>
    <p>Appearance preferences are saved in this browser.</p>
    <div class="settings-tabs" role="tablist" aria-label="Settings sections">
      <button class="settings-tab active" id="settings-tab-appearance" type="button" role="tab" aria-selected="true" aria-controls="settings-panel-appearance" data-settings-tab="appearance">Appearance</button>
      <button class="settings-tab" id="settings-tab-advanced" type="button" role="tab" aria-selected="false" aria-controls="settings-panel-advanced" data-settings-tab="advanced">Advanced settings</button>
      <button class="settings-tab" id="settings-tab-backups" type="button" role="tab" aria-selected="false" aria-controls="settings-panel-backups" data-settings-tab="backups" ${canManageBackups ? '' : 'hidden'}>Backups</button>
    </div>
    <section class="settings-panel" id="settings-panel-appearance" role="tabpanel" aria-labelledby="settings-tab-appearance" data-settings-panel="appearance">
    <form id="customization-form" class="customization-form">
      <section class="customization-group" aria-labelledby="visual-settings-title">
        <h3 id="visual-settings-title">Visual &amp; Appearance</h3>
        <div class="customization-grid">
          <label>Color scheme
            <select name="colorMode">
              <option value="system">Match device</option>
              <option value="light">Light</option>
              <option value="dark">Dark</option>
            </select>
          </label>
          <label>Visual style
            <select name="appearance">
              <option value="classic">Classic</option>
              <option value="liquid-glass">Liquid Glass</option>
              <option value="colored-glass">Colored Glass</option>
            </select>
          </label>
          <label>Font
            <select name="fontFamily">
              <option value="system">System</option>
              <option value="serif">Serif</option>
              <option value="monospace">Monospace</option>
            </select>
          </label>
          <label>Font size
            <select name="fontSize">
              <option value="14">Small</option>
              <option value="16">Default</option>
              <option value="18">Large</option>
              <option value="20">Extra large</option>
            </select>
          </label>
        </div>
        <div class="customization-color-grid">
          <label>Accent color<input id="color-accent" name="accentColor" type="color"></label>
          <label>Page background<input id="color-background" name="backgroundColor" type="color"></label>
          <label>Panel color<input id="color-surface" name="surfaceColor" type="color"></label>
          <label>Font color<input id="color-text" name="textColor" type="color"></label>
        </div>
        <button id="reset-colors" class="btn-secondary" type="button">Reset custom colors</button>
      </section>
      <section class="customization-group" aria-labelledby="navigation-settings-title">
        <h3 id="navigation-settings-title">Navigation &amp; Controls</h3>
        <div class="customization-grid">
          <label>Navigation spacing
            <select name="navDensity">
              <option value="comfortable">Comfortable</option>
              <option value="compact">Compact</option>
            </select>
          </label>
          <label>Control size
            <select name="controlSize">
              <option value="standard">Standard</option>
              <option value="large">Large</option>
            </select>
          </label>
        </div>
        <label class="customization-toggle"><input name="showCounts" type="checkbox"> Show item counts on navigation</label>
      </section>
      <section class="customization-group" aria-labelledby="content-settings-title">
        <h3 id="content-settings-title">Content &amp; Behavior</h3>
        <div class="customization-grid">
          <label>Default section
            <select name="defaultCompartment">
              <option value="photos">Photos</option>
              <option value="books">Books</option>
              <option value="music">Music</option>
            </select>
          </label>
          <label>Default sort
            <select name="defaultSort">
              <option value="newest">Newest first</option>
              <option value="oldest">Oldest first</option>
              <option value="name-asc">Name A–Z</option>
              <option value="name-desc">Name Z–A</option>
              <option value="largest">Largest first</option>
            </select>
          </label>
          <label>Gallery density
            <select name="galleryDensity">
              <option value="compact">Compact</option>
              <option value="standard">Standard</option>
              <option value="spacious">Spacious</option>
            </select>
          </label>
        </div>
        <label class="customization-toggle"><input name="showDescriptions" type="checkbox"> Show descriptions on gallery cards</label>
        <label class="customization-toggle"><input name="showStats" type="checkbox"> Show library totals in the header</label>
        <label class="customization-toggle"><input name="reduceMotion" type="checkbox"> Reduce animations</label>
      </section>
      <div class="customization-footer">
        <button id="reset-preferences" class="btn-secondary" type="button">Reset all preferences</button>
        <p id="customization-message" class="message" role="status" aria-live="polite"></p>
      </div>
    </form>
    </section>`;
  modalBody.insertAdjacentHTML('beforeend', `
    <section class="settings-panel" id="settings-panel-advanced" role="tabpanel" aria-labelledby="settings-tab-advanced" data-settings-panel="advanced" hidden>
      <section class="customization-group" aria-labelledby="advanced-settings-title">
        <h3 id="advanced-settings-title">Advanced settings</h3>
        <label class="privacy-setting">
          <span>
            <strong>Screen privacy</strong>
            <small>Cover the app with a neutral screen when someone is nearby.</small>
          </span>
          <input id="privacy-mode-toggle" type="checkbox" role="switch" aria-label="Enable screen privacy">
        </label>
        <p class="privacy-setting-note">This only hides the screen on this device. It does not sign you out, lock your account, or hide activity from the server.</p>
        <p id="advanced-settings-message" class="message" role="status" aria-live="polite"></p>
      </section>
    </section>
    <section class="settings-panel" id="settings-panel-backups" role="tabpanel" aria-labelledby="settings-tab-backups" data-settings-panel="backups" hidden ${canManageBackups ? '' : 'aria-hidden="true"'}>
      <section class="customization-group" aria-labelledby="server-backup-title">
        <h3 id="server-backup-title">Back up your library</h3>
        <p>Creates a private archive on the Natlan server containing the library database, encryption key, and uploaded files.</p>
        <p class="backup-location-note">Server backups are stored in <code>data/backups</code>. Because this is the same server, also keep a copy somewhere separate for protection from disk failure.</p>
        <button id="create-backup-btn" class="btn-primary" type="button">Create server backup</button>
        <p id="backup-message" class="message" role="status" aria-live="polite"></p>
        <ul id="backup-list" class="backup-list" aria-live="polite"></ul>
      </section>
    </section>`);
  modalBody.querySelectorAll('.settings-tab').forEach(button => {
    button.addEventListener('click', () => {
      const activeTab = button.dataset.settingsTab;
      modalBody.querySelectorAll('.settings-tab').forEach(tab => {
        const selected = tab === button;
        tab.classList.toggle('active', selected);
        tab.setAttribute('aria-selected', String(selected));
      });
      modalBody.querySelectorAll('[data-settings-panel]').forEach(panel => {
        panel.hidden = panel.dataset.settingsPanel !== activeTab;
      });
      if (activeTab === 'backups') loadBackups();
    });
  });
  document.getElementById('privacy-mode-toggle').checked = preferences.privacyMode;
  document.getElementById('privacy-mode-toggle').addEventListener('change', event => {
    preferences.privacyMode = event.target.checked;
    applyPreferences();
    showPreferenceSaveResult('advanced-settings-message');
  });
  document.getElementById('create-backup-btn').addEventListener('click', createServerBackup);
  const form = document.getElementById('customization-form');
  form.addEventListener('change', updateCustomizationFromForm);
  document.getElementById('reset-colors').addEventListener('click', () => {
    preferences.colors = { ...DEFAULT_PREFERENCES.colors };
    applyPreferences();
    syncCustomizationForm();
    showPreferenceSaveResult();
  });
  document.getElementById('reset-preferences').addEventListener('click', () => {
    preferences = {
      ...DEFAULT_PREFERENCES,
      colors: { ...DEFAULT_PREFERENCES.colors }
    };
    applyPreferences();
    sortSelect.value = preferences.defaultSort;
    syncCustomizationForm();
    showPreferenceSaveResult();
    const defaultSection = Array.from(navBtns).find(button => button.dataset.type === preferences.defaultCompartment);
    if (defaultSection && currentType !== preferences.defaultCompartment) defaultSection.click();
    else renderGallery(currentItems, currentType);
  });
  syncCustomizationForm();
  modal.classList.add('open');
  closeBtn.focus();
}

async function loadBackups(showLoadingMessage = true) {
  const list = document.getElementById('backup-list');
  const message = document.getElementById('backup-message');
  if (!list || !message) return;
  if (showLoadingMessage) setMessage(message, 'Loading server backups…', '');
  try {
    const result = await api('/api/backups');
    list.replaceChildren();
    if (!result.backups.length) {
      const empty = document.createElement('li');
      empty.className = 'backup-list-empty';
      empty.textContent = 'No server backups yet.';
      list.appendChild(empty);
    } else {
      result.backups.forEach(backup => {
        const row = document.createElement('li');
        row.className = 'backup-list-item';
        const details = document.createElement('span');
        const date = document.createElement('strong');
        date.textContent = new Date(backup.createdAt).toLocaleString();
        const size = document.createElement('small');
        size.textContent = formatBytes(backup.size);
        details.append(date, size);
        const download = document.createElement('a');
        download.className = 'btn-secondary';
        download.href = `/api/backups/${encodeURIComponent(backup.filename)}`;
        download.download = backup.filename;
        download.textContent = 'Download';
        row.append(details, download);
        list.appendChild(row);
      });
    }
    if (showLoadingMessage) setMessage(message, 'Backups are stored on the Natlan server.', 'success');
  } catch (error) {
    setMessage(message, error.message, 'error');
  }
}

async function createServerBackup(event) {
  const button = event.currentTarget;
  const message = document.getElementById('backup-message');
  button.disabled = true;
  setMessage(message, 'Creating a server backup…', '');
  try {
    const backup = await api('/api/backups', { method: 'POST' });
    await loadBackups(false);
    setMessage(message, `Backup created (${formatBytes(backup.size)}).`, 'success');
  } catch (error) {
    setMessage(message, error.message, 'error');
  } finally {
    button.disabled = false;
  }
}

function updateCustomizationFromForm(event) {
  const control = event.target;
  const colorPreferences = {
    accentColor: 'accent',
    backgroundColor: 'background',
    surfaceColor: 'surface',
    textColor: 'text'
  };
  if (Object.prototype.hasOwnProperty.call(colorPreferences, control.name)) {
    preferences.colors[colorPreferences[control.name]] = control.value;
  } else if (control.type === 'checkbox') {
    preferences[control.name] = control.checked;
  } else if (control.name === 'fontSize') {
    preferences.fontSize = Number(control.value);
  } else if (Object.prototype.hasOwnProperty.call(preferences, control.name)) {
    preferences[control.name] = control.value;
  }
  applyPreferences();
  if (control.name === 'defaultCompartment' && !appShell.hidden) {
    const defaultSection = Array.from(navBtns).find(button => button.dataset.type === preferences.defaultCompartment);
    if (defaultSection && currentType !== preferences.defaultCompartment) defaultSection.click();
  }
  if (control.name === 'defaultSort') sortSelect.value = preferences.defaultSort;
  if (control.name === 'defaultSort' || control.name === 'showDescriptions') {
    renderGallery(currentItems, currentType);
  }
  syncColorPickers();
  showPreferenceSaveResult();
}

function syncCustomizationForm() {
  const form = document.getElementById('customization-form');
  if (!form) return;
  ['colorMode', 'appearance', 'fontFamily', 'fontSize', 'navDensity', 'controlSize', 'defaultCompartment', 'defaultSort', 'galleryDensity']
    .forEach(name => { form.elements[name].value = String(preferences[name]); });
  ['showCounts', 'showDescriptions', 'showStats', 'reduceMotion']
    .forEach(name => { form.elements[name].checked = preferences[name]; });
  syncColorPickers();
}

function syncColorPickers() {
  const root = document.documentElement;
  const computed = getComputedStyle(root);
  const colorControls = {
    accent: ['color-accent', '--primary'],
    background: ['color-background', '--bg'],
    surface: ['color-surface', '--surface'],
    text: ['color-text', '--text']
  };
  Object.entries(colorControls).forEach(([key, [id, property]]) => {
    const color = preferences.colors[key] || computed.getPropertyValue(property).trim();
    document.getElementById(id).value = colorToHex(color);
  });
}

function colorToHex(color) {
  if (/^#[0-9a-f]{6}$/i.test(color)) return color;
  const channels = color.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
  if (!channels) return '#000000';
  return '#' + channels.slice(1, 4)
    .map(channel => Number(channel).toString(16).padStart(2, '0'))
    .join('');
}

function showPreferenceSaveResult(messageId = 'customization-message') {
  const message = document.getElementById(messageId);
  try {
    localStorage.setItem(PREFERENCES_KEY, JSON.stringify(preferences));
    if (message) setMessage(message, 'Preferences saved in this browser.', 'success');
  } catch (error) {
    console.error('Could not save Natlan appearance preferences:', error);
    if (message) setMessage(message, `Could not save preferences: ${error.message}`, 'error');
  }
}

async function openAccountSettings() {
  modal.classList.remove('settings-modal');
  modalBody.innerHTML = `
    <h2 id="modal-title">Account settings</h2>
    <p>Signed in as <strong>${escapeHtml(currentUser)}</strong>.</p>
    <form id="password-form" class="account-form">
      <label>Current password
        <input name="currentPassword" type="password" autocomplete="current-password" required>
      </label>
      <label>New password <small>(at least 12 characters)</small>
        <input name="newPassword" type="password" autocomplete="new-password" minlength="12" required>
      </label>
      <label>Confirm new password
        <input name="confirmPassword" type="password" autocomplete="new-password" minlength="12" required>
      </label>
      <button class="btn-primary" type="submit">Change password</button>
      <p id="account-message" class="message" role="status" aria-live="polite"></p>
    </form>
    <section class="viewer-access-settings" aria-labelledby="viewer-access-title">
      <h3 id="viewer-access-title">View-only access</h3>
      <p>Create a code for people who should be able to view your library without changing it.</p>
      <p class="viewer-access-note">A viewer can still capture content displayed on their screen. Only PDF books can be previewed.</p>
      <div id="viewer-code-result" class="viewer-code-result" hidden>
        <p>Copy and share this code now. Natlan will not show it again.</p>
        <code id="viewer-code-display"></code>
      </div>
      <button id="create-viewer-code" class="btn-primary" type="button">Create view-only code</button>
      <button id="revoke-viewer-code" class="btn-secondary" type="button" hidden>Revoke view-only code</button>
      <p id="viewer-code-message" class="message" role="status" aria-live="polite"></p>
    </section>`;
  document.getElementById('password-form').addEventListener('submit', changePassword);
  const viewerCodeMessage = document.getElementById('viewer-code-message');
  const createCodeButton = document.getElementById('create-viewer-code');
  const revokeCodeButton = document.getElementById('revoke-viewer-code');
  const codeResult = document.getElementById('viewer-code-result');
  try {
    const access = await api('/api/auth/viewer-code');
    viewerAccessEnabled = access.enabled;
    createCodeButton.textContent = access.enabled ? 'Create a new code' : 'Create view-only code';
    revokeCodeButton.hidden = !access.enabled;
  } catch (error) {
    setMessage(viewerCodeMessage, error.message, 'error');
  }
  createCodeButton.addEventListener('click', async () => {
    if (viewerAccessEnabled && !confirm('Create a new code and invalidate all existing view-only sessions?')) return;
    setFormBusy(createCodeButton, true, 'Creating code…');
    setMessage(viewerCodeMessage, '');
    try {
      const result = await api('/api/auth/viewer-code', { method: 'POST' });
      viewerAccessEnabled = true;
      document.getElementById('viewer-code-display').textContent = result.code;
      codeResult.hidden = false;
      createCodeButton.textContent = 'Create a new code';
      revokeCodeButton.hidden = false;
      setMessage(viewerCodeMessage, 'View-only code created.', 'success');
    } catch (error) {
      setMessage(viewerCodeMessage, error.message, 'error');
    } finally {
      setFormBusy(createCodeButton, false, viewerAccessEnabled ? 'Create a new code' : 'Create view-only code');
    }
  });
  revokeCodeButton.addEventListener('click', async () => {
    if (!confirm('Revoke the code and sign out all active view-only sessions?')) return;
    revokeCodeButton.disabled = true;
    setMessage(viewerCodeMessage, '');
    try {
      await api('/api/auth/viewer-code', { method: 'DELETE' });
      viewerAccessEnabled = false;
      codeResult.hidden = true;
      document.getElementById('viewer-code-display').textContent = '';
      revokeCodeButton.hidden = true;
      createCodeButton.textContent = 'Create view-only code';
      setMessage(viewerCodeMessage, 'View-only access revoked.', 'success');
    } catch (error) {
      setMessage(viewerCodeMessage, error.message, 'error');
    } finally {
      revokeCodeButton.disabled = false;
    }
  });
  modal.classList.add('open');
  closeBtn.focus();
}

async function changePassword(event) {
  event.preventDefault();
  const form = event.currentTarget;
  const button = form.querySelector('button[type="submit"]');
  const message = document.getElementById('account-message');
  const data = new FormData(form);
  if (data.get('newPassword') !== data.get('confirmPassword')) {
    setMessage(message, 'New passwords do not match', 'error');
    return;
  }
  setFormBusy(button, true, 'Updating…');
  try {
    await api('/api/auth/password', {
      method: 'PATCH',
      body: JSON.stringify({
        currentPassword: data.get('currentPassword'),
        newPassword: data.get('newPassword')
      })
    });
    form.reset();
    setMessage(message, 'Password updated. Other sessions have been signed out.', 'success');
  } catch (error) {
    setMessage(message, error.message, 'error');
  } finally {
    setFormBusy(button, false, 'Change password');
  }
}

closeBtn.addEventListener('click', closeModal);
modal.addEventListener('click', event => {
  if (event.target === modal) closeModal();
});
document.addEventListener('keydown', event => {
  if (event.key === 'Escape') closeModal();
});

function closeModal() {
  modal.classList.remove('open');
  modal.classList.remove('settings-modal');
}

async function deleteItem(id, type) {
  if (!confirm('Delete this item permanently?')) return;
  try {
    await api(`/api/items/${type}/${id}`, { method: 'DELETE' });
    selectedItemIds.delete(id);
    closeModal();
    await Promise.all([loadItems(type), loadStats()]);
  } catch (error) {
    alert(error.message);
  }
}

function setFormBusy(button, busy, label) {
  button.disabled = busy;
  if (busy) {
    button.dataset.idleLabel = button.textContent;
    button.textContent = label;
  } else {
    button.textContent = label;
  }
}

function setMessage(element, text, type = '') {
  element.textContent = text;
  element.className = `message${type ? ` ${type}` : ''}`;
}

function escapeHtml(text) {
  const div = document.createElement('div');
  div.textContent = text || '';
  return div.innerHTML;
}

function formatBytes(bytes, decimals = 1) {
  if (!bytes) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const unit = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  return `${(bytes / Math.pow(1024, unit)).toFixed(decimals)} ${units[unit]}`;
}

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js').catch(error => {
    console.error('Service worker registration failed:', error);
  });
}
