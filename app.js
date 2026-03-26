const state = { dashboard: null, auth: null, analytics: null };

const page = document.body.dataset.page || "landing";

function $(selector) { return document.querySelector(selector); }

function createElement(tag, className, html) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (html !== undefined) element.innerHTML = html;
  return element;
}

async function api(path, options = {}) {
  const response = await fetch(path, {
    credentials: "same-origin",
    headers: { "Content-Type": "application/json" },
    ...options
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "Request failed");
  return data;
}

function formatDate(value) {
  return value ? new Date(value).toLocaleString() : "N/A";
}

function formToJson(form) {
  return Object.fromEntries(new FormData(form).entries());
}

function showToast(message) {
  const toast = $("#toast");
  if (!toast) return;
  toast.textContent = message;
  toast.classList.add("is-visible");
  clearTimeout(showToast.timer);
  showToast.timer = setTimeout(() => toast.classList.remove("is-visible"), 2600);
}

function renderSimpleList(selector, items, renderItem, empty = "No records yet.") {
  const node = $(selector);
  if (!node) return;
  node.innerHTML = "";
  if (!items || !items.length) {
    node.appendChild(createElement("div", "empty-state", empty));
    return;
  }
  items.forEach((item) => node.appendChild(renderItem(item)));
}

function renderSessionPanel() {
  const panel = $("#sessionPanel");
  if (!panel) return;
  if (!state.auth || !state.auth.authenticated) {
    panel.innerHTML = `<h2>Secure Access</h2><p>Login through the farmer, exporter, or admin portal to continue.</p>`;
    return;
  }
  const user = state.dashboard ? state.dashboard.currentUser : state.auth.user;
  panel.innerHTML = `<h2>${user.name}</h2><p>${user.role} account</p><p>${user.email}</p><button class="button button--ghost" id="logoutButton">Logout</button>`;
  $("#logoutButton").addEventListener("click", async () => {
    await api("/api/auth/logout", { method: "POST", body: "{}" });
    if (page === "landing") {
      state.auth = { authenticated: false };
      state.dashboard = null;
      toggleLanding();
      renderSessionPanel();
    } else {
      window.location.href = "/";
    }
  });
}

function renderDemoAccounts(accounts) {
  renderSimpleList("#demoAccounts", accounts || [], (account) => createElement("div", "item", `<h4>${account.role}</h4><p>${account.email}</p><p class="item__meta">${account.password}</p>`));
}

function renderStats(stats, selector = "#stats") {
  const node = $(selector);
  if (!node || !stats) return;
  const cards = Object.entries(stats).map(([label, value]) => [label.replace(/([A-Z])/g, " $1").replace(/^./, (c) => c.toUpperCase()), value]);
  node.innerHTML = "";
  cards.forEach(([label, value]) => node.appendChild(createElement("article", "stats__card", `<p>${label}</p><h3 class="stats__value">${value}</h3>`)));
}

function renderHighlights(items) {
  renderSimpleList("#highlightsGrid", items || [], (item) => createElement("article", "card", `<p>${item}</p>`));
}

function renderCurrentUser(user) {
  renderSimpleList("#currentUserCard", user ? [user] : [], (entry) => createElement("div", "session-box", `<h4>${entry.name}</h4><p>${entry.role} | ${entry.email}</p><p class="item__meta">${entry.language || "English"} | ${entry.location || "No location"} | ${entry.organization || "No organization"}</p><p class="item__meta">Phone: ${entry.phone || "Not set"} | Email alerts: ${entry.emailNotifications ? "On" : "Off"} | SMS alerts: ${entry.smsNotifications ? "On" : "Off"}</p>`));
}

function renderMyData(myData) {
  if (!myData) return;
  renderSimpleList("#myDataCard", [
    `Farmer listings owned: ${myData.farmerListings.length}`,
    `Exporter requirements owned: ${myData.exporterRequirements.length}`
  ], (row) => createElement("div", "session-box", `<p>${row}</p>`));
}

function renderFarmers(farmers) {
  renderSimpleList("#farmersList", farmers || [], (farmer) => createElement("article", "item", `<div class="split-row"><h4>${farmer.name}</h4><span class="tag">${farmer.status}</span></div><p>${farmer.cropType} | ${farmer.quantity} units | INR ${farmer.expectedPrice}</p><p class="item__meta">${farmer.location} | ${farmer.quality} | ${farmer.harvestSchedule} | ${farmer.language}</p>`));
}

function renderExporters(exporters) {
  renderSimpleList("#exportersList", exporters || [], (exporter) => createElement("article", "item", `<div class="split-row"><h4>${exporter.companyName}</h4><span class="tag">${exporter.status}</span></div><p>${exporter.productType} | ${exporter.quantityNeeded} units | Budget INR ${exporter.budgetPrice}</p><p class="item__meta">${exporter.targetMarket} | ${exporter.qualityRequirement} | ${exporter.deliveryWindow} | ${exporter.language}</p>`));
}

function renderMatches(matches) {
  renderSimpleList("#matchesList", matches || [], (match) => createElement("article", "card", `<div class="match-score">Score ${match.score}/100 | ${match.recommendationBand}</div><h3>${match.cropType}: ${match.farmerName} and ${match.exporterName}</h3><p>Suggested price: INR ${match.recommendation.suggestedPrice} | Demand: ${match.recommendation.demandLevel} | Trend: ${match.recommendation.trend}</p><p class="item__meta">${match.recommendation.shipmentAdvice}</p><p class="item__meta">${match.recommendation.regulationNote}</p><div class="tag-row">${match.reasons.map((reason) => `<span class="tag">${reason}</span>`).join("")}</div>`), "No accessible matches yet.");
}

function renderContractSelect(matches) {
  const select = $("#contractMatchSelect");
  if (!select) return;
  select.innerHTML = "";
  if (!matches || !matches.length) {
    const option = document.createElement("option");
    option.value = "";
    option.textContent = "No matches available";
    select.appendChild(option);
    return;
  }
  matches.forEach((match, index) => {
    const option = document.createElement("option");
    option.value = match.signature;
    option.textContent = `${index + 1}. ${match.cropType} | ${match.farmerName} and ${match.exporterName} | Score ${match.score}`;
    select.appendChild(option);
  });
}

function renderContracts(contracts) {
  renderSimpleList("#contractsList", contracts || [], (contract) => createElement("article", "item", `<div class="split-row"><h4>${contract.title}</h4><a class="button button--ghost" href="${contract.pdfUrl}" target="_blank" rel="noreferrer">Download PDF</a></div><p>INR ${contract.summary.unitPrice} per unit | ${contract.summary.quantity} units | ${contract.summary.targetMarket}</p><p class="item__meta">Generated ${formatDate(contract.createdAt)}</p><div class="contract-body">${contract.body}</div>`), "No contracts yet.");
}

function renderUploads(uploads) {
  renderSimpleList("#uploadsList", uploads || [], (upload) => createElement("article", "item", `<div class="split-row"><h4>${upload.originalName}</h4><a class="button button--ghost" href="${upload.downloadUrl}" target="_blank" rel="noreferrer">Download</a></div><p>${upload.category} | ${(upload.fileSize / 1024).toFixed(1)} KB</p><p class="item__meta">${upload.entityType || "No linked entity"} | ${formatDate(upload.createdAt)}</p>`), "No uploaded files yet.");
}

function renderNotifications(notifications) {
  renderSimpleList("#notificationsList", notifications || [], (entry) => createElement("article", "item", `<div class="split-row"><h4>${entry.subject}</h4><span class="tag">${entry.channel}</span></div><p>${entry.message}</p><p class="item__meta">${entry.destination} | ${entry.status} | ${formatDate(entry.createdAt)}</p>`), "No notifications yet.");
}

function renderChat(history) {
  renderSimpleList("#chatHistory", history || [], (entry) => createElement("article", "item", `<h4>${entry.audience} | ${entry.language}</h4><p><strong>Q:</strong> ${entry.message || "No message provided"}</p><p class="item__meta"><strong>A:</strong> ${entry.reply}</p>`), "No assistant history yet.");
}

function applyRoleGuard() {
  if (!state.dashboard) return;
  const role = state.dashboard.currentUser.role;
  const farmerButton = $("#farmerForm button");
  const exporterButton = $("#exporterForm button");
  if (farmerButton) farmerButton.disabled = !["farmer", "admin"].includes(role);
  if (exporterButton) exporterButton.disabled = !["exporter", "admin"].includes(role);
}

async function reviewItem(entityType, entityId, status) {
  const data = await api("/api/admin/reviews", { method: "POST", body: JSON.stringify({ entityType, entityId, status, reviewNote: `${status} from admin dashboard` }) });
  renderDashboard(data.dashboard);
  showToast(`Listing ${status}.`);
}

function renderAdminSection(adminData) {
  const section = $("#adminSection");
  if (!section) return;
  const visible = state.dashboard && state.dashboard.currentUser.role === "admin";
  section.hidden = !visible;
  if (!visible || !adminData) return;
  renderSimpleList("#pendingFarmers", adminData.pendingFarmers, (item) => {
    const node = createElement("article", "item", `<h4>${item.name}</h4><p>${item.cropType} | ${item.quantity} units</p><p class="item__meta">${item.location} | ${item.quality}</p>`);
    const actions = createElement("div", "tag-row");
    const approve = createElement("button", "button button--primary", "Approve");
    const reject = createElement("button", "button button--ghost", "Reject");
    approve.addEventListener("click", () => reviewItem("farmer_listing", item.id, "approved"));
    reject.addEventListener("click", () => reviewItem("farmer_listing", item.id, "rejected"));
    actions.appendChild(approve);
    actions.appendChild(reject);
    node.appendChild(actions);
    return node;
  }, "No pending farmer listings.");
  renderSimpleList("#pendingExporters", adminData.pendingExporters, (item) => {
    const node = createElement("article", "item", `<h4>${item.companyName}</h4><p>${item.productType} | ${item.quantityNeeded} units</p><p class="item__meta">${item.targetMarket} | ${item.qualityRequirement}</p>`);
    const actions = createElement("div", "tag-row");
    const approve = createElement("button", "button button--primary", "Approve");
    const reject = createElement("button", "button button--ghost", "Reject");
    approve.addEventListener("click", () => reviewItem("exporter_requirement", item.id, "approved"));
    reject.addEventListener("click", () => reviewItem("exporter_requirement", item.id, "rejected"));
    actions.appendChild(approve);
    actions.appendChild(reject);
    node.appendChild(actions);
    return node;
  }, "No pending exporter requirements.");
  renderSimpleList("#adminUsers", adminData.users, (user) => createElement("article", "item", `<h4>${user.name}</h4><p>${user.role} | ${user.email}</p><p class="item__meta">${user.language || "English"} | ${user.organization || "No organization"}</p>`), "No users.");
  renderSimpleList("#auditLogs", adminData.audits, (log) => createElement("article", "item", `<h4>${log.action}</h4><p>${log.entityType || "system"} | ${log.entityId || "n/a"}</p><p class="item__meta">${formatDate(log.createdAt)}</p>`), "No audit activity.");
}

function renderDashboard(dashboard) {
  state.dashboard = dashboard;
  renderSessionPanel();
  renderStats(dashboard.stats, "#stats");
  renderHighlights(dashboard.systemHighlights);
  renderCurrentUser(dashboard.currentUser);
  renderMyData(dashboard.myData);
  renderFarmers(dashboard.farmers);
  renderExporters(dashboard.exporters);
  renderMatches(dashboard.matches);
  renderContractSelect(dashboard.matches);
  renderContracts(dashboard.contracts);
  renderUploads(dashboard.uploads);
  renderNotifications(dashboard.notifications);
  renderChat(dashboard.chatHistory);
  renderAdminSection(dashboard.adminData);
  applyRoleGuard();
  hydrateProfileForm(dashboard.currentUser);
}

function renderChart(selector, items) {
  renderSimpleList(selector, items || [], (item) => {
    const max = Math.max(...(items || []).map((entry) => entry.value), 1);
    return createElement("div", "chart-row", `<span>${item.label}</span><div class="chart-bar"><span style="width:${(item.value / max) * 100}%"></span></div><strong>${item.value}</strong>`);
  }, "No chart data.");
}

function renderAnalytics(analytics) {
  state.analytics = analytics;
  renderSessionPanel();
  renderStats(analytics.totals, "#analyticsStats");
  renderChart("#chartStatus", analytics.listingsByStatus);
  renderChart("#chartCrops", analytics.crops);
  renderChart("#chartMarkets", analytics.markets);
  renderChart("#chartContractMarkets", analytics.contractMarkets);
  renderChart("#chartUploads", analytics.uploadsByCategory);
  renderChart("#chartNotifications", analytics.notificationsByChannel);
}

function hydrateProfileForm(user) {
  const form = $("#profileForm");
  if (!form || !user) return;
  form.elements.language.value = user.language || "";
  form.elements.location.value = user.location || "";
  form.elements.organization.value = user.organization || "";
  form.elements.phone.value = user.phone || "";
  form.elements.emailNotifications.value = String(Boolean(user.emailNotifications));
  form.elements.smsNotifications.value = String(Boolean(user.smsNotifications));
}

function toggleLanding() {
  const authSection = $("#authSection");
  const appSection = $("#appSection");
  if (!authSection || !appSection) return;
  const authenticated = state.auth && state.auth.authenticated;
  authSection.hidden = authenticated;
  appSection.hidden = !authenticated;
}

async function refreshDashboard() {
  renderDashboard(await api("/api/dashboard"));
}

async function refreshAnalytics() {
  renderAnalytics(await api("/api/analytics"));
}

function bindSubmit(formSelector, path, message, transform) {
  const form = $(formSelector);
  if (!form) return;
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    try {
      const payload = transform ? await transform(form) : formToJson(form);
      const data = await api(path, { method: "POST", body: JSON.stringify(payload) });
      if (data.dashboard) renderDashboard(data.dashboard);
      form.reset();
      showToast(message);
    } catch (error) {
      showToast(error.message);
    }
  });
}

