// =========================================================
// FIREBASE AUTHENTICATION & FIRESTORE CLOUD SYNC MODULE
// =========================================================
// Replace the values below with your Firebase Project Config if not auto-injected:
const FIREBASE_CONFIG = {
  apiKey: "AIzaSyDQCDNLxginDxXGV2u_lzSDO5RQMZzSunQ",
  authDomain: "medpulse-lastmile.firebaseapp.com",
  projectId: "medpulse-lastmile",
  storageBucket: "medpulse-lastmile.firebasestorage.app",
  messagingSenderId: "744203672126",
  appId: "1:744203672126:web:138df8f862915d4daacf6f",
  measurementId: "G-E35SQR57ET"
};

let fbAuth = null;
let fbDb = null;
let isSignUpMode = false;
let currentAuthUser = null;

function initFirebaseServices() {
  try {
    if (typeof firebase !== "undefined" && FIREBASE_CONFIG.apiKey !== "YOUR_FIREBASE_API_KEY") {
      if (!firebase.apps.length) {
        firebase.initializeApp(FIREBASE_CONFIG);
      }
      fbAuth = firebase.auth();
      fbDb = firebase.firestore();

      fbAuth.onAuthStateChanged(async (user) => {
        currentAuthUser = user;
        if (user) {
          const displayName = user.displayName || user.email.split("@")[0];
          setSidebarUser(displayName, user.email, "Sign Out");
          updateSyncBadge("Firestore Cloud Active", `Synced: ${user.email}`);
          await loadInventoryFromFirestore(user.uid);
          closeAuthModal();
          openCommandCenter();
        }
      });
    }
  } catch (err) {
    console.warn("Firebase init notice:", err.message);
  }
}

function showAuthFeedback(msg, isSuccess = false) {
  const box = document.getElementById("authFeedback");
  if (!box) return;
  box.textContent = msg;
  box.classList.remove("hidden-screen", "success");
  if (isSuccess) box.classList.add("success");
}

function clearAuthFeedback() {
  const box = document.getElementById("authFeedback");
  if (box) box.classList.add("hidden-screen");
}

function openAuthModal() {
  clearAuthFeedback();
  const modal = document.getElementById("authModal");
  if (modal) modal.classList.remove("hidden-screen");
}

function closeAuthModal() {
  const modal = document.getElementById("authModal");
  if (modal) modal.classList.add("hidden-screen");
}

function setSidebarUser(name, subRole, btnLabel) {
  const initials = name.split(" ").map((w) => w[0]).join("").toUpperCase().slice(0, 2) || "MD";
  const av = document.getElementById("userAvatar");
  const nm = document.getElementById("activeUserName");
  const rl = document.getElementById("activeUserRole");
  const btn = document.getElementById("authActionSidebarBtn");
  if (av) av.textContent = initials;
  if (nm) nm.textContent = name;
  if (rl) rl.textContent = subRole;
  if (btn) btn.textContent = btnLabel;
}

function updateSyncBadge(title, sub) {
  const t = document.getElementById("syncStatusTitle");
  const s = document.getElementById("syncStatusSub");
  if (t) t.textContent = title;
  if (s) s.textContent = sub;
}

// Launch Guest Demo Mode (Zero Login Friction for Visitors & Judges)
function enterGuestDemoMode() {
  currentAuthUser = null;
  setSidebarUser("Guest Evaluator", "No-Login Demo Mode", "Sign In");
  updateSyncBadge("Edge Demo Sandbox", "Local Storage Active");
  closeAuthModal();
  openCommandCenter();
  logAudit("Started instant Guest Demo session (no login required).");
  showToast("Welcome! Exploring in Instant Guest Demo Mode.");
}

// Firestore Cloud Save & Load Helpers
async function syncInventoryToFirestore() {
  if (!fbDb || !currentAuthUser) return;
  try {
    await fbDb.collection("medguard_workspaces").doc(currentAuthUser.uid).set({
      facilities: state.facilities,
      audit: state.audit,
      updatedAt: firebase.firestore.FieldValue.serverTimestamp()
    }, { merge: true });
    updateSyncBadge("Firestore Cloud Synced", `Saved ${new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`);
  } catch (e) {
    console.warn("Firestore sync skipped:", e.message);
  }
}

