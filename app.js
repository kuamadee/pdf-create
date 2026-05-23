const MAX_DIMENSIONS = {
  high: 1280,
  balanced: 1920,
  best: 2560,
};

const JPEG_QUALITY = {
  high: 0.55,
  balanced: 0.75,
  best: 0.9,
};

const PAGE_SIZES = {
  a4: [210, 297],
  letter: [216, 279],
};

const state = {
  images: [],
  busy: false,
};

const imageInput = document.getElementById("image-input");
const filenameInput = document.getElementById("filename-input");
const pageSizeSelect = document.getElementById("page-size-select");
const orientationSelect = document.getElementById("orientation-select");
const compressionSelect = document.getElementById("compression-select");
const autoClearInput = document.getElementById("autoclear-input");
const generateButton = document.getElementById("generate-button");
const statusMessage = document.getElementById("status-message");
const imageList = document.getElementById("image-list");
const emptyState = document.getElementById("empty-state");
const imageCount = document.getElementById("image-count");
const originalTotal = document.getElementById("original-total");
const processedTotal = document.getElementById("processed-total");

imageInput.addEventListener("change", async (event) => {
  const files = Array.from(event.target.files || []);
  if (!files.length) {
    return;
  }

  setBusy(true);
  setStatus(`Preparing ${files.length} image${files.length > 1 ? "s" : ""}...`);

  try {
    for (const file of files) {
      const processed = await processImage(file, compressionSelect.value);
      state.images.push(processed);
      render();
    }
    setStatus("Images are ready. Review the order and generate your PDF.");
  } catch (error) {
    console.error(error);
    setStatus("Some images could not be processed. Try smaller files or fewer images at once.");
  } finally {
    imageInput.value = "";
    setBusy(false);
  }
});

compressionSelect.addEventListener("change", async () => {
  if (!state.images.length || state.busy) {
    return;
  }

  setBusy(true);
  setStatus("Updating compression for your current images...");

  try {
    const refreshed = [];
    for (const item of state.images) {
      cleanupImageResources(item);
      refreshed.push(await processImage(item.file, compressionSelect.value));
      renderPartial(refreshed);
    }
    state.images = refreshed;
    render();
    setStatus("Compression updated.");
  } catch (error) {
    console.error(error);
    setStatus("Unable to refresh compression for the current set of images.");
  } finally {
    setBusy(false);
  }
});

generateButton.addEventListener("click", async () => {
  if (!state.images.length || state.busy) {
    return;
  }

  setBusy(true);
  setStatus("Generating PDF in your browser...");

  try {
    const pdfBlob = await buildPdf();
    triggerDownload(pdfBlob, `${safeFilename(filenameInput.value)}.pdf`);
    setStatus("PDF downloaded.");

    if (autoClearInput.checked) {
      window.setTimeout(() => {
        clearAllImages();
        setStatus("Download complete. Temporary image data was cleared.");
      }, 600);
    }
  } catch (error) {
    console.error(error);
    setStatus("PDF generation failed. Try fewer or smaller images.");
  } finally {
    setBusy(false);
  }
});

function render() {
  renderPartial(state.images);
  imageCount.textContent = String(state.images.length);
  originalTotal.textContent = formatMb(sumSizes(state.images, "originalSize"));
  processedTotal.textContent = formatMb(sumSizes(state.images, "processedSize"));
  emptyState.hidden = state.images.length > 0;
  generateButton.disabled = state.busy || !state.images.length;
}

function renderPartial(images) {
  imageList.innerHTML = "";

  images.forEach((item, index) => {
    const card = document.createElement("article");
    card.className = "image-card";

    const preview = document.createElement("img");
    preview.src = item.previewUrl;
    preview.alt = item.file.name;

    const meta = document.createElement("div");
    meta.className = "image-meta";
    meta.innerHTML = `
      <h3>${escapeHtml(item.file.name)}</h3>
      <p>${item.width} x ${item.height}px</p>
      <p>Original ${formatMb(item.originalSize)} | Processed ${formatMb(item.processedSize)}</p>
    `;

    const actions = document.createElement("div");
    actions.className = "image-actions";

    const upButton = buildActionButton("Up", "secondary-button", () => moveImage(index, -1), index === 0);
    const downButton = buildActionButton("Down", "secondary-button", () => moveImage(index, 1), index === images.length - 1);
    const removeButton = buildActionButton("Remove", "danger-button", () => removeImage(index), false);

    actions.append(upButton, downButton, removeButton);
    card.append(preview, meta, actions);
    imageList.append(card);
  });
}

function buildActionButton(label, className, onClick, disabled) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = className;
  button.textContent = label;
  button.disabled = disabled || state.busy;
  button.addEventListener("click", onClick);
  return button;
}

