(function (global) {
  "use strict";
  /** Identity is always verified on the server, including restored sessions. */
  async function requireLogin(role = "user") {
    const { googleAuth, dom } = global.SnapCal;
    let user = null;
    let initialError = googleAuth.configured() ? "" : "Google sign-in setup is pending. Contact the extension owner.";
    try {
      user = await googleAuth.verify();
    } catch (error) {
      initialError = error.message;
    }
    if (user && (role !== "admin" || user.role === "admin")) return user;
    const gate = dom.el("section", { className: "login-gate", role: "main" });
    const message = dom.el("p", { role: "status", className: "muted" }, [
      initialError || (user ? "This account does not have admin access." : "Sign in to access your dashboard."),
    ]);
    const button = dom.el("button", { className: "button primary", type: "button" }, [
      user ? "Use another Google account" : "Sign in with Google",
    ]);
    gate.append(dom.el("h1", {}, [role === "admin" ? "Admin sign-in" : "Your dashboard"]), message, button);
    // Below the global bar (src/ui/app-nav.js), so Home stays one click away from the sign-in screen.
    const appNav = document.querySelector(".app-nav");
    if (appNav) appNav.after(gate);
    else document.body.prepend(gate);
    return new Promise((resolve) => {
      let done = false;
      const finish = (signedIn) => {
        if (done) return;
        done = true;
        chrome.storage.onChanged.removeListener(onSession);
        gate.remove();
        resolve(signedIn);
      };
      // Signing in with the top bar's button (src/ui/app-nav.js) counts too.
      const onSession = async (changes, area) => {
        if (area !== "session" || !changes[googleAuth.SESSION_KEY]?.newValue || done) return;
        const signedIn = await googleAuth.verify().catch(() => null);
        if (!signedIn) return;
        if (role === "admin" && signedIn.role !== "admin") {
          message.textContent = "This account does not have admin access.";
          return;
        }
        finish(signedIn);
      };
      chrome.storage.onChanged.addListener(onSession);
      button.addEventListener("click", async () => {
        button.disabled = true;
        try {
          if (user) await googleAuth.signOut();
          user = await googleAuth.signIn();
          if (role === "admin" && user.role !== "admin") throw new Error("This account does not have admin access.");
          finish(user);
        } catch (error) {
          message.textContent = error.message;
        } finally {
          button.disabled = false;
        }
      });
    });
  }
  (global.SnapCal ??= {}).requireLogin = requireLogin;
})(globalThis);
