const express = require('express');
const multer = require('multer');
const cors = require('cors');
const path = require('path');
const fs = require('fs');
require('dotenv').config();

const app = express();
const PORT = process.env.PORT || 3000;
const UPLOAD_DIR = process.env.UPLOAD_DIR || path.join(__dirname, 'uploads');
const DB_PATH = process.env.DB_PATH || path.join(__dirname, 'database.json');

app.use(cors());
app.use(express.json());

const localFrontendDir = path.join(__dirname, 'frontend');
const sourceFrontendDir = path.join(__dirname, '../frontend');
const frontendDir = fs.existsSync(path.join(localFrontendDir, 'index.html'))
  ? localFrontendDir
  : sourceFrontendDir;
app.get('/', (req, res) => {
  res.type('html').send(fs.readFileSync(path.join(frontendDir, 'index.html'), 'utf8'));
});
app.get('/index.html', (req, res) => res.type('html').send(fs.readFileSync(path.join(frontendDir, 'index.html'), 'utf8')));
app.get('/style.css', (req, res) => res.type('css').send(fs.readFileSync(path.join(frontendDir, 'style.css'), 'utf8')));
app.get('/app.js', (req, res) => res.type('js').send(fs.readFileSync(path.join(frontendDir, 'app.js'), 'utf8')));
app.get('/manifest.json', (req, res) => res.type('json').send(fs.readFileSync(path.join(frontendDir, 'manifest.json'), 'utf8')));
app.get('/favicon.svg', (req, res) => res.type('image/svg+xml').send(fs.readFileSync(path.join(frontendDir, 'favicon.svg'))));
app.get('/sw.js', (req, res) => res.type('js').send(fs.readFileSync(path.join(frontendDir, 'sw.js'), 'utf8')));
app.use(express.static(frontendDir));

const compartments = ['photos', 'books', 'music'];
compartments.forEach(comp => {
  const dir = path.join(UPLOAD_DIR, comp);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
});

let dbData = { items: [], nextId: 1 };

function loadDb() {
  try {
    if (fs.existsSync(DB_PATH)) {
      const data = fs.readFileSync(DB_PATH, 'utf8');
      dbData = JSON.parse(data);
    }
  } catch (err) {
    console.error('Failed to load database:', err);
    dbData = { items: [], nextId: 1 };
  }
}

function saveDb() {
  try {
    fs.writeFileSync(DB_PATH, JSON.stringify(dbData, null, 2));
  } catch (err) {
    console.error('Failed to save database:', err);
  }
}

loadDb();

function findItem(id, type) {
  return dbData.items.find(item => item.id == id && item.type === type);
}

function getFileUrl(req, type, filename) {
  return '/uploads/' + encodeURIComponent(type) + '/' + encodeURIComponent(filename);
}

const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    const type = req.params.type;
    if (!compartments.includes(type)) {
      return cb(new Error('Invalid compartment type'), null);
    }
    cb(null, path.join(UPLOAD_DIR, type));
  },
  filename: (req, file, cb) => {
    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
    const ext = path.extname(file.originalname);
    cb(null, uniqueSuffix + ext);
  }
});

const upload = multer({
  storage: storage,
  limits: { fileSize: 100 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const type = req.params.type;
    const allowedTypes = {
      photos: /jpeg|jpg|png|gif|webp|svg/,
      books: /pdf|epub|mobi|azw3|txt/,
      music: /mp3|wav|ogg|flac|aac|m4a/
    };
    const mimetype = allowedTypes[type];
    if (mimetype && mimetype.test(path.extname(file.originalname).toLowerCase())) {
      cb(null, true);
    } else {
      cb(new Error('Invalid file type for ' + type + ' compartment'), null);
    }
  }
});

app.use('/uploads', express.static(UPLOAD_DIR));

// API Routes
app.get('/api/items/:type', (req, res) => {
  const { type } = req.params;
  if (!compartments.includes(type)) {
    return res.status(400).json({ error: 'Invalid compartment type' });
  }
  const items = dbData.items
    .filter(item => item.type === type)
    .sort((a, b) => new Date(b.upload_date) - new Date(a.upload_date))
    .map(item => ({ ...item, url: getFileUrl(req, type, item.filename) }));
  res.json(items);
});

