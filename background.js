/**
 * background.js — ScrollSnap Service Worker (Manifest V3)
 *
 * Responsabilidades:
 *  1. Escutar o clique no ícone da extensão (chrome.action.onClicked)
 *  2. Injetar content.js na aba ativa
 *  3. Orquestrar a captura e o HUD (Heads-Up Display) de progresso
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
    if (error.message.includes("cannot access") || error.message.includes("restricted")) {
      throw new Error("O ScrollSnap não pode ser usado em páginas do sistema Chrome ou na Web Store.");
    }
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
 * Inclui lógica de retentativa para maior robustez.
 * @param {number} tabId
 * @param {number} retries
 * @returns {Promise<string>} dataUrl
 */
async function captureViewport(tabId, retries = 3) {
  for (let i = 0; i < retries; i++) {
    try {
      const tab = await chrome.tabs.get(tabId);
      return await chrome.tabs.captureVisibleTab(tab.windowId, { format: "png" });
    } catch (error) {
      if (i === retries - 1) {
        throw new Error("Não foi possível capturar a imagem da tela após várias tentativas. Verifique se a aba está visível e focada.");
      }
      console.warn(`[ScrollSnap] Falha na captura (tentativa ${i+1}), tentando novamente...`, error.message);
      await sleep(500); // Espera antes de tentar novamente
    }
  }
}

/**
 * Orquestra a captura de página completa e o HUD.
 * @param {number} tabId
 */
async function runCaptureFlow(tabId) {
  try {
    await ensureContentScriptInjected(tabId);

    // Inicializa o HUD
    const updateHUD = (percent, status) => {
      sendToContent(tabId, { action: "UPDATE_HUD", percent, status }).catch(() => {});
    };

    updateHUD(5, "Analisando a página...");

    // Obtém metadados da página
    const pageInfo = await sendToContent(tabId, { action: "GET_PAGE_INFO" });
    const { totalHeight, viewportHeight, devicePixelRatio } = pageInfo;

    const stepSize = viewportHeight;
    const totalSteps = Math.ceil(totalHeight / stepSize);
    const fragments = [];

    // Prepara a página (topo -> ocultar scrollbar -> congelar fixos)
    await sendToContent(tabId, { action: "SCROLL_TO", y: 0 });
    await sendToContent(tabId, { action: "HIDE_SCROLLBAR" });
    await sendToContent(tabId, { action: "FREEZE_FIXED" });

    try {
      for (let step = 0; step < totalSteps; step++) {
        const scrollY = step * stepSize;
        
        updateHUD(
          Math.round((step / totalSteps) * 80) + 5, 
          `Capturando fragmento ${step + 1} de ${totalSteps}...`
        );

        const scrollResult = await sendToContent(tabId, { action: "SCROLL_TO", y: scrollY });
        const actualY = scrollResult.y;

        await sleep(350); // Aumentado de 250ms para 350ms para garantir renderização de anúncios/lazy-load
        
        // Oculta o HUD para não sair no print
        await sendToContent(tabId, { action: "SET_HUD_VISIBILITY", visible: false });
        await sleep(60); // Pequeno atraso para garantir que a GPU processou a ocultação
        const dataUrl = await captureViewport(tabId);
        await sendToContent(tabId, { action: "SET_HUD_VISIBILITY", visible: true });

        fragments.push({
          dataUrl,
          scrollY: actualY,
          fragmentHeight: viewportHeight,
          viewportHeight,
          devicePixelRatio,
        });
      }
    } finally {
      // Restaura o estado da página
      await sendToContent(tabId, { action: "UNFREEZE_FIXED" });
      await sendToContent(tabId, { action: "SHOW_SCROLLBAR" });
    }

    updateHUD(90, "Costurando a imagem final...");

    const result = await sendToContent(tabId, {
      action: "STITCH",
      fragments,
      totalHeight,
      viewportWidth: pageInfo.viewportWidth,
      devicePixelRatio,
    });

    updateHUD(100, "Concluído! Abrindo resultado...");
    await sleep(500);
    await sendToContent(tabId, { action: "HIDE_HUD" });

    // Salva no storage para a página de resultado capturar e limpa o estado anterior do editor
    await chrome.storage.local.set({ 
      lastCapture: result.dataUrl,
      editorState: null 
    });
    
    // Abre a página de resultado customizada
    chrome.tabs.create({ url: 'result.html' });

  } catch (error) {
    console.error("[ScrollSnap] Erro:", error);
    try {
      // Tenta mostrar o erro no HUD se o content script estiver lá
      await sendToContent(tabId, { action: "SHOW_ERROR_HUD", error: error.message });
    } catch (e) {
      // Fallback: se não puder injetar o HUD, não faz nada (ou poderia usar notificações)
      console.error("[ScrollSnap] Não foi possível mostrar o erro no HUD.");
    }
  }
}

// ─── Disparador (Clique Único no Ícone) ───────────────────────────────────────

chrome.action.onClicked.addListener((tab) => {
  if (tab.id) {
    runCaptureFlow(tab.id);
  }
});
