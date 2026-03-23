/**
 * Teste de Lógica de Costura (Stitching) - ScrollSnap
 * 
 * Este script valida se as coordenadas de recorte (srcY, srcHeight) e 
 * posicionamento (destY) estão corretas para diferentes cenários de DPI e scroll.
 */

function testStitching(fragments, totalHeight, viewportWidth, dpr) {
  console.log(`\n--- Testando: DPR=${dpr}, TotalHeight=${totalHeight}px ---`);
  
  const canvasWidth = Math.round(viewportWidth * dpr);
  const canvasHeight = Math.round(totalHeight * dpr);
  console.log(`Canvas Final: ${canvasWidth}x${canvasHeight}`);

  fragments.forEach((fragment, i) => {
    // Lógica extraída do content.js:stitchFragments
    const srcY = 0;
    const srcHeight = Math.round(fragment.fragmentHeight * dpr);
    const destY = Math.round(fragment.scrollY * dpr);

    console.log(`Frag ${i}: scrollY=${fragment.scrollY}, h=${fragment.fragmentHeight} => destY=${destY}, srcHeight=${srcHeight}`);
    
    // Verificações:
    if (destY + srcHeight > canvasHeight + 1) { // +1 para tolerar arredondamento
       console.error(`  ❌ ERRO: Fragmento ultrapassa altura do canvas! (${destY + srcHeight} > ${canvasHeight})`);
    } else {
       console.log(`  ✅ OK`);
    }
  });
}

// CENÁRIO 1: Página simples (1000px total, 400px viewport, DPR 1)
testStitching([
  { scrollY: 0, fragmentHeight: 400 },
  { scrollY: 400, fragmentHeight: 400 },
  { scrollY: 800, fragmentHeight: 200 }
], 1000, 1280, 1);

// CENÁRIO 2: Página Retina (2000px total, 600px viewport, DPR 2)
testStitching([
  { scrollY: 0, fragmentHeight: 600 },
  { scrollY: 600, fragmentHeight: 600 },
  { scrollY: 1200, fragmentHeight: 600 },
  { scrollY: 1800, fragmentHeight: 200 }
], 2000, 1280, 2);

// CENÁRIO 4: Bug da DownloadHelper (Total 1384, Viewport 962)
// No modelo novo, usamos o scroll real e o fragmentHeight total do viewport.
testStitching([
  { scrollY: 0, fragmentHeight: 962 }, // 1ª Captura
  { scrollY: 422, fragmentHeight: 962 } // 2ª Captura (bateu no fundo)
], 1384, 1280, 1);
