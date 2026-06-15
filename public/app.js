/* ============================================
   LipiScan — Frontend Application Logic
   ============================================ */

(() => {
  'use strict';

  // --- DOM References ---
  const dropzone = document.getElementById('dropzone');
  const dropzoneContent = document.getElementById('dropzone-content');
  const imagePreview = document.getElementById('image-preview');
  const previewImg = document.getElementById('preview-img');
  const fileInput = document.getElementById('file-input');
  const btnRemove = document.getElementById('btn-remove');
  const btnExtract = document.getElementById('btn-extract');
  const btnExtractText = document.getElementById('btn-extract-text');
  const spinner = document.getElementById('spinner');
  const languageSelect = document.getElementById('language-select');

  const resultsEmpty = document.getElementById('results-empty');
  const resultsContent = document.getElementById('results-content');
  const resultsProcessing = document.getElementById('results-processing');
  const processingTitle = document.getElementById('processing-title');
  const processingSubtitle = document.getElementById('processing-subtitle');
  const processingTimer = document.getElementById('processing-timer');
  const processingSteps = document.getElementById('processing-steps');
  const extractedText = document.getElementById('extracted-text');
  const resultsMeta = document.getElementById('results-meta');
  const exportActions = document.getElementById('export-actions');

  const btnCopy = document.getElementById('btn-copy');
  const btnDownloadTxt = document.getElementById('btn-download-txt');
  const btnDownloadRtf = document.getElementById('btn-download-rtf');

  const toast = document.getElementById('toast');
  const toastMessage = document.getElementById('toast-message');

  let selectedFile = null;
  let progressTimerId = null;
  let progressStartedAt = 0;

  const MAX_IMAGE_DIMENSION = 2048;
  const JPEG_QUALITY = 0.85;

  // --- Utility: Show toast ---
  function showToast(message, type = 'success') {
    toastMessage.textContent = message;
    toast.className = 'toast show toast-' + type;
    setTimeout(() => {
      toast.className = 'toast';
    }, 3000);
  }

  // --- Utility: Set results state ---
  function setResultsState(state) {
    resultsEmpty.style.display = state === 'empty' ? 'flex' : 'none';
    resultsContent.style.display = state === 'content' || state === 'streaming' ? 'flex' : 'none';
    resultsProcessing.style.display = state === 'processing' ? 'flex' : 'none';
    exportActions.style.display = state === 'content' ? 'flex' : 'none';
    resultsContent.classList.toggle('streaming', state === 'streaming');
  }

  function setProcessingStage(step, title, subtitle) {
    processingTitle.textContent = title;
    processingSubtitle.textContent = subtitle;
    processingSteps.querySelectorAll('.processing-step').forEach((el) => {
      const current = el.dataset.step;
      el.classList.remove('active', 'done');
      if (current === step) {
        el.classList.add('active');
      } else if (isStepBefore(current, step)) {
        el.classList.add('done');
      }
    });
  }

  function isStepBefore(step, activeStep) {
    const order = ['optimize', 'upload', 'analyze', 'extract'];
    return order.indexOf(step) < order.indexOf(activeStep);
  }

  function startProgressTimer() {
    stopProgressTimer();
    progressStartedAt = Date.now();
    processingTimer.textContent = '0s';
    progressTimerId = window.setInterval(() => {
      const seconds = Math.floor((Date.now() - progressStartedAt) / 1000);
      processingTimer.textContent = `${seconds}s`;
    }, 1000);
  }

  function stopProgressTimer() {
    if (progressTimerId !== null) {
      window.clearInterval(progressTimerId);
      progressTimerId = null;
    }
  }

  function loadImageElement(file) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        URL.revokeObjectURL(url);
        resolve(img);
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        reject(new Error('Could not read the image file.'));
      };
      img.src = url;
    });
  }

  async function optimizeImageForUpload(file) {
    const img = await loadImageElement(file);
    const longestEdge = Math.max(img.width, img.height);
    const alreadySmall =
      longestEdge <= MAX_IMAGE_DIMENSION &&
      file.type === 'image/jpeg' &&
      file.size <= 1.5 * 1024 * 1024;

    if (alreadySmall) {
      return file;
    }

    const scale = Math.min(1, MAX_IMAGE_DIMENSION / longestEdge);
    const width = Math.round(img.width * scale);
    const height = Math.round(img.height * scale);

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Could not prepare the image for upload.');
    }

    ctx.drawImage(img, 0, 0, width, height);

    const blob = await new Promise((resolve, reject) => {
      canvas.toBlob(
        (result) => {
          if (result) resolve(result);
          else reject(new Error('Could not compress the image.'));
        },
        'image/jpeg',
        JPEG_QUALITY
      );
    });

    const baseName = file.name.replace(/\.[^.]+$/, '') || 'image';
    return new File([blob], `${baseName}.jpg`, { type: 'image/jpeg' });
  }

  function updateResultsMeta(model, language, charCount) {
    resultsMeta.innerHTML = `
      <span>Model: <strong>${model}</strong></span>
      <span>Language: <strong>${language}</strong></span>
      <span>${charCount} characters</span>
    `;
  }

  async function streamOcr(formData, handlers) {
    const response = await fetch('/api/ocr/stream', {
      method: 'POST',
      body: formData,
    });

    if (!response.ok) {
      let message = 'OCR failed';
      try {
        const data = await response.json();
        message = data.error || data.details || message;
      } catch {
        message = `Request failed (${response.status})`;
      }
      throw new Error(message);
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let currentEvent = null;

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() || '';

      for (const line of lines) {
        if (line.startsWith('event: ')) {
          currentEvent = line.slice(7).trim();
          continue;
        }

        if (!line.startsWith('data: ') || !currentEvent) continue;

        const payload = JSON.parse(line.slice(6));
        if (currentEvent === 'meta') handlers.onMeta(payload);
        else if (currentEvent === 'chunk') handlers.onChunk(payload);
        else if (currentEvent === 'done') handlers.onDone(payload);
        else if (currentEvent === 'error') {
          throw new Error(payload.error || payload.details || 'OCR failed');
        }

        currentEvent = null;
      }
    }
  }

  // --- File selection ---
  function handleFile(file) {
    if (!file) return;

    const allowed = ['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/bmp', 'image/tiff'];
    if (!allowed.includes(file.type)) {
      showToast('Unsupported format. Use PNG, JPEG, or WebP.', 'error');
      return;
    }

    if (file.size > 20 * 1024 * 1024) {
      showToast('File is too large. Maximum 20MB.', 'error');
      return;
    }

    selectedFile = file;

    const reader = new FileReader();
    reader.onload = (e) => {
      previewImg.src = e.target.result;
      dropzoneContent.style.display = 'none';
      imagePreview.style.display = 'flex';
      btnExtract.disabled = false;
    };
    reader.readAsDataURL(file);
  }

  function clearFile() {
    selectedFile = null;
    previewImg.src = '';
    dropzoneContent.style.display = 'block';
    imagePreview.style.display = 'none';
    btnExtract.disabled = true;
    fileInput.value = '';
  }

  // --- Drag & Drop ---
  dropzone.addEventListener('click', () => fileInput.click());

  dropzone.addEventListener('dragover', (e) => {
    e.preventDefault();
    dropzone.classList.add('drag-over');
  });

  dropzone.addEventListener('dragleave', () => {
    dropzone.classList.remove('drag-over');
  });

  dropzone.addEventListener('drop', (e) => {
    e.preventDefault();
    dropzone.classList.remove('drag-over');
    const file = e.dataTransfer.files[0];
    handleFile(file);
  });

  fileInput.addEventListener('change', (e) => {
    handleFile(e.target.files[0]);
  });

  btnRemove.addEventListener('click', (e) => {
    e.stopPropagation();
    clearFile();
  });

  // --- Extract Text ---
  btnExtract.addEventListener('click', async () => {
    if (!selectedFile) return;

    btnExtract.disabled = true;
    btnExtract.classList.add('processing');
    btnExtractText.textContent = 'Processing...';
    spinner.style.display = 'block';
    setResultsState('processing');
    startProgressTimer();
    setProcessingStage('optimize', 'Optimizing image...', 'Resizing for faster upload and analysis');

    let streamMeta = null;
    let streamedText = '';

    try {
      const optimizedFile = await optimizeImageForUpload(selectedFile);
      setProcessingStage('upload', 'Uploading image...', 'Sending optimized image to Gemini');

      const formData = new FormData();
      formData.append('image', optimizedFile);
      formData.append('language', languageSelect.value);

      await streamOcr(formData, {
        onMeta: (data) => {
          streamMeta = data;
          setProcessingStage('analyze', 'Analyzing handwriting...', 'Gemini is reading your image');
        },
        onChunk: (data) => {
          if (!data.text) return;

          if (!streamedText) {
            extractedText.value = '';
            setResultsState('streaming');
            setProcessingStage('extract', 'Extracting text...', 'Text will appear as it is recognized');
          }

          streamedText += data.text;
          extractedText.value = streamedText;
          extractedText.scrollTop = extractedText.scrollHeight;

          if (streamMeta) {
            updateResultsMeta(streamMeta.model, streamMeta.language, streamedText.length);
          }
        },
        onDone: (data) => {
          const finalText = (data.text || streamedText).trim();
          if (!finalText) {
            extractedText.value = '';
            setResultsState('empty');
            showToast('No text found in the image.', 'error');
            return;
          }

          extractedText.value = finalText;
          updateResultsMeta(data.model, data.language, finalText.length);
          setResultsState('content');
          showToast('Text extracted successfully!', 'success');
        },
      });
    } catch (err) {
      console.error('OCR Error:', err);
      setResultsState('empty');
      showToast(err.message || 'Failed to extract text.', 'error');
    } finally {
      stopProgressTimer();
      btnExtract.disabled = false;
      btnExtract.classList.remove('processing');
      btnExtractText.textContent = 'Extract Text';
      spinner.style.display = 'none';
    }
  });

  // --- Export: Copy ---
  btnCopy.addEventListener('click', async () => {
    const text = extractedText.value;
    if (!text) return;

    try {
      await navigator.clipboard.writeText(text);
      showToast('Copied to clipboard!', 'success');
    } catch {
      // Fallback
      extractedText.select();
      document.execCommand('copy');
      showToast('Copied to clipboard!', 'success');
    }
  });

  // --- Export: Download .txt ---
  btnDownloadTxt.addEventListener('click', () => {
    const text = extractedText.value;
    if (!text) return;

    // Use BOM for proper Unicode handling in external apps
    const BOM = '\uFEFF';
    const blob = new Blob([BOM + text], { type: 'text/plain;charset=utf-8' });
    downloadBlob(blob, 'extracted-text.txt');
    showToast('Downloaded .txt file', 'success');
  });

  // --- Export: Download .rtf (for PageMaker / CorelDraw) ---
  btnDownloadRtf.addEventListener('click', () => {
    const text = extractedText.value;
    if (!text) return;

    const rtfContent = textToRtf(text);
    const blob = new Blob([rtfContent], { type: 'application/rtf' });
    downloadBlob(blob, 'extracted-text.rtf');
    showToast('Downloaded .rtf file — open in PageMaker or CorelDraw', 'success');
  });

  // --- Helper: Download blob as file ---
  function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  // --- Helper: Convert text to RTF format ---
  // RTF with Unicode support so Malayalam / Devanagari etc. render correctly in
  // PageMaker and CorelDraw
  function textToRtf(text) {
    let rtfBody = '';

    for (let i = 0; i < text.length; i++) {
      const code = text.charCodeAt(i);

      if (code === 10) {
        // Newline → RTF paragraph break
        rtfBody += '\\par\n';
      } else if (code === 13) {
        // Skip carriage returns (handled by \n)
        continue;
      } else if (code === 9) {
        rtfBody += '\\tab ';
      } else if (code === 92) {
        rtfBody += '\\\\';
      } else if (code === 123) {
        rtfBody += '\\{';
      } else if (code === 125) {
        rtfBody += '\\}';
      } else if (code > 127) {
        // Unicode character: \uN? format
        // The "?" is a placeholder for readers that don't understand \u
        if (code > 32767) {
          // RTF uses signed 16-bit integers
          rtfBody += '\\u' + (code - 65536) + '?';
        } else {
          rtfBody += '\\u' + code + '?';
        }
      } else {
        rtfBody += text[i];
      }
    }

    // Build RTF document with Unicode support
    // \ansi\ansicpg1252 is the base encoding
    // \deff0 sets default font
    // Font table includes a Unicode-capable font
    return (
      '{\\rtf1\\ansi\\ansicpg1252\\deff0' +
      '{\\fonttbl{\\f0\\fswiss\\fcharset0 Arial;}{\\f1\\fnil\\fcharset0 Noto Sans;}}' +
      '\\viewkind4\\uc1\\pard\\f0\\fs24 ' +
      rtfBody +
      '\\par}'
    );
  }
})();
