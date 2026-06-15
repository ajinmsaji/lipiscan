require('dotenv').config();
const express = require('express');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const { GoogleGenAI } = require('@google/genai');

const app = express();
const PORT = process.env.PORT || 3000;

// --- Configure Multer for file uploads ---
const uploadsDir = path.join(__dirname, 'uploads');
if (!fs.existsSync(uploadsDir)) {
  fs.mkdirSync(uploadsDir);
}

const storage = multer.memoryStorage();
const upload = multer({
  storage,
  limits: { fileSize: 20 * 1024 * 1024 }, // 20MB limit
  fileFilter: (req, file, cb) => {
    const allowed = ['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/bmp', 'image/tiff'];
    if (allowed.includes(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error('Unsupported image format. Use PNG, JPEG, WebP, GIF, BMP, or TIFF.'));
    }
  },
});

// --- Auth: Service account for Vertex AI ---
function loadServiceAccountKey(filePath) {
  const saPath = path.resolve(filePath);
  if (!fs.existsSync(saPath)) {
    console.error(`❌ Service account key not found at ${saPath}`);
    console.error('   Set GOOGLE_APPLICATION_CREDENTIALS or place service_account.json in the project root.');
    process.exit(1);
  }

  let raw = fs.readFileSync(saPath, 'utf8');
  if (raw.includes('\\\\n')) {
    console.log('⚠️  Detected double-escaped newlines in service account key — fixing...');
    raw = raw.replace(/\\\\n/g, '\\n');
    fs.writeFileSync(saPath, raw, 'utf8');
    console.log('✅ Service account key fixed.');
  }

  let credentials;
  try {
    credentials = JSON.parse(raw);
  } catch (e) {
    console.error('❌ Invalid service account JSON:', e.message);
    process.exit(1);
  }

  if (credentials.type !== 'service_account') {
    console.error('❌ Credentials file is not a service account key.');
    process.exit(1);
  }

  process.env.GOOGLE_APPLICATION_CREDENTIALS = saPath;
  return credentials;
}

const serviceAccountPath =
  process.env.GOOGLE_APPLICATION_CREDENTIALS || path.join(__dirname, 'service_account.json');
const serviceAccount = loadServiceAccountKey(serviceAccountPath);

// --- Initialize Google Gen AI with Vertex AI ---
const projectId = process.env.GCP_PROJECT_ID || serviceAccount.project_id;
const location = process.env.GCP_REGION || 'us-central1';
const modelId = process.env.GEMINI_MODEL || 'gemini-2.5-flash';

if (!projectId) {
  console.error('❌ GCP_PROJECT_ID is required. Set it in .env or include project_id in the service account key.');
  process.exit(1);
}

const ai = new GoogleGenAI({
  vertexai: true,
  project: projectId,
  location: location,
  googleAuthOptions: {
    credentials: serviceAccount,
  },
});

console.log(`🔑 Auth: Using service account ${serviceAccount.client_email}`);

console.log(`🧠 Using model: ${modelId}`);
console.log(`📍 Region: ${location}`);
console.log(`📁 Project: ${projectId}`);

// --- Serve static frontend ---
app.use(express.static(path.join(__dirname, 'public')));
app.use(express.json({ limit: '25mb' }));

// --- Language mapping for prompts ---
const LANGUAGE_MAP = {
  auto: 'Detect the language automatically',
  ml: 'Malayalam (മലയാളം)',
  en: 'English',
  hi: 'Hindi (हिन्दी)',
  ta: 'Tamil (தமிழ்)',
  te: 'Telugu (తెలుగు)',
  kn: 'Kannada (ಕನ್ನಡ)',
  bn: 'Bengali (বাংলা)',
  gu: 'Gujarati (ગુજરાતી)',
  mr: 'Marathi (मराठी)',
  pa: 'Punjabi (ਪੰਜਾਬੀ)',
  ur: 'Urdu (اردو)',
  ar: 'Arabic (العربية)',
  fr: 'French (Français)',
  de: 'German (Deutsch)',
  es: 'Spanish (Español)',
  ja: 'Japanese (日本語)',
  ko: 'Korean (한국어)',
  zh: 'Chinese (中文)',
};

function buildOcrPrompt(langCode, langName) {
  const malayalamNote =
    langCode === 'ml' || langCode === 'auto'
      ? ' For Malayalam, preserve chillu characters (ൻ, ൺ, ൾ, ൽ, ർ, ൿ) and conjuncts.'
      : '';

  if (langCode === 'auto') {
    return `Extract all handwritten text from this image. Auto-detect the language. Preserve line breaks and paragraph structure. Read columns left-to-right, top-to-bottom. Pay close attention to diacritical marks and script-specific characters.${malayalamNote} Mark unclear words with [?]. Output only the extracted text.`;
  }

  return `Extract all handwritten text from this image. Primary language: ${langName}. Preserve line breaks and paragraph structure. Read columns left-to-right, top-to-bottom. Pay close attention to diacritical marks and script-specific characters.${malayalamNote} Mark unclear words with [?]. Output only the extracted text.`;
}

function buildOcrRequest(file, langCode) {
  const langName = LANGUAGE_MAP[langCode] || 'auto-detect';
  return {
    langName,
    contents: [
      {
        role: 'user',
        parts: [
          {
            inlineData: {
              data: file.buffer.toString('base64'),
              mimeType: file.mimetype,
            },
          },
          { text: buildOcrPrompt(langCode, langName) },
        ],
      },
    ],
  };
}

function sendSse(res, event, data) {
  res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

// --- OCR API endpoint (non-streaming fallback) ---
app.post('/api/ocr', upload.single('image'), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: 'No image file provided.' });
    }

    const langCode = req.body.language || 'auto';
    const { langName, contents } = buildOcrRequest(req.file, langCode);

    const response = await ai.models.generateContent({
      model: modelId,
      contents,
    });

    const text = response.text || '';

    res.json({
      success: true,
      text: text.trim(),
      model: modelId,
      language: langName,
    });
  } catch (error) {
    console.error('OCR Error:', error);
    res.status(500).json({
      error: 'Failed to extract text from image.',
      details: error.message,
    });
  }
});

// --- OCR streaming endpoint (SSE) ---
app.post('/api/ocr/stream', upload.single('image'), async (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders();

  try {
    if (!req.file) {
      sendSse(res, 'error', { error: 'No image file provided.' });
      return res.end();
    }

    const langCode = req.body.language || 'auto';
    const { langName, contents } = buildOcrRequest(req.file, langCode);

    sendSse(res, 'meta', { model: modelId, language: langName });

    const stream = await ai.models.generateContentStream({
      model: modelId,
      contents,
    });

    let fullText = '';
    for await (const chunk of stream) {
      const delta = chunk.text || '';
      if (!delta) continue;
      fullText += delta;
      sendSse(res, 'chunk', { text: delta });
    }

    sendSse(res, 'done', {
      success: true,
      text: fullText.trim(),
      model: modelId,
      language: langName,
    });
    res.end();
  } catch (error) {
    console.error('OCR Stream Error:', error);
    sendSse(res, 'error', {
      error: 'Failed to extract text from image.',
      details: error.message,
    });
    res.end();
  }
});

// --- Health check ---
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', model: modelId, project: projectId, region: location });
});

// --- Start server ---
app.listen(PORT, '0.0.0.0', () => {
  console.log(`\n🚀 LipiScan running at http://localhost:${PORT}\n`);
});