function moveImage(index, direction) {
  const nextIndex = index + direction;
  if (nextIndex < 0 || nextIndex >= state.images.length) {
    return;
  }

  const [item] = state.images.splice(index, 1);
  state.images.splice(nextIndex, 0, item);
  render();
}

function removeImage(index) {
  const [removed] = state.images.splice(index, 1);
  if (removed) {
    cleanupImageResources(removed);
  }
  render();
  setStatus(state.images.length ? "Image removed." : "All images cleared.");
}

function clearAllImages() {
  state.images.forEach(cleanupImageResources);
  state.images = [];
  render();
}

function cleanupImageResources(item) {
  if (item?.previewUrl) {
    URL.revokeObjectURL(item.previewUrl);
  }
  if (item) {
    item.previewUrl = null;
    item.processedBlob = null;
  }
}

async function processImage(file, level) {
  const image = await loadImage(file);
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d", { alpha: false });
  const maxDimension = MAX_DIMENSIONS[level];
  const quality = JPEG_QUALITY[level];

  const scale = Math.min(1, maxDimension / Math.max(image.naturalWidth, image.naturalHeight));
  const width = Math.max(1, Math.round(image.naturalWidth * scale));
  const height = Math.max(1, Math.round(image.naturalHeight * scale));

  canvas.width = width;
  canvas.height = height;
  context.drawImage(image, 0, 0, width, height);

  const processedBlob = await canvasToBlob(canvas, "image/jpeg", quality);
  const previewUrl = URL.createObjectURL(processedBlob);

  canvas.width = 1;
  canvas.height = 1;
  image.src = "";

  return {
    file,
    originalSize: file.size,
    processedSize: processedBlob.size,
    width,
    height,
    previewUrl,
    processedBlob,
  };
}

function loadImage(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const image = new Image();

    image.onload = () => {
      URL.revokeObjectURL(url);
      resolve(image);
    };

    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error(`Unable to load ${file.name}`));
    };

    image.src = url;
  });
}

function canvasToBlob(canvas, type, quality) {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (!blob) {
        reject(new Error("Canvas export failed"));
        return;
      }
      resolve(blob);
    }, type, quality);
  });
}

function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error("Unable to read processed image"));
    reader.readAsDataURL(blob);
  });
}

async function buildPdf() {
  const { jsPDF } = window.jspdf;
  const orientation = orientationSelect.value === "landscape" ? "l" : "p";
  const pageSizeKey = pageSizeSelect.value;
  const doc = new jsPDF({
    orientation,
    unit: "mm",
    format: pageSizeKey,
    compress: true,
  });

  const [pageWidth, pageHeight] = PAGE_SIZES[pageSizeKey];
  const activeWidth = orientation === "l" ? pageHeight : pageWidth;
  const activeHeight = orientation === "l" ? pageWidth : pageHeight;
  const margin = 10;
  const usableWidth = activeWidth - margin * 2;
  const usableHeight = activeHeight - margin * 2;

  for (let index = 0; index < state.images.length; index += 1) {
    const item = state.images[index];
    if (index > 0) {
      doc.addPage(pageSizeKey, orientation);
    }

    const ratio = Math.min(usableWidth / item.width, usableHeight / item.height);
    const renderWidth = item.width * ratio;
    const renderHeight = item.height * ratio;
    const x = (activeWidth - renderWidth) / 2;
    const y = (activeHeight - renderHeight) / 2;
    const dataUrl = await blobToDataUrl(item.processedBlob);

    doc.addImage(dataUrl, "JPEG", x, y, renderWidth, renderHeight, undefined, "FAST");
  }

  return doc.output("blob");
}

function triggerDownload(blob, filename) {
  const downloadUrl = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = downloadUrl;
  anchor.download = filename;
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(downloadUrl), 2000);
}

function setBusy(value) {
  state.busy = value;
  imageInput.disabled = value;
  compressionSelect.disabled = value;
  render();
}

function setStatus(message) {
  statusMessage.textContent = message;
}

function sumSizes(items, key) {
  return items.reduce((sum, item) => sum + item[key], 0);
}

function formatMb(bytes) {
  return `${(bytes / (1024 * 1024)).toFixed(bytes > 0 ? 2 : 0)} MB`;
}

function safeFilename(value) {
  const cleaned = value.trim().replace(/[<>:"/\\|?*\x00-\x1F]/g, "").replace(/\s+/g, "-");
  return cleaned || "my-images";
}

function escapeHtml(value) {
  return value.replace(/[&<>"']/g, (character) => {
    const lookup = {
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;",
    };
    return lookup[character];
  });
}

render();
