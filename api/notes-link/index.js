/* ============================================================
   notes-link — lien de téléchargement temporaire pour /bacN/notes/
   Fonction gérée par Azure Static Web Apps : GET /api/notes-link?f=FICHIER
   -----------------------------------------------------------
   1. Vérifie le jeton Firebase (projet stucom-mindmap) envoyé par la page
      dans l'en-tête X-Firebase-Token (Azure SWA peut réécrire Authorization).
   2. N'accepte que les adresses @student.isfsc.be.
   3. ?f= : noms au format BACn_cours_type_auteur.pdf|zip.
      ?k= : clé complète, seulement si elle correspond à EXTRA_KEY_PATTERNS
      (ex. podcasts de socio déjà rangés sur le Space).
      L'année (BACn) choisit le dossier privé sur le Space (YEAR_PREFIX) :
      ajouter un quadri = uploader + compléter le manifeste ; ajouter une
      année = une ligne dans YEAR_PREFIX.
   4. Renvoie une URL signée (SigV4) valable 15 minutes.
   ?warm=1 : réveille la fonction (démarrage à froid) et précharge les
   certificats Google, sans rien signer.

   Variables d'environnement (portail Azure > Static Web App > Environment variables) :
     DO_SPACES_KEY, DO_SPACES_SECRET   clé d'accès Spaces (lecture seule suffit)
     DO_SPACES_BUCKET                  défaut : trzcontent
     DO_SPACES_REGION                  défaut : ams3
   Aucune dépendance npm : crypto + fetch natifs de Node.
   ============================================================ */

const crypto = require('crypto');

const PROJECT_ID = 'stucom-mindmap';
const ALLOWED_DOMAIN = '@student.isfsc.be';
const CERTS_URL = 'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';
const LINK_TTL = 900;

const YEAR_PREFIX = {
    BAC1: 'isfsc/comb1/notes/',
    BAC2: 'isfsc/comb2/notes/'
};
const FILE_PATTERN = /^(BAC[1-5])_[a-z0-9-]+_[a-z0-9-]+_[a-z0-9-]+\.(pdf|zip)$/;
// Fichiers déjà rangés ailleurs sur le Space, demandés par clé complète (?k=).
const EXTRA_KEY_PATTERNS = [
    /^isfsc\/comb1\/socio\/podcasts\/[a-z0-9-]+\.mp3$/
];

let certCache = { certs: null, expires: 0 };

async function getCerts() {
    if (certCache.certs && Date.now() < certCache.expires) return certCache.certs;
    const res = await fetch(CERTS_URL);
    if (!res.ok) throw new Error('certs');
    const maxAge = /max-age=(\d+)/.exec(res.headers.get('cache-control') || '');
    certCache = { certs: await res.json(), expires: Date.now() + (maxAge ? +maxAge[1] * 1000 : 3600e3) };
    return certCache.certs;
}

function b64urlJson(part) {
    return JSON.parse(Buffer.from(part, 'base64url').toString('utf8'));
}

async function verifyFirebaseToken(token) {
    const parts = (token || '').split('.');
    if (parts.length !== 3) return null;
    let header, payload;
    try {
        header = b64urlJson(parts[0]);
        payload = b64urlJson(parts[1]);
    } catch (e) {
        return null;
    }
    if (!header || header.alg !== 'RS256') return null;

    const cert = (await getCerts())[header.kid];
    if (!cert) return null;
    const ok = crypto.createVerify('RSA-SHA256')
        .update(parts[0] + '.' + parts[1])
        .verify(cert, Buffer.from(parts[2], 'base64url'));
    if (!ok) return null;

    const now = Math.floor(Date.now() / 1000);
    if (payload.aud !== PROJECT_ID) return null;
    if (payload.iss !== 'https://securetoken.google.com/' + PROJECT_ID) return null;
    if (!payload.sub || payload.exp <= now || payload.iat > now + 60) return null;
    return payload;
}

