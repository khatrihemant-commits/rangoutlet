"use strict";
// Click-to-play product video tile. Image-first; never replaces the packshot.
(function(){
  if (window.initProductVideo) return;
  let controller = null;
  function initProductVideo(product){
    if(!product || product.id==null) return;
    const id = String(product.id);
    const detailBody = document.getElementById("detail-body");
    const gallery = detailBody ? detailBody.querySelector(".gallery") : null;
    const mainImg = gallery ? gallery.querySelector("img.large") : document.getElementById("pdImage");
    const wrap = document.getElementById("pdImageWrap") || gallery;
    if(!wrap) return;
    // Adapt RangOutlet modal markup to the reference slot contract without removing the packshot.
    if(mainImg && !mainImg.id) mainImg.id = "pdImage";
    let media = wrap.closest(".pd-media") || wrap;
    if(media === wrap && gallery){ media = gallery; }
    let slot = document.getElementById("productVideoSlot");
    if(slot) slot.remove();
    if(controller) controller.abort();
    controller = new AbortController();
    slot = document.createElement("div");
    slot.id = "productVideoSlot"; slot.hidden = true; slot.className = "pd-video-slot";
    media.appendChild(slot);
    const api = "/api/video?id=" + encodeURIComponent(id) + "&policy=price-free-v1";
    fetch(api, { method:"HEAD", signal: controller.signal }).then((res)=>{
      if(!res.ok) { slot.remove(); return; }
      const type = res.headers.get("Content-Type") || "";
      if(!/^video\//i.test(type)) { slot.remove(); return; }
      const thumb = mainImg ? mainImg.currentSrc || mainImg.src : "";
      slot.innerHTML = "";
      const btn = document.createElement("button");
      btn.type = "button"; btn.className = "pd-video-tile"; btn.setAttribute("aria-label","Play product video");
      btn.innerHTML = (thumb ? '<img alt="" src="' + thumb.replace(/"/g,"&quot;") + '">' : "") + '<span aria-hidden="true">▶</span><span>Product video</span>';
      btn.addEventListener("click", ()=>{
        let player = document.getElementById("productVideoPlayer");
        if(player){ const hidden = player.hidden; player.hidden = !hidden; btn.setAttribute("aria-label", hidden ? "Hide product video" : "Play product video"); if(hidden) player.play().catch(()=>{}); else player.pause(); return; }
        player = document.createElement("video");
        player.id = "productVideoPlayer"; player.controls = true; player.playsInline = true; player.preload = "none"; player.src = api;
        player.addEventListener("error", ()=> slot.remove());
        slot.appendChild(player); btn.setAttribute("aria-label","Hide product video"); player.play().catch(()=>{});
      });
      slot.appendChild(btn); slot.hidden = false;
    }).catch(()=>{ if(slot.isConnected) slot.remove(); });
  }
  window.initProductVideo = initProductVideo;
  // Auto-hook for RangOutlet's hash-routed modal when site.js does not call us explicitly.
  const observer = new MutationObserver(()=>{
    const id = location.hash.slice(1); const body = document.getElementById("detail-body");
    if(id && body && body.querySelector(".gallery") && !document.getElementById("productVideoSlot")) initProductVideo({ id });
  });
  if(document.getElementById("detail-body")) observer.observe(document.getElementById("detail-body"), { childList:true });
  document.addEventListener("DOMContentLoaded", ()=>{
    const body = document.getElementById("detail-body");
    if(body) observer.observe(body, { childList:true });
  });
})();

// Hover magnifier and "View larger image" for product photos (.zoom-frame > img),
// shared by product pages and the catalogue quick view. Progressive enhancement:
// without it the photo simply stays as it is.
(function(){
  if (window.attachProductZoom) return;
  const finePointer = window.matchMedia("(hover: hover) and (pointer: fine)");
  // Magnify only when the file has this many more pixels than are shown, and
  // never past its own pixels, so nothing is upscaled.
  const MIN = 1.25, MAX = 2.5;

  // Where object-fit: contain draws the picture inside the image box.
  function measure(img){
    if (!img || !img.complete || !img.naturalWidth || !img.clientWidth || !img.clientHeight) return null;
    const W = img.clientWidth, H = img.clientHeight;
    const k = Math.min(W / img.naturalWidth, H / img.naturalHeight);
    const w = img.naturalWidth * k, h = img.naturalHeight * k;
    return { W, H, w, h, x: (W - w) / 2, y: (H - h) / 2, room: 1 / k };
  }
  const scaleFor = box => (box && box.room >= MIN ? Math.min(MAX, box.room) : 1);
  const reset = img => { if (img) img.style.transform = ""; };

  // Transform origin that pans the magnified picture edge to edge with the pointer.
  function origin(at, start, size, view, s){
    const t = Math.min(1, Math.max(0, (at - start) / size));
    const left = size * s >= view ? start + t * (size - view / s) : start + size / 2 - view / (2 * s);
    return left * s / (s - 1);
  }
  function follow(frame, event){
    const img = frame.querySelector("img");
    if (!img || event.pointerType !== "mouse" || !finePointer.matches) return;
    const box = measure(img), s = scaleFor(box);
    if (s === 1) return reset(img);
    const r = frame.getBoundingClientRect();
    img.style.transformOrigin = origin(event.clientX - r.left, box.x, box.w, box.W, s) + "px " +
      origin(event.clientY - r.top, box.y, box.h, box.H, s) + "px";
    img.style.transform = "scale(" + s + ")";
  }
  // The photo or its box changed: drop the zoom and judge the new one.
  function refresh(frame){
    const img = frame.querySelector("img"), can = scaleFor(measure(img)) > 1;
    reset(img);
    frame.classList.toggle("can-zoom", can);
    frame.parentElement?.querySelector(":scope > .zoom-open")?.classList.toggle("ready", can);
  }

  let viewer;
  function openLarger(img){
    if (!img || !img.naturalWidth) return;
    if (!viewer) {
      viewer = document.createElement("dialog");
      viewer.className = "zoom-dialog";
      viewer.innerHTML = '<form method="dialog"><button class="zoom-close" autofocus>Close</button></form>' +
        '<div class="zoom-scroll" tabindex="0" role="group" aria-label="Enlarged photo, scroll to see details"><img alt=""></div>';
      viewer.addEventListener("click", e => { if (e.target === viewer) viewer.close(); });
      document.body.append(viewer);
    }
    const big = viewer.querySelector("img"), scroll = viewer.querySelector(".zoom-scroll");
    // The file already on screen, at its own size: nothing larger is requested.
    big.src = img.currentSrc || img.src;
    big.width = img.naturalWidth;
    big.height = img.naturalHeight;
    big.alt = img.alt;
    viewer.setAttribute("aria-label", "Larger image: " + img.alt);
    viewer.showModal();
    scroll.scrollLeft = (scroll.scrollWidth - scroll.clientWidth) / 2;
    scroll.scrollTop = 0;
  }
  // Leaving the product view (back, forward, another piece) closes the viewer.
  const close = () => { if (viewer?.open) viewer.close(); };
  window.addEventListener("popstate", close);
  window.addEventListener("hashchange", close);

  function attach(frame){
    if (!frame || frame.dataset.zoom) return;
    frame.dataset.zoom = "on";
    frame.addEventListener("pointerenter", e => follow(frame, e));
    frame.addEventListener("pointermove", e => follow(frame, e));
    frame.addEventListener("pointerleave", () => reset(frame.querySelector("img")));
    frame.addEventListener("load", () => refresh(frame), true);
    frame.addEventListener("error", () => refresh(frame), true);
    frame.parentElement?.querySelector(":scope > .zoom-open")
      ?.addEventListener("click", () => openLarger(frame.querySelector("img")));
    if (window.ResizeObserver) new ResizeObserver(() => refresh(frame)).observe(frame);
    refresh(frame);
  }
  window.attachProductZoom = attach;
  document.querySelectorAll(".zoom-frame").forEach(attach);
})();
