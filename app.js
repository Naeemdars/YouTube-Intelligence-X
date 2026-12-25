(() => {
  const SUPABASE_URL = "https://ctdaqlfqtixvhgddqeus.supabase.co";
  const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_V6URQQ0EEJMP5XTkIh7i3Q_wbe7SP1N";
  const $ = (selector) => document.querySelector(selector);
  const form = $("#audit-form");
  const input = $("#channel-input");
  const message = $("#form-message");
  $("#year").textContent = new Date().getFullYear();

  const validChannel = (value) =>
    /^@?[A-Za-z0-9._-]{2,}$/.test(value) ||
    /^https?:\/\/(www\.)?(youtube\.com|m\.youtube\.com)\//i.test(value);

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const value = input.value.trim();
    if (!value) return message.textContent = "Please enter a YouTube channel URL or @handle.";
    if (!validChannel(value)) return message.textContent = "That doesn't look like a valid YouTube channel URL or @handle.";
    message.textContent = "Channel input validated. Live channel research will start when the YouTube Data API and audit service are configured. No report has been fabricated or saved.";
  });

  const authMessage = $("#auth-message");
  const authForms = $("#auth-forms");
  const accountState = $("#account-state");
  const savedReports = $("#saved-reports");
  const reportsList = $("#reports-list");
  const reportsEmpty = $("#reports-empty");
  let client = null;

  function showFormFeedback(id, text, isError = false) {\n    const el = document.getElementById(id);\n    if (!el) return;\n    el.textContent = text;\n    el.classList.toggle("error-text", isError);\n  }\n  function showMessage(text, isError = false) {
    authMessage.textContent = text;
    authMessage.classList.toggle("error-text", isError);
  }
  function showSignedOut() {
    authForms.hidden = false;
    accountState.hidden = true;
    savedReports.hidden = true;
  }
  async function loadReports(user) {
    const { data, error } = await client.from("channel_reports")
      .select("id, channel_name, report_type, data_source, created_at")
      .eq("user_id", user.id).order("created_at", { ascending: false }).limit(20);
    if (error) throw error;
    reportsList.replaceChildren();
    reportsEmpty.hidden = data.length > 0;
    data.forEach((report) => {
      const item = document.createElement("article");
      item.className = "saved-report";
      const title = document.createElement("b");
      title.textContent = report.channel_name;
      const meta = document.createElement("span");
      meta.textContent = report.report_type.replaceAll("_", " ") + " · " +
        report.data_source + " · " + new Date(report.created_at).toLocaleDateString();
      item.append(title, meta);
      reportsList.append(item);
    });
  }
  async function updateSession(session) {
    if (!session) { showSignedOut(); return; }
    authForms.hidden = true;
    accountState.hidden = false;
    savedReports.hidden = false;
    $("#signed-in-email").textContent = session.user.email || "Account active";
    try {
      await loadReports(session.user);
      showMessage("Signed in. Your saved reports are loaded securely.");
    } catch (error) {
      showMessage("Signed in, but saved reports could not be loaded: " + error.message, true);
    }
  }
  async function init() {
    if (!window.supabase?.createClient) {
      showMessage("Secure connection library did not load. Refresh and try again.", true);
      return;
    }
    client = window.supabase.createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
    });
    const { data, error } = await client.auth.getSession();
    if (error) showMessage(error.message, true);
    await updateSession(data?.session || null);
    client.auth.onAuthStateChange((_event, session) => {
      // Defer Supabase calls until after its auth callback releases the internal lock.
      queueMicrotask(() => updateSession(session));
    });
  }
  $("#signup-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!client) { showFormFeedback("signup-feedback", "Secure connection is not ready. Refresh this page and retry.", true); return; }
    showFormFeedback("signup-feedback", "Creating account…");
    const submitButton = event.currentTarget.querySelector("button[type=submit]");
    submitButton.disabled = true;
    try {
      const { data, error } = await client.auth.signUp({
        email: $("#signup-email").value.trim(),
        password: $("#signup-password").value
      });
      if (error) {
        showFormFeedback("signup-feedback", error.message, true);
        showMessage(error.message, true);
      } else if (data.session) {
        await updateSession(data.session);
        showFormFeedback("signup-feedback", "Account created and signed in.");
      } else {
        showFormFeedback("signup-feedback", "Signup request sent. Check your inbox for a confirmation email. If the service reports an email rate limit, wait before trying again.");
      }
    } catch (error) {
      showFormFeedback("signup-feedback", error.message || "Signup failed. Please try later.", true);
    } finally {
      submitButton.disabled = false;
    }
  });
  $("#login-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!client) { showFormFeedback("login-feedback", "Secure connection is not ready. Refresh this page and retry.", true); return; }
    showFormFeedback("login-feedback", "Signing in…");
    const submitButton = event.currentTarget.querySelector("button[type=submit]");
    submitButton.disabled = true;
    try {
      const { data, error } = await client.auth.signInWithPassword({
        email: $("#login-email").value.trim(),
        password: $("#login-password").value
      });
      if (error) {
        showFormFeedback("login-feedback", error.message, true);
        showMessage(error.message, true);
      } else {
        await updateSession(data.session);
        showFormFeedback("login-feedback", "Signed in successfully.");
      }
    } catch (error) {
      showFormFeedback("login-feedback", error.message || "Sign in failed. Please try later.", true);
    } finally {
      submitButton.disabled = false;
    }
  });
  $("#signout-button").addEventListener("click", async () => {
    if (!client) return;
    const { error } = await client.auth.signOut();
    if (error) return showMessage(error.message, true);
    showSignedOut();
    showMessage("You have signed out.");
  });
  init();
})();