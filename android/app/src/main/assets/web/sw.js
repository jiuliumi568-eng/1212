/**
 * Copyright 2018 Google Inc. All Rights Reserved.
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *     http://www.apache.org/licenses/LICENSE-2.0
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

// If the loader is already loaded, just stop.
if (!self.define) {
  let registry = {};

  // Used for `eval` and `importScripts` where we can't get script URL by other means.
  // In both cases, it's safe to use a global var because those functions are synchronous.
  let nextDefineUri;

  const singleRequire = (uri, parentUri) => {
    uri = new URL(uri + ".js", parentUri).href;
    return registry[uri] || (
      
        new Promise(resolve => {
          if ("document" in self) {
            const script = document.createElement("script");
            script.src = uri;
            script.onload = resolve;
            document.head.appendChild(script);
          } else {
            nextDefineUri = uri;
            importScripts(uri);
            resolve();
          }
        })
      
      .then(() => {
        let promise = registry[uri];
        if (!promise) {
          throw new Error(`Module ${uri} didn’t register its module`);
        }
        return promise;
      })
    );
  };

  self.define = (depsNames, factory) => {
    const uri = nextDefineUri || ("document" in self ? document.currentScript.src : "") || location.href;
    if (registry[uri]) {
      // Module is already loading or loaded.
      return;
    }
    let exports = {};
    const require = depUri => singleRequire(depUri, uri);
    const specialDeps = {
      module: { uri },
      exports,
      require
    };
    registry[uri] = Promise.all(depsNames.map(
      depName => specialDeps[depName] || require(depName)
    )).then(deps => {
      factory(...deps);
      return exports;
    });
  };
}
define(['./workbox-afac4cd2'], (function (workbox) { 'use strict';

  self.skipWaiting();
  workbox.clientsClaim();
  /**
   * The precacheAndRoute() method efficiently caches and responds to
   * requests for URLs in the manifest.
   * See https://goo.gl/S9QRab
   */
  workbox.precacheAndRoute([{
    "url": "registerSW.js",
    "revision": "1872c500de691dce40960bb85481de07"
  }, {
    "url": "pwa-maskable-512x512.png",
    "revision": "6ea1a0f55e46cc596442dae5ad2e4d6e"
  }, {
    "url": "pwa-512x512.png",
    "revision": "cf0eb1986a39c1bf243b3c7681579d9b"
  }, {
    "url": "pwa-192x192.png",
    "revision": "e789a6c51ac70075ed9457663e15bc46"
  }, {
    "url": "index.html",
    "revision": "f50aeb71d39b3ec639c8bb576a42ff2f"
  }, {
    "url": "icon.svg",
    "revision": "7473122e20ccf574eaf20d8ba8181a09"
  }, {
    "url": "apple-touch-icon.png",
    "revision": "9f8752d7286d9cdf35b5a9cccb2a12b6"
  }, {
    "url": "assets/index-CHkUGi_v.css",
    "revision": null
  }, {
    "url": "assets/index-Bw9jacaY.js",
    "revision": null
  }, {
    "url": "apple-touch-icon.png",
    "revision": "9f8752d7286d9cdf35b5a9cccb2a12b6"
  }, {
    "url": "icon.svg",
    "revision": "7473122e20ccf574eaf20d8ba8181a09"
  }, {
    "url": "pwa-192x192.png",
    "revision": "e789a6c51ac70075ed9457663e15bc46"
  }, {
    "url": "pwa-512x512.png",
    "revision": "cf0eb1986a39c1bf243b3c7681579d9b"
  }, {
    "url": "pwa-maskable-512x512.png",
    "revision": "6ea1a0f55e46cc596442dae5ad2e4d6e"
  }, {
    "url": "manifest.webmanifest",
    "revision": "56c61d8d1095f61c0185cfa7befe0f0d"
  }], {});
  workbox.cleanupOutdatedCaches();
  workbox.registerRoute(new workbox.NavigationRoute(workbox.createHandlerBoundToURL("index.html")));
  workbox.registerRoute(/^https:\/\/fonts\.googleapis\.com\/.*/i, new workbox.CacheFirst({
    "cacheName": "google-fonts-cache",
    plugins: [new workbox.ExpirationPlugin({
      maxEntries: 10,
      maxAgeSeconds: 31536000
    }), new workbox.CacheableResponsePlugin({
      statuses: [0, 200]
    })]
  }), 'GET');
  workbox.registerRoute(/^https:\/\/fonts\.gstatic\.com\/.*/i, new workbox.CacheFirst({
    "cacheName": "gstatic-fonts-cache",
    plugins: [new workbox.ExpirationPlugin({
      maxEntries: 10,
      maxAgeSeconds: 31536000
    }), new workbox.CacheableResponsePlugin({
      statuses: [0, 200]
    })]
  }), 'GET');
  workbox.registerRoute(/^https:\/\/cyberjapandata\.gsi\.go\.jp\/xyz\/.*/i, new workbox.CacheFirst({
    "cacheName": "gsi-map-tiles-cache",
    plugins: [new workbox.ExpirationPlugin({
      maxEntries: 2000,
      maxAgeSeconds: 7776000
    }), new workbox.CacheableResponsePlugin({
      statuses: [0, 200]
    })]
  }), 'GET');
  workbox.registerRoute(/^https:\/\/tile\.openstreetmap\.org\/.*/i, new workbox.CacheFirst({
    "cacheName": "osm-map-tiles-cache",
    plugins: [new workbox.ExpirationPlugin({
      maxEntries: 1500,
      maxAgeSeconds: 7776000
    }), new workbox.CacheableResponsePlugin({
      statuses: [0, 200]
    })]
  }), 'GET');

}));
