/* ============================================================
   PWA — installation et mode hors ligne
   -----------------------------------------------------------
   Enregistre /sw.js, qui garde les examens blancs et les fiches sur
   l'appareil, et rafraîchit cette copie au plus toutes les 12 h.
   Sur l'accueil, remplit #pwaStatus et #pwaInstall.
   ============================================================ */
(function () {
    'use strict';
    if (!('serviceWorker' in navigator)) return;

    const REFRESH_KEY = 'stucomOfflineRefresh';
    const REFRESH_MS = 12 * 3600 * 1000;

    function ask(worker, message) {
        return new Promise(resolve => {
            const channel = new MessageChannel();
            channel.port1.onmessage = e => resolve(e.data);
            worker.postMessage(message, [channel.port2]);
        });
    }

    function showStatus(s) {
        const el = document.getElementById('pwaStatus');
        if (!el) return;
        if (s && s.ready === s.total) el.textContent = '✓ Examens et fiches disponibles hors ligne';
        else if (s) el.textContent = 'Téléchargement hors ligne incomplet (' + s.ready + '/' + s.total + ')';
        else el.textContent = 'Préparation du mode hors ligne…';
    }

    async function start() {
        showStatus(null);
        try {
            const fresh = !(await navigator.serviceWorker.getRegistration('/'));
            await navigator.serviceWorker.register('/sw.js');
            const worker = (await navigator.serviceWorker.ready).active;
            if (fresh) localStorage.setItem(REFRESH_KEY, Date.now());

            let s = await ask(worker, 'status');
            showStatus(s);
            const old = Date.now() - Number(localStorage.getItem(REFRESH_KEY) || 0) > REFRESH_MS;
            if (navigator.onLine && (old || s.ready < s.total)) {
                s = await ask(worker, 'refresh');
                localStorage.setItem(REFRESH_KEY, Date.now());
                showStatus(s);
            }
        } catch (e) {
            console.warn('Mode hors ligne indisponible :', e);
            const el = document.getElementById('pwaStatus');
            if (el) el.textContent = '';
        }
    }

    function setupInstall() {
        const btn = document.getElementById('pwaInstall');
        if (!btn) return;
        const installed = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
        if (installed) return;

        const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) ||
            (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
        if (isIOS) { // iOS n'a pas d'invite d'installation : on explique le geste.
            btn.hidden = false;
            btn.addEventListener('click', () => {
                alert("Pour installer stucom : bouton Partager, puis « Sur l'écran d'accueil ».\n\nOuvre ensuite l'app une première fois avec du réseau et connecte-toi.");
            });
            return;
        }

        let prompt = null;
        window.addEventListener('beforeinstallprompt', e => {
            e.preventDefault();
            prompt = e;
            btn.hidden = false;
        });
        btn.addEventListener('click', () => {
            if (!prompt) return;
            prompt.prompt();
            prompt = null;
            btn.hidden = true;
        });
        window.addEventListener('appinstalled', () => { btn.hidden = true; });
    }

    setupInstall();
    // Après le chargement, pour ne pas ralentir l'affichage de la page.
    if (document.readyState === 'complete') start();
    else window.addEventListener('load', start);
})();
