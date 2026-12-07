/* Role-based authentication, header navigation, login/signup, and history page logic. */
window.currentUser = null;

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));
}

function showAuthStatus(type, title, message) {
  const el = document.querySelector("#authResult");
  if (!el) return;
  el.className = `status-card ${type}`;
  el.innerHTML = `<strong>${escapeHtml(title)}</strong><span>${escapeHtml(message)}</span>`;
  el.hidden = false;
}

async function fetchCurrentUser() {
  try {
    const res = await fetch("/api/auth/me", { credentials: "same-origin" });
    if (!res.ok) return null;
    const data = await res.json();
    window.currentUser = data.user || null;
    return window.currentUser;
  } catch {
    return null;
  }
}

function applyRoleUI(user) {
  const header = document.querySelector("header");
  const nav = header?.querySelector("nav");
  if (!header || !nav) return;

  const page = location.pathname.split("/").pop() || "index.html";
  const isAuthPage = page === "login.html" || page === "signup.html";

  if (!user) {
    if (!isAuthPage) {
      nav.innerHTML = `<a class="${page === "index.html" ? "active" : ""}" href="index.html">Home</a><a href="login.html">Login</a><a href="signup.html">Sign Up</a>`;
    }
    const homeActions = document.querySelector("#homeActions");
    if (homeActions) {
      homeActions.innerHTML = `<a class="button primary" href="login.html">Log In</a><a class="button outline" href="signup.html">Sign Up</a>`;
    }
    return;
  }

  // Logged-in navigation tailored to role
  const historyLabel = user.role === "user" ? "My Certificates" : "User History";
  const links = user.role === "admin"
    ? [
        ["admin.html", "Approve Issuers"],
        ["verify.html", "Verify"],
        ["history.html", historyLabel],
      ]
    : user.role === "issuer"
    ? [
        ["issue.html", "Issue"],
        ["verify.html", "Verify"],
        ["revoke.html", "Revoke"],
        ["history.html", historyLabel],
      ]
    : [
        ["verify.html", "Verify"],
        ["history.html", historyLabel],
      ];

  nav.innerHTML = links
    .map(([href, label]) => `<a class="${page === href ? "active" : ""}" href="${href}">${label}</a>`)
    .join("");

  // Add user badge & logout button to header
  let userBar = header.querySelector(".user-bar");
  if (!userBar) {
    userBar = document.createElement("div");
    userBar.className = "user-bar";
    header.appendChild(userBar);
  }
  const roleBadge = user.role === "admin" ? "Super Admin" : user.role === "issuer" ? "Issuer" : "User";
  userBar.innerHTML = `<span class="role-pill ${user.role}">${escapeHtml(user.name)} · ${roleBadge}</span><button type="button" class="outline logout-btn">Logout</button>`;
  userBar.querySelector(".logout-btn").addEventListener("click", async () => {
    await fetch("/api/auth/logout", { method: "POST", credentials: "same-origin" });
    location.href = "login.html";
  });

  // Tailor home page hero actions
  const homeActions = document.querySelector("#homeActions");
  if (homeActions) {
    homeActions.innerHTML = user.role === "admin"
      ? `<a class="button primary" href="admin.html">Approve Issuers</a><a class="button outline" href="history.html">User History</a>`
      : user.role === "issuer"
      ? `<a class="button primary" href="issue.html">Issue Certificate</a><a class="button outline" href="verify.html">Verify Certificate</a><a class="button outline" href="history.html">User History</a>`
      : `<a class="button primary" href="verify.html">Verify Certificate</a><a class="button outline" href="history.html">My Certificates</a>`;
  }
}

function initAuthForms(user) {
  const loginForm = document.querySelector("#loginForm");
  const signupForm = document.querySelector("#signupForm");
  const nextUrl = new URLSearchParams(location.search).get("next");

  const defaultHome = u => (u.role === "admin" ? "admin.html" : u.role === "issuer" ? "issue.html" : "history.html");

  if (user && (loginForm || signupForm)) {
    location.href = nextUrl || defaultHome(user);
    return;
  }

  loginForm?.addEventListener("submit", async e => {
    e.preventDefault();
    const { email, password } = e.target.elements;
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({ email: email.value.trim(), password: password.value }),
      });
      const data = await res.json();
      if (!res.ok) return showAuthStatus("error", "LOGIN FAILED", data.error || "Invalid credentials.");
      location.href = nextUrl || defaultHome(data.user);
    } catch {
      showAuthStatus("error", "CONNECTION ERROR", "Could not reach the server.");
    }
  });

  signupForm?.addEventListener("submit", async e => {
    e.preventDefault();
    const { name, email, password, role } = e.target.elements;
    try {
      const res = await fetch("/api/auth/signup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({ name: name.value.trim(), email: email.value.trim(), password: password.value, role: role.value }),
      });
      const data = await res.json();
      if (!res.ok) return showAuthStatus("error", "SIGNUP FAILED", data.error || "Could not create account.");
      if (data.pendingApproval) {
        signupForm.reset();
        return showAuthStatus("warning", "PENDING SUPER ADMIN APPROVAL", data.message);
      }
      location.href = defaultHome(data.user);
    } catch {
      showAuthStatus("error", "CONNECTION ERROR", "Could not reach the server.");
    }
  });
}

