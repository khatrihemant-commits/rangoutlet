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