function isAllowedUser(p) {
    const email = String(p.email || '').toLowerCase();
    if (!email.endsWith(ALLOWED_DOMAIN)) return false;
    const provider = p.firebase && p.firebase.sign_in_provider;
    // Microsoft : l'adresse vient du tenant ISFSC, Firebase ne la marque pas
    // toujours comme vérifiée. Google : on exige email_verified.
    if (provider === 'microsoft.com') return true;
    if (provider === 'google.com') return p.email_verified === true;
    return false;
}

const enc = s => encodeURIComponent(s).replace(/[!'()*]/g, c => '%' + c.charCodeAt(0).toString(16).toUpperCase());
const hmac = (key, data) => crypto.createHmac('sha256', key).update(data).digest();
const sha256 = data => crypto.createHash('sha256').update(data).digest('hex');

function presign({ bucket, region, key, accessKey, secret, expires }) {
    const host = `${bucket}.${region}.digitaloceanspaces.com`;
    const path = '/' + key.split('/').map(enc).join('/');
    const amzDate = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
    const day = amzDate.slice(0, 8);
    const scope = `${day}/${region}/s3/aws4_request`;

    const params = {
        'X-Amz-Algorithm': 'AWS4-HMAC-SHA256',
        'X-Amz-Credential': `${accessKey}/${scope}`,
        'X-Amz-Date': amzDate,
        'X-Amz-Expires': String(expires),
        'X-Amz-SignedHeaders': 'host'
    };
    const query = Object.keys(params).sort().map(k => `${enc(k)}=${enc(params[k])}`).join('&');
    const canonical = ['GET', path, query, `host:${host}`, '', 'host', 'UNSIGNED-PAYLOAD'].join('\n');
    const toSign = ['AWS4-HMAC-SHA256', amzDate, scope, sha256(canonical)].join('\n');

    let k = hmac('AWS4' + secret, day);
    k = hmac(k, region);
    k = hmac(k, 's3');
    k = hmac(k, 'aws4_request');
    const signature = crypto.createHmac('sha256', k).update(toSign).digest('hex');
    return `https://${host}${path}?${query}&X-Amz-Signature=${signature}`;
}

const json = (status, body) => ({
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
    body: JSON.stringify(body)
});

async function handle(req) {
    const q = req.query || {};
    if (q.warm) {
        await getCerts().catch(() => {});
        return json(200, { ok: true });
    }
    let key = null;
    if (q.k) {
        if (EXTRA_KEY_PATTERNS.some(re => re.test(q.k))) key = q.k;
    } else {
        const match = FILE_PATTERN.exec(q.f || '');
        const prefix = match && YEAR_PREFIX[match[1]];
        if (prefix) key = prefix + q.f;
    }
    if (!key) return json(404, { error: 'fichier inconnu' });

    const token = (req.headers && req.headers['x-firebase-token']) || '';
    let user = null;
    try {
        user = await verifyFirebaseToken(token);
    } catch (e) {
        return json(502, { error: 'vérification indisponible' });
    }
    if (!user) return json(401, { error: 'connexion requise' });
    if (!isAllowedUser(user)) return json(403, { error: 'réservé aux comptes @student.isfsc.be' });

    const { DO_SPACES_KEY, DO_SPACES_SECRET } = process.env;
    if (!DO_SPACES_KEY || !DO_SPACES_SECRET) return json(500, { error: 'stockage non configuré' });

    const url = presign({
        bucket: process.env.DO_SPACES_BUCKET || 'trzcontent',
        region: process.env.DO_SPACES_REGION || 'ams3',
        key,
        accessKey: DO_SPACES_KEY,
        secret: DO_SPACES_SECRET,
        expires: LINK_TTL
    });
    return json(200, { url });
}

module.exports = async function (context, req) {
    context.res = await handle(req);
};
module.exports.handle = handle;
module.exports.presign = presign;
