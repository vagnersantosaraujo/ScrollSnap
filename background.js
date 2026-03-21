/**
 * background.js — ScrollSnap Service Worker (Manifest V3)
 *
 * Responsabilidades:
 *  1. Receber "START_CAPTURE" do popup.js
 *  2. Injetar content.js na aba ativa
 *  3. Obter dimensões da página
 *  4. Loop: scrollar → capturar fragmento visível → acumular
 *  5. Enviar fragmentos ao content script para costura via Canvas
 *  6. Devolver dataUrl final ao popup
 */

/** Atraso utilitário em ms. */
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Injeta o content.js na aba especificada caso ainda não esteja injetado.
 * @param {number} tabId
 */
async function ensureContentScriptInjected(tabId) {
  try {
    await chrome.scripting.executeScript({
      target: { tabId },
      files: ["content.js"],
    });
  } catch (error) {
    // Se falhar porque a página é restrita (chrome://, edge://, etc.)
    if (error.message.includes("cannot access") || error.message.includes("restricted")) {
      throw new Error("O ScrollSnap não pode ser usado em páginas do sistema Chrome ou na Web Store por motivos de segurança.");
    }
    // Para outros erros, registramos mas tentamos prosseguir se o script já estiver lá.
    console.warn("[ScrollSnap] Aviso na injeção:", error.message);
  }
}

/**
 * Envia uma mensagem a um content script em uma aba e aguarda resposta.
 * @param {number} tabId
 * @param {object} message
 * @returns {Promise<any>}
 */
function sendToContent(tabId, message) {
  return new Promise((resolve, reject) => {
    chrome.tabs.sendMessage(tabId, message, (response) => {
      if (chrome.runtime.lastError) {
        reject(new Error(chrome.runtime.lastError.message));
        return;
      }
      resolve(response);
    });
  });
}

/**
 * Captura o viewport visível da aba e retorna dataUrl PNG.
 * @param {number} tabId
 * @returns {Promise<string>} dataUrl
 */
async function captureViewport(tabId) {
  try {
    const tab = await chrome.tabs.get(tabId);
    return await chrome.tabs.captureVisibleTab(tab.windowId, { format: "png" });
  } catch (error) {
    throw new Error("Falha ao capturar a imagem da tela. Verifique se a página carregou corretamente.");
  }
}

/**
 * Orquestra a captura de página completa.
 * @param {number} tabId
 * @param {function} onProgress - callback(percent: number)
 * @returns {Promise<string>} dataUrl da imagem final
 */
async function captureFullPage(tabId, onProgress) {
  await ensureContentScriptInjected(tabId);

  // Obtém metadados da página (altura total, viewport, devicePixelRatio).
  const pageInfo = await sendToContent(tabId, { action: "GET_PAGE_INFO" });
  const { totalHeight, viewportHeight, devicePixelRatio } = pageInfo;

  // Calcula quantos fragmentos serão necessários.
  const stepSize = viewportHeight;
  const totalSteps = Math.ceil(totalHeight / stepSize);
  const fragments = [];

  // Oculta scrollbar e congela elementos fixos para não aparecer em duplicidade.
  await sendToContent(tabId, { action: "HIDE_SCROLLBAR" });
  await sendToContent(tabId, { action: "FREEZE_FIXED" });

  try {
    for (let step = 0; step < totalSteps; step++) {
      const scrollY = step * stepSize;

      // Rola a página para a posição desejada e aguarda lazy-load.
      await sendToContent(tabId, { action: "SCROLL_TO", y: scrollY });
      // Pequena pausa adicional para elementos dinâmicos renderizarem.
      await sleep(200);

      // Captura o viewport atual.
      const dataUrl = await captureViewport(tabId);

      // Determina a altura real deste fragmento (último fragmento pode ser menor).
      const remainingHeight = totalHeight - scrollY;
      const fragmentHeight = Math.min(stepSize, remainingHeight);

      fragments.push({
        dataUrl,
        scrollY,
        fragmentHeight,
        viewportHeight,
        devicePixelRatio,
      });

      const percent = Math.round(((step + 1) / totalSteps) * 90);
      onProgress(percent);
    }
  } finally {
    // Restaura elementos fixos e scrollbar independente de erro.
    await sendToContent(tabId, { action: "UNFREEZE_FIXED" });
    await sendToContent(tabId, { action: "SHOW_SCROLLBAR" });
    // Retorna ao topo da página.
    await sendToContent(tabId, { action: "SCROLL_TO", y: 0 });
  }

  onProgress(92);

  // Envia fragmentos ao content script para costura via Canvas API.
  const result = await sendToContent(tabId, {
    action: "STITCH",
    fragments,
    totalHeight,
    viewportWidth: pageInfo.viewportWidth,
    devicePixelRatio,
  });

  onProgress(100);
  return result.dataUrl;
}

// ─── Listener de Mensagens ────────────────────────────────────────────────────

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.action !== "START_CAPTURE") return false;

  // Precisamos retornar true para manter o canal assíncrono aberto.
  (async () => {
    try {
      const [activeTab] = await chrome.tabs.query({
        active: true,
        currentWindow: true,
      });

      if (!activeTab?.id) {
        sendResponse({ success: false, error: "Nenhuma aba ativa encontrada." });
        return;
      }

      const tabId = activeTab.id;

      // Envia progresso de volta ao popup via mensagem separada.
      const onProgress = (percent) => {
        chrome.runtime
          .sendMessage({ action: "PROGRESS", percent })
          .catch(() => {
            // Popup pode ter sido fechado; ignora o erro.
          });
      };

      const dataUrl = await captureFullPage(tabId, onProgress);
      sendResponse({ success: true, dataUrl });
    } catch (error) {
      console.error("[ScrollSnap] Erro na captura:", error);
      sendResponse({ success: false, error: error.message });
    }
  })();

  return true; // Mantém canal aberto para resposta assíncrona.
});
