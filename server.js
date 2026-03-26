"use strict";

/**
 * KisanSetu – Agriculture Distribution Network
 * Express + better-sqlite3 backend
 *
 * API routes consumed by app.js / role-login.js:
 *   GET  /api/auth/me
 *   POST /api/auth/register
 *   POST /api/auth/login
 *   POST /api/auth/logout
 *   GET  /api/dashboard
 *   GET  /api/analytics
 *   POST /api/farmers
 *   POST /api/exporters
 *   POST /api/contracts
 *   POST /api/chat
 *   POST /api/files
 *   POST /api/profile
 *   POST /api/admin/reviews
 */

const express = require("express");
const session = require("express-session");
const Database = require("better-sqlite3");
const path = require("path");
const fs = require("fs");
const crypto = require("crypto");
const multer = require("multer");

// ── Config ───────────────────────────────────────────────────────────────────
const PORT = process.env.PORT || 3000;
const DB_PATH = path.join(__dirname, "app.db");
const UPLOADS_DIR = path.join(__dirname, "uploads");
const SESSION_SECRET = process.env.SESSION_SECRET || "kisansetu-dev-secret-2026";

if (!fs.existsSync(UPLOADS_DIR)) fs.mkdirSync(UPLOADS_DIR, { recursive: true });

// ── Database ─────────────────────────────────────────────────────────────────
const db = new Database(DB_PATH);
db.pragma("journal_mode = WAL");
db.pragma("foreign_keys = ON");

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id          TEXT PRIMARY KEY,
    name        TEXT NOT NULL,
    email       TEXT NOT NULL UNIQUE,
    password    TEXT NOT NULL,
    role        TEXT NOT NULL DEFAULT 'farmer',
    language    TEXT DEFAULT '',
    location    TEXT DEFAULT '',
    organization TEXT DEFAULT '',
    phone       TEXT DEFAULT '',
    emailNotifications INTEGER DEFAULT 1,
    smsNotifications   INTEGER DEFAULT 0,
    createdAt   TEXT DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS farmer_listings (
    id              TEXT PRIMARY KEY,
    userId          TEXT NOT NULL,
    name            TEXT NOT NULL,
    cropType        TEXT NOT NULL,
    quantity        INTEGER NOT NULL,
    expectedPrice   REAL NOT NULL,
    location        TEXT NOT NULL,
    quality         TEXT NOT NULL,
    harvestSchedule TEXT NOT NULL,
    language        TEXT DEFAULT '',
    status          TEXT DEFAULT 'pending',
    createdAt       TEXT DEFAULT (datetime('now')),
    FOREIGN KEY (userId) REFERENCES users(id)
  );

  CREATE TABLE IF NOT EXISTS exporter_requirements (
    id                  TEXT PRIMARY KEY,
    userId              TEXT NOT NULL,
    companyName         TEXT NOT NULL,
    productType         TEXT NOT NULL,
    quantityNeeded      INTEGER NOT NULL,
    budgetPrice         REAL NOT NULL,
    targetMarket        TEXT NOT NULL,
    qualityRequirement  TEXT NOT NULL,
    deliveryWindow      TEXT NOT NULL,
    language            TEXT DEFAULT '',
    status              TEXT DEFAULT 'pending',
    createdAt           TEXT DEFAULT (datetime('now')),
    FOREIGN KEY (userId) REFERENCES users(id)
  );

  CREATE TABLE IF NOT EXISTS matches (
    id                  TEXT PRIMARY KEY,
    farmerId            TEXT NOT NULL,
    exporterId          TEXT NOT NULL,
    farmerUserId        TEXT,
    exporterUserId      TEXT,
    farmerName          TEXT NOT NULL,
    exporterName        TEXT NOT NULL,
    cropType            TEXT NOT NULL,
    score               INTEGER NOT NULL DEFAULT 0,
    reasons             TEXT DEFAULT '[]',
    recommendationBand  TEXT DEFAULT '',
    recommendation      TEXT DEFAULT '{}',
    createdAt           TEXT DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS contracts (
    id            TEXT PRIMARY KEY,
    matchId       TEXT NOT NULL,
    farmerId      TEXT NOT NULL,
    exporterId    TEXT NOT NULL,
    farmerUserId  TEXT,
    exporterUserId TEXT,
    title         TEXT NOT NULL,
    summary       TEXT DEFAULT '{}',
    body          TEXT DEFAULT '',
    pdfUrl        TEXT DEFAULT '',
    createdAt     TEXT DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS chat_history (
    id        TEXT PRIMARY KEY,
    userId    TEXT NOT NULL,
    audience  TEXT DEFAULT 'general',
    language  TEXT DEFAULT 'English',
    message   TEXT NOT NULL,
    reply     TEXT NOT NULL,
    createdAt TEXT DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS uploads (
    id           TEXT PRIMARY KEY,
    userId       TEXT NOT NULL,
    originalName TEXT NOT NULL,
    storedName   TEXT NOT NULL,
    mimeType     TEXT DEFAULT '',
    fileSize     INTEGER DEFAULT 0,
    category     TEXT DEFAULT 'document',
    entityType   TEXT DEFAULT '',
    entityId     TEXT DEFAULT '',
    downloadUrl  TEXT DEFAULT '',
    createdAt    TEXT DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS notifications (
    id          TEXT PRIMARY KEY,
    userId      TEXT NOT NULL,
    subject     TEXT NOT NULL,
    message     TEXT NOT NULL,
    channel     TEXT DEFAULT 'email',
    destination TEXT DEFAULT '',
    status      TEXT DEFAULT 'sent',
    createdAt   TEXT DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS audit_logs (
    id         TEXT PRIMARY KEY,
    userId     TEXT,
    action     TEXT NOT NULL,
    entityType TEXT DEFAULT '',
    entityId   TEXT DEFAULT '',
    createdAt  TEXT DEFAULT (datetime('now'))
  );
`);

// ── Seed demo users & data ────────────────────────────────────────────────────
function hashPw(pw) {
  return crypto.createHash("sha256").update(pw + "kisansetu").digest("hex");
}

const demoUsers = [
  { id: "user_admin_demo", name: "Admin User", email: "admin@example.com", password: hashPw("admin123"), role: "admin" },
  { id: "user_farmer_demo", name: "Demo Farmer", email: "farmer@example.com", password: hashPw("farmer123"), role: "farmer" },
  { id: "user_exporter_demo", name: "Demo Exporter", email: "exporter@example.com", password: hashPw("exporter123"), role: "exporter" }
];

const insertUser = db.prepare(`
  INSERT OR IGNORE INTO users (id, name, email, password, role)
  VALUES (@id, @name, @email, @password, @role)
`);

for (const u of demoUsers) insertUser.run(u);

// Seed farmer listings from store.json if DB is empty
function seedFromStore() {
  const count = db.prepare("SELECT COUNT(*) as c FROM farmer_listings").get();
  if (count.c > 0) return;

  let store = {};
  try {
    store = JSON.parse(fs.readFileSync(path.join(__dirname, "store.json"), "utf8"));
  } catch { return; }

  const insertFL = db.prepare(`
    INSERT OR IGNORE INTO farmer_listings (id, userId, name, cropType, quantity, expectedPrice, location, quality, harvestSchedule, language, status, createdAt)
    VALUES (@id, @userId, @name, @cropType, @quantity, @expectedPrice, @location, @quality, @harvestSchedule, @language, @status, @createdAt)
  `);
  const insertER = db.prepare(`
    INSERT OR IGNORE INTO exporter_requirements (id, userId, companyName, productType, quantityNeeded, budgetPrice, targetMarket, qualityRequirement, deliveryWindow, language, status, createdAt)
    VALUES (@id, @userId, @companyName, @productType, @quantityNeeded, @budgetPrice, @targetMarket, @qualityRequirement, @deliveryWindow, @language, @status, @createdAt)
  `);
  const insertMatch = db.prepare(`
    INSERT OR IGNORE INTO matches (id, farmerId, exporterId, farmerName, exporterName, cropType, score, reasons, recommendationBand, recommendation, createdAt)
    VALUES (@id, @farmerId, @exporterId, @farmerName, @exporterName, @cropType, @score, @reasons, @recommendationBand, @recommendation, @createdAt)
  `);
  const insertContract = db.prepare(`
    INSERT OR IGNORE INTO contracts (id, matchId, farmerId, exporterId, title, summary, body, pdfUrl, createdAt)
    VALUES (@id, @matchId, @farmerId, @exporterId, @title, @summary, @body, @pdfUrl, @createdAt)
  `);
  const insertChat = db.prepare(`
    INSERT OR IGNORE INTO chat_history (id, userId, audience, language, message, reply, createdAt)
    VALUES (@id, @userId, @audience, @language, @message, @reply, @createdAt)
  `);

  const tx = db.transaction(() => {
    for (const f of store.farmers || []) {
      insertFL.run({ ...f, userId: "user_farmer_demo", status: "approved" });
    }
    for (const e of store.exporters || []) {
      insertER.run({ ...e, userId: "user_exporter_demo", status: "approved" });
    }
    for (const m of store.matches || []) {
      insertMatch.run({
        ...m,
        reasons: JSON.stringify(m.reasons || []),
        recommendation: JSON.stringify(m.recommendation || {})
      });
    }
    for (const c of store.contracts || []) {
      insertContract.run({
        ...c,
        summary: JSON.stringify(c.summary || {}),
        pdfUrl: `/api/contracts/${c.id}/pdf`
      });
    }
    for (const ch of store.chatHistory || []) {
      insertChat.run({ ...ch, userId: "user_admin_demo" });
    }
  });
  tx();
}
seedFromStore();

// ── Helpers ───────────────────────────────────────────────────────────────────
function uid(prefix) {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

function auditLog(userId, action, entityType = "", entityId = "") {
  db.prepare(`INSERT INTO audit_logs (id, userId, action, entityType, entityId) VALUES (?, ?, ?, ?, ?)`)
    .run(uid("audit"), userId, action, entityType, entityId);
}

function addNotification(userId, subject, message, channel, destination) {
  db.prepare(`INSERT INTO notifications (id, userId, subject, message, channel, destination) VALUES (?,?,?,?,?,?)`)
    .run(uid("notif"), userId, subject, message, channel, destination || "");
}

/** Simple rule-based matching score */
function scoreMatch(farmer, exporter) {
  let score = 0;
  const reasons = [];
  const crop = (farmer.cropType || "").toLowerCase();
  const product = (exporter.productType || "").toLowerCase();
  if (crop && product && crop === product) { score += 40; reasons.push("Exact crop match"); }
  else if (crop && product && (crop.includes(product) || product.includes(crop))) { score += 20; reasons.push("Partial crop match"); }
  const qtyDiff = Math.abs(farmer.quantity - exporter.quantityNeeded) / Math.max(farmer.quantity, exporter.quantityNeeded, 1);
  if (qtyDiff < 0.2) { score += 20; reasons.push("Strong quantity alignment"); }
  else if (qtyDiff < 0.5) { score += 10; reasons.push("Moderate quantity alignment"); }
  if (exporter.budgetPrice >= farmer.expectedPrice) { score += 20; reasons.push("Price expectations align"); }
  else if (exporter.budgetPrice >= farmer.expectedPrice * 0.9) { score += 10; reasons.push("Price gap is small"); }
  if (farmer.quality && exporter.qualityRequirement) { score += 10; reasons.push("Quality profile is compatible"); }
  if (farmer.harvestSchedule && exporter.deliveryWindow) { score += 5; reasons.push("Timeline information is available"); }
  if (exporter.targetMarket) { score += 5; reasons.push("Trade lane can be planned"); }

  const band = score >= 90 ? "Excellent" : score >= 70 ? "Good" : score >= 50 ? "Fair" : "Low";
  const suggestedPrice = Math.round((farmer.expectedPrice + exporter.budgetPrice) / 2);
  const demand = exporter.quantityNeeded >= farmer.quantity * 0.8 ? "High" : "Moderate";
  const recommendation = {
    cropType: farmer.cropType,
    suggestedPrice,
    priceFloor: farmer.expectedPrice,
    demandLevel: demand,
    trend: "Stable",
    topMarkets: [exporter.targetMarket],
    shipmentAdvice: "Confirm quality inspection before dispatch.",
    regulationNote: "Ensure packaging standards and destination customs declarations."
  };
  return { score, reasons, recommendationBand: band, recommendation };
}

/** Run matching for a farmer and exporter and persist if score >= 50 */
function tryCreateMatch(farmer, exporter) {
  const { score, reasons, recommendationBand, recommendation } = scoreMatch(farmer, exporter);
  if (score < 50) return null;
  const id = uid(`match_${farmer.id}-${exporter.id}`);
  const existing = db.prepare("SELECT id FROM matches WHERE farmerId=? AND exporterId=?").get(farmer.id, exporter.id);
  if (existing) return existing;
  db.prepare(`INSERT INTO matches (id,farmerId,exporterId,farmerUserId,exporterUserId,farmerName,exporterName,cropType,score,reasons,recommendationBand,recommendation)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`)
    .run(id, farmer.id, exporter.id, farmer.userId, exporter.userId, farmer.name, exporter.companyName, farmer.cropType, score,
      JSON.stringify(reasons), recommendationBand, JSON.stringify(recommendation));
  return { id };
}

/** Build dashboard payload for a given userId */
function buildDashboard(userId) {
  const user = db.prepare("SELECT * FROM users WHERE id=?").get(userId);
  if (!user) return null;
  const role = user.role;

  const allFarmers = db.prepare("SELECT * FROM farmer_listings WHERE status='approved' ORDER BY createdAt DESC").all();
  const allExporters = db.prepare("SELECT * FROM exporter_requirements WHERE status='approved' ORDER BY createdAt DESC").all();

  // Determine visible matches based on role
  let matchRows;
  if (role === "admin") {
    matchRows = db.prepare("SELECT * FROM matches ORDER BY score DESC").all();
  } else if (role === "farmer") {
    const myFarmerIds = db.prepare("SELECT id FROM farmer_listings WHERE userId=?").all(userId).map(r => r.id);
    matchRows = myFarmerIds.length
      ? db.prepare(`SELECT * FROM matches WHERE farmerId IN (${myFarmerIds.map(() => "?").join(",")}) ORDER BY score DESC`).all(...myFarmerIds)
      : [];
  } else if (role === "exporter") {
    const myExporterIds = db.prepare("SELECT id FROM exporter_requirements WHERE userId=?").all(userId).map(r => r.id);
    matchRows = myExporterIds.length
      ? db.prepare(`SELECT * FROM exporter_requirements WHERE id IN (${myExporterIds.map(() => "?").join(",")}) ORDER BY createdAt DESC`).all(...myExporterIds)
      : [];
    matchRows = myExporterIds.length
      ? db.prepare(`SELECT * FROM matches WHERE exporterId IN (${myExporterIds.map(() => "?").join(",")}) ORDER BY score DESC`).all(...myExporterIds)
      : [];
  } else {
    matchRows = db.prepare("SELECT * FROM matches ORDER BY score DESC").all();
  }

  const matches = matchRows.map(m => ({
    ...m,
    signature: m.id,
    reasons: JSON.parse(m.reasons || "[]"),
    recommendation: JSON.parse(m.recommendation || "{}")
  }));

  let contractRows;
  if (role === "admin") {
    contractRows = db.prepare("SELECT * FROM contracts ORDER BY createdAt DESC").all();
  } else if (role === "farmer") {
    const myFIds = db.prepare("SELECT id FROM farmer_listings WHERE userId=?").all(userId).map(r => r.id);
    contractRows = myFIds.length
      ? db.prepare(`SELECT * FROM contracts WHERE farmerId IN (${myFIds.map(() => "?").join(",")}) ORDER BY createdAt DESC`).all(...myFIds)
      : [];
  } else if (role === "exporter") {
    const myEIds = db.prepare("SELECT id FROM exporter_requirements WHERE userId=?").all(userId).map(r => r.id);
    contractRows = myEIds.length
      ? db.prepare(`SELECT * FROM contracts WHERE exporterId IN (${myEIds.map(() => "?").join(",")}) ORDER BY createdAt DESC`).all(...myEIds)
      : [];
  } else {
    contractRows = db.prepare("SELECT * FROM contracts ORDER BY createdAt DESC").all();
  }

  const contracts = contractRows.map(c => ({
    ...c,
    summary: JSON.parse(c.summary || "{}"),
    pdfUrl: `/api/contracts/${c.id}/pdf`
  }));

  const uploads = db.prepare("SELECT * FROM uploads WHERE userId=? ORDER BY createdAt DESC").all(userId);
  const notifications = db.prepare("SELECT * FROM notifications WHERE userId=? ORDER BY createdAt DESC LIMIT 50").all(userId);
  const chatHistory = db.prepare("SELECT * FROM chat_history WHERE userId=? ORDER BY createdAt DESC LIMIT 20").all(userId);

  const myFarmerListings = db.prepare("SELECT * FROM farmer_listings WHERE userId=?").all(userId);
  const myExporterRequirements = db.prepare("SELECT * FROM exporter_requirements WHERE userId=?").all(userId);

  const stats = {
    farmers: allFarmers.length,
    exporters: allExporters.length,
    matches: matches.length,
    contracts: contracts.length
  };

  const systemHighlights = [
    `${allFarmers.length} approved farmer listings active`,
    `${allExporters.length} exporter requirements posted`,
    `${matches.length} trade opportunities matched`,
    `${contracts.length} contracts generated`
  ];

  let adminData = null;
  if (role === "admin") {
    const pendingFarmers = db.prepare("SELECT * FROM farmer_listings WHERE status='pending' ORDER BY createdAt DESC").all();
    const pendingExporters = db.prepare("SELECT * FROM exporter_requirements WHERE status='pending' ORDER BY createdAt DESC").all();
    const allUsers = db.prepare("SELECT id,name,email,role,createdAt FROM users ORDER BY createdAt DESC").all();
    const audits = db.prepare("SELECT * FROM audit_logs ORDER BY createdAt DESC LIMIT 50").all();
    adminData = { pendingFarmers, pendingExporters, users: allUsers, audits };
  }

  return {
    currentUser: {
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      language: user.language,
      location: user.location,
      organization: user.organization,
      phone: user.phone,
      emailNotifications: Boolean(user.emailNotifications),
      smsNotifications: Boolean(user.smsNotifications)
    },
    myData: {
      farmerListings: myFarmerListings,
      exporterRequirements: myExporterRequirements
    },
    stats,
    systemHighlights,
    farmers: allFarmers,
    exporters: allExporters,
    matches,
    contracts,
    uploads,
    notifications,
    chatHistory,
    adminData
  };
}

// ── Express App ───────────────────────────────────────────────────────────────
const app = express();

app.use(express.json({ limit: "20mb" }));
app.use(express.urlencoded({ extended: true }));

app.use(session({
  secret: SESSION_SECRET,
  resave: false,
  saveUninitialized: false,
  cookie: { httpOnly: true, maxAge: 24 * 60 * 60 * 1000 }
}));

// Serve static files
app.use(express.static(__dirname));
app.use("/uploads", express.static(UPLOADS_DIR));

// ── Auth middleware ───────────────────────────────────────────────────────────
function requireAuth(req, res, next) {
  if (!req.session.userId) return res.status(401).json({ error: "Not authenticated" });
  next();
}

// ── AUTH ROUTES ───────────────────────────────────────────────────────────────
app.get("/api/auth/me", (req, res) => {
  if (!req.session.userId) {
    return res.json({
      authenticated: false,
      demoAccounts: [
        { role: "Admin", email: "admin@example.com", password: "admin123" },
        { role: "Farmer", email: "farmer@example.com", password: "farmer123" },
        { role: "Exporter", email: "exporter@example.com", password: "exporter123" }
      ]
    });
  }
  const user = db.prepare("SELECT * FROM users WHERE id=?").get(req.session.userId);
  if (!user) { req.session.destroy(); return res.json({ authenticated: false }); }
  const dashboard = buildDashboard(user.id);
  res.json({ authenticated: true, user: { id: user.id, name: user.name, email: user.email, role: user.role }, dashboard });
});

app.post("/api/auth/register", (req, res) => {
  const { name, email, password, role = "farmer", emailNotifications, smsNotifications } = req.body;
  if (!name || !email || !password) return res.status(400).json({ error: "Name, email and password are required." });
  const existing = db.prepare("SELECT id FROM users WHERE email=?").get(email);
  if (existing) return res.status(409).json({ error: "Email already registered." });

  const safeRole = ["farmer", "exporter"].includes(role) ? role : "farmer";
  const id = uid("user");
  db.prepare(`INSERT INTO users (id, name, email, password, role, emailNotifications, smsNotifications) VALUES (?,?,?,?,?,?,?)`)
    .run(id, name, email, hashPw(password), safeRole, emailNotifications ? 1 : 0, smsNotifications ? 1 : 0);
  req.session.userId = id;
  auditLog(id, "user_registered");
  res.json({ ok: true });
});

app.post("/api/auth/login", (req, res) => {
  const { email, password, role } = req.body;
  if (!email || !password) return res.status(400).json({ error: "Email and password are required." });
  const user = db.prepare("SELECT * FROM users WHERE email=?").get(email);
  if (!user || user.password !== hashPw(password)) return res.status(401).json({ error: "Invalid credentials." });
  if (role && role !== "admin" && user.role !== role) {
    return res.status(403).json({ error: `This portal is for ${role} accounts only.` });
  }
  req.session.userId = user.id;
  auditLog(user.id, "user_login");
  res.json({ ok: true, role: user.role });
});

app.post("/api/auth/logout", requireAuth, (req, res) => {
  auditLog(req.session.userId, "user_logout");
  req.session.destroy();
  res.json({ ok: true });
});

// ── DASHBOARD & ANALYTICS ─────────────────────────────────────────────────────
app.get("/api/dashboard", requireAuth, (req, res) => {
  const dashboard = buildDashboard(req.session.userId);
  if (!dashboard) return res.status(404).json({ error: "User not found." });
  res.json(dashboard);
});

app.get("/api/analytics", requireAuth, (req, res) => {
  const allFarmers = db.prepare("SELECT * FROM farmer_listings").all();
  const allExporters = db.prepare("SELECT * FROM exporter_requirements").all();
  const allContracts = db.prepare("SELECT * FROM contracts").all();
  const allUploads = db.prepare("SELECT * FROM uploads").all();
  const allNotifications = db.prepare("SELECT * FROM notifications").all();
  const allMatches = db.prepare("SELECT * FROM matches").all();

  const totals = {
    farmers: allFarmers.length,
    exporters: allExporters.length,
    matches: allMatches.length,
    contracts: allContracts.length,
    uploads: allUploads.length,
    notifications: allNotifications.length
  };

  const count = (arr, key) => arr.reduce((acc, r) => {
    const v = r[key] || "Unknown"; acc[v] = (acc[v] || 0) + 1; return acc;
  }, {});

  const toChart = obj => Object.entries(obj).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([label, value]) => ({ label, value }));

  const statusMap = {};
  for (const r of [...allFarmers, ...allExporters]) { statusMap[r.status] = (statusMap[r.status] || 0) + 1; }

  res.json({
    totals,
    listingsByStatus: toChart(statusMap),
    crops: toChart(count(allFarmers, "cropType")),
    markets: toChart(count(allExporters, "targetMarket")),
    contractMarkets: toChart(count(allContracts.map(c => {
      try { return { targetMarket: JSON.parse(c.summary).targetMarket || "Unknown" }; } catch { return { targetMarket: "Unknown" }; }
    }), "targetMarket")),
    uploadsByCategory: toChart(count(allUploads, "category")),
    notificationsByChannel: toChart(count(allNotifications, "channel"))
  });
});

// ── FARMER LISTINGS ───────────────────────────────────────────────────────────
async function handleFarmerPost(req, res) {
  const user = db.prepare("SELECT * FROM users WHERE id=?").get(req.session.userId);
  if (!["farmer", "admin"].includes(user.role)) return res.status(403).json({ error: "Only farmers or admins can add listings." });

  const { cropType, quantity, expectedPrice, location, quality, harvestSchedule, language } = req.body;
  if (!cropType || !quantity || !expectedPrice || !location || !quality || !harvestSchedule) {
    return res.status(400).json({ error: "All listing fields are required." });
  }

  const id = uid("fl");
  const status = user.role === "admin" ? "approved" : "pending";
  db.prepare(`INSERT INTO farmer_listings (id,userId,name,cropType,quantity,expectedPrice,location,quality,harvestSchedule,language,status)
    VALUES (?,?,?,?,?,?,?,?,?,?,?)`)
    .run(id, user.id, user.name, cropType, Number(quantity), Number(expectedPrice), location, quality, harvestSchedule, language || "", status);

  auditLog(user.id, "farmer_listing_created", "farmer_listing", id);

  // Auto-match against approved exporters
  if (status === "approved") {
    const farmer = db.prepare("SELECT * FROM farmer_listings WHERE id=?").get(id);
    const exporters = db.prepare("SELECT * FROM exporter_requirements WHERE status='approved'").all();
    for (const e of exporters) tryCreateMatch(farmer, e);
  }

  if (user.emailNotifications) {
    addNotification(user.id, "Farmer listing submitted", `Your listing for ${cropType} has been submitted and is pending review.`, "email", user.email);
  }

  res.json({ ok: true, dashboard: buildDashboard(user.id) });
}
app.post("/api/farmers", requireAuth, handleFarmerPost);

// ── EXPORTER REQUIREMENTS ─────────────────────────────────────────────────────
async function handleExporterPost(req, res) {
  const user = db.prepare("SELECT * FROM users WHERE id=?").get(req.session.userId);
  if (!["exporter", "admin"].includes(user.role)) return res.status(403).json({ error: "Only exporters or admins can add requirements." });

  const { productType, quantityNeeded, budgetPrice, targetMarket, qualityRequirement, deliveryWindow, language } = req.body;
  if (!productType || !quantityNeeded || !budgetPrice || !targetMarket || !qualityRequirement || !deliveryWindow) {
    return res.status(400).json({ error: "All requirement fields are required." });
  }

  const id = uid("er");
  const status = user.role === "admin" ? "approved" : "pending";
  db.prepare(`INSERT INTO exporter_requirements (id,userId,companyName,productType,quantityNeeded,budgetPrice,targetMarket,qualityRequirement,deliveryWindow,language,status)
    VALUES (?,?,?,?,?,?,?,?,?,?,?)`)
    .run(id, user.id, user.name, productType, Number(quantityNeeded), Number(budgetPrice), targetMarket, qualityRequirement, deliveryWindow, language || "", status);

  auditLog(user.id, "exporter_requirement_created", "exporter_requirement", id);

  if (status === "approved") {
    const exporter = db.prepare("SELECT * FROM exporter_requirements WHERE id=?").get(id);
    const farmers = db.prepare("SELECT * FROM farmer_listings WHERE status='approved'").all();
    for (const f of farmers) tryCreateMatch(f, exporter);
  }

  if (user.emailNotifications) {
    addNotification(user.id, "Exporter requirement submitted", `Your requirement for ${productType} has been submitted.`, "email", user.email);
  }

  res.json({ ok: true, dashboard: buildDashboard(user.id) });
}
app.post("/api/exporters", requireAuth, handleExporterPost);

// ── CONTRACTS ─────────────────────────────────────────────────────────────────
async function handleContractPost(req, res) {
  const user = db.prepare("SELECT * FROM users WHERE id=?").get(req.session.userId);
  const { matchSignature, specialTerms } = req.body;
  if (!matchSignature) return res.status(400).json({ error: "Match signature is required." });

  const match = db.prepare("SELECT * FROM matches WHERE id=?").get(matchSignature);
  if (!match) return res.status(404).json({ error: "Match not found." });

  const farmer = db.prepare("SELECT * FROM farmer_listings WHERE id=?").get(match.farmerId);
  const exporter = db.prepare("SELECT * FROM exporter_requirements WHERE id=?").get(match.exporterId);
  if (!farmer || !exporter) return res.status(404).json({ error: "Listing not found." });

  const rec = JSON.parse(match.recommendation || "{}");
  const summary = {
    quantity: Math.min(farmer.quantity, exporter.quantityNeeded),
    unitPrice: rec.suggestedPrice || Math.round((farmer.expectedPrice + exporter.budgetPrice) / 2),
    totalValue: Math.min(farmer.quantity, exporter.quantityNeeded) * (rec.suggestedPrice || Math.round((farmer.expectedPrice + exporter.budgetPrice) / 2)),
    targetMarket: exporter.targetMarket,
    deliveryWindow: exporter.deliveryWindow
  };

  const body = `Export Trade Agreement\n\nFarmer: ${farmer.name}\nLocation: ${farmer.location}\nExporter: ${exporter.companyName}\nDestination Market: ${exporter.targetMarket}\n\nProduct: ${farmer.cropType}\nAgreed Quantity: ${summary.quantity} units\nUnit Price: INR ${summary.unitPrice} per unit\nEstimated Contract Value: INR ${summary.totalValue}\nQuality Requirement: ${exporter.qualityRequirement}\nHarvest / Delivery Window: ${farmer.harvestSchedule} / ${exporter.deliveryWindow}\n\nCompliance Notes: ${rec.regulationNote || "Follow standard export procedures."}\nShipment Advice: ${rec.shipmentAdvice || "Confirm quality before dispatch."}\nKey Match Rationale: ${JSON.parse(match.reasons || "[]").join(", ")}\n\nSpecial Terms: ${specialTerms || "None specified."}\n\nThis draft was generated automatically by the Agriculture Distribution Network for review and negotiation.`;

  const id = uid("contract");
  db.prepare(`INSERT INTO contracts (id,matchId,farmerId,exporterId,farmerUserId,exporterUserId,title,summary,body,pdfUrl)
    VALUES (?,?,?,?,?,?,?,?,?,?)`)
    .run(id, match.id, farmer.id, exporter.id, farmer.userId, exporter.userId, `${farmer.cropType} Export Trade Agreement`,
      JSON.stringify(summary), body, `/api/contracts/${id}/pdf`);

  auditLog(user.id, "contract_generated", "contract", id);
  addNotification(user.id, "Contract generated", `Contract for ${farmer.cropType} between ${farmer.name} and ${exporter.companyName} has been generated.`, "email", user.email);

  res.json({ ok: true, dashboard: buildDashboard(user.id) });
}
app.post("/api/contracts", requireAuth, handleContractPost);

// Simple text PDF for contract download
app.get("/api/contracts/:id/pdf", requireAuth, (req, res) => {
  const contract = db.prepare("SELECT * FROM contracts WHERE id=?").get(req.params.id);
  if (!contract) return res.status(404).send("Contract not found");
  res.setHeader("Content-Type", "text/plain");
  res.setHeader("Content-Disposition", `attachment; filename="contract-${req.params.id}.txt"`);
  res.send(contract.body);
});

// ── CHAT / ASSISTANT ──────────────────────────────────────────────────────────
async function handleChatPost(req, res) {
  const { audience, language, message } = req.body;
  if (!message) return res.status(400).json({ error: "Message is required." });

  // Rule-based assistant
  const matches = db.prepare("SELECT * FROM matches ORDER BY score DESC LIMIT 5").all();
  const farmers = db.prepare("SELECT * FROM farmer_listings WHERE status='approved' ORDER BY createdAt DESC LIMIT 5").all();
  const exporters = db.prepare("SELECT * FROM exporter_requirements WHERE status='approved' ORDER BY createdAt DESC LIMIT 5").all();

  let reply = "I am the KisanSetu assistant. ";
  const q = message.toLowerCase();

  if (q.includes("best") || q.includes("opportunity") || q.includes("match")) {
    if (matches.length) {
      const top = matches[0];
      const rec = JSON.parse(top.recommendation || "{}");
      reply = `The strongest current opportunity is ${top.cropType} between ${top.farmerName} and ${top.exporterName}. Suggested price: INR ${rec.suggestedPrice || "N/A"} per unit, demand: ${rec.demandLevel || "N/A"}, trend: ${rec.trend || "N/A"}.`;
    } else {
      reply = "No matches are currently available. Please add farmer listings and exporter requirements first.";
    }
  } else if (q.includes("farmer") || q.includes("supply") || q.includes("crop")) {
    if (farmers.length) {
      reply = `Current approved farmer listings: ${farmers.map(f => `${f.name} (${f.cropType}, ${f.quantity} units, INR ${f.expectedPrice})`).join("; ")}.`;
    } else {
      reply = "No approved farmer listings found.";
    }
  } else if (q.includes("exporter") || q.includes("demand") || q.includes("buyer")) {
    if (exporters.length) {
      reply = `Current exporter requirements: ${exporters.map(e => `${e.companyName} needs ${e.quantityNeeded} units of ${e.productType} at INR ${e.budgetPrice} (${e.targetMarket})`).join("; ")}.`;
    } else {
      reply = "No approved exporter requirements found.";
    }
  } else if (q.includes("price") || q.includes("rate")) {
    if (matches.length) {
      const recs = matches.map(m => { const r = JSON.parse(m.recommendation || "{}"); return `${m.cropType}: INR ${r.suggestedPrice || "N/A"}`; });
      reply = `Current suggested prices: ${recs.join(", ")}.`;
    } else {
      reply = "No pricing data available yet.";
    }
  } else if (q.includes("contract") || q.includes("agreement")) {
    const count = db.prepare("SELECT COUNT(*) as c FROM contracts").get();
    reply = `There are currently ${count.c} contracts generated on the platform. Use the Contract Generator on the dashboard to create a new one from an existing match.`;
  } else if (q.includes("register") || q.includes("signup") || q.includes("join")) {
    reply = "To join KisanSetu, use the Register form on the home page. Select your role as Farmer or Exporter, then submit your credentials.";
  } else {
    reply = `Thank you for your question. KisanSetu connects farmers and exporters for trade. Currently we have ${farmers.length} farmer listings and ${exporters.length} exporter requirements. Ask about matches, prices, farmers, or exporters for details.`;
  }

  const id = uid("chat");
  db.prepare("INSERT INTO chat_history (id,userId,audience,language,message,reply) VALUES (?,?,?,?,?,?)")
    .run(id, req.session.userId, audience || "general", language || "English", message, reply);

  res.json({ ok: true, dashboard: buildDashboard(req.session.userId) });
}
app.post("/api/chat", requireAuth, handleChatPost);

// ── FILE UPLOADS ──────────────────────────────────────────────────────────────
const upload = multer({ dest: UPLOADS_DIR, limits: { fileSize: 10 * 1024 * 1024 } });

app.post("/api/files", requireAuth, upload.single("file"), (req, res) => {
  const { category, entityType, entityId } = req.body;
  const user = db.prepare("SELECT * FROM users WHERE id=?").get(req.session.userId);

  // Support both multipart file upload and base64
  let originalName, storedName, mimeType, fileSize;

  if (req.file) {
    originalName = req.file.originalname;
    storedName = req.file.filename;
    mimeType = req.file.mimetype;
    fileSize = req.file.size;
  } else if (req.body.fileName && req.body.contentBase64) {
    // Base64 upload from app.js fileFormPayload
    originalName = req.body.fileName;
    storedName = uid("file") + "_" + originalName;
    mimeType = req.body.mimeType || "application/octet-stream";
    const buf = Buffer.from(req.body.contentBase64, "base64");
    fileSize = buf.length;
    fs.writeFileSync(path.join(UPLOADS_DIR, storedName), buf);
  } else {
    return res.status(400).json({ error: "No file provided." });
  }

  const id = uid("upload");
  const downloadUrl = `/uploads/${storedName}`;

  db.prepare(`INSERT INTO uploads (id,userId,originalName,storedName,mimeType,fileSize,category,entityType,entityId,downloadUrl)
    VALUES (?,?,?,?,?,?,?,?,?,?)`)
    .run(id, user.id, originalName, storedName, mimeType, fileSize, category || "document", entityType || "", entityId || "", downloadUrl);

  auditLog(user.id, "file_uploaded", "upload", id);
  res.json({ ok: true, dashboard: buildDashboard(user.id) });
});

// ── PROFILE ───────────────────────────────────────────────────────────────────
async function handleProfilePost(req, res) {
  const { language, location, organization, phone, emailNotifications, smsNotifications } = req.body;
  db.prepare(`UPDATE users SET language=?,location=?,organization=?,phone=?,emailNotifications=?,smsNotifications=? WHERE id=?`)
    .run(language || "", location || "", organization || "", phone || "",
      emailNotifications === "true" || emailNotifications === true ? 1 : 0,
      smsNotifications === "true" || smsNotifications === true ? 1 : 0,
      req.session.userId);
  auditLog(req.session.userId, "profile_updated");
  res.json({ ok: true, dashboard: buildDashboard(req.session.userId) });
}
app.post("/api/profile", requireAuth, handleProfilePost);

// ── ADMIN REVIEWS ─────────────────────────────────────────────────────────────
app.post("/api/admin/reviews", requireAuth, (req, res) => {
  const user = db.prepare("SELECT * FROM users WHERE id=?").get(req.session.userId);
  if (user.role !== "admin") return res.status(403).json({ error: "Admin only." });

  const { entityType, entityId, status, reviewNote } = req.body;
  if (!entityType || !entityId || !["approved", "rejected"].includes(status)) {
    return res.status(400).json({ error: "entityType, entityId, and valid status required." });
  }

  if (entityType === "farmer_listing") {
    db.prepare("UPDATE farmer_listings SET status=? WHERE id=?").run(status, entityId);
    if (status === "approved") {
      const farmer = db.prepare("SELECT * FROM farmer_listings WHERE id=?").get(entityId);
      const exporters = db.prepare("SELECT * FROM exporter_requirements WHERE status='approved'").all();
      for (const e of exporters) tryCreateMatch(farmer, e);
      // Notify the farmer owner
      if (farmer) {
        const owner = db.prepare("SELECT * FROM users WHERE id=?").get(farmer.userId);
        if (owner && owner.emailNotifications) {
          addNotification(owner.id, "Listing approved", `Your farmer listing for ${farmer.cropType} has been approved.`, "email", owner.email);
        }
      }
    }
  } else if (entityType === "exporter_requirement") {
    db.prepare("UPDATE exporter_requirements SET status=? WHERE id=?").run(status, entityId);
    if (status === "approved") {
      const exporter = db.prepare("SELECT * FROM exporter_requirements WHERE id=?").get(entityId);
      const farmers = db.prepare("SELECT * FROM farmer_listings WHERE status='approved'").all();
      for (const f of farmers) tryCreateMatch(f, exporter);
      if (exporter) {
        const owner = db.prepare("SELECT * FROM users WHERE id=?").get(exporter.userId);
        if (owner && owner.emailNotifications) {
          addNotification(owner.id, "Requirement approved", `Your exporter requirement for ${exporter.productType} has been approved.`, "email", owner.email);
        }
      }
    }
  } else {
    return res.status(400).json({ error: "Unknown entity type." });
  }

  auditLog(user.id, `admin_${status}`, entityType, entityId);
  res.json({ ok: true, dashboard: buildDashboard(user.id) });
});

// ── ROUTE ALIASES for index.html (uses short paths without /api prefix) ──────
// index.html API object uses: /login, /logout, /session, /register,
// /farmer-listings, /exporter-requirements, /matches, /contracts,
// /chat, /notifications, /admin/users, /admin/farmer-listings,
// /admin/exporter-requirements, /admin/audit,
// /admin/farmer-listings/:id/approve|reject
// /admin/exporter-requirements/:id/approve|reject

app.post("/register", (req, res, next) => { req.url = "/api/auth/register"; next("route"); });
app.post("/login",    (req, res, next) => { req.url = "/api/auth/login";    next("route"); });
app.post("/logout",   (req, res, next) => { req.url = "/api/auth/logout";   next("route"); });

app.get("/session", (req, res) => {
  if (!req.session.userId) return res.json({ user: null });
  const user = db.prepare("SELECT id,name,email,role FROM users WHERE id=?").get(req.session.userId);
  res.json({ user: user || null });
});

app.get("/farmer-listings", requireAuth, (req, res) => {
  const rows = db.prepare("SELECT * FROM farmer_listings ORDER BY createdAt DESC").all();
  res.json(rows);
});

app.get("/exporter-requirements", requireAuth, (req, res) => {
  const rows = db.prepare("SELECT * FROM exporter_requirements ORDER BY createdAt DESC").all();
  res.json(rows);
});

app.get("/matches", requireAuth, (req, res) => {
  const rows = db.prepare("SELECT * FROM matches ORDER BY score DESC").all().map(m => ({
    ...m,
    signature: m.id,
    reasons: JSON.parse(m.reasons || "[]"),
    recommendation: JSON.parse(m.recommendation || "{}")
  }));
  res.json(rows);
});

app.get("/contracts", requireAuth, (req, res) => {
  const rows = db.prepare("SELECT * FROM contracts ORDER BY createdAt DESC").all().map(c => ({
    ...c,
    summary: JSON.parse(c.summary || "{}"),
    pdfUrl: `/api/contracts/${c.id}/pdf`
  }));
  res.json(rows);
});

app.get("/notifications", requireAuth, (req, res) => {
  const rows = db.prepare("SELECT * FROM notifications WHERE userId=? ORDER BY createdAt DESC LIMIT 50").all(req.session.userId);
  res.json(rows);
});

app.get("/admin/users", requireAuth, (req, res) => {
  const user = db.prepare("SELECT role FROM users WHERE id=?").get(req.session.userId);
  if (!user || user.role !== "admin") return res.status(403).json({ error: "Admin only." });
  const users = db.prepare("SELECT id,name,email,role,createdAt FROM users ORDER BY createdAt DESC").all();
  res.json(users);
});

app.get("/admin/farmer-listings", requireAuth, (req, res) => {
  const user = db.prepare("SELECT role FROM users WHERE id=?").get(req.session.userId);
  if (!user || user.role !== "admin") return res.status(403).json({ error: "Admin only." });
  const rows = db.prepare("SELECT * FROM farmer_listings ORDER BY createdAt DESC").all();
  res.json(rows);
});

app.get("/admin/exporter-requirements", requireAuth, (req, res) => {
  const user = db.prepare("SELECT role FROM users WHERE id=?").get(req.session.userId);
  if (!user || user.role !== "admin") return res.status(403).json({ error: "Admin only." });
  const rows = db.prepare("SELECT * FROM exporter_requirements ORDER BY createdAt DESC").all();
  res.json(rows);
});

app.get("/admin/audit", requireAuth, (req, res) => {
  const user = db.prepare("SELECT role FROM users WHERE id=?").get(req.session.userId);
  if (!user || user.role !== "admin") return res.status(403).json({ error: "Admin only." });
  const logs = db.prepare("SELECT * FROM audit_logs ORDER BY createdAt DESC LIMIT 100").all();
  res.json(logs);
});

// Admin approve/reject: /admin/farmer-listings/:id/approve|reject
//                        /admin/exporter-requirements/:id/approve|reject
function handleAdminReview(entityType, status) {
  return (req, res) => {
    const user = db.prepare("SELECT role FROM users WHERE id=?").get(req.session.userId);
    if (!user || user.role !== "admin") return res.status(403).json({ error: "Admin only." });

    const { id } = req.params;
    const dbEntityType = entityType === "farmer-listings" ? "farmer_listing" : "exporter_requirement";

    if (entityType === "farmer-listings") {
      db.prepare("UPDATE farmer_listings SET status=? WHERE id=?").run(status, id);
      if (status === "approved") {
        const farmer = db.prepare("SELECT * FROM farmer_listings WHERE id=?").get(id);
        if (farmer) {
          const exporters = db.prepare("SELECT * FROM exporter_requirements WHERE status='approved'").all();
          for (const e of exporters) tryCreateMatch(farmer, e);
          const owner = db.prepare("SELECT * FROM users WHERE id=?").get(farmer.userId);
          if (owner && owner.emailNotifications) {
            addNotification(owner.id, "Listing approved", `Your farmer listing for ${farmer.cropType} has been approved.`, "email", owner.email);
          }
        }
      }
    } else {
      db.prepare("UPDATE exporter_requirements SET status=? WHERE id=?").run(status, id);
      if (status === "approved") {
        const exporter = db.prepare("SELECT * FROM exporter_requirements WHERE id=?").get(id);
        if (exporter) {
          const farmers = db.prepare("SELECT * FROM farmer_listings WHERE status='approved'").all();
          for (const f of farmers) tryCreateMatch(f, exporter);
          const owner = db.prepare("SELECT * FROM users WHERE id=?").get(exporter.userId);
          if (owner && owner.emailNotifications) {
            addNotification(owner.id, "Requirement approved", `Your requirement for ${exporter.productType} has been approved.`, "email", owner.email);
          }
        }
      }
    }

    auditLog(req.session.userId, `admin_${status}`, dbEntityType, id);
    res.json({ ok: true, message: `${status} successfully.` });
  };
}

app.post("/admin/farmer-listings/:id/approve",         requireAuth, handleAdminReview("farmer-listings", "approved"));
app.post("/admin/farmer-listings/:id/reject",          requireAuth, handleAdminReview("farmer-listings", "rejected"));
app.post("/admin/exporter-requirements/:id/approve",   requireAuth, handleAdminReview("exporter-requirements", "approved"));
app.post("/admin/exporter-requirements/:id/reject",    requireAuth, handleAdminReview("exporter-requirements", "rejected"));

// Short-path POST aliases for index.html (no /api prefix)
// These delegate to the same handler functions used by /api/... routes
// by reusing the shared handler logic via named functions.
// Note: we handle them inline to avoid router re-dispatch complexity.
app.post("/farmer-listings",       requireAuth, (req, res) => handleFarmerPost(req, res));
app.post("/exporter-requirements", requireAuth, (req, res) => handleExporterPost(req, res));
app.post("/contracts",             requireAuth, (req, res) => handleContractPost(req, res));
app.post("/chat",                  requireAuth, (req, res) => handleChatPost(req, res));
app.post("/profile",               requireAuth, (req, res) => handleProfilePost(req, res));

// ── SPA fallback – serve index.html for unknown routes ────────────────────────
app.get("*", (req, res) => {
  res.sendFile(path.join(__dirname, "index.html"));
});

// ── Start ─────────────────────────────────────────────────────────────────────
app.listen(PORT, () => {
  console.log(`\n🌾  KisanSetu Agriculture Distribution Network`);
  console.log(`🚀  Server running at http://localhost:${PORT}`);
  console.log(`\nDemo accounts:`);
  console.log(`   Admin   → admin@example.com / admin123`);
  console.log(`   Farmer  → farmer@example.com / farmer123`);
  console.log(`   Exporter→ exporter@example.com / exporter123\n`);
});
