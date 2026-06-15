# LipiScan — Handwritten Text Extractor

A simple, Dockerized web tool that extracts handwritten text from images using **Google Gemini 2.5 Flash** via Vertex AI. Optimized for regional languages like **Malayalam**, Hindi, Tamil, and more.

Export extracted text to **PageMaker** and **CorelDraw** via `.rtf` or `.txt` downloads.

![Node.js](https://img.shields.io/badge/Node.js-20-green)
![Docker](https://img.shields.io/badge/Docker-Ready-blue)
![Gemini](https://img.shields.io/badge/Gemini-2.5_Flash-purple)

---

## Features

- 🖼️ **Drag & Drop** image upload (PNG, JPEG, WebP, GIF, BMP, TIFF)
- 🌐 **18 languages** including Malayalam, Hindi, Tamil, Telugu, Bengali, etc.
- 🤖 **Gemini 2.5 Flash** — latest Google model optimized for multimodal tasks
- ✍️ **Handwriting-aware** — tuned prompts for regional script accuracy (chillu, conjuncts, matras)
- 📋 **Copy to clipboard** — one click copy
- 📄 **Export .txt** — plain text with Unicode BOM for compatibility
- 📝 **Export .rtf** — Rich Text Format, opens directly in PageMaker & CorelDraw
- 🐳 **Docker ready** — single command deploy on EC2

---

## Quick Start

### Prerequisites

1. A **GCP Project** with Vertex AI API enabled
2. A **Service Account JSON** with `Vertex AI User` role
3. **Docker** + **Docker Compose** installed on your EC2 instance

### 1. Clone & Configure

```bash
git clone <your-repo>
cd img-ocr
```

Copy your GCP service account file:
```bash
cp /path/to/your/service_account.json ./service_account.json
```

Edit the `.env` file:
```bash
cp .env.example .env
nano .env
```

```env
GOOGLE_APPLICATION_CREDENTIALS=./service_account.json
GCP_PROJECT_ID=my-gcp-project-id
GCP_REGION=us-central1
GEMINI_MODEL=gemini-2.5-flash
PORT=3000
```

### 2. Run with Docker Compose

```bash
docker compose up -d --build
```

The app will be running at `http://your-ec2-ip:3000`.

### 3. (Optional) Run Locally Without Docker

```bash
npm install
npm run dev
```

---

## Environment Variables

| Variable                        | Required | Description                            | Default            |
| ------------------------------- | -------- | -------------------------------------- | ------------------ |
| `GCP_PROJECT_ID`                | ✅        | Your Google Cloud Project ID           | —                  |
| `GCP_REGION`                    | ❌        | Vertex AI region                       | `us-central1`      |
| `GEMINI_MODEL`                  | ❌        | Gemini model to use                    | `gemini-2.5-flash` |
| `GOOGLE_APPLICATION_CREDENTIALS`| ✅        | Path to service account JSON           | —                  |
| `PORT`                          | ❌        | Server port                            | `3000`             |

---

## Supported Languages

| Code | Language               | Code | Language               |
| ---- | ---------------------- | ---- | ---------------------- |
| auto | Auto Detect            | bn   | Bengali (বাংলা)        |
| ml   | Malayalam (മലയാളം)     | gu   | Gujarati (ગુજરાતી)    |
| en   | English                | mr   | Marathi (मराठी)        |
| hi   | Hindi (हिन्दी)         | pa   | Punjabi (ਪੰਜਾਬੀ)      |
| ta   | Tamil (தமிழ்)          | ur   | Urdu (اردو)            |
| te   | Telugu (తెలుగు)        | ar   | Arabic (العربية)       |
| kn   | Kannada (ಕನ್ನಡ)        | +5   | European & East Asian  |

---

## Export Formats

| Format | Use Case                                              |
| ------ | ----------------------------------------------------- |
| Copy   | Paste directly into any application                   |
| `.txt` | UTF-8 with BOM — universal compatibility              |
| `.rtf` | Rich Text Format — opens in PageMaker & CorelDraw     |

---

## EC2 Deployment Tips

```bash
# Install Docker on Amazon Linux 2023
sudo yum install -y docker
sudo systemctl start docker
sudo systemctl enable docker

# Install Docker Compose
sudo curl -L "https://github.com/docker/compose/releases/latest/download/docker-compose-$(uname -s)-$(uname -m)" -o /usr/local/bin/docker-compose
sudo chmod +x /usr/local/bin/docker-compose

# Add your user to docker group (logout/login after)
sudo usermod -aG docker $USER

# Deploy
docker compose up -d --build
```

Don't forget to open **port 3000** in your EC2 Security Group inbound rules (or put it behind an ALB/Nginx reverse proxy with HTTPS).

---

## License

ISC
