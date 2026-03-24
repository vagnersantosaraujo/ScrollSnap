/**
 * result.js — Suite de Edição Profissional v3.8: OCR Real com Tesseract.js.
 */

document.addEventListener("DOMContentLoaded", async () => {
    const imgElement = document.getElementById("resultImage");
    const downloadBtn = document.getElementById("downloadBtn");
    const copyBtn = document.getElementById("copyBtn");
    const editBtn = document.getElementById("editBtn");
    const ocrBtn = document.getElementById("ocrBtn");
    const applyEditBtn = document.getElementById("applyEditBtn");
    const cancelEditBtn = document.getElementById("cancelEditBtn");
    
    const toolMove = document.getElementById("toolMove");
    const toolCrop = document.getElementById("toolCrop");
    const toolStamp = document.getElementById("toolStamp");
    const toolText = document.getElementById("toolText");
    const toolDraw = document.getElementById("toolDraw");
    const toolRect = document.getElementById("toolRect");
    const toolArrow = document.getElementById("toolArrow");
    const deleteBtn = document.getElementById("deleteBtn");
    const undoBtn = document.getElementById("undoBtn");
    const redoBtn = document.getElementById("redoBtn");
    
    const colorPicker = document.getElementById("colorPicker");
    const thicknessPicker = document.getElementById("thicknessPicker");
    
    const normalActions = document.getElementById("normalActions");
    const editActions = document.getElementById("editActions");
    const editOverlay = document.getElementById("editOverlay");
    const cropSelection = document.getElementById("cropSelection");
    
    const drawingCanvas = document.getElementById("drawingCanvas");
    const tempCanvas = document.getElementById("tempCanvas");
    const dctx = drawingCanvas.getContext("2d");
    const tctx = tempCanvas.getContext("2d");
    
    const statusInfo = document.getElementById("statusInfo");
    const toast = document.getElementById("toast");

    // --- Core State ---
    let originalImageDataUrl = null;
    let flattenedImageDataUrl = null;
    let isEditMode = false;
    let currentTool = null;
    let currentColor = "#202124";
    let currentWeight = 5;
    
    let shapes = [];
    let history = [];
    let redoStack = [];
    let selectedShapes = []; // Agora suporta múltiplos itens
    
    let nextStampNumber = 1;
    let isInputActive = false;
    let lastClickTime = 0;
    
    let isOcrMode = false; // Modo OCR standalone (sem edit mode)
    let isActionActive = false;
    let isMarqueeActive = false; // Controle da seleção por área
    let activeHandle = null; 
    let startX, startY;
    let cropRect = { x: 0, y: 0, w: 0, h: 0 };
    let dragOffset = { x: 0, y: 0 };
    let marqueeRect = { x: 0, y: 0, w: 0, h: 0 };
    let isCurveDragging = false;
    let activeCurveShape = null;
    let activeCurvePointIndex = -1; // Índice do ponto sendo arrastado
    let isResizing = false;
    let activeResizeHandle = null; // nw, n, ne, w, e, sw, s, se
    let activeResizeShape = null;
    const selectionMarquee = document.getElementById("selectionMarquee");
    const textSelectRegion = document.getElementById("textSelectRegion");
    let isTextSelecting = false;
    let textSelectRect = { x: 0, y: 0, w: 0, h: 0 };

    function showToast(message) {
        toast.textContent = message; toast.classList.add("show");
        setTimeout(() => toast.classList.remove("show"), 3000);
    }

    function updateStampCounter() {
        const numbers = shapes.filter(s => s.type === "stamp").map(s => s.number).sort((a,b) => a-b);
        nextStampNumber = 1;
        for (let n of numbers) {
            if (n === nextStampNumber) nextStampNumber++;
            else if (n > nextStampNumber) break;
        }
    }

    function saveState() {
        history.push(JSON.stringify({ shapes, cropRect, nextStampNumber }));
        if (history.length > 50) history.shift();
        redoStack = [];
    }

    function undo() {
        if (history.length === 0) return;
        redoStack.push(JSON.stringify({ shapes, cropRect, nextStampNumber }));
        const state = JSON.parse(history.pop());
        shapes = state.shapes; cropRect = state.cropRect; 
        selectedShapes = []; // Limpa seleção para evitar referências quebradas
        updateStampCounter(); // Recalcula baseado no novo estado
        updateCropUI(); redraw();
    }

    function redo() {
        if (redoStack.length === 0) return;
        history.push(JSON.stringify({ shapes, cropRect, nextStampNumber }));
        const state = JSON.parse(redoStack.pop());
        shapes = state.shapes; cropRect = state.cropRect; 
        selectedShapes = [];
        updateStampCounter(); 
        updateCropUI(); redraw();
    }

    // --- Initialization ---
    try {
        const data = await chrome.storage.local.get(["lastCapture", "editorState"]);
        if (data && data.lastCapture) {
            originalImageDataUrl = data.lastCapture;
            flattenedImageDataUrl = originalImageDataUrl;
            if (data.editorState) {
                const s = JSON.parse(data.editorState);
                shapes = s.shapes || []; 
                cropRect = s.cropRect || { x: 0, y: 0, w: 0, h: 0 };
                updateStampCounter();
                if (cropRect.w > 10) generateFlattenedImage();
                else imgElement.src = flattenedImageDataUrl;
            } else { imgElement.src = flattenedImageDataUrl; }
        } else {
            statusInfo.textContent = "Modo de Teste (v3.4)";
            // Mock visível (500x500 branco)
            const canvasMock = document.createElement('canvas');
            canvasMock.width = 1920; canvasMock.height = 1080;
            const ctxMock = canvasMock.getContext('2d');
            ctxMock.fillStyle = '#FFFFFF';
            ctxMock.fillRect(0, 0, 1920, 1080);
            originalImageDataUrl = canvasMock.toDataURL();
            flattenedImageDataUrl = originalImageDataUrl;
            imgElement.src = originalImageDataUrl;
            [drawingCanvas, tempCanvas].forEach(c => { c.width = 1920; c.height = 1080; });
            redraw();
        }
    } catch (e) { statusInfo.textContent = "Erro ao carregar."; }

    function getScale() {
        return { x: imgElement.naturalWidth / imgElement.offsetWidth, y: imgElement.naturalHeight / imgElement.offsetHeight };
    }

    function getFontSize(weight) {
        const sizes = { 2: 14, 5: 24, 9: 42, 15: 64 };
        return sizes[weight] || 24;
    }

    // --- Toolbar ---
    const toolNameMap = {
        move: "toolMove", crop: "toolCrop",
        stamp: "toolStamp", text: "toolText", draw: "toolDraw",
        rect: "toolRect", arrow: "toolArrow"
    };
    const toolDisplayNames = {
        move: "Mover", selectText: "Selecionar Texto", crop: "Recortar",
        stamp: "Carimbo", text: "Texto", draw: "Lápis",
        rect: "Retângulo", arrow: "Seta"
    };
    const switchTool = (tool) => {
        if (isInputActive) return;
        currentTool = (currentTool === tool) ? null : tool;
        [toolMove, toolCrop, toolStamp, toolText, toolDraw, toolRect, toolArrow].forEach(btn => btn.classList.remove("active"));
        if (currentTool && toolNameMap[currentTool]) {
            document.getElementById(toolNameMap[currentTool]).classList.add("active");
        }
        // Cursor: I-beam para selectText, default para outras
        if (currentTool === "selectText") {
            editOverlay.style.cursor = "text";
        } else {
            editOverlay.style.cursor = "default";
        }
        statusInfo.textContent = currentTool ? `Ferramenta: ${toolDisplayNames[currentTool] || currentTool}` : "Selecione uma ferramenta";
        // Limpa seleção de texto visual ao trocar ferramenta
        textSelectRegion.style.display = "none";
        selectedShapes = []; redraw();
    };

    toolMove.onclick = () => switchTool("move");
    toolCrop.onclick = () => switchTool("crop");
    toolStamp.onclick = () => switchTool("stamp");
    toolText.onclick = () => switchTool("text");
    toolDraw.onclick = () => switchTool("draw");
    toolRect.onclick = () => switchTool("rect");
    toolArrow.onclick = () => switchTool("arrow");
    undoBtn.onclick = undo; redoBtn.onclick = redo;

    colorPicker.onclick = (e) => {
        const circle = e.target.closest(".color-circle");
        if (circle) {
            document.querySelectorAll(".color-circle").forEach(c => c.classList.remove("active"));
            circle.classList.add("active");
            currentColor = circle.dataset.color;
            if (selectedShapes.length > 0) {
                saveState();
                selectedShapes.forEach(s => s.color = currentColor);
                redraw();
            }
        }
    };

    thicknessPicker.onclick = (e) => {
        const item = e.target.closest(".thick-item");
        if (item) {
            document.querySelectorAll(".thick-item").forEach(i => i.classList.remove("active"));
            item.classList.add("active");
            currentWeight = parseInt(item.dataset.weight);
            if (selectedShapes.length > 0) {
                saveState();
                selectedShapes.forEach(s => s.weight = currentWeight);
                redraw();
            }
        }
    };

    // --- Modes ---
    editBtn.onclick = () => {
        if (isOcrMode) exitOcrMode();
        isEditMode = true;
        normalActions.style.display = "none"; editActions.style.display = "flex";
        editOverlay.style.display = "block";
        imgElement.src = originalImageDataUrl;
        imgElement.onload = () => {
            const w = imgElement.offsetWidth, h = imgElement.offsetHeight;
            [drawingCanvas, tempCanvas].forEach(c => { c.width = w; c.height = h; });
            switchTool(null); updateCropUI(); redraw();
        };
    };

    // --- OCR Mode (standalone, sem edit mode) ---
    function enterOcrMode() {
        isOcrMode = true;
        editOverlay.style.display = "block";
        editOverlay.style.cursor = "text";
        ocrBtn.classList.add("active");
        statusInfo.textContent = "OCR: Selecione a região do texto";
        // Garante canvas dimensionados
        const w = imgElement.offsetWidth, h = imgElement.offsetHeight;
        [drawingCanvas, tempCanvas].forEach(c => { c.width = w; c.height = h; });
    }

    function exitOcrMode() {
        isOcrMode = false;
        isTextSelecting = false;
        editOverlay.style.display = "none";
        editOverlay.style.cursor = "default";
        textSelectRegion.style.display = "none";
        ocrBtn.classList.remove("active");
        statusInfo.textContent = "Capture ready";
    }

    ocrBtn.onclick = () => {
        if (isOcrMode) { exitOcrMode(); return; }
        if (isEditMode) return; // Já está no edit mode
        enterOcrMode();
    };

    cancelEditBtn.onclick = () => {
        if (isInputActive) return;
        isEditMode = false;
        normalActions.style.display = "flex"; editActions.style.display = "none";
        editOverlay.style.display = "none"; cropSelection.style.display = "none";
        imgElement.src = flattenedImageDataUrl;
    };

    function isMouseOnShape(x, y, shape) {
        if (shape.type === "rect") {
            const m = 6;
            return x >= shape.x - m && x <= shape.x + shape.w + m && y >= shape.y - m && y <= shape.y + shape.h + m;
        } else if (shape.type === "draw") {
            return shape.points.some(p => Math.hypot(p.x - x, p.y - y) < 12);
        } else if (shape.type === "arrow") {
            const b = getShapeBounds(shape);
            const m = 10;
            return x >= b.x - m && x <= b.x + b.w + m && y >= b.y - m && y <= b.y + b.h + m;
        } else if (shape.type === "stamp") {
            return Math.hypot(shape.x - x, shape.y - y) < 22;
        } else if (shape.type === "text") {
            dctx.font = `bold ${getFontSize(shape.weight)}px Segoe UI, Roboto`;
            const metrics = dctx.measureText(shape.text);
            const fontHeight = getFontSize(shape.weight);
            const m = 6;
            return x >= shape.x - m && x <= shape.x + metrics.width + m && y >= shape.y - m && y <= shape.y + fontHeight + m;
        }
        return false;
    }

    editOverlay.onmousedown = (e) => {
        // Modo OCR standalone
        if (isOcrMode && !isEditMode) {
            isTextSelecting = true;
            const rect = editOverlay.getBoundingClientRect();
            const sx = e.clientX - rect.left;
            const sy = e.clientY - rect.top;
            textSelectRect = { x: sx, y: sy, w: 0, h: 0 };
            textSelectRegion.style.display = "block";
            updateTextSelectUI();
            return;
        }
        if (!isEditMode || !currentTool || isInputActive) return;

        // Ferramenta de Seleção de Texto
        if (currentTool === "selectText") {
            isTextSelecting = true;
            const rect = editOverlay.getBoundingClientRect();
            const sx = e.clientX - rect.left;
            const sy = e.clientY - rect.top;
            textSelectRect = { x: sx, y: sy, w: 0, h: 0 };
            textSelectRegion.style.display = "block";
            updateTextSelectUI();
            return;
        }

        isActionActive = true;
        const rect = editOverlay.getBoundingClientRect();
        startX = e.clientX - rect.left; startY = e.clientY - rect.top;

        const now = Date.now();
        const isDoubleClick = now - lastClickTime < 300;
        lastClickTime = now;

        const isMod = e.ctrlKey || e.metaKey;

        if (currentTool === "move") {
            // Verifica alças de curvatura primeiro
            for (let s of selectedShapes) {
                if (s.type === "arrow") {
                    const pts = s.controlPoints && s.controlPoints.length > 0 ? s.controlPoints : [{x: (s.x1 + s.x2) / 2, y: (s.y1 + s.y2) / 2}];
                    for (let i = 0; i < pts.length; i++) {
                        if (Math.hypot(pts[i].x - startX, pts[i].y - startY) < 12) {
                            isCurveDragging = true;
                            activeCurveShape = s;
                            activeCurvePointIndex = i;
                            if (!s.controlPoints || s.controlPoints.length === 0) {
                                s.controlPoints = [{x: pts[i].x, y: pts[i].y}];
                                activeCurvePointIndex = 0;
                            }
                            saveState();
                            return;
                        }
                    }
                }
            }

            // Verifica alças de redimensionamento (Resize Handles v3.7)
            if (selectedShapes.length === 1) {
                const s = selectedShapes[0];
                const b = getShapeBounds(s);
                const pad = 6;
                const x = b.x - pad, y = b.y - pad, w = b.w + pad * 2, h = b.h + pad * 2;
                const handles = {
                    nw: {x: x, y: y}, n: {x: x + w/2, y: y}, ne: {x: x + w, y: y},
                    w: {x: x, y: y + h/2}, e: {x: x + w, y: y + h/2},
                    sw: {x: x, y: y + h}, s: {x: x + w/2, y: y + h}, se: {x: x + w, y: y + h}
                };
                for (let key in handles) {
                    if (Math.hypot(handles[key].x - startX, handles[key].y - startY) < 10) {
                        isResizing = true;
                        activeResizeHandle = key;
                        activeResizeShape = s;
                        saveState();
                        return;
                    }
                }
            }

            const found = [...shapes].reverse().find(s => isMouseOnShape(startX, startY, s));
            if (isDoubleClick && found && found.type === "text") {
                isActionActive = false;
                createTextInput(found.x, found.y, found);
                return;
            }

            if (found) {
                if (isMod) {
                    // Seleção Aditiva
                    if (selectedShapes.includes(found)) {
                        selectedShapes = selectedShapes.filter(s => s !== found);
                    } else {
                        selectedShapes.push(found);
                    }
                } else {
                    // Seleção Única (se não estiver já selecionado, troca; se estiver, mantém para drag conjunto)
                    if (!selectedShapes.includes(found)) {
                        selectedShapes = [found];
                    }
                }
                
                if (selectedShapes.length > 0) {
                    saveState();
                    // Prepara offsets para arrasto múltiplo
                    selectedShapes.forEach(s => {
                        if (s.type === "draw") s._dragOffset = { x: startX, y: startY };
                        else if (s.type === "arrow") {
                            s._dragOffset = { 
                                x1: startX - s.x1, y1: startY - s.y1, 
                                x2: startX - s.x2, y2: startY - s.y2,
                                controlPoints: (s.controlPoints || []).map(p => ({x: startX - p.x, y: startY - p.y}))
                            };
                        } else s._dragOffset = { x: startX - (s.x || 0), y: startY - (s.y || 0) };
                    });
                    
                    // Sincroniza pickers com o último selecionado
                    const last = selectedShapes[selectedShapes.length - 1];
                    updatePickerUI(last.color, last.weight || 5);
                }
                redraw();
            } else {
                // Clique no vazio: Inicia Marquee
                if (!isMod) selectedShapes = [];
                isMarqueeActive = true;
                marqueeRect = { x: startX, y: startY, w: 0, h: 0 };
                selectionMarquee.style.display = "block";
                updateMarqueeUI();
                redraw();
            }
        } else if (currentTool === "crop") {
            const handle = e.target.closest(".crop-handle");
            if (handle) {
                activeHandle = handle.dataset.handle;
                saveState();
            } else if (cropRect.w > 0 && startX >= cropRect.x && startX <= cropRect.x + cropRect.w && startY >= cropRect.y && startY <= cropRect.y + cropRect.h) {
                activeHandle = "move";
                dragOffset = { x: startX - cropRect.x, y: startY - cropRect.y };
                saveState();
            } else {
                activeHandle = "new";
                saveState();
                cropRect = { x: startX, y: startY, w: 0, h: 0 };
            }
        } else if (currentTool === "text") {
            createTextInput(startX, startY); isActionActive = false;
        } else if (currentTool === "stamp") {
            saveState();
            updateStampCounter(); // Garante numeração fresca
            shapes.push({ type: "stamp", x: startX, y: startY, number: nextStampNumber++, color: currentColor });
            redraw(); isActionActive = false;
        } else if (currentTool === "draw") {
            saveState();
            shapes.push({ type: "draw", points: [{x: startX, y: startY}], color: currentColor, weight: currentWeight });
        } else if (["rect", "arrow"].includes(currentTool)) {
            saveState();
        }
    };

    editOverlay.ondblclick = (e) => {
        if (!isEditMode || currentTool !== "move") return;
        const rect = editOverlay.getBoundingClientRect();
        const mx = e.clientX - rect.left;
        const my = e.clientY - rect.top;
        const found = selectedShapes.find(s => s.type === "arrow") || [...shapes].reverse().find(s => s.type === "arrow" && isMouseOnShape(mx, my, s));
        if (found) {
            saveState();
            if (!found.controlPoints) found.controlPoints = [];
            found.controlPoints.push({x: mx, y: my});
            if (!selectedShapes.includes(found)) selectedShapes = [found];
            redraw(); showToast("Ponto de curva adicionado");
        }
    };

    function createTextInput(x, y, existingShape = null) {
        if (isInputActive) return;
        isInputActive = true;
        const input = document.createElement("input");
        input.type = "text"; input.className = "floating-input";
        input.style.left = (x + 16) + "px"; input.style.top = (y + 16) + "px";
        const color = existingShape ? existingShape.color : currentColor;
        const weight = existingShape ? existingShape.weight : currentWeight;
        input.style.color = color; input.style.fontSize = `${getFontSize(weight)}px`;
        if (existingShape) input.value = existingShape.text;
        editOverlay.appendChild(input);
        setTimeout(() => { input.focus(); input.select(); }, 10);

        const commit = () => {
            if (input.value.trim()) {
                saveState();
                if (existingShape) existingShape.text = input.value;
                else shapes.push({ type: "text", x, y, text: input.value, color: currentColor, weight: currentWeight });
                redraw();
            } else if (existingShape) {
                saveState(); shapes = shapes.filter(s => s !== existingShape); redraw();
            }
            cleanup();
        };
        const cleanup = () => { if (input.parentNode) editOverlay.removeChild(input); isInputActive = false; };
        input.onkeydown = (e) => { if (e.key === "Enter") commit(); else if (e.key === "Escape") cleanup(); };
        input.onblur = commit;
    }

    function updatePickerUI(color, weight) {
        document.querySelectorAll(".color-circle").forEach(c => c.classList.toggle("active", c.dataset.color === color));
        document.querySelectorAll(".thick-item").forEach(i => i.classList.toggle("active", parseInt(i.dataset.weight) === weight));
    }

    const SCROLL_THRESHOLD = 60;
    const SCROLL_SPEED = 12;

    let autoScrollId = null;
    let lastMouseMoveEvt = null;

    function startAutoScroll() {
        if (autoScrollId) return;
        autoScrollId = setInterval(() => {
            if (!lastMouseMoveEvt || (!isTextSelecting && !isActionActive && !isMarqueeActive)) {
                stopAutoScroll();
                return;
            }
            const e = lastMouseMoveEvt;
            let scrolled = false;
            if (e.clientY > window.innerHeight - SCROLL_THRESHOLD) {
                window.scrollBy(0, SCROLL_SPEED);
                scrolled = true;
            } else if (e.clientY < SCROLL_THRESHOLD) {
                window.scrollBy(0, -SCROLL_SPEED);
                scrolled = true;
            }

            if (scrolled) {
                onMouseMoveHandler(e);
            }
        }, 16);
    }

    function stopAutoScroll() {
        if (autoScrollId) {
            clearInterval(autoScrollId);
            autoScrollId = null;
        }
    }

    const onMouseMoveHandler = (e) => {
        lastMouseMoveEvt = e;
        
        // Ativa auto-scroll se estiver nas bordas durante arraste
        if (isTextSelecting || isActionActive || isMarqueeActive) {
            if (e.clientY > window.innerHeight - SCROLL_THRESHOLD || e.clientY < SCROLL_THRESHOLD) {
                startAutoScroll();
            } else {
                stopAutoScroll();
            }
        }

        // Seleção OCR standalone
        if (isOcrMode && isTextSelecting && !isEditMode) {
            const orect = editOverlay.getBoundingClientRect();
            const curX = Math.max(0, Math.min(e.clientX - orect.left, orect.width));
            const curY = Math.max(0, Math.min(e.clientY - orect.top, orect.height));
            textSelectRect.w = curX - textSelectRect.x;
            textSelectRect.h = curY - textSelectRect.y;
            updateTextSelectUI();
            return;
        }
        if (!isEditMode || isInputActive) return;
        const orect = editOverlay.getBoundingClientRect();
        const curX = Math.max(0, Math.min(e.clientX - orect.left, orect.width));
        const curY = Math.max(0, Math.min(e.clientY - orect.top, orect.height));

        // Cursor dinâmico
        if (!isActionActive && !isMarqueeActive && !isTextSelecting) {
            if (currentTool === "selectText") {
                editOverlay.style.cursor = "text";
            } else if (currentTool === "move") {
                const over = shapes.some(s => isMouseOnShape(curX, curY, s));
                editOverlay.style.cursor = over ? "move" : "default";
            }
        }

        // Seleção de texto: atualiza retângulo
        if (isTextSelecting) {
            textSelectRect.w = curX - textSelectRect.x;
            textSelectRect.h = curY - textSelectRect.y;
            updateTextSelectUI();
            return;
        }

        if (!isActionActive && !isMarqueeActive) return;

        if (isResizing && activeResizeShape) {
            const s = activeResizeShape;
            const b = getShapeBounds(s);
            let newX = b.x, newY = b.y, newW = b.w, newH = b.h;

            if (activeResizeHandle.includes("e")) newW = curX - b.x;
            if (activeResizeHandle.includes("w")) { newW = b.x + b.w - curX; newX = curX; }
            if (activeResizeHandle.includes("s")) newH = curY - b.y;
            if (activeResizeHandle.includes("n")) { newH = b.y + b.h - curY; newY = curY; }

            // Restrição de tamanho mínimo
            if (newW < 5) newW = 5; if (newH < 5) newH = 5;

            // Aplica a transformação baseada no tipo
            if (s.type === "rect") {
                s.x = newX; s.y = newY; s.w = newW; s.h = newH;
            } else if (s.type === "arrow") {
                const ratioX = b.w !== 0 ? newW / b.w : 1;
                const ratioY = b.h !== 0 ? newH / b.h : 1;
                s.x1 = newX + (s.x1 - b.x) * ratioX; s.y1 = newY + (s.y1 - b.y) * ratioY;
                s.x2 = newX + (s.x2 - b.x) * ratioX; s.y2 = newY + (s.y2 - b.y) * ratioY;
                if (s.controlPoints) {
                    s.controlPoints.forEach(p => {
                        p.x = newX + (p.x - b.x) * ratioX;
                        p.y = newY + (p.y - b.y) * ratioY;
                    });
                }
            } else if (s.type === "draw") {
                const ratioX = b.w !== 0 ? newW / b.w : 1;
                const ratioY = b.h !== 0 ? newH / b.h : 1;
                s.points.forEach(p => {
                    p.x = newX + (p.x - b.x) * ratioX;
                    p.y = newY + (p.y - b.y) * ratioY;
                });
            } else if (s.type === "text" || s.type === "stamp") {
                // Escala proporcional baseada na maior mudança
                const scale = Math.max(newW / b.w, newH / b.h);
                s.weight = Math.max(1, Math.min(20, Math.round((s.weight || 2) * scale)));
                // No caso do texto/stamp, o X/Y é o centro ou base, então ajustamos a posição
                s.x = newX + newW/2; s.y = newY + newH/2;
            }
            redraw();
        } else if (isCurveDragging && activeCurveShape) {
            selectedShapes.forEach(s => {
                if (s.type === "draw") {
                    const dx = curX - s._dragOffset.x, dy = curY - s._dragOffset.y;
                    s.points = s.points.map(p => ({ x: p.x + dx, y: p.y + dy }));
                    s._dragOffset = { x: curX, y: curY };
                } else if (s.type === "arrow") {
                    s.x1 = curX - s._dragOffset.x1; s.y1 = curY - s._dragOffset.y1;
                    s.x2 = curX - s._dragOffset.x2; s.y2 = curY - s._dragOffset.y2;
                    if (s.controlPoints) {
                        s.controlPoints.forEach((p, i) => {
                            p.x = curX - s._dragOffset.controlPoints[i].x;
                            p.y = curY - s._dragOffset.controlPoints[i].y;
                        });
                    }
                } else {
                    s.x = curX - s._dragOffset.x; s.y = curY - s._dragOffset.y;
                }
            });
            redraw();
        } else if (isMarqueeActive) {
            marqueeRect.w = curX - marqueeRect.x;
            marqueeRect.h = curY - marqueeRect.y;
            updateMarqueeUI();
        } else if (currentTool === "crop") {
            if (activeHandle === "new") {
                cropRect = { x: Math.min(startX, curX), y: Math.min(startY, curY), w: Math.abs(curX - startX), h: Math.abs(curY - startY) };
            } else if (activeHandle === "move") {
                cropRect.x = curX - dragOffset.x; cropRect.y = curY - dragOffset.y;
            } else {
                const r = cropRect.x + cropRect.w, b = cropRect.y + cropRect.h;
                if (activeHandle.includes("t")) { cropRect.h = b - curY; cropRect.y = curY; }
                if (activeHandle.includes("b")) { cropRect.h = curY - cropRect.y; }
                if (activeHandle.includes("l")) { cropRect.w = r - curX; cropRect.x = curX; }
                if (activeHandle.includes("r")) { cropRect.w = curX - cropRect.x; }
                if (cropRect.w < 0) { cropRect.x = cropRect.x + cropRect.w; cropRect.w = Math.abs(cropRect.w); }
                if (cropRect.h < 0) { cropRect.y = cropRect.y + cropRect.h; cropRect.h = Math.abs(cropRect.h); }
            }
            updateCropUI();
        } else if (currentTool === "draw") {
            shapes[shapes.length - 1].points.push({x: curX, y: curY}); redraw();
        } else if (currentTool === "rect") {
            tctx.clearRect(0, 0, tempCanvas.width, tempCanvas.height);
            tctx.strokeStyle = currentColor; tctx.lineWidth = currentWeight;
            tctx.strokeRect(Math.min(startX, curX), Math.min(startY, curY), Math.abs(curX - startX), Math.abs(curY - startY));
        } else if (currentTool === "arrow") {
            tctx.clearRect(0, 0, tempCanvas.width, tempCanvas.height);
            drawArrow(tctx, startX, startY, curX, curY, currentColor, currentWeight, []);
        }
    };

    window.onmousemove = onMouseMoveHandler;

    function drawArrow(ctx, x1, y1, x2, y2, color, weight, controlPoints = []) {
        const headLength = 10 + weight * 2;
        ctx.save();
        ctx.strokeStyle = color;
        ctx.fillStyle = color;
        ctx.lineWidth = weight;
        ctx.lineCap = "round"; 
        ctx.lineJoin = "round";

        let angle;
        if (controlPoints.length > 0) {
            const lastCP = controlPoints[controlPoints.length - 1];
            angle = Math.atan2(y2 - lastCP.y, x2 - lastCP.x);
        } else {
            angle = Math.atan2(y2 - y1, x2 - x1);
        }

        const shaftEndX = x2 - Math.cos(angle) * (headLength * 0.4);
        const shaftEndY = y2 - Math.sin(angle) * (headLength * 0.4);

        ctx.beginPath();
        ctx.moveTo(x1, y1);
        
        if (controlPoints.length === 0) {
            ctx.lineTo(shaftEndX, shaftEndY);
        } else if (controlPoints.length === 1) {
            ctx.quadraticCurveTo(controlPoints[0].x, controlPoints[0].y, shaftEndX, shaftEndY);
        } else {
            // Cadeia de Quadráticas (Smooth Spline)
            for (let i = 0; i < controlPoints.length; i++) {
                const cp = controlPoints[i];
                const next = (i < controlPoints.length - 1) 
                    ? {x: (cp.x + controlPoints[i+1].x) / 2, y: (cp.y + controlPoints[i+1].y) / 2} 
                    : {x: shaftEndX, y: shaftEndY};
                ctx.quadraticCurveTo(cp.x, cp.y, next.x, next.y);
            }
        }
        ctx.stroke();

        ctx.beginPath();
        ctx.moveTo(x2, y2);
        const x3 = x2 - headLength * Math.cos(angle - Math.PI / 8); 
        const y3 = y2 - headLength * Math.sin(angle - Math.PI / 8);
        const x4 = x2 - headLength * Math.cos(angle + Math.PI / 8);
        const y4 = y2 - headLength * Math.sin(angle + Math.PI / 8);
        ctx.lineTo(x3, y3);
        ctx.lineTo(x4, y4);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
    }

    function updateTextSelectUI() {
        const x = Math.min(textSelectRect.x, textSelectRect.x + textSelectRect.w);
        const y = Math.min(textSelectRect.y, textSelectRect.y + textSelectRect.h);
        const w = Math.abs(textSelectRect.w);
        const h = Math.abs(textSelectRect.h);
        textSelectRegion.style.left = x + "px";
        textSelectRegion.style.top = y + "px";
        textSelectRegion.style.width = w + "px";
        textSelectRegion.style.height = h + "px";
    }

    async function copyRegionToClipboard(rx, ry, rw, rh) {
        if (rw < 5 || rh < 5) return;
        try {
            const scale = getScale();
            const regionCanvas = document.createElement("canvas");
            const rctx = regionCanvas.getContext("2d");
            const img = new Image();
            img.src = originalImageDataUrl;
            await new Promise(resolve => { img.onload = resolve; });

            // Região em coordenadas nativas da imagem
            const sx = rx * scale.x;
            const sy = ry * scale.y;
            const sw = rw * scale.x;
            const sh = rh * scale.y;

            regionCanvas.width = sw;
            regionCanvas.height = sh;

            // Desenha a região da imagem original
            rctx.drawImage(img, sx, sy, sw, sh, 0, 0, sw, sh);

            // Desenha anotações (shapes) que estejam na região
            rctx.save();
            rctx.scale(scale.x, scale.y);
            rctx.translate(-rx, -ry);
            rctx.drawImage(drawingCanvas, 0, 0);
            rctx.restore();

            // OCR com Tesseract.js
            showToast("🔍 Reconhecendo texto...");
            statusInfo.textContent = "OCR em andamento...";

            const extBase = typeof chrome !== "undefined" && chrome.runtime ? chrome.runtime.getURL("") : "";
            const workerPath = extBase + "lib/worker.min.js";
            const corePath = extBase + "lib/tesseract-core-simd-lstm.wasm.js";
            const langPath = extBase + "lib/lang";

            const worker = await Tesseract.createWorker("eng+por", undefined, {
                workerPath,
                corePath,
                langPath,
                gzip: true,
                cacheMethod: "none",
                workerBlobURL: false,
            });

            const { data } = await worker.recognize(regionCanvas);
            await worker.terminate();

            const extractedText = (data.text || "").trim();

            if (extractedText.length > 0) {
                await navigator.clipboard.writeText(extractedText);
                const preview = extractedText.length > 80 ? extractedText.substring(0, 80) + "…" : extractedText;
                showToast(`📋 Texto copiado: "${preview}"`);
                statusInfo.textContent = `OCR: ${extractedText.length} caracteres extraídos`;
            } else {
                // Fallback: copia como imagem se nenhum texto foi detectado
                const blob = await new Promise(resolve => regionCanvas.toBlob(resolve, "image/png"));
                await navigator.clipboard.write([new ClipboardItem({ [blob.type]: blob })]);
                showToast("Nenhum texto detectado. Região copiada como imagem.");
                statusInfo.textContent = "OCR: nenhum texto encontrado";
            }
        } catch (err) {
            showToast("Erro no OCR. Região copiada como imagem.");
            statusInfo.textContent = "Ferramenta: Selecionar Texto";
            console.error("OCR Error:", err);
            // Fallback emergencial: tenta copiar como imagem
            try {
                const fallbackCanvas = document.createElement("canvas");
                const fctx = fallbackCanvas.getContext("2d");
                const scale = getScale();
                const img2 = new Image();
                img2.src = originalImageDataUrl;
                await new Promise(r => { img2.onload = r; });
                fallbackCanvas.width = rw * scale.x;
                fallbackCanvas.height = rh * scale.y;
                fctx.drawImage(img2, rx * scale.x, ry * scale.y, rw * scale.x, rh * scale.y, 0, 0, fallbackCanvas.width, fallbackCanvas.height);
                const blob = await new Promise(r => fallbackCanvas.toBlob(r, "image/png"));
                await navigator.clipboard.write([new ClipboardItem({ [blob.type]: blob })]);
            } catch (e2) { /* silencioso */ }
        }
    }

    window.onmouseup = (e) => {
        // Finaliza seleção de texto (edit mode ou OCR standalone)
        if (isTextSelecting) {
            isTextSelecting = false;
            const x = Math.min(textSelectRect.x, textSelectRect.x + textSelectRect.w);
            const y = Math.min(textSelectRect.y, textSelectRect.y + textSelectRect.h);
            const w = Math.abs(textSelectRect.w);
            const h = Math.abs(textSelectRect.h);
            if (w > 5 && h > 5) {
                copyRegionToClipboard(x, y, w, h).then(() => {
                    if (isOcrMode && !isEditMode) exitOcrMode();
                });
            } else {
                if (isOcrMode && !isEditMode) exitOcrMode();
            }
            setTimeout(() => { textSelectRegion.style.display = "none"; }, 600);
            return;
        }

        if (isMarqueeActive) {
            isMarqueeActive = false;
            selectionMarquee.style.display = "none";
            
            // Seleciona itens dentro do marquee
            const foundInMarquee = shapes.filter(s => isShapeInMarquee(s, marqueeRect));
            if (e.ctrlKey || e.metaKey) {
                // Adiciona novos à seleção
                foundInMarquee.forEach(s => { if (!selectedShapes.includes(s)) selectedShapes.push(s); });
            } else {
                selectedShapes = foundInMarquee;
            }
            redraw();
        }
        if (!isActionActive) return;
        if (currentTool === "rect") {
            const orect = editOverlay.getBoundingClientRect();
            const curX = Math.max(0, Math.min(e.clientX - orect.left, orect.width));
            const curY = Math.max(0, Math.min(e.clientY - orect.top, orect.height));
            shapes.push({
                type: "rect", x: Math.min(startX, curX), y: Math.min(startY, curY),
                w: Math.abs(curX - startX), h: Math.abs(curY - startY),
                color: currentColor, weight: currentWeight
            });
            tctx.clearRect(0, 0, tempCanvas.width, tempCanvas.height); redraw();
        } else if (currentTool === "arrow") {
            const orect = editOverlay.getBoundingClientRect();
            const curX = Math.max(0, Math.min(e.clientX - orect.left, orect.width));
            const curY = Math.max(0, Math.min(e.clientY - orect.top, orect.height));
            shapes.push({ 
                type: "arrow", x1: startX, y1: startY, x2: curX, y2: curY, 
                controlPoints: [], // Reta por padrão
                color: currentColor, weight: currentWeight 
            });
            tctx.clearRect(0, 0, tempCanvas.width, tempCanvas.height); redraw();
        }
        isActionActive = false; activeHandle = null; isCurveDragging = false; activeCurveShape = null;
        isResizing = false; activeResizeShape = null;
    };

    function updateMarqueeUI() {
        const x = Math.min(marqueeRect.x, marqueeRect.x + marqueeRect.w);
        const y = Math.min(marqueeRect.y, marqueeRect.y + marqueeRect.h);
        const w = Math.abs(marqueeRect.w);
        const h = Math.abs(marqueeRect.h);
        selectionMarquee.style.left = x + "px";
        selectionMarquee.style.top = y + "px";
        selectionMarquee.style.width = w + "px";
        selectionMarquee.style.height = h + "px";
    }

    function getShapeBounds(shape) {
        if (shape.type === "rect") {
            return { x: shape.x, y: shape.y, w: shape.w, h: shape.h };
        } else if (shape.type === "draw") {
            const xs = shape.points.map(p => p.x);
            const ys = shape.points.map(p => p.y);
            const minX = Math.min(...xs), maxX = Math.max(...xs);
            const minY = Math.min(...ys), maxY = Math.max(...ys);
            return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
        } else if (shape.type === "stamp") {
            const r = 18;
            return { x: shape.x - r, y: shape.y - r, w: r * 2, h: r * 2 };
        } else if (shape.type === "arrow") {
            const pts = [{x: shape.x1, y: shape.y1}, {x: shape.x2, y: shape.y2}];
            if (shape.controlPoints) shape.controlPoints.forEach(p => pts.push(p));
            const minX = Math.min(...pts.map(p => p.x)), maxX = Math.max(...pts.map(p => p.x));
            const minY = Math.min(...pts.map(p => p.y)), maxY = Math.max(...pts.map(p => p.y));
            return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
        } else if (shape.type === "text") {
            const fontHeight = getFontSize(shape.weight);
            dctx.font = `bold ${fontHeight}px Segoe UI, Roboto`;
            const metrics = dctx.measureText(shape.text);
            return { x: shape.x, y: shape.y, w: metrics.width, h: fontHeight };
        }
        return { x: shape.x || 0, y: shape.y || 0, w: shape.w || 0, h: shape.h || 0 };
    }

    function drawSelectionUI(s) {
        const b = getShapeBounds(s);
        const pad = 6;
        const x = b.x - pad, y = b.y - pad, w = b.w + pad * 2, h = b.h + pad * 2;

        dctx.save();
        dctx.strokeStyle = "#2196F3";
        dctx.setLineDash([4, 2]);
        dctx.lineWidth = 1.5;
        dctx.strokeRect(x, y, w, h);
        
        dctx.fillStyle = "rgba(33, 150, 243, 0.08)";
        dctx.fillRect(x, y, w, h);
        
        // 8 Alças de Redimensionamento (Corners + Midpoints)
        dctx.setLineDash([]);
        dctx.fillStyle = "white";
        const hs = [
            [x, y], [x + w/2, y], [x + w, y],
            [x, y + h/2], [x + w, y + h/2],
            [x, y + h], [x + w/2, y + h], [x + w, y + h]
        ];
        hs.forEach(([hx, hy]) => {
            dctx.beginPath(); dctx.arc(hx, hy, 4, 0, Math.PI * 2);
            dctx.fill(); dctx.stroke();
        });

        // Alças de curvatura para setas (Estilo Premium v3.6)
        if (s.type === "arrow") {
            const pts = s.controlPoints && s.controlPoints.length > 0 ? s.controlPoints : [{x: (s.x1 + s.x2) / 2, y: (s.y1 + s.y2) / 2}];
            pts.forEach(p => {
                dctx.save();
                dctx.shadowBlur = 4; dctx.shadowColor = "rgba(0,0,0,0.4)";
                dctx.fillStyle = "#FF9800"; // Laranja vibrante
                dctx.strokeStyle = "white";
                dctx.lineWidth = 2;
                dctx.beginPath(); dctx.arc(p.x, p.y, 7, 0, Math.PI * 2);
                dctx.fill(); dctx.stroke();
                dctx.restore();
            });
        }
        dctx.restore();
    }

    function isShapeInMarquee(shape, marquee) {
        const bounds = getShapeBounds(shape);
        const mx = Math.min(marquee.x, marquee.x + marquee.w);
        const my = Math.min(marquee.y, marquee.y + marquee.h);
        const mw = Math.abs(marquee.w);
        const mh = Math.abs(marquee.h);
        return (bounds.x < mx + mw && bounds.x + bounds.w > mx && bounds.y < my + mh && bounds.y + bounds.h > my);
    }

    function updateCropUI() {
        if (cropRect.w > 2) {
            cropSelection.style.display = "block";
            cropSelection.style.left = cropRect.x + "px"; cropSelection.style.top = cropRect.y + "px";
            cropSelection.style.width = cropRect.w + "px"; cropSelection.style.height = cropRect.h + "px";
        } else { cropSelection.style.display = "none"; }
    }

    function redraw() {
        dctx.clearRect(0, 0, drawingCanvas.width, drawingCanvas.height);
        shapes.forEach(s => {
            dctx.strokeStyle = s.color; dctx.lineWidth = s.weight || 2;
            dctx.lineCap = "round"; dctx.lineJoin = "round"; dctx.shadowBlur = 0;
            
            if (s.type === "rect") dctx.strokeRect(s.x, s.y, s.w, s.h);
            else if (s.type === "stamp") {
                const r = 18; dctx.save(); dctx.shadowBlur = 4; dctx.shadowColor = "rgba(0,0,0,0.3)";
                dctx.beginPath(); dctx.arc(s.x, s.y, r, 0, Math.PI * 2);
                dctx.fillStyle = s.color; dctx.fill(); dctx.strokeStyle = "white"; dctx.lineWidth = 2; dctx.stroke(); dctx.restore();
                dctx.fillStyle = "white"; dctx.font = "bold 14px Segoe UI, Roboto"; dctx.textAlign = "center"; dctx.textBaseline = "middle";
                dctx.fillText(s.number, s.x, s.y);
            } else if (s.type === "text") {
                dctx.fillStyle = s.color; dctx.font = `bold ${getFontSize(s.weight)}px Segoe UI, Roboto`;
                dctx.textBaseline = "top"; dctx.fillText(s.text, s.x, s.y);
            } else if (s.type === "draw" && s.points.length > 0) {
                dctx.beginPath(); dctx.moveTo(s.points[0].x, s.points[0].y);
                s.points.forEach(p => dctx.lineTo(p.x, p.y)); dctx.stroke();
            } else if (s.type === "arrow") {
                drawArrow(dctx, s.x1, s.y1, s.x2, s.y2, s.color, s.weight, s.controlPoints);
            }
        });

        // Passagem secundária para indicadores de seleção (sempre no topo)
        selectedShapes.forEach(s => drawSelectionUI(s));
    }

    function generateFlattenedImage() {
        const finalCanvas = document.createElement("canvas");
        const fctx = finalCanvas.getContext("2d");
        const img = new Image();
        img.onload = () => {
            const scale = getScale();
            let tx = 0, ty = 0, tw = img.naturalWidth, th = img.naturalHeight;
            if (cropRect.w > 10) { tx = cropRect.x * scale.x; ty = cropRect.y * scale.y; tw = cropRect.w * scale.x; th = cropRect.h * scale.y; }
            finalCanvas.width = tw; finalCanvas.height = th;
            fctx.drawImage(img, tx, ty, tw, th, 0, 0, tw, th);
            fctx.save(); fctx.scale(scale.x, scale.y); fctx.translate(-tx / scale.x, -ty / scale.y);
            fctx.drawImage(drawingCanvas, 0, 0); fctx.restore();
            flattenedImageDataUrl = finalCanvas.toDataURL("image/png");
            imgElement.src = flattenedImageDataUrl;
            chrome.storage.local.set({ editorState: JSON.stringify({ shapes, cropRect, nextStampNumber }) });
        };
        img.src = originalImageDataUrl;
    }

    function deleteSelectedShapes() {
        if (selectedShapes.length === 0) return;
        saveState();
        const hasStamp = selectedShapes.some(s => s.type === "stamp");
        shapes = shapes.filter(s => !selectedShapes.includes(s));
        selectedShapes = [];
        if (hasStamp) updateStampCounter();
        redraw(); showToast("Itens removidos");
    }

    deleteBtn.onclick = deleteSelectedShapes;
    applyEditBtn.onclick = () => { generateFlattenedImage(); isEditMode = false; cancelEditBtn.click(); showToast("Edições aplicadas!"); };

    window.onkeydown = (e) => {
        if (isInputActive) return;
        if (!isEditMode && !isOcrMode) { if (e.key === "Escape") window.close(); return; }
        if (e.key === "Escape") {
            if (isOcrMode && !isEditMode) { exitOcrMode(); return; }
            cancelEditBtn.click(); return;
        }
        if (e.key === "Delete" || e.key === "Backspace") { if (selectedShapes.length > 0) { e.preventDefault(); deleteSelectedShapes(); } return; }
        const isMod = e.ctrlKey || e.metaKey;
        if (isMod) {
            if (e.key.toLowerCase() === "z") { e.preventDefault(); if (e.shiftKey) redo(); else undo(); }
            else if (e.key.toLowerCase() === "y") { e.preventDefault(); redo(); }
        } else {
            const k = e.key.toLowerCase();
            if (k === "v") switchTool("move"); 
            else if (k === "i") { e.preventDefault(); ocrBtn.click(); }
            else if (k === "c") switchTool("crop");
            else if (k === "s") switchTool("stamp"); else if (k === "t") switchTool("text");
            else if (k === "p") switchTool("draw"); else if (k === "r") switchTool("rect");
            else if (k === "a") switchTool("arrow");
        }
    };

    downloadBtn.onclick = () => { const link = document.createElement("a"); link.download = `scrollsnap-${new Date().getTime()}.png`; link.href = flattenedImageDataUrl; link.click(); };
    copyBtn.onclick = async () => { try { const r = await fetch(flattenedImageDataUrl); const b = await r.blob(); await navigator.clipboard.write([new ClipboardItem({ [b.type]: b })]); showToast("Copiado com sucesso!"); } catch (e) { showToast("Erro ao copiar."); } };
});
