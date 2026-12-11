/* やること:オフラインでも開けるようにするための Service Worker
   - index.html は「ネット優先・失敗したらキャッシュ」(更新が届くように)
   - アイコン・supabase-js などは「キャッシュ優先」
   - Googleフォントは使った分だけ控えておく(なくても代わりのフォントで表示される)
   - Supabase への通信(データの読み書き)には手を出さない
   ファイルを変えたら VERSION を上げる。 */
var VERSION = "v1";
var APP_CACHE = "tm-app-" + VERSION;
var FONT_CACHE = "tm-fonts-v1";
var APP_FILES = [
  "./",
  "./index.html",
  "./manifest.webmanifest",
  "./apple-touch-icon.png",
  "./favicon-32.png",
  "./vendor/supabase-js-2.120.0.js"
];
var NET_TIMEOUT_MS = 4000;

self.addEventListener("install", function(event){
  event.waitUntil(
    caches.open(APP_CACHE).then(function(c){ return c.addAll(APP_FILES); }).then(function(){ return self.skipWaiting(); })
  );
});

self.addEventListener("activate", function(event){
  event.waitUntil(
    caches.keys().then(function(keys){
      return Promise.all(keys.map(function(k){
        if(k.indexOf("tm-app-") === 0 && k !== APP_CACHE) return caches.delete(k);
      }));
    }).then(function(){ return self.clients.claim(); })
  );
});

function withTimeout(p, ms){
  return new Promise(function(resolve, reject){
    var t = setTimeout(function(){ reject(new Error("timeout")); }, ms);
    p.then(function(v){ clearTimeout(t); resolve(v); }, function(e){ clearTimeout(t); reject(e); });
  });
}

/* 画面本体:ネットから取れたらそれを使い、キャッシュも新しくする。だめならキャッシュ */
function pageNetworkFirst(event){
  var req = event.request;
  var net = fetch(req.url, { cache: "no-cache", credentials: "same-origin" }).then(function(res){
    if(res && res.ok){
      var copy = res.clone();
      event.waitUntil(caches.open(APP_CACHE).then(function(c){ return c.put("./index.html", copy); }));
    }
    return res;
  });
  event.waitUntil(net.catch(function(){}));
  return withTimeout(net, NET_TIMEOUT_MS).catch(function(){
    return caches.match("./index.html", { cacheName: APP_CACHE }).then(function(hit){
      if(hit) return hit;
      return caches.match(req, { ignoreSearch: true }).then(function(hit2){ return hit2 || net; });
    });
  });
}

function cacheFirst(event, cacheName){
  var req = event.request;
  return caches.match(req, { ignoreSearch: cacheName === APP_CACHE }).then(function(hit){
    if(hit) return hit;
    return fetch(req).then(function(res){
      if(res && res.ok){
        var copy = res.clone();
        event.waitUntil(caches.open(cacheName).then(function(c){ return c.put(req, copy); }));
      }
      return res;
    });
  });
}

function fontCssNetworkFirst(event){
  var req = event.request;
  return withTimeout(fetch(req), NET_TIMEOUT_MS).then(function(res){
    if(res && res.ok){
      var copy = res.clone();
      event.waitUntil(caches.open(FONT_CACHE).then(function(c){ return c.put(req, copy); }));
    }
    return res;
  }).catch(function(){
    return caches.match(req).then(function(hit){ return hit || Response.error(); });
  });
}

self.addEventListener("fetch", function(event){
  var req = event.request;
  if(req.method !== "GET") return;
  var url = new URL(req.url);

  if(url.origin === self.location.origin){
    var scopePath = new URL(self.registration.scope).pathname;
    if(url.pathname.indexOf(scopePath) !== 0) return;
    var rest = url.pathname.slice(scopePath.length);
    if(req.mode === "navigate" || rest === "" || rest === "index.html"){
      event.respondWith(pageNetworkFirst(event));
    } else if(rest === "sw.js"){
      return;
    } else {
      event.respondWith(cacheFirst(event, APP_CACHE));
    }
    return;
  }
  if(url.hostname === "fonts.googleapis.com"){ event.respondWith(fontCssNetworkFirst(event)); return; }
  if(url.hostname === "fonts.gstatic.com"){ event.respondWith(cacheFirst(event, FONT_CACHE)); return; }
  /* それ以外(Supabase など)は素通し */
});
