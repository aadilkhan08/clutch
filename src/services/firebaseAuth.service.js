/**
 * Firebase Auth Service
 * Verifies Firebase ID tokens for phone authentication
 */
const admin = require("firebase-admin");
const config = require("../config");

let firebaseApp = null;

/**
 * Initialize Firebase Admin SDK (lazy, singleton)
 */
function getFirebaseApp() {
    if (firebaseApp) return firebaseApp;

    const serviceAccount = config.firebase.serviceAccount;
    if (!serviceAccount) {
        throw new Error(
            "Firebase service account not configured. Set FIREBASE_SERVICE_ACCOUNT_PATH or FIREBASE_SERVICE_ACCOUNT_JSON."
        );
    }

    // Check if already initialized (e.g. by fcm.service.js)
    if (admin.apps.length > 0) {
        firebaseApp = admin.apps[0];
        return firebaseApp;
    }

    firebaseApp = admin.initializeApp({
        credential: admin.credential.cert(serviceAccount),
    });

    return firebaseApp;
}

/**
 * Verify a Firebase ID token and extract the phone number
 * @param {string} idToken - Firebase ID token from the client
 * @returns {Promise<{ uid: string, phoneNumber: string }>}
 */
async function verifyIdToken(idToken) {
    const app = getFirebaseApp();
    const decodedToken = await admin.auth(app).verifyIdToken(idToken);

    if (!decodedToken.phone_number) {
        throw new Error("Firebase token does not contain a phone number");
    }

    return {
        uid: decodedToken.uid,
        phoneNumber: decodedToken.phone_number,
    };
}

module.exports = {
    verifyIdToken,
};
