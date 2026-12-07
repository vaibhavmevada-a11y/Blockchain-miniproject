/* Role-based authentication, header navigation, login/signup, and history page logic. */
window.currentUser = null;

function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === null || v === false) continue;
    if (k === "className") node.className = v;
    else if (k === "dataset") Object.assign(node.dataset, v);
    else node.setAttribute(k, String(v));
  }
  for (const child of children) {
    if (child === undefined || child === null || child === false) continue;
    node.appendChild(typeof child === "string" ? document.createTextNode(child) : child);
  }
  return node;
}

function showAuthStatus(type, title, message) {
  const box = document.querySelector("#authResult");
  if (!box) return;
  box.className = `status-card ${type}`;
  box.replaceChildren(el("strong", {}, title), el("span", {}, message));
  box.hidden = false;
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
      nav.replaceChildren(
        el("a", { className: page === "index.html" ? "active" : "", href: "index.html" }, "Home"),
        el("a", { href: "login.html" }, "Login"),
        el("a", { href: "signup.html" }, "Sign Up")
      );
    }
    const homeActions = document.querySelector("#homeActions");
    if (homeActions) {
      homeActions.replaceChildren(
        el("a", { className: "button primary", href: "login.html" }, "Log In"),
        el("a", { className: "button outline", href: "signup.html" }, "Sign Up")
      );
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

  nav.replaceChildren(...links.map(([href, label]) => el("a", { className: page === href ? "active" : "", href }, label)));

  // Add user badge & logout button to header
  let userBar = header.querySelector(".user-bar");
  if (!userBar) {
    userBar = el("div", { className: "user-bar" });
    header.appendChild(userBar);
  }
  const roleBadge = user.role === "admin" ? "Super Admin" : user.role === "issuer" ? "Issuer" : "User";
  const logoutBtn = el("button", { type: "button", className: "outline logout-btn" }, "Logout");
  logoutBtn.addEventListener("click", async () => {
    await fetch("/api/auth/logout", { method: "POST", credentials: "same-origin" });
    location.href = "login.html";
  });
  userBar.replaceChildren(el("span", { className: `role-pill ${user.role}` }, `${user.name} · ${roleBadge}`), logoutBtn);

  // Tailor home page hero actions
  const homeActions = document.querySelector("#homeActions");
  if (homeActions) {
    const buttons = user.role === "admin"
      ? [
          el("a", { className: "button primary", href: "admin.html" }, "Approve Issuers"),
          el("a", { className: "button outline", href: "history.html" }, "User History"),
        ]
      : user.role === "issuer"
      ? [
          el("a", { className: "button primary", href: "issue.html" }, "Issue Certificate"),
          el("a", { className: "button outline", href: "verify.html" }, "Verify Certificate"),
          el("a", { className: "button outline", href: "history.html" }, "User History"),
        ]
      : [
          el("a", { className: "button primary", href: "verify.html" }, "Verify Certificate"),
          el("a", { className: "button outline", href: "history.html" }, "My Certificates"),
        ];
    homeActions.replaceChildren(...buttons);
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

function renderStatBoxes(container, items) {
  container.replaceChildren(
    ...items.map(([label, val, cls]) =>
      el("div", { className: `stat-box ${cls}`.trim() }, el("small", {}, label), el("b", {}, String(val)))
    )
  );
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

  const headers = isIssuer
    ? ["ID", "Patient / User", "Type", "Issue Date", "Expiry", "Status", "Actions"]
    : ["ID", "Type", "Issue Date", "Expiry", "Issued By", "Status", "Action"];
  document.querySelector("#historyHead").replaceChildren(...headers.map(h => el("th", {}, h)));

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
  renderStatBoxes(document.querySelector("#historyStats"), [
    ["Total", counts.total, ""],
    ["Active", counts.active, "ok"],
    ["Revoked", counts.revoked, "bad"],
    ["Expired", counts.expired, "warn"],
  ]);

  function render(filter = "") {
    const q = filter.trim().toLowerCase();
    const list = certs.filter(c => !q || [c.id, c.patient_name, c.cert_type, c.recipient_email, c.status].some(v => String(v || "").toLowerCase().includes(q)));
    if (!list.length) {
      const emptyMsg = isIssuer ? "No certificates issued yet." : "No certificates have been issued to your account yet.";
      body.replaceChildren(el("tr", {}, el("td", { colspan: "7", className: "muted" }, emptyMsg)));
      return;
    }
    const rows = list.map(c => {
      const st = getStatus(c);
      const badge = el("span", { className: `badge ${st}` }, st.toUpperCase());
      const verifyLink = el("a", { className: "table-link", href: `verify.html?id=${encodeURIComponent(c.id)}` }, "Verify");
      if (isIssuer) {
        const patientCell = el("td", {}, el("strong", {}, c.patient_name), c.recipient_email ? el("div", { className: "sub-cell" }, c.recipient_email) : null);
        const revokeLink = st !== "revoked" ? el("a", { className: "table-link danger-link", href: `revoke.html?id=${encodeURIComponent(c.id)}` }, "Revoke") : null;
        return el("tr", {},
          el("td", {}, el("code", {}, c.id)),
          patientCell,
          el("td", {}, c.cert_type),
          el("td", {}, c.issue_date),
          el("td", {}, c.expiry_date),
          el("td", {}, badge),
          el("td", { className: "row-actions" }, verifyLink, revokeLink)
        );
      }
      return el("tr", {},
        el("td", {}, el("code", {}, c.id)),
        el("td", {}, c.cert_type),
        el("td", {}, c.issue_date),
        el("td", {}, c.expiry_date),
        el("td", {}, c.issued_by_name || "Hospital Issuer"),
        el("td", {}, badge),
        el("td", {}, verifyLink)
      );
    });
    body.replaceChildren(...rows);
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
    renderStatBoxes(document.querySelector("#adminStats"), [
      ["Total Issuers", issuers.length, ""],
      ["Pending Approval", pending, "warn"],
      ["Approved", approved, "ok"],
    ]);

    if (!issuers.length) {
      body.replaceChildren(el("tr", {}, el("td", { colspan: "5", className: "muted" }, "No Issuer accounts have signed up yet.")));
      return;
    }

    const rows = issuers.map(i => {
      const btn = el(
        "button",
        { type: "button", className: `btn-sm ${i.approved ? "danger" : "primary"}` },
        i.approved ? "Revoke Access" : "Approve"
      );
      btn.addEventListener("click", async () => {
        await fetch(`/api/admin/issuers/${encodeURIComponent(i.id)}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          credentials: "same-origin",
          body: JSON.stringify({ approved: !i.approved }),
        });
        loadIssuers();
      });
      return el("tr", {},
        el("td", {}, el("strong", {}, i.name)),
        el("td", {}, i.email),
        el("td", {}, i.created_at),
        el("td", {}, el("span", { className: `badge ${i.approved ? "active" : "expired"}` }, i.approved ? "APPROVED" : "PENDING")),
        el("td", {}, btn)
      );
    });
    body.replaceChildren(...rows);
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
