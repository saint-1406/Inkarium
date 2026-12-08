// The website only (scripts/web-assets.mjs): keeps a copy of the app on the device (sw.js), so that,
// added to the Home Screen, it opens without the network. A new version is fetched in the background
// and taken when the app next starts: the page that is open keeps the code it started with, so the
// parts it loads later (the reader, the fonts) always match it.
(() => {
  if (!('serviceWorker' in navigator) || !window.isSecureContext) return;
  const hadController = Boolean(navigator.serviceWorker.controller);
  let reloading = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    // the first visit had no copy yet: nothing to reload into
    if (!hadController || reloading) return;
    reloading = true;
    location.reload();
  });
  navigator.serviceWorker
    .register('sw.js')
    .then((reg) => {
      // a version that came while the app was away is taken now, at the start, before anything is typed
      if (reg.waiting && hadController && performance.now() < 15000) reg.waiting.postMessage('take-over');
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') reg.update().catch(() => {});
      });
    })
    .catch((err) => console.warn('offline copy:', err));
})();
