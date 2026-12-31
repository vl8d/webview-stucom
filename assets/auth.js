/* ============================================================
   AUTH GATE — connexion Google partagée (Firebase Auth + Firestore)
   -----------------------------------------------------------
   Réutilise le projet Firebase déjà en place pour mindmap.stucom.tech
   (mêmes identifiants publics — l'authentification Firebase repose sur
   les règles de sécurité côté serveur, pas sur le secret de la clé API).

   Toutes les données de cette plateforme vivent sous la collection
   top-level "examBlanc" pour ne jamais entrer en collision avec les
   données de mindmap ("maps").

   Chaque page qui utilise ce module doit d'abord charger, dans l'ordre :
     <script src="/assets/vendor/firebase-app.js"></script>
     <script src="/assets/vendor/firebase-auth.js"></script>
     <script src="/assets/vendor/firebase-firestore.js"></script>
     <script src="/assets/auth.js"></script>
   ============================================================ */

(function (global) {
    'use strict';

    const firebaseConfig = {
        apiKey: "AIzaSyDsg8x8VM0fQ9BluC4je7c_bVG9K9EopGs",
        authDomain: "stucom-mindmap.firebaseapp.com",
        projectId: "stucom-mindmap",
        storageBucket: "stucom-mindmap.firebasestorage.app",
        messagingSenderId: "840241128239",
        appId: "1:840241128239:web:861d96fa341ac12fe0b7da"
    };

    let app = null, auth = null, db = null;

    function ensureInit() {
        if (app) return;
        try { app = firebase.app('examBlanc'); }
        catch (e) { app = firebase.initializeApp(firebaseConfig, 'examBlanc'); }
        auth = app.auth();
        db = app.firestore();
        // Garde sur l'appareil les scores faits hors ligne et les envoie au retour
        // du réseau. Échoue en navigation privée : on continue alors sans.
        db.enablePersistence({ synchronizeTabs: true })
            .catch(err => console.warn('Firestore sans stockage local :', err.code));
        auth.setPersistence(firebase.auth.Auth.Persistence.LOCAL).catch(() => {});
    }

    function onReady(callback) {
        ensureInit();
        auth.onAuthStateChanged(callback);
    }

    // Sans réseau, la connexion Google/Microsoft est impossible : on laisse
    // s'entraîner sans compte, avec des scores gardés sur l'appareil.
    function isOfflineGuest(user) {
        return !user && navigator.onLine === false;
    }

    function signInGoogle() {
        ensureInit();
        return auth.signInWithPopup(new firebase.auth.GoogleAuthProvider());
    }

    // Popup can be blocked silently (mobile browsers, in-app webviews like
    // WhatsApp/Instagram, strict popup blockers) with no error to catch —
    // the button click then does nothing at all. Redirect is a full page
    // navigation, so it can't be blocked the same way and always surfaces
    // either success or a real error on return.
    function signInGoogleRedirect() {
        ensureInit();
        return auth.signInWithRedirect(new firebase.auth.GoogleAuthProvider());
    }

    function signInMicrosoft() {
        ensureInit();
        return auth.signInWithPopup(new firebase.auth.OAuthProvider('microsoft.com'));
    }

    function signOut() {
        ensureInit();
        return auth.signOut();
    }

    function getDb() {
        ensureInit();
        return db;
    }

    function getAuth() {
        ensureInit();
        return auth;
    }

    function scoresCollection(uid, courseId) {
        ensureInit();
        return db.collection('examBlanc').doc(uid).collection('courses').doc(courseId).collection('scores');
    }

    global.AuthGate = { onReady, isOfflineGuest, signInGoogle, signInGoogleRedirect, signInMicrosoft, signOut, getDb, getAuth, scoresCollection };
})(window);
