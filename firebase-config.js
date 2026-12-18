/* Cashbook cloud sync settings.
   Paste your Firebase project's web app settings here (Firebase console › Project settings ›
   Your apps › SDK setup and configuration › Config). It looks like:

   window.FIREBASE_CONFIG = {
     apiKey: "AIza...",
     authDomain: "your-project.firebaseapp.com",
     projectId: "your-project",
     storageBucket: "your-project.appspot.com",
     messagingSenderId: "123456789",
     appId: "1:123456789:web:abc123"
   };

   These values are not secret: the security rules in firestore.rules decide who can read what.
   Leave it as null to keep everything on this device only. */
window.FIREBASE_CONFIG = null;
