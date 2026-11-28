const { app, BrowserWindow, ipcMain, dialog } = require('electron');
const path = require('path');
const fs = require('fs');

const DATA_FILENAME = 'habitudes-data.json';

function getDataFilePath() {
  return path.join(app.getPath('userData'), DATA_FILENAME);
}

function getDefaultData() {
  return {
    version: 1,
    habits: [],
    records: {}
  };
}

function sanitizeData(raw) {
  if (!raw || typeof raw !== 'object') {
    return getDefaultData();
  }

  const habits = Array.isArray(raw.habits)
    ? raw.habits
        .filter((h) => h && typeof h.id === 'string' && typeof h.name === 'string' && h.name.trim().length > 0)
        .map((h) => ({
          id: h.id.trim(),
          name: h.name.trim(),
          createdAt: typeof h.createdAt === 'string' ? h.createdAt : new Date().toISOString()
        }))
    : [];

  const validIds = new Set(habits.map((h) => h.id));
  const records = {};

  if (raw.records && typeof raw.records === 'object' && !Array.isArray(raw.records)) {
    const datePattern = /^\d{4}-\d{2}-\d{2}$/;
    for (const [dateKey, list] of Object.entries(raw.records)) {
      if (!datePattern.test(dateKey) || !Array.isArray(list)) continue;
      const cleaned = Array.from(new Set(list.filter((id) => typeof id === 'string' && validIds.has(id))));
      if (cleaned.length > 0) {
        records[dateKey] = cleaned;
      }
    }
  }

  return {
    version: 1,
    habits,
    records
  };
}

function writeDataAtomically(filePath, data) {
  const dir = path.dirname(filePath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  const json = JSON.stringify(data, null, 2);
  const tmpPath = `${filePath}.tmp`;
  fs.writeFileSync(tmpPath, json, 'utf-8');
  try {
    fs.renameSync(tmpPath, filePath);
  } catch (_err) {
    // Repli sécurisé sous Windows en cas de verrouillage temporaire antivirus
    fs.writeFileSync(filePath, json, 'utf-8');
    try {
      fs.unlinkSync(tmpPath);
    } catch (_) {}
  }
}

function readLocalData() {
  const filePath = getDataFilePath();
  try {
    if (!fs.existsSync(filePath)) {
      const initial = getDefaultData();
      writeDataAtomically(filePath, initial);
      return initial;
    }
    const content = fs.readFileSync(filePath, 'utf-8');
    return sanitizeData(JSON.parse(content));
  } catch (err) {
    console.error('Erreur de lecture des données locales :', err);
    return getDefaultData();
  }
}

let mainWindow = null;

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 840,
    minWidth: 920,
    minHeight: 620,
    title: "Suivi d'Habitudes",
    backgroundColor: '#f2f9fe',
    icon: path.join(__dirname, 'assets', 'icon.png'),
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });

  mainWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'));
}

app.whenReady().then(() => {
  ipcMain.handle('data:load', () => {
    return readLocalData();
  });

  ipcMain.handle('data:save', (_event, payload) => {
    try {
      const clean = sanitizeData(payload);
      const filePath = getDataFilePath();
      writeDataAtomically(filePath, clean);
      return { ok: true, savedAt: new Date().toISOString(), filePath };
    } catch (err) {
      console.error('Erreur de sauvegarde locale :', err);
      return { ok: false, error: err.message };
    }
  });

  ipcMain.handle('app:getStoragePath', () => {
    return getDataFilePath();
  });

  ipcMain.handle('data:export', async (_event, payload) => {
    try {
      const today = new Date();
      const yyyy = today.getFullYear();
      const mm = String(today.getMonth() + 1).padStart(2, '0');
      const dd = String(today.getDate()).padStart(2, '0');
      const defaultName = `sauvegarde-habitudes-${yyyy}-${mm}-${dd}.json`;

      const { canceled, filePath } = await dialog.showSaveDialog(mainWindow, {
        title: 'Exporter vos habitudes (JSON)',
        defaultPath: path.join(app.getPath('documents'), defaultName),
        filters: [{ name: 'Fichiers JSON', extensions: ['json'] }]
      });

      if (canceled || !filePath) {
        return { ok: false, canceled: true };
      }

      const clean = sanitizeData(payload);
      const exportBundle = {
        ...clean,
        exportedAt: new Date().toISOString()
      };
      fs.writeFileSync(filePath, JSON.stringify(exportBundle, null, 2), 'utf-8');
      return { ok: true, canceled: false, filePath };
    } catch (err) {
      return { ok: false, canceled: false, error: err.message };
    }
  });

  ipcMain.handle('data:import', async () => {
    try {
      const { canceled, filePaths } = await dialog.showOpenDialog(mainWindow, {
        title: 'Importer une sauvegarde JSON',
        properties: ['openFile'],
        filters: [{ name: 'Fichiers JSON', extensions: ['json'] }]
      });

      if (canceled || !filePaths || filePaths.length === 0) {
        return { ok: false, canceled: true };
      }

      const rawText = fs.readFileSync(filePaths[0], 'utf-8');
      const parsed = JSON.parse(rawText);

      if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.habits)) {
        return {
          ok: false,
          canceled: false,
          error: "Le fichier sélectionné n'est pas une sauvegarde valide."
        };
      }

      const clean = sanitizeData(parsed);
      writeDataAtomically(getDataFilePath(), clean);
      return { ok: true, canceled: false, data: clean, filePath: filePaths[0] };
    } catch (err) {
      return {
        ok: false,
        canceled: false,
        error: "Impossible de lire le fichier JSON sélectionné."
      };
    }
  });

  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
