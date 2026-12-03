let capturing = false;
let lastCapture = -Infinity;

chrome.action.onClicked.addListener(async (tab) => {
  if (capturing) return;
  capturing = true;
  const { id: tabId, windowId, url } = tab;
  let documentId;
  let firstTile;
  let switched = false;
  const watchTab = (active) => {
    if (active.windowId === windowId) switched = true;
  };
  chrome.tabs.onActivated.addListener(watchTab);

  const status = async (text, title, color) => {
    const results = await Promise.allSettled([
      chrome.action.setBadgeText({ tabId, text }),
      chrome.action.setTitle({ tabId, title }),
      chrome.action.setBadgeBackgroundColor({ tabId, color }),
    ]);
    // Tab closure can prevent feedback without affecting the capture.
    for (const result of results) if (result.status === "rejected") console.debug(result.reason);
  };

  try {
    await status("…", "Capturing full page. Keep this tab active.", "#315b8a");
    if (!url || !/^https?:\/\//i.test(url)) throw new Error("Open an HTTP or HTTPS webpage.");

    const [initial] = await chrome.scripting.executeScript({ target: { tabId }, func: beginCapture });
    documentId = initial.documentId;
    const page = initial.result;
    const scale = page.pixelRatio;
    const checkActive = async () => {
      if (!(await chrome.tabs.get(tabId)).active || switched) throw new Error("Keep this tab active during capture.");
    };
    const readTile = async (left, top) => {
      const [{ result: position }] = await chrome.scripting.executeScript({
        target: { tabId, documentIds: [documentId] },
        func: moveCapture,
        // A tile can start between CSS pixels at fractional zoom.
        args: [Math.floor(left / scale), Math.floor(top / scale)],
      });
      const wait = Math.max(0, 600 - (performance.now() - lastCapture));
      if (wait) await new Promise((resolve) => setTimeout(resolve, wait));
      await checkActive();
      lastCapture = performance.now();
      const data = await chrome.tabs.captureVisibleTab(windowId, { format: "png" });
      await checkActive();
      const bitmap = await createImageBitmap(await (await fetch(data)).blob());
      return { position, bitmap };
    };

    firstTile = await readTile(0, 0);
    const { width: bitmapWidth, height: bitmapHeight } = firstTile.bitmap;
    const viewportWidth = Math.min(bitmapWidth, Math.round(page.viewportWidth * scale));
    const viewportHeight = Math.min(bitmapHeight, Math.round(page.viewportHeight * scale));
    // Chrome rounds the CSS viewport independently of the captured device pixels at fractional zoom.
    const width = viewportWidth + Math.round((page.width - page.viewportWidth) * scale);
    const height = viewportHeight + Math.round((page.height - page.viewportHeight) * scale);
    if (width < 1 || height < 1) throw new Error("Page has no area to capture.");
    const outputScale = Math.min(1, 32767 / width, 32767 / height, Math.sqrt(40000000 / (width * height)));
    const outputWidth = Math.max(1, Math.floor(width * outputScale));
    const outputHeight = Math.max(1, Math.floor(height * outputScale));
    const canvas = new OffscreenCanvas(outputWidth, outputHeight);
    const context = canvas.getContext("2d", { alpha: false });
    if (!context) throw new Error("Chrome could not allocate the PNG canvas.");
    context.imageSmoothingQuality = "high";

    for (let top = 0; top < height;) {
      let nextTop = height;
      for (let left = 0; left < width;) {
        const { position, bitmap } = firstTile ?? await readTile(left, top);
        firstTile = undefined;

        const x = Math.round(position.x * scale);
        const y = Math.round(position.y * scale);
        const first = y + Math.round(position.screenTop * scale);
        const right = Math.min(width, x + viewportWidth);
        const bottom = Math.min(height, y + viewportHeight, y + Math.round(position.screenBottom * scale));
        try {
          if (bitmap.width !== bitmapWidth || bitmap.height !== bitmapHeight) throw new Error("The viewport changed during capture.");
          if (x > left || first > top || right <= left || bottom <= top) throw new Error("The page layout changed during capture.");
          // Round shared boundaries so adjacent tiles meet on the same output pixel.
          const outputX = Math.round(left * outputWidth / width);
          const outputY = Math.round(top * outputHeight / height);
          const tileWidth = Math.round(right * outputWidth / width) - outputX;
          const tileHeight = Math.round(bottom * outputHeight / height) - outputY;
          if (tileWidth && tileHeight) {
            context.drawImage(bitmap, left - x, top - y, right - left, bottom - top, outputX, outputY, tileWidth, tileHeight);
          }
        } finally {
          bitmap.close();
        }
        left = right;
        nextTop = Math.min(nextTop, bottom);
      }
      top = nextTop;
    }

    await restorePage(tabId, documentId);
    documentId = undefined;
    const png = await canvas.convertToBlob({ type: "image/png" });
    canvas.width = 0;
    const bytes = new Uint8Array(await png.arrayBuffer());
    const hostname = new URL(url).hostname.replace(/[^a-z0-9.-]/gi, "_");
    const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
    await checkActive();
    await chrome.downloads.download({
      url: "data:image/png;base64," + bytes.toBase64(),
      filename: `${hostname}-${timestamp}.png`,
      conflictAction: "uniquify",
      saveAs: false,
    });
    const size = outputScale < 1 ? ` (${outputWidth} × ${outputHeight}, scaled to fit)` : "";
    await status("✓", `PNG sent to Chrome downloads${size}. Click to capture again.`, "#137333");
  } catch (error) {
    await status("!", `Capture failed. ${error.message} Click to retry.`, "#b3261e");
  } finally {
    firstTile?.bitmap.close();
    try {
      if (documentId) await restorePage(tabId, documentId);
    } catch (error) {
      console.debug("Capture document disappeared or could not be restored.", error);
    } finally {
      chrome.tabs.onActivated.removeListener(watchTab);
      capturing = false;
    }
  }
});

async function restorePage(tabId, documentId) {
  await chrome.scripting.executeScript({
    target: { tabId, documentIds: [documentId] },
    func: () => {
      const state = globalThis.fullPageCaptureState;
      if (!state) return;
      if (state.panel) {
        state.panel.scrollTo({ top: state.panelTop, behavior: "instant" });
        state.panel.removeAttribute("data-full-page-screenshot-scroll");
      }
      window.scrollTo({ left: state.x, top: state.y, behavior: "instant" });
      state.style.remove();
      for (const element of state.positioned) element.removeAttribute("data-full-page-screenshot-position");
      delete globalThis.fullPageCaptureState;
    },
  });
}

function beginCapture() {
  const root = document.scrollingElement;
  if (!root) throw new Error("The document is not ready.");

  const { clientWidth: viewportWidth, clientHeight: viewportHeight } = root;
  const elements = document.querySelectorAll("*");
  let panel;
  let bounds;
  let overflow = 0;
  if (root.scrollHeight === viewportHeight && root.scrollWidth === viewportWidth) {
    for (const element of elements) {
      const extra = element.scrollHeight - element.clientHeight;
      if (extra <= 16 || element.clientWidth < viewportWidth / 2 || element.clientHeight < viewportHeight / 2) continue;
      if (!/^(auto|scroll|overlay)$/.test(getComputedStyle(element).overflowY)) continue;
      if (element.hasAttribute("data-full-page-screenshot-scroll") || element.getClientRects().length === 0) continue;
      const rect = element.getBoundingClientRect();
      const top = Math.max(0, rect.top + element.clientTop);
      const bottom = Math.min(viewportHeight, rect.top + element.clientTop + element.clientHeight);
      const visibleWidth = Math.min(viewportWidth, rect.right) - Math.max(0, rect.left);
      if (bottom - top < viewportHeight / 2 || visibleWidth < viewportWidth / 2) continue;
      if (bounds && bottom - top <= bounds.bottom - bounds.top) continue;
      panel = element;
      bounds = { top, bottom };
      overflow = extra;
    }
  }

  const style = document.createElement("style");
  style.textContent = "* { scrollbar-color: transparent transparent !important; }" +
    "html, body, [data-full-page-screenshot-scroll] " +
    "{ scroll-snap-type: none !important; overflow-anchor: none !important; }" +
    '[data-full-page-screenshot-position="sticky"] { position: relative !important; inset: auto !important; }' +
    '[data-full-page-screenshot-position="fixed"] { opacity: 0 !important; }';
  const positioned = [];
  const fixedEdges = [];
  const panelRect = panel?.getBoundingClientRect();
  if (overflow || root.scrollHeight > viewportHeight || root.scrollWidth > viewportWidth) {
    for (const element of elements) {
      if (element.hasAttribute("data-full-page-screenshot-position")) continue;
      const { position } = getComputedStyle(element);
      if (position !== "fixed" && position !== "sticky") continue;
      if (panel && element.contains(panel)) continue;
      if (position === "fixed") {
        const rect = element.getBoundingClientRect();
        const side = (rect.left <= 1 || rect.right >= viewportWidth - 1) &&
          rect.width <= viewportWidth * 0.45 && rect.height >= viewportHeight / 2;
        const topNavigation = rect.top <= 1 && rect.width >= viewportWidth / 2 && rect.height <= viewportHeight / 4 &&
          (element.matches("header, nav, [role=banner], [role=navigation]") ||
            element.querySelector(":scope > :is(header, nav, [role=banner], [role=navigation])"));
        const besidePanel = panelRect && Math.min(rect.right, panelRect.right) - Math.max(rect.left, panelRect.left) <= 1;
        if (side || topNavigation || besidePanel) {
          fixedEdges.push(element);
          continue;
        }
      }
      element.setAttribute("data-full-page-screenshot-position", position);
      positioned.push(element);
    }
  }
  const state = {
    x: window.scrollX, y: window.scrollY, style, panel, panelTop: panel?.scrollTop, bounds, overflow, viewportHeight, positioned, fixedEdges,
  };
  panel?.setAttribute("data-full-page-screenshot-scroll", "");
  document.documentElement.append(style);
  globalThis.fullPageCaptureState = state;
  return { width: root.scrollWidth, height: root.scrollHeight + overflow, viewportWidth, viewportHeight, pixelRatio: devicePixelRatio };
}

async function moveCapture(left, top) {
  const { panel, bounds, overflow, viewportHeight, positioned, fixedEdges } = globalThis.fullPageCaptureState;
  if (top > 0 || left > 0) {
    // Keep fixed navigation in the first tile only.
    for (const element of fixedEdges.splice(0)) {
      element.setAttribute("data-full-page-screenshot-position", "fixed");
      positioned.push(element);
    }
  }
  if (panel) {
    // Start at or above the requested device pixel so fractional boundaries have a source row.
    panel.scrollTo({ top: Math.floor(top - bounds.top), behavior: "instant" });
  } else {
    window.scrollTo({ left, top, behavior: "instant" });
  }
  await new Promise((resolve) => {
    const timeout = setTimeout(resolve, 500);
    requestAnimationFrame(() => requestAnimationFrame(() => {
      clearTimeout(timeout);
      resolve();
    }));
  });
  if (panel) {
    const y = panel.scrollTop;
    return { x: 0, y, screenTop: y ? bounds.top : 0, screenBottom: y >= overflow ? viewportHeight : bounds.bottom };
  }
  return { x: window.scrollX, y: window.scrollY, screenTop: 0, screenBottom: viewportHeight };
}
