// Loaded only when Firebase web config is present. Pinned SDK, no persistent Firebase session.
export async function prepareFirebase(config) {
    const [appSdk,authSdk] = await Promise.all([
        import('https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js'),
        import('https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js')
    ]);
    const app=appSdk.initializeApp(config,'aevor-auth');
    const auth=authSdk.initializeAuth(app,{persistence:authSdk.inMemoryPersistence,popupRedirectResolver:authSdk.browserPopupRedirectResolver});
    const provider=new authSdk.GoogleAuthProvider();
    provider.setCustomParameters({prompt:'select_account'});
    return async function signIn(exchange) {
        try {
            const result=await authSdk.signInWithPopup(auth,provider);
            const id_token=await result.user.getIdToken();
            await exchange(id_token);
        } finally {
            // Aevor's own HttpOnly session remains the sole app session.
            await authSdk.signOut(auth).catch(()=>{});
        }
    };
}
export function firebaseError(err){
    const messages={
        'auth/popup-blocked':'Google popup blocked. Allow popups for Aevor and try again.',
        'auth/popup-closed-by-user':'Google sign-in cancelled. Try again when ready.',
        'auth/cancelled-popup-request':'Google sign-in cancelled. Try again.',
        'auth/unauthorized-domain':'Firebase: authorize this website in Authentication → Settings → Authorized domains.',
        'auth/operation-not-allowed':'Firebase: enable the Google sign-in provider.',
        'auth/network-request-failed':'Firebase connection failed. Check your internet connection and retry.',
        'auth/invalid-api-key':'Firebase web API key is invalid. Check deployment configuration.',
        'auth/account-exists-with-different-credential':'This Firebase email uses a different sign-in provider. Contact the administrator.'
    };
    return messages[err.code] || (err.code?.startsWith('auth/')?'Firebase sign-in failed ('+err.code+'). Check Firebase configuration.':err.message || 'Google sign-in failed. Try again.');
}