app.get('/api/items/:type/:id', (req, res) => {
  const { type, id } = req.params;
  if (!compartments.includes(type)) {
    return res.status(400).json({ error: 'Invalid compartment type' });
  }
  const item = findItem(id, type);
  if (!item) {
    return res.status(404).json({ error: 'Item not found' });
  }
  res.json({ ...item, url: getFileUrl(req, type, item.filename) });
});

app.post('/api/upload/:type', upload.single('file'), (req, res) => {
  const { type } = req.params;
  if (!compartments.includes(type)) {
    if (req.file && fs.existsSync(req.file.path)) { fs.unlinkSync(req.file.path); }
    return res.status(400).json({ error: 'Invalid compartment type' });
  }
  if (!req.file) {
    return res.status(400).json({ error: 'No file uploaded' });
  }
  const { description } = req.body;
  try {
    const item = {
      id: dbData.nextId++,
      type,
      original_name: req.file.originalname,
      filename: req.file.filename,
      mime_type: req.file.mimetype,
      size: req.file.size,
      description: description || null,
      upload_date: new Date().toISOString()
    };
    dbData.items.push(item);
    saveDb();
    item.url = getFileUrl(req, type, item.filename);
    res.status(201).json(item);
  } catch (err) {
    if (req.file && fs.existsSync(req.file.path)) { fs.unlinkSync(req.file.path); }
    res.status(500).json({ error: 'Failed to save file metadata' });
  }
});

app.delete('/api/items/:type/:id', (req, res) => {
  const { type, id } = req.params;
  if (!compartments.includes(type)) {
    return res.status(400).json({ error: 'Invalid compartment type' });
  }
  const item = findItem(id, type);
  if (!item) {
    return res.status(404).json({ error: 'Item not found' });
  }
  const filePath = path.join(UPLOAD_DIR, type, item.filename);
  if (fs.existsSync(filePath)) { fs.unlinkSync(filePath); }
  dbData.items = dbData.items.filter(i => !(i.id == id && i.type === type));
  saveDb();
  res.json({ message: 'Item deleted successfully' });
});

app.patch('/api/items/:type/:id', (req, res) => {
  const { type, id } = req.params;
  if (!compartments.includes(type)) {
    return res.status(400).json({ error: 'Invalid compartment type' });
  }
  const { description } = req.body;
  const item = findItem(id, type);
  if (!item) {
    return res.status(404).json({ error: 'Item not found' });
  }
  item.description = description || null;
  saveDb();
  res.json({ message: 'Item updated successfully' });
});

app.get('/api/stats', (req, res) => {
  const stats = {};
  compartments.forEach(type => {
    const typeItems = dbData.items.filter(i => i.type === type);
    stats[type] = {
      count: typeItems.length,
      total_size: typeItems.reduce((sum, i) => sum + (i.size || 0), 0)
    };
  });
  res.json(stats);
});

app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

app.use((err, req, res, next) => {
  if (err instanceof multer.MulterError) {
    if (err.code === 'LIMIT_FILE_SIZE') {
      return res.status(413).json({ error: 'File exceeds the 100 MB upload limit' });
    }
    return res.status(400).json({ error: err.message });
  }
  if (err) {
    return res.status(400).json({ error: err.message || 'Upload failed' });
  }
  next();
});

app.get('*', (req, res) => {
  const indexPath = path.join(frontendDir, 'index.html');
  if (fs.existsSync(indexPath)) {
    return res.sendFile(indexPath);
  }
  res.status(500).send('Natlan frontend files are missing. Rebuild the container and ensure frontend/ is included.');
});

app.listen(PORT, '0.0.0.0', () => {
  console.log('Natlan Media Server running on http://0.0.0.0:' + PORT);
  console.log('Compartments: ' + compartments.join(', '));
  console.log('Upload directory: ' + UPLOAD_DIR);
  console.log('Database: ' + DB_PATH);
});

module.exports = app;