async function loadInventoryFromFirestore(uid) {
  if (!fbDb) return;
  try {
    const snap = await fbDb.collection("medguard_workspaces").doc(uid).get();
    if (snap.exists && snap.data().facilities) {
      state.facilities = snap.data().facilities;
      if (snap.data().audit) state.audit = snap.data().audit;
      saveState();
      renderAll();
    } else {
      await syncInventoryToFirestore();
    }
  } catch (e) {
    console.warn("Firestore load fallback to local:", e.message);
  }
}

// Wrap saveState so every stock update also syncs to Firestore when logged in
const _origSaveState = saveState;
saveState = function () {
  _origSaveState();
  syncInventoryToFirestore();
};

// Event Listeners for Auth Modal & Buttons
document.addEventListener("click", async (e) => {
  if (e.target.closest(".open-auth-btn")) {
    e.preventDefault();
    openAuthModal();
    return;
  }

  if (e.target.closest(".quick-demo-btn")) {
    e.preventDefault();
    enterGuestDemoMode();
    return;
  }

  if (e.target.closest("#closeAuthModalBtn") || e.target.id === "authModal") {
    closeAuthModal();
    return;
  }

  if (e.target.closest("#authActionSidebarBtn")) {
    if (fbAuth && currentAuthUser) {
      await fbAuth.signOut();
      currentAuthUser = null;
      setSidebarUser("Guest Evaluator", "Demo Sandbox Mode", "Sign In");
      updateSyncBadge("Edge Demo Sandbox", "Signed out");
      showToast("Signed out from Firebase.");
    } else {
      openAuthModal();
    }
    return;
  }

  // Toggle Sign-In vs Create Account
  if (e.target.closest("#toggleAuthModeBtn")) {
    isSignUpMode = !isSignUpMode;
    clearAuthFeedback();
    document.getElementById("authModalTitle").textContent = isSignUpMode ? "Create Clinic Account" : "Sign in to Command Center";
    document.getElementById("emailSubmitBtn").textContent = isSignUpMode ? "Create Account & Launch →" : "Sign In with Email →";
    document.getElementById("toggleAuthModeBtn").textContent = isSignUpMode ? "Already have an account? Sign In" : "New clinic? Create Account";
    return;
  }

  // Google Sign-In
  if (e.target.closest("#googleSignInBtn")) {
    clearAuthFeedback();
    if (!fbAuth) {
      showAuthFeedback("Firebase keys not configured in firebase-auth.js yet. Launching Guest Demo instead...", true);
      setTimeout(enterGuestDemoMode, 1100);
      return;
    }
    try {
      const provider = new firebase.auth.GoogleAuthProvider();
      await fbAuth.signInWithPopup(provider);
      showToast("Signed in with Google!");
    } catch (err) {
      showAuthFeedback(err.message);
    }
    return;
  }

  // Forgot Password
  if (e.target.closest("#forgotPasswordBtn")) {
    clearAuthFeedback();
    const email = document.getElementById("authEmail").value.trim();
    if (!email) {
      showAuthFeedback("Please enter your email address above first, then click Forgot Password.");
      return;
    }
    if (!fbAuth) {
      showAuthFeedback(`Password reset flow simulated for ${email} (configure Firebase API key in firebase-auth.js for live email dispatch).`, true);
      return;
    }
    try {
      await fbAuth.sendPasswordResetEmail(email);
      showAuthFeedback(`Password reset link sent to ${email}. Check your inbox!`, true);
    } catch (err) {
      showAuthFeedback(err.message);
    }
  }
});

// Email + Password Form Submit
const emailAuthForm = document.getElementById("emailAuthForm");
if (emailAuthForm) {
  emailAuthForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    clearAuthFeedback();
    const email = document.getElementById("authEmail").value.trim();
    const password = document.getElementById("authPassword").value;

    if (!fbAuth) {
      // Graceful fallback when Firebase config keys are placeholder
      setSidebarUser(email.split("@")[0], email, "Sign Out");
      closeAuthModal();
      openCommandCenter();
      showToast(`Signed in as ${email} (Local Sandbox)`);
      return;
    }

    try {
      if (isSignUpMode) {
        await fbAuth.createUserWithEmailAndPassword(email, password);
        showToast("Account created & synced to Firestore!");
      } else {
        await fbAuth.signInWithEmailAndPassword(email, password);
        showToast("Signed in successfully!");
      }
    } catch (err) {
      showAuthFeedback(err.message);
    }
  });
}

initFirebaseServices();

