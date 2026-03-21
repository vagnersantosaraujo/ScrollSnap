/**
 * popup.js — ScrollSnap
 *
 * Lógica do popup: comunicação com o background service worker,
 * atualização da UI de progresso e geração do link de download.
 */

// ─── Referências de Elementos ─────────────────────────────────────────────────

const btnCapture = /** @type {HTMLButtonElement} */ (document.getElementById("btn-capture"));
const btnRetry = /** @type {HTMLButtonElement} */ (document.getElementById("btn-retry"));
const progressSection = /** @type {HTMLElement} */ (document.getElementById("progress-section"));
const progressFill = /** @type {HTMLElement} */ (document.getElementById("progress-fill"));
const progressLabel = /** @type {HTMLParagraphElement} */ (document.getElementById("progress-label"));
const progressBar = progressSection.querySelector("[role='progressbar']");
const resultSection = /** @type {HTMLElement} */ (document.getElementById("result-section"));
const errorSection = /** @type {HTMLElement} */ (document.getElementById("error-section"));
const errorMessage = /** @type {HTMLParagraphElement} */ (document.getElementById("error-message"));
const downloadLink = /** @type {HTMLAnchorElement} */ (document.getElementById("download-link"));

// ─── Estados da UI ────────────────────────────────────────────────────────────

/** @typedef {"idle" | "capturing" | "done" | "error"} UIState */

/**
 * Aplica o estado visual correto ao popup.
 * @param {UIState} state
 */
function setUIState(state) {
  // Ocultar todas as seções dinâmicas primeiro.
  progressSection.setAttribute("aria-hidden", "true");
  resultSection.setAttribute("aria-hidden", "true");
  errorSection.setAttribute("aria-hidden", "true");
  progressSection.classList.remove("progress-section--visible");
  resultSection.classList.remove("result-section--visible");
  errorSection.classList.remove("error-section--visible");

  switch (state) {
    case "idle":
      btnCapture.disabled = false;
      btnCapture.classList.remove("md-btn--loading");
      break;

    case "capturing":
      btnCapture.disabled = true;
      btnCapture.classList.add("md-btn--loading");
      progressSection.setAttribute("aria-hidden", "false");
      progressSection.classList.add("progress-section--visible");
      break;

    case "done":
      btnCapture.disabled = false;
      btnCapture.classList.remove("md-btn--loading");
      resultSection.setAttribute("aria-hidden", "false");
      resultSection.classList.add("result-section--visible");
      break;

    case "error":
      btnCapture.disabled = false;
      btnCapture.classList.remove("md-btn--loading");
      errorSection.setAttribute("aria-hidden", "false");
      errorSection.classList.add("error-section--visible");
      break;
  }
}

// ─── Atualização de Progresso ─────────────────────────────────────────────────

/**
 * Atualiza a barra de progresso e o rótulo descritivo.
 * @param {number} percent - Valor de 0 a 100.
 */
function updateProgress(percent) {
  const clamped = Math.max(0, Math.min(100, percent));
  progressFill.style.width = `${clamped}%`;
  progressBar?.setAttribute("aria-valuenow", String(clamped));

  if (clamped < 30) {
    progressLabel.textContent = "Analisando a página…";
  } else if (clamped < 70) {
    progressLabel.textContent = `Capturando fragmentos… ${clamped}%`;
  } else if (clamped < 95) {
    progressLabel.textContent = `Costurando a imagem… ${clamped}%`;
  } else {
    progressLabel.textContent = "Finalizando…";
  }
}

// ─── Geração do Link de Download ──────────────────────────────────────────────

/**
 * Gera um nome de arquivo com timestamp e configura o link de download.
 * @param {string} dataUrl
 */
function setupDownloadLink(dataUrl) {
  const now = new Date();
  const timestamp = now
    .toISOString()
    .replace(/[:.]/g, "-")
    .slice(0, 19);
  const filename = `scrollsnap-${timestamp}.png`;

  downloadLink.href = dataUrl;
  downloadLink.download = filename;

  // Dispara o download automaticamente.
  downloadLink.click();
}

// ─── Listener de Mensagens do Background ─────────────────────────────────────

/**
 * Ouve mensagens de progresso emitidas pelo background service worker.
 */
chrome.runtime.onMessage.addListener((message) => {
  if (message.action === "PROGRESS") {
    updateProgress(message.percent);
  }
});

/**
 * Traduz erros técnicos do Chrome para mensagens amigáveis em português.
 * @param {string} message
 * @returns {string}
 */
function mapChromeError(message) {
  const lowerMessage = message.toLowerCase();

  if (lowerMessage.includes("could not establish connection")) {
    return "Não foi possível conectar à página. Tente recarregá-la antes de capturar.";
  }
  if (lowerMessage.includes("is not allowed") || lowerMessage.includes("cannot access")) {
    return "O ScrollSnap não pode acessar esta página (ex: páginas internas do Chrome ou Web Store).";
  }
  if (lowerMessage.includes("tab was closed") || lowerMessage.includes("no tab with id")) {
    return "A aba foi fechada ou não foi encontrada durante a captura.";
  }
  if (lowerMessage.includes("scripting") || lowerMessage.includes("injection")) {
    return "Erro ao injetar o script de captura. Tente novamente em outra aba.";
  }
  if (lowerMessage.includes("canvas") || lowerMessage.includes("too large") || lowerMessage.includes("memory")) {
    return "A página é muito grande para a memória do navegador processar a imagem.";
  }
  if (lowerMessage.includes("permissions") || lowerMessage.includes("denied")) {
    return "A extensão não tem permissão para realizar esta ação nesta aba.";
  }

  // Se for qualquer outra mensagem em inglês, retornamos um erro genérico em PT-BR
  console.warn("[ScrollSnap] Erro nativo:", message);
  return "Ocorreu um erro técnico inesperado. Por favor, recarregue a página e tente novamente.";
}

/**
 * Inicia o processo de captura enviando mensagem ao background.
 */
async function startCapture() {
  setUIState("capturing");
  updateProgress(0);

  try {
    const response = await chrome.runtime.sendMessage({ action: "START_CAPTURE" });

    if (!response?.success) {
      throw new Error(response?.error ?? "Erro desconhecido durante a captura.");
    }

    setupDownloadLink(response.dataUrl);
    
    // Abre a imagem em uma nova aba para visualização imediata.
    chrome.tabs.create({ url: response.dataUrl });
    
    setUIState("done");
  } catch (err) {
    console.error("[ScrollSnap] Erro:", err);
    let msg = "Ocorreu um erro inesperado. Tente novamente.";
    
    if (err instanceof Error) {
      msg = mapChromeError(err.message);
    }
    
    errorMessage.textContent = msg;
    setUIState("error");
  }
}

// ─── Event Listeners ──────────────────────────────────────────────────────────

btnCapture.addEventListener("click", startCapture);
btnRetry.addEventListener("click", startCapture);

// Inicializa no estado padrão.
setUIState("idle");
