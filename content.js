/**
 * content.js — ScrollSnap Content Script
 *
 * Responsabilidades:
 *  1. Informar dimensões da página ao background
 *  2. Rolar a página para posições específicas
 *  3. Ocultar/exibir scrollbar durante a captura
 *  4. Costurar os fragmentos PNG num único Canvas e retornar dataUrl
 */

/**
 * Aguarda o próximo frame de animação do browser.
 * @returns {Promise<void>}
 */
const waitForFrame = () =>
  new Promise((resolve) => requestAnimationFrame(() => resolve()));

/**
 * Aguarda um tempo em ms.
 * @param {number} ms
 * @returns {Promise<void>}
 */
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Carrega uma imagem a partir de um dataUrl e retorna o HTMLImageElement.
 * @param {string} dataUrl
 * @returns {Promise<HTMLImageElement>}
 */
function loadImage(dataUrl) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = (e) => reject(new Error(`Falha ao carregar fragmento: ${e}`));
    img.src = dataUrl;
  });
}

// ─── Manipulação de Elementos Fixos/Sticky ────────────────────────────────────

let frozenElements = [];

/**
 * Identifica e altera temporariamente elementos fixed/sticky para que não se repitam.
 * É essencial que isso seja chamado quando a página está no topo (scrollY = 0).
 */
function freezeFixedElements() {
  const all = document.querySelectorAll("*");
  frozenElements = [];

  for (const el of all) {
    const style = window.getComputedStyle(el);
    const position = style.getPropertyValue("position");

    if (position === "fixed" || position === "sticky") {
      frozenElements.push({
        element: el,
        originalPosition: el.style.position,
      });

      // Transformamos 'fixed' em 'absolute' para que ele role junto com a página
      // em vez de ficar preso no topo do viewport em todos os fragmentos.
      if (position === "fixed") {
        el.style.setProperty("position", "absolute", "important");
      }
      
      // Transformamos 'sticky' em 'relative' (ou 'static') para o mesmo efeito.
      if (position === "sticky") {
        el.style.setProperty("position", "relative", "important");
      }
    }
  }
}

/**
 * Restaura o posicionamento original dos elementos.
 */
function unfreezeFixedElements() {
  for (const item of frozenElements) {
    item.element.style.position = item.originalPosition;
  }
  frozenElements = [];
}

// ─── Manipulação de Scrollbar ─────────────────────────────────────────────────

let originalOverflow = "";

function hideScrollbar() {
  originalOverflow = document.documentElement.style.overflow;
  document.documentElement.style.overflow = "hidden";
}

function showScrollbar() {
  document.documentElement.style.overflow = originalOverflow;
}

// ─── Costura dos Fragmentos ───────────────────────────────────────────────────

/**
 * Costura os fragmentos capturados num único canvas e retorna dataUrl PNG.
 *
 * Cada fragmento captura o viewport inteiro, mas apenas a fatia correspondente
 * ao intervalo [scrollY, scrollY + fragmentHeight] é desenhada, eliminando
 * sobreposições causadas pelo scroll não exato em páginas com conteúdo fixo.
 *
 * @param {object[]} fragments
 * @param {number} totalHeight
 * @param {number} viewportWidth
 * @param {number} devicePixelRatio
 * @returns {Promise<string>} dataUrl
 */
async function stitchFragments(fragments, totalHeight, viewportWidth, devicePixelRatio) {
  const dpr = devicePixelRatio || 1;

  const canvas = document.createElement("canvas");
  canvas.width = Math.round(viewportWidth * dpr);
  canvas.height = Math.round(totalHeight * dpr);

  const ctx = canvas.getContext("2d");

  for (const fragment of fragments) {
    const img = await loadImage(fragment.dataUrl);

    // A porção que nos interessa neste fragmento começa no topo da imagem
    // pois o browser captura o viewport exatamente a partir de scrollY.
    // Precisamos compensar quando a página não rolou exatamente pelo stepSize
    // (ex.: no último fragmento ou em páginas com scroll limitado).
    const srcY = 0;
    const srcHeight = Math.round(fragment.fragmentHeight * dpr);
    const destY = Math.round(fragment.scrollY * dpr);

    ctx.drawImage(
      img,
      0, srcY,                        // origem no fragmento
      img.width, srcHeight,           // dimensão do recorte
      0, destY,                       // destino no canvas final
      canvas.width, srcHeight         // dimensão no canvas final
    );
  }

  return canvas.toDataURL("image/png");
}

// ─── Listener de Mensagens ────────────────────────────────────────────────────

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  switch (message.action) {
    case "GET_PAGE_INFO": {
      sendResponse({
        totalHeight: document.documentElement.scrollHeight,
        viewportHeight: window.innerHeight,
        viewportWidth: document.documentElement.clientWidth,
        devicePixelRatio: window.devicePixelRatio || 1,
      });
      return false;
    }

    case "SCROLL_TO": {
      (async () => {
        window.scrollTo({ top: message.y, behavior: "instant" });
        // Aguarda dois frames + 150ms para lazy-load e animações.
        await waitForFrame();
        await waitForFrame();
        await sleep(150);
        sendResponse({ ok: true });
      })();
      return true; // Assíncrono
    }

    case "FREEZE_FIXED": {
      freezeFixedElements();
      sendResponse({ ok: true });
      return false;
    }
 
    case "UNFREEZE_FIXED": {
      unfreezeFixedElements();
      sendResponse({ ok: true });
      return false;
    }
 
    case "HIDE_SCROLLBAR": {
      hideScrollbar();
      sendResponse({ ok: true });
      return false;
    }

    case "SHOW_SCROLLBAR": {
      showScrollbar();
      sendResponse({ ok: true });
      return false;
    }

    case "STITCH": {
      (async () => {
        try {
          const dataUrl = await stitchFragments(
            message.fragments,
            message.totalHeight,
            message.viewportWidth,
            message.devicePixelRatio
          );
          sendResponse({ ok: true, dataUrl });
        } catch (error) {
          sendResponse({ ok: false, error: error.message });
        }
      })();
      return true; // Assíncrono
    }

    default:
      return false;
  }
});