async function fileFormPayload(form) {
  const formData = formToJson(form);
  const fileInput = $("#uploadFileInput");
  const file = fileInput && fileInput.files ? fileInput.files[0] : null;
  if (!file) throw new Error("Please choose a file.");
  const contentBase64 = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1] || "");
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
  return {
    ...formData,
    fileName: file.name,
    mimeType: file.type || "application/octet-stream",
    contentBase64
  };
}

function bindLandingAuth() {
  const registerForm = $("#registerForm");
  if (registerForm) {
    registerForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      try {
        const raw = formToJson(registerForm);
        await api("/api/auth/register", { method: "POST", body: JSON.stringify({ ...raw, emailNotifications: raw.emailNotifications === "true", smsNotifications: raw.smsNotifications === "true" }) });
        window.location.href = "/dashboard.html";
      } catch (error) {
        showToast(error.message);
      }
    });
  }
}

function bindProfileForm() {
  const form = $("#profileForm");
  if (!form) return;
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    try {
      const raw = formToJson(form);
      const payload = {
        ...raw,
        emailNotifications: raw.emailNotifications === "true",
        smsNotifications: raw.smsNotifications === "true"
      };
      const data = await api("/api/profile", { method: "POST", body: JSON.stringify(payload) });
      renderDashboard(data.dashboard);
      showToast("Notification preferences updated.");
    } catch (error) {
      showToast(error.message);
    }
  });
}

async function bootstrapAuth() {
  const auth = await api("/api/auth/me");
  state.auth = auth;
  renderSessionPanel();
  if (page === "landing") {
    if (auth.authenticated) {
      renderDashboard(auth.dashboard);
    } else {
      renderDemoAccounts(auth.demoAccounts);
    }
    toggleLanding();
    return;
  }
  if (!auth.authenticated) {
    window.location.href = "/";
    return;
  }
}

async function bootstrap() {
  bindLandingAuth();
  bindProfileForm();
  bindSubmit("#farmerForm", "/api/farmers", "Farmer listing saved.");
  bindSubmit("#exporterForm", "/api/exporters", "Exporter demand saved.");
  bindSubmit("#contractForm", "/api/contracts", "Contract generated.");
  bindSubmit("#chatForm", "/api/chat", "Assistant response added.");
  bindSubmit("#uploadForm", "/api/files", "File uploaded.", fileFormPayload);
  await bootstrapAuth();
  if (page === "dashboard") await refreshDashboard();
  if (page === "analytics") await refreshAnalytics();
}

bootstrap().catch((error) => showToast(error.message));