async function initHistoryPage(user) {
  const body = document.querySelector("#historyBody");
  if (!body || !user) return;

  const isIssuer = user.role === "issuer" || user.role === "admin";
  document.querySelector("#historyEyebrow").textContent = user.role === "admin" ? "SUPER ADMIN PORTAL" : isIssuer ? "ISSUER PORTAL" : "USER PORTAL";
  document.querySelector("#historyHeading").textContent = isIssuer ? "User History" : "My Certificates";
  document.querySelector("#historySub").textContent = isIssuer
    ? "Complete history of all certificates issued across users, including status and quick verify/revoke actions."
    : `Certificates issued to ${user.name} (${user.email}). Click Verify to check authenticity on the blockchain.`;

  document.querySelector("#historyHead").innerHTML = isIssuer
    ? "<th>ID</th><th>Patient / User</th><th>Type</th><th>Issue Date</th><th>Expiry</th><th>Status</th><th>Actions</th>"
    : "<th>ID</th><th>Type</th><th>Issue Date</th><th>Expiry</th><th>Issued By</th><th>Status</th><th>Action</th>";

  const res = await fetch("/api/certificates", { credentials: "same-origin" });
  const data = await res.json();
  const certs = data.certificates || [];

  const getStatus = c => {
    if (c.status === "revoked") return "revoked";
    if (c.expiry_date && new Date(`${c.expiry_date}T23:59:59`) < new Date()) return "expired";
    return "active";
  };

  const counts = { total: certs.length, active: 0, revoked: 0, expired: 0 };
  certs.forEach(c => counts[getStatus(c)]++);
  document.querySelector("#historyStats").innerHTML = [
    ["Total", counts.total, ""],
    ["Active", counts.active, "ok"],
    ["Revoked", counts.revoked, "bad"],
    ["Expired", counts.expired, "warn"],
  ].map(([label, val, cls]) => `<div class="stat-box ${cls}"><small>${label}</small><b>${val}</b></div>`).join("");

  function render(filter = "") {
    const q = filter.trim().toLowerCase();
    const list = certs.filter(c => !q || [c.id, c.patient_name, c.cert_type, c.recipient_email, c.status].some(v => String(v || "").toLowerCase().includes(q)));
    if (!list.length) {
      body.innerHTML = `<tr><td colspan="7" class="muted">${isIssuer ? "No certificates issued yet." : "No certificates have been issued to your account yet."}</td></tr>`;
      return;
    }
    body.innerHTML = list.map(c => {
      const st = getStatus(c);
      const badge = `<span class="badge ${st}">${st.toUpperCase()}</span>`;
      const verifyBtn = `<a class="table-link" href="verify.html?id=${encodeURIComponent(c.id)}">Verify</a>`;
      const revokeBtn = st !== "revoked" ? `<a class="table-link danger-link" href="revoke.html?id=${encodeURIComponent(c.id)}">Revoke</a>` : "";
      if (isIssuer) {
        const recip = c.recipient_email ? `<div class="sub-cell">${escapeHtml(c.recipient_email)}</div>` : "";
        return `<tr><td><code>${escapeHtml(c.id)}</code></td><td><strong>${escapeHtml(c.patient_name)}</strong>${recip}</td><td>${escapeHtml(c.cert_type)}</td><td>${escapeHtml(c.issue_date)}</td><td>${escapeHtml(c.expiry_date)}</td><td>${badge}</td><td class="row-actions">${verifyBtn}${revokeBtn}</td></tr>`;
      }
      return `<tr><td><code>${escapeHtml(c.id)}</code></td><td>${escapeHtml(c.cert_type)}</td><td>${escapeHtml(c.issue_date)}</td><td>${escapeHtml(c.expiry_date)}</td><td>${escapeHtml(c.issued_by_name || "Hospital Issuer")}</td><td>${badge}</td><td>${verifyBtn}</td></tr>`;
    }).join("");
  }

  render();
  document.querySelector("#historySearch")?.addEventListener("input", e => render(e.target.value));
}

async function initAdminPage(user) {
  const body = document.querySelector("#adminIssuerBody");
  if (!body || !user || user.role !== "admin") return;

  async function loadIssuers() {
    const res = await fetch("/api/admin/issuers", { credentials: "same-origin" });
    const { issuers = [] } = await res.json();
    const pending = issuers.filter(i => !i.approved).length;
    const approved = issuers.length - pending;
    document.querySelector("#adminStats").innerHTML = [
      ["Total Issuers", issuers.length, ""],
      ["Pending Approval", pending, "warn"],
      ["Approved", approved, "ok"],
    ].map(([l, v, c]) => `<div class="stat-box ${c}"><small>${l}</small><b>${v}</b></div>`).join("");

    if (!issuers.length) {
      body.innerHTML = `<tr><td colspan="5" class="muted">No Issuer accounts have signed up yet.</td></tr>`;
      return;
    }
    body.innerHTML = issuers.map(i => `
      <tr>
        <td><strong>${escapeHtml(i.name)}</strong></td>
        <td>${escapeHtml(i.email)}</td>
        <td>${escapeHtml(i.created_at)}</td>
        <td><span class="badge ${i.approved ? "active" : "expired"}">${i.approved ? "APPROVED" : "PENDING"}</span></td>
        <td><button type="button" class="btn-sm ${i.approved ? "danger" : "primary"}" data-id="${i.id}" data-next="${i.approved ? 0 : 1}">${i.approved ? "Revoke Access" : "Approve"}</button></td>
      </tr>
    `).join("");

    body.querySelectorAll("button[data-id]").forEach(btn => {
      btn.addEventListener("click", async () => {
        await fetch(`/api/admin/issuers/${btn.dataset.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          credentials: "same-origin",
          body: JSON.stringify({ approved: Number(btn.dataset.next) === 1 }),
        });
        loadIssuers();
      });
    });
  }
  await loadIssuers();
}

window.authReady = (async () => {
  const user = await fetchCurrentUser();
  applyRoleUI(user);
  initAuthForms(user);
  if (document.querySelector("#historyBody")) await initHistoryPage(user);
  if (document.querySelector("#adminIssuerBody")) await initAdminPage(user);
  return user;
})();
