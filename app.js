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

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const value = input.value.trim();
    if (!value) return message.textContent = "Please enter a YouTube channel URL or @handle.";
    if (!validChannel(value)) return message.textContent = "That doesn't look like a valid YouTube channel URL or @handle.";

    const button = form.querySelector('button[type="submit"]');
    button.disabled = true;
    message.textContent = "Researching channel data from YouTube…";
    try {
      const response = await fetch("/api/channel-audit", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ channel: value })
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "The channel audit failed.");

      const number = (value) => Number(value || 0).toLocaleString();
      const subs = result.stats.subscriberCountHidden
        ? "Hidden by channel owner"
        : number(result.stats.subscribers);
      const lines = [
        "CHANNEL AUDIT COMPLETE",
        result.channel.title,
        "Subscribers: " + subs,
        "Total channel views: " + number(result.stats.totalViews),
        "Uploaded videos: " + number(result.stats.videoCount),
        "Average views (latest " + result.recentVideos.length + " videos): " + number(result.stats.averageRecentViews),
        "Recent engagement rate: " + result.stats.recentEngagementRate + "%",
        "",
        "LATEST VIDEOS"
      ];
      if (result.recentVideos.length) {
        result.recentVideos.forEach((video, index) => {
          lines.push((index + 1) + ". " + video.title + " | " + number(video.views) + " views");
        });
      } else {
        lines.push("No recent public videos were returned.");
      }
      lines.push("", "Data source: " + result.source);
      message.textContent = lines.join("\n");
    } catch (error) {
      message.textContent = error.message || "Audit failed. Please try again.";
    } finally {
      button.disabled = false;
    }
  });


  // Competitor comparison uses the same protected server-side audit endpoint.
  const compareForm = $("#compare-form");
  const compareInput = $("#compare-input");
  const compareMessage = $("#compare-message");
  const compareResults = $("#compare-results");

  if (compareForm) {
    compareForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      const channels = compareInput.value.split(/\\n|,/).map(value => value.trim()).filter(Boolean);
      if (channels.length < 2 || channels.length > 5) {
        compareMessage.textContent = "Enter between 2 and 5 channel URLs or @handles, one per line.";
        compareResults.replaceChildren();
        return;
      }
      if (channels.some(channel => !validChannel(channel))) {
        compareMessage.textContent = "One or more entries do not look like a valid YouTube channel URL or @handle.";
        compareResults.replaceChildren();
        return;
      }

      const button = compareForm.querySelector('button[type="submit"]');
      button.disabled = true;
      compareMessage.textContent = "Comparing channels using public YouTube data…";
      compareResults.replaceChildren();
      try {
        const responses = await Promise.all(channels.map(async channel => {
          const response = await fetch("/api/channel-audit", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ channel })
          });
          const result = await response.json();
          if (!response.ok) throw new Error(result.error || "Channel audit failed.");
          return result;
        }));

        const number = value => Number(value || 0).toLocaleString();
        const sorted = [...responses].sort((a, b) =>
          b.stats.averageRecentViews - a.stats.averageRecentViews
        );
        const winner = sorted[0];
        const summary = document.createElement("p");
        summary.className = "compare-summary";
        summary.textContent = "Highest average views in the latest 10 uploads: " +
          winner.channel.title + " (" + number(winner.stats.averageRecentViews) + " views).";
        compareResults.append(summary);

        const tableWrap = document.createElement("div");
        tableWrap.className = "compare-table-wrap";
        const table = document.createElement("table");
        table.className = "compare-table";
        const headings = ["Channel", "Subscribers", "Total views", "Videos", "Avg. recent views", "Engagement"];
        const thead = document.createElement("thead");
        const headRow = document.createElement("tr");
        headings.forEach(label => {
          const th = document.createElement("th");
          th.textContent = label;
          headRow.append(th);
        });
        thead.append(headRow);
        const tbody = document.createElement("tbody");
        sorted.forEach(result => {
          const row = document.createElement("tr");
          const values = [
            result.channel.title,
            result.stats.subscriberCountHidden ? "Hidden" : number(result.stats.subscribers),
            number(result.stats.totalViews),
            number(result.stats.videoCount),
            number(result.stats.averageRecentViews),
            result.stats.recentEngagementRate + "%"
          ];
          values.forEach(value => {
            const cell = document.createElement("td");
            cell.textContent = value;
            row.append(cell);
          });
          tbody.append(row);
        });
        table.append(thead, tbody);
        tableWrap.append(table);
        compareResults.append(tableWrap);

        const note = document.createElement("p");
        note.className = "hint";
        note.textContent = "Comparison is based on public channel statistics and each channel's latest available uploads. Engagement rate is calculated from likes and comments divided by views. It is not a private YouTube Analytics metric.";
        compareResults.append(note);
        compareMessage.textContent = "Comparison complete. " + responses.length + " channels analyzed.";
      } catch (error) {
        compareMessage.textContent = error.message || "Comparison failed. Please try again.";
      } finally {
        button.disabled = false;
      }
    });
  }

  const authMessage = $("#auth-message");
  const authForms = $("#auth-forms");
  const accountState = $("#account-state");
  const savedReports = $("#saved-reports");
  const reportsList = $("#reports-list");
  const reportsEmpty = $("#reports-empty");
  let client = null;

  function showFormFeedback(id, text, isError = false) {
    const el = document.getElementById(id);
    if (!el) return;
    el.textContent = text;
    el.classList.toggle("error-text", isError);
  }
  function showMessage(text, isError = false) {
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