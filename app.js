const WEEK = ["日", "月", "火", "水", "木", "金", "土"];
const SVG_ICON_NAMES = new Set([
  "alert", "bell", "book", "broadcast", "chart", "clock", "close", "copy", "desktop",
  "external", "fingerprint", "globe", "lock", "mobile", "power", "pulse", "refresh",
  "shield", "spark", "target",
]);

function iconSvg(name) {
  const icon = SVG_ICON_NAMES.has(name) ? name : "pulse";
  return `<svg class="ui-icon" aria-hidden="true" focusable="false"><use href="#fx-icon-${icon}"></use></svg>`;
}

const STATIC_CACHE_KEY = "fx-static-cache-v1";
const PRICE_CACHE_KEY = "fx-static-prices-v1";

function readLocalStorageJson(key, fallback = null) {
  try {
    const value = localStorage.getItem(key);
    return value ? JSON.parse(value) : fallback;
  } catch {
    return fallback;
  }
}

function cachedPriceState() {
  const prices = readLocalStorageJson(PRICE_CACHE_KEY, {});
  const cached = (key) => Number.isFinite(prices?.[key]) && prices[key] > 0 ? prices[key] : null;
  return {
    nzdjpy: cached("nzdjpy"),
    gbpjpy: cached("gbpjpy"),
  };
}

const state = {
  payload: null,
  market: null,
  pair: "all",
  highOnly: false,
  hidePast: false,
  lastPrice: cachedPriceState(),
  quotes: { nzdjpy: null, gbpjpy: null },
  lastStreamAt: 0,
  streamConnected: false,
  directConnected: false,
  account: "both", // 使用口座モード：matsui / rakuten / both
  mobilePair: "nzdjpy", // スマホモードで1画面集中表示する通貨ペア
};

// ---------- 実行モード判定（ローカルPythonサーバー連携 / 静的ホスティング） ----------
// file:// は空の hostname になるため、HTTP(S)のloopback上でAPI応答を確認できた場合のみ有効化する。
let SERVER_MODE = false;
let ADMIN_LOCAL = false;
const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "::1"]);
const LOCAL_HTTP_ORIGIN = ["http:", "https:"].includes(location.protocol)
  && LOCAL_HOSTS.has(location.hostname);

// 静的ホスティング時に参照する公開用データ（build_pages.command が docs/data/ へ同期する）
function staticData(name) {
  return `data/${name}`;
}

function saveStaticCache(name, payload) {
  if (!["events.json", "market.json"].includes(name) || !payload) return;
  const stored = readLocalStorageJson(STATIC_CACHE_KEY, {});
  const cache = stored && typeof stored === "object" ? stored : {};
  cache[name] = payload;
  try { localStorage.setItem(STATIC_CACHE_KEY, JSON.stringify(cache)); } catch { /* quota or file-origin storage */ }
}

function readStaticCache(name) {
  const cache = readLocalStorageJson(STATIC_CACHE_KEY, {});
  return cache && typeof cache === "object" ? cache[name] || null : null;
}

async function loadStaticData(name) {
  const bundled = window.FX_STATIC_DATA?.[name];
  if (bundled) {
    saveStaticCache(name, bundled);
    return bundled;
  }

  const cached = readStaticCache(name);
  if (location.protocol === "file:") return cached || null;

  const response = await fetch(staticData(name), { cache: "no-store" });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const payload = await response.json();
  saveStaticCache(name, payload);
  return payload;
}

async function loadJson(url, staticName = null) {
  if (!SERVER_MODE && staticName) return loadStaticData(staticName);
  const response = await fetch(url, { cache: "no-store" });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
}

async function detectLocalServer() {
  if (!LOCAL_HTTP_ORIGIN) return false;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 1200);
  try {
    const response = await fetch("/api/health", { cache: "no-store", signal: controller.signal });
    if (!response.ok) return false;
    const health = await response.json();
    return health.service === "fx-system";
  } catch {
    return false;
  } finally {
    clearTimeout(timeout);
  }
}

const eventsEl = document.querySelector("#events");
const summaryEl = document.querySelector("#summary");
const bannerEl = document.querySelector("#banner");
const metaEl = document.querySelector("#meta");
const clockEl = document.querySelector("#clock");
const statusEl = document.querySelector("#schedule-status");
const refreshBtn = document.querySelector("#refresh");
const heroTitleEl = document.querySelector("#heroTitle");
const heroHintEl = document.querySelector("#heroHint");
const heroEventEl = document.querySelector("#heroEvent");
const scoreNzdEl = document.querySelector("#scoreNzd");
const scoreGbpEl = document.querySelector("#scoreGbp");
const verdictSessionEl = document.querySelector("#verdictSession");
const heroSessionEl = document.querySelector("#heroSession");
const heroDstEl = document.querySelector("#heroDst");
const marketGridEl = document.querySelector("#marketGrid");
const slotsEl = document.querySelector("#slots");
const streamDotEl = document.querySelector("#streamDot");
const streamLabelEl = document.querySelector("#streamLabel");
const countdownEl = document.querySelector("#countdown");
const cdLabelEl = document.querySelector("#cdLabel");
const cdTimeEl = document.querySelector("#cdTime");
const spreadWarnEl = document.querySelector("#spreadWarn");
const urgentTickerEl = document.querySelector("#urgentTicker");
const notifToggleEl = document.querySelector("#notifToggle");
const notifToggleWrapEl = document.querySelector("#notifToggleWrap");
const notifToggleLabelEl = document.querySelector("#notifToggleLabel");
const strengthBarEl = document.querySelector("#strengthBar");
const sbChipsEl = document.querySelector("#sbChips");
const sbVerdictEl = document.querySelector("#sbVerdict");
const aiCopyEl = document.querySelector("#aiCopy");
const accountBarEl = document.querySelector("#accountBar");
const abCoreEl = document.querySelector("#abCore");
const abMaintEl = document.querySelector("#abMaint");
const marketClockEl = document.querySelector("#marketClock");
const mcChipsEl = document.querySelector("#mcChips");
const mcNoteEl = document.querySelector("#mcNote");
const topbarEl = document.querySelector(".topbar");
const detailPanelEl = document.querySelector("#detailPanel");
const dockToggleEl = document.querySelector("#dockToggle");
const dockIcoEl = document.querySelector("#dockIco");
const dockTxtEl = document.querySelector("#dockTxt");
const slimAimEl = document.querySelector("#ssAim");
const slimStrengthEl = document.querySelector("#ssStrength");
const slimCdLabelEl = document.querySelector("#ssCdLabel");
const slimCdTimeEl = document.querySelector("#ssCdTime");

const STATUS_COLLAPSED_KEY = "fx-status-collapsed";

function updateSlimSummary() {
  const narrow = window.matchMedia("(max-width: 540px)").matches;
  const aim = (heroTitleEl?.textContent || "").split("（")[0].trim();
  const strength = sbVerdictEl?.textContent?.trim() || "";
  const cdLabel = (cdLabelEl?.textContent || "")
    .replace(/^[（(]/, "")
    .replace(/[）)]まで$/, "")
    .trim();
  const shorten = (value, limit) => {
    const chars = Array.from(value);
    return chars.length > limit ? `${chars.slice(0, limit - 1).join("")}…` : value;
  };
  if (slimAimEl) slimAimEl.textContent = shorten(aim, narrow ? 6 : 18) || "判定中";
  if (slimStrengthEl) slimStrengthEl.textContent = shorten(strength, narrow ? 6 : 20) || "計測中";
  if (slimCdLabelEl) slimCdLabelEl.textContent = shorten(cdLabel, narrow ? 4 : 16) || "予定なし";
  const cdTime = cdTimeEl?.textContent?.trim() || "--:--:--";
  if (slimCdTimeEl) slimCdTimeEl.textContent = narrow ? cdTime.split(":").slice(0, 2).join(":") : cdTime;
}

function setStatusCollapsed(collapsed, { persist = true } = {}) {
  if (!detailPanelEl || !dockToggleEl) return;
  detailPanelEl.hidden = collapsed;
  if (topbarEl) topbarEl.classList.toggle("is-compact", collapsed);
  dockToggleEl.setAttribute("aria-expanded", String(!collapsed));
  dockToggleEl.title = collapsed ? "上部ステータスを展開する" : "上部ステータスを折りたたむ";
  if (dockIcoEl) dockIcoEl.textContent = collapsed ? "▼" : "▲";
  if (dockTxtEl) dockTxtEl.textContent = collapsed ? "展開する" : "折りたたむ";
  if (persist) {
    try { localStorage.setItem(STATUS_COLLAPSED_KEY, collapsed ? "1" : "0"); } catch { /* noop */ }
  }
}

function initStatusPanelToggle() {
  let collapsed = false;
  try { collapsed = localStorage.getItem(STATUS_COLLAPSED_KEY) === "1"; } catch { /* noop */ }
  updateSlimSummary();
  setStatusCollapsed(collapsed, { persist: false });
  dockToggleEl?.addEventListener("click", () => {
    setStatusCollapsed(dockToggleEl.getAttribute("aria-expanded") === "true");
  });
}

// ---------- 管理者画面（FXロゴ3秒長押しで開く）UI参照 ----------
const brandEmblemEl = document.querySelector("#brandEmblem");
const beProgressEl = document.querySelector("#beProgress");
const cdMajorEl = document.querySelector("#cdMajor");
const adminModalEl = document.querySelector("#adminModal");
const adminLockEl = document.querySelector("#adminLock");
const adminBodyEl = document.querySelector("#adminBody");
const adminTouchIdEl = document.querySelector("#adminTouchId");
const adminAuthHintEl = document.querySelector("#adminAuthHint");
const adminPassFormEl = document.querySelector("#adminPassForm");
const adminPassInputEl = document.querySelector("#adminPassInput");
const adminErrEl = document.querySelector("#adminErr");
const adminCancelEl = document.querySelector("#adminCancel");
const adminCloseEl = document.querySelector("#adminClose");
const healthListEl = document.querySelector("#healthList");
const healthUpdatedEl = document.querySelector("#healthUpdated");
const cfgSurgeNzdEl = document.querySelector("#cfgSurgeNzd");
const cfgSurgeNzdValEl = document.querySelector("#cfgSurgeNzdVal");
const cfgSurgeGbpEl = document.querySelector("#cfgSurgeGbp");
const cfgSurgeGbpValEl = document.querySelector("#cfgSurgeGbpVal");
const cfgRefreshEventsEl = document.querySelector("#cfgRefreshEvents");
const cfgTestNotifyEl = document.querySelector("#cfgTestNotify");
const cfgPassFormEl = document.querySelector("#cfgPassForm");
const cfgPassCurrentEl = document.querySelector("#cfgPassCurrent");
const cfgPassNextEl = document.querySelector("#cfgPassNext");
const cfgMsgEl = document.querySelector("#cfgMsg");
const publishSwitchEl = document.querySelector("#publishSwitch");
const publishSwitchLabelEl = document.querySelector("#publishSwitchLabel");
const publishSyncEl = document.querySelector("#publishSync");
const publishUrlEl = document.querySelector("#publishUrl");
const publishCopyEl = document.querySelector("#publishCopy");
const publishMsgEl = document.querySelector("#publishMsg");
const accessLogRowsEl = document.querySelector("#accessLogRows");
const accessLogStatusEl = document.querySelector("#accessLogStatus");
const accessLogRefreshEl = document.querySelector("#accessLogRefresh");
const accessLogClearEl = document.querySelector("#accessLogClear");
const accessConsentEl = document.querySelector("#accessConsent");
const accessConsentTextEl = document.querySelector("#accessConsentText");
const accessConsentStatusEl = document.querySelector("#accessConsentStatus");
const accessConsentAcceptEl = document.querySelector("#accessConsentAccept");
const accessConsentDeclineEl = document.querySelector("#accessConsentDecline");
const accessPrivacySettingsEl = document.querySelector("#accessPrivacySettings");
const shutdownBtnEl = document.querySelector("#shutdownBtn");
const shutdownMsgEl = document.querySelector("#shutdownMsg");

// ---------- VIPエントランス ＆ 閲覧モード（PC / スマホ）UI参照 ----------
const vipGateEl = document.querySelector("#vipGate");
const vipBadgePcEl = document.querySelector("#vipBadgePc");
const vipBadgeMobileEl = document.querySelector("#vipBadgeMobile");
const viewToggleEl = document.querySelector("#viewToggle");
const viewToggleIcoEl = document.querySelector("#viewToggleIco");
const viewToggleTxtEl = document.querySelector("#viewToggleTxt");
const vipReopenEl = document.querySelector("#vipReopen");
const mobileHeroEl = document.querySelector("#mobileHero");
const mhPriceNzdEl = document.querySelector("#mhPriceNzd");
const mhPriceGbpEl = document.querySelector("#mhPriceGbp");
const mhChgNzdEl = document.querySelector("#mhChgNzd");
const mhChgGbpEl = document.querySelector("#mhChgGbp");
const mhSbEls = document.querySelectorAll("#mhStrength .mh-sb");
const mhCdKickerEl = document.querySelector(".mh-cd-k");
const mhCdLabelEl = document.querySelector("#mhCdLabel");
const mhCdTimeEl = document.querySelector("#mhCdTime");
const mhMajorEl = document.querySelector("#mhMajor");
const mobilePairSwitchEl = document.querySelector("#mobilePairSwitch");
const mobileNavEl = document.querySelector("#mobileNav");

// 急変動アラート感度（ブラウザごとに個別保存／管理者画面からも変更可能）
const ALERT_CFG_KEY = "fx-alert-cfg";
const alertConfig = { nzdjpy: 15, gbpjpy: 30 };
(function loadAlertConfig() {
  try {
    const raw = localStorage.getItem(ALERT_CFG_KEY);
    if (!raw) return;
    const data = JSON.parse(raw);
    if (data && Number.isFinite(Number(data.nzdjpy))) alertConfig.nzdjpy = Number(data.nzdjpy);
    if (data && Number.isFinite(Number(data.gbpjpy))) alertConfig.gbpjpy = Number(data.gbpjpy);
  } catch { /* noop */ }
})();

// ---------- 時間帯スケジュール ----------

const BANDS = [
  { id: "morning", start: 6 * 60, end: 10 * 60 + 30, label: "朝の主役・圧倒的ボラ", pair: "NZドル/円", hint: "NZ指標・仲値フローで値幅拡大", lot: "最大2,000通貨" },
  { id: "range_am", start: 10 * 60 + 30, end: 16 * 60 + 30, label: "レンジ・押し目回転（5–15分足）", pair: "押し目/戻り回転", hint: "収縮帯で5–15分足の回転（保有数分〜数十分）", lot: "小ロット分割" },
  { id: "evening", start: 16 * 60 + 30, end: 21 * 60 + 30, label: "ポンド爆発時間", pair: "ポンド/円", hint: "ロンドン勢参入でトレンド加速", lot: "最大1,000通貨" },
  { id: "peak", start: 21 * 60 + 30, end: 26 * 60, label: "最大ボラ・両通貨同時猛攻", pair: "両方同時狙い", hint: "NY市場・米指標で値幅最大化", lot: "GBP1,000/NZD2,000" },
  { id: "night", start: 26 * 60, end: 30 * 60, label: "薄商いブレイク一発勝負", pair: "ブレイク初動狙い", hint: "少ない注文で大きく跳ねる", lot: "小ロット集中" },
];

function jstParts(date = new Date()) {
  const fmt = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Tokyo",
    year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit",
    weekday: "short", hourCycle: "h23",
  });
  const parts = Object.fromEntries(fmt.formatToParts(date).map((p) => [p.type, p.value]));
  let hour = Number(parts.hour);
  if (hour === 24) hour = 0;
  const weekday = { Sun: "日", Mon: "月", Tue: "火", Wed: "水", Thu: "木", Fri: "金", Sat: "土" }[parts.weekday] || "";
  return {
    year: parts.year, month: parts.month, day: parts.day, hour,
    minute: Number(parts.minute), second: Number(parts.second), weekday,
    key: `${parts.year}-${parts.month}-${parts.day}`,
    hms: `${String(hour).padStart(2, "0")}:${parts.minute}:${parts.second}`,
    clock: `${parts.month}/${parts.day}(${weekday}) ${String(hour).padStart(2, "0")}:${parts.minute}:${parts.second}`,
    clockShort: `${parts.month}/${parts.day}(${weekday}) ${String(hour).padStart(2, "0")}:${parts.minute}`,
  };
}

function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  }[char]));
}

function fmtPrice(value, digits = 3) {
  if (value == null || Number.isNaN(Number(value))) return "--";
  return Number(value).toFixed(digits);
}

function bandWindow(band, dst) {
  const shift = dst ? -60 : 0;
  return { s: band.start + shift, e: band.end + shift };
}

function bandActive(band, minute, dst) {
  const { s, e } = bandWindow(band, dst);
  const probe = minute < 360 ? minute + 1440 : minute;
  if (e <= 1440) return s <= probe && probe < e;
  if (s < 1440) return (s <= probe && probe < 1440) || (probe >= 1440 && probe - 1440 < e - 1440);
  return s <= probe && probe < e;
}

const SCHEDULE_CURRENCIES = new Set(["GBP", "NZD", "JPY", "USD", "CAD"]);
let renderedSchedulePayload = null;
let renderedScheduleCycle = "";
let renderedScheduleDst = null;

function scheduleCycleDate(now = jstParts()) {
  return now.hour < 6 ? shiftDateKey(now.key, -1) : now.key;
}

function dateKeyOffset(dateKey, baseDateKey) {
  const [year, month, day] = dateKey.split("-").map(Number);
  const [baseYear, baseMonth, baseDay] = baseDateKey.split("-").map(Number);
  return (Date.UTC(year, month - 1, day) - Date.UTC(baseYear, baseMonth - 1, baseDay)) / 86400000;
}

function eventScheduleMinute(event, baseDateKey) {
  if (event.all_day) return null;
  const instant = new Date(event.datetime_jst);
  if (Number.isNaN(instant.getTime())) return null;
  const local = jstParts(instant);
  const dateKey = /^\d{4}-\d{2}-\d{2}$/.test(event.date_jst || "") ? event.date_jst : local.key;
  const minute = dateKeyOffset(dateKey, baseDateKey) * 1440 + local.hour * 60 + local.minute;
  return Number.isFinite(minute) ? minute : null;
}

function eventSchedulePairs(event) {
  const target = event.target || "";
  if (/両方/.test(target) || ["USD", "JPY"].includes(event.currency)) return ["nzdjpy", "gbpjpy"];
  if (/NZD?|NZ\/円/.test(target) || event.currency === "NZD") return ["nzdjpy"];
  if (/GBP|ポンド/.test(target) || event.currency === "GBP") return ["gbpjpy"];
  if (event.currency === "CAD") return ["nzdjpy"];
  return [];
}

function isTopTierScheduleEvent(event) {
  const title = event.title || "";
  if (event.impact === "low" || /press conference|会見/i.test(title)) return false;
  return /FOMC|Federal Funds|Fed Funds|Federal Open|Rate Statement|Official Cash Rate|Interest Rate|Rate Decision|Overnight Rate|Bank Rate|Policy Rate|Cash Rate|CPI|Consumer Price|Non-?Farm|NFP|Employment Change|Unemployment Rate|Unemployment Claims|Jobless Claims|雇用統計|政策金利|消費者物価|失業率|失業保険/i.test(title);
}

function eventDisplayName(event) {
  const title = event.title || "";
  const area = { NZD: "NZ", CAD: "加", USD: "米", GBP: "英", JPY: "日", AUD: "豪", EUR: "欧", CHF: "スイス" }[event.currency] || "";
  const bank = { NZD: "NZ中銀", CAD: "加BOC", USD: "米FOMC", GBP: "英中銀", JPY: "日銀" }[event.currency] || area;
  if (/press conference|会見/i.test(title)) {
    if (/FOMC/i.test(title)) return "FRB議長 定例会見";
    if (event.currency === "NZD") return "NZ中銀 総裁会見";
    if (event.currency === "CAD") return "加BOC 総裁会見";
    if (event.currency === "GBP") return "英中銀 総裁会見";
    return `${bank} 総裁会見`.trim();
  }
  if (/FOMC|Federal Funds|Fed Funds|Federal Open/i.test(title)) return "米FOMC 政策金利";
  if (/Official Cash Rate|Rate Statement|Interest Rate|Rate Decision|Overnight Rate|Bank Rate|Policy Rate|Cash Rate|政策金利/i.test(title)) {
    return `${bank} 政策金利`.trim();
  }
  if (/Non-?Farm|NFP|Employment Change|Unemployment Rate|雇用統計|失業率|失業保険/i.test(title)) {
    return `${area} 雇用統計`.trim();
  }
  if (/Unemployment Claims|Jobless Claims|Initial Claims/i.test(title)) return `${area} 失業保険申請`.trim();
  if (/CPI|Consumer Price/i.test(title)) {
    return `${area} ${/Core/i.test(title) ? "コアCPI" : "CPI"}`.trim();
  }
  if (/Inflation/i.test(title)) return `${area} インフレ率`.trim();
  if (/PPI|Producer Price/i.test(title)) return `${area} 生産者物価`.trim();
  if (/PCE|Personal Consumption/i.test(title)) return `${area} PCE物価`.trim();
  if (/Monetary Policy Statement/i.test(title)) return `${bank} 政策声明`.trim();
  if (/GDP|Gross Domestic/i.test(title)) return `${area} GDP`.trim();
  if (/Retail Sales/i.test(title)) return `${area} 小売売上`.trim();
  if (/PMI|Purchasing Managers/i.test(title)) {
    if (/Services/i.test(title)) return `${area} サービスPMI`.trim();
    if (/Manufacturing/i.test(title)) return `${area} 製造業PMI`.trim();
    return `${area} PMI`.trim();
  }
  if (/Trade Balance/i.test(title)) return `${area} 貿易収支`.trim();
  if (/Current Account/i.test(title)) return `${area} 経常収支`.trim();
  if (/Housing Starts|Building Permits/i.test(title)) return `${area} 住宅関連指標`.trim();
  if (/Consumer Confidence|Consumer Sentiment/i.test(title)) return `${area} 消費者信頼感`.trim();
  if (/Industrial Production/i.test(title)) return `${area} 鉱工業生産`.trim();
  if (/Durable Goods/i.test(title)) return `${area} 耐久財受注`.trim();
  if (/Retail|Sales/i.test(title)) return `${area} 消費関連指標`.trim();
  if (/Japanese|Japanese Yen/i.test(title)) return "日本の経済指標";
  if (/[ぁ-んァ-ヶ一-龠]/.test(title)) {
    const chars = Array.from(title);
    return chars.length > 20 ? `${chars.slice(0, 19).join("")}…` : chars.join("");
  }
  return `${area ? `${area} ` : ""}その他指標`;
}

function mergeScheduleEventTitles(titles) {
  const unique = [...new Set(titles)];
  const prefixes = ["NZ中銀 ", "加BOC ", "米FOMC ", "FRB議長 ", "英中銀 ", "日銀 ", "米 ", "英 "];
  const prefix = prefixes.find((candidate) => unique.every((title) => title.startsWith(candidate)));
  if (!prefix || unique.length < 2) return unique.join("・");
  return `${prefix}${unique.map((title) => title.slice(prefix.length)).join("・")}`;
}

function londonFixScheduleEvents(baseDateKey) {
  return [0, 1].map((dayOffset) => {
    const dateKey = shiftDateKey(baseDateKey, dayOffset);
    const [year, month, day] = dateKey.split("-").map(Number);
    const londonOffset = londonOffsetHours(new Date(Date.UTC(year, month - 1, day, 12)));
    const jstHour = (((25 - londonOffset) % 24) + 24) % 24;
    return {
      minute: dayOffset * 1440 + jstHour * 60,
      time: `${String(jstHour).padStart(2, "0")}:00`,
      title: "ロンドンフィックス",
      titles: ["ロンドンフィックス"],
      currency: "GBP/JPY",
      pairKeys: ["gbpjpy"],
      impact: "high",
      major: true,
      isFix: true,
    };
  });
}

function scheduleEventsForBand(band, dst, baseDateKey) {
  const { s, e } = bandWindow(band, dst);
  const events = (state.payload?.events || [])
    .filter((event) => SCHEDULE_CURRENCIES.has(event.currency)
      && (event.impact === "high" || event.impact === "medium"))
    .map((event) => {
      const minute = eventScheduleMinute(event, baseDateKey);
      if (minute == null || minute < s || minute >= e) return null;
      const local = jstParts(new Date(event.datetime_jst));
      return {
        minute,
        time: `${String(local.hour).padStart(2, "0")}:${String(local.minute).padStart(2, "0")}`,
        title: eventDisplayName(event),
        currency: event.currency,
        pairKeys: eventSchedulePairs(event),
        impact: event.impact,
        major: isTopTierScheduleEvent(event),
        isFix: false,
      };
    })
    .filter(Boolean);

  for (const fix of londonFixScheduleEvents(baseDateKey)) {
    if (fix.minute >= s && fix.minute < e) events.push(fix);
  }

  const grouped = new Map();
  for (const event of events) {
    const key = `${event.minute}:${event.currency}`;
    const current = grouped.get(key);
    if (current) {
      if (!current.titles.includes(event.title)) current.titles.push(event.title);
      current.major ||= event.major;
      current.pairKeys = [...new Set([...current.pairKeys, ...event.pairKeys])];
    } else {
      grouped.set(key, { ...event, titles: [event.title] });
    }
  }
  return [...grouped.values()]
    .map((event) => ({ ...event, titles: [mergeScheduleEventTitles(event.titles)] }))
    .sort((a, b) => a.minute - b.minute || a.currency.localeCompare(b.currency));
}

function scheduleFocusNote(events) {
  const pairs = [...new Set(events.flatMap((event) => event.pairKeys))];
  if (pairs.length === 2) return "狙い目：NZD/JPY・GBP/JPY。発表後はスプレッドと初動方向を確認してから判断。";
  if (pairs.includes("nzdjpy")) return "狙い目：NZD/JPY。発表前後のスプレッド拡大に注意し、初動を確認。";
  if (pairs.includes("gbpjpy")) return "狙い目：GBP/JPY。ロンドンフィックス前後の急変とスプレッドに注意。";
  return "発表前後はスプレッド拡大に注意し、値動きが落ち着いてから確認。";
}

function renderScheduleComparison(dst, baseDateKey) {
  document.querySelectorAll("[data-schedule-band][data-schedule-pair]").forEach((cell) => {
    const band = BANDS.find((item) => item.id === cell.dataset.scheduleBand);
    if (!band) return;
    const candidates = scheduleEventsForBand(band, dst, baseDateKey)
      .filter((event) => event.pairKeys.includes(cell.dataset.schedulePair));
    cell.classList.remove("hot", "warm", "cold", "schedule-event-cell");
    if (!candidates.length) {
      cell.textContent = cell.dataset.default || "";
      for (const className of (cell.dataset.defaultClass || "").split(/\s+/).filter(Boolean)) {
        cell.classList.add(className);
      }
      return;
    }
    cell.innerHTML = candidates.map((event) => {
      const tier = event.major ? "major" : "notice";
      const label = event.major ? "最優先" : "注目";
      const icon = iconSvg(event.major ? "spark" : "pulse");
      return `<span class="compare-event is-${tier}">${icon}<b>${label}</b><span>${esc(event.time)} ${esc(event.titles.join("・"))}</span></span>`;
    }).join("");
    cell.classList.add("schedule-event-cell", candidates.some((event) => event.major) ? "hot" : "warm");
  });
  const strategies = {
    morning: { icon: "target", text: "NZD/JPY 優先" },
    range_am: { icon: "pulse", text: "押し目・レンジ回転（少額）" },
    evening: { icon: "target", text: "ポンド/円 一点集中" },
    peak: { icon: "spark", text: "両方同時狙い（最大ボラ）" },
    night: { icon: "pulse", text: "薄商い・選別" },
  };
  document.querySelectorAll("[data-schedule-verdict]").forEach((cell) => {
    const band = BANDS.find((item) => item.id === cell.dataset.scheduleVerdict);
    const strategy = strategies[cell.dataset.scheduleVerdict];
    if (!band || !strategy) return;
    const events = scheduleEventsForBand(band, dst, baseDateKey);
    const major = events.filter((event) => event.major);
    const notices = events.filter((event) => !event.major);
    let text = strategy.text;
    if (band.id === "night" && major.some((event) => /FOMC/i.test(event.titles.join(" ")))) {
      text = "両方同時狙い（FOMC指標）";
    } else if (band.id === "night" && major.length) {
      text = "両方同時狙い（高ボラ指標）";
    }
    const tier = major.length ? "major" : notices.length ? "notice" : "neutral";
    const tierLabel = major.length ? "高ボラ警戒" : notices.length ? "注目" : "時間帯特性";
    const tierIcon = major.length ? "spark" : notices.length ? "pulse" : strategy.icon;
    const details = [...events]
      .sort((a, b) => Number(b.major) - Number(a.major) || a.minute - b.minute)
      .slice(0, 2)
      .map((event) => `${event.time} ${event.titles.join("・")}`)
      .join(" / ");
    cell.className = `verdict-cell is-${tier}`;
    cell.innerHTML = `<span class="verdict-main">${iconSvg(strategy.icon)}<b>${esc(text)}</b></span>`
      + `<span class="verdict-rank">${iconSvg(tierIcon)}${tierLabel}</span>`
      + (details ? `<small>${esc(details)}</small>` : "");
  });
}

function renderSlots(dst) {
  const baseDateKey = scheduleCycleDate();
  slotsEl.innerHTML = BANDS.map((band) => {
    const { s, e } = bandWindow(band, dst);
    const fmt = (m) => `${String(Math.floor(((m % 1440) + 1440) % 1440 / 60)).padStart(2, "0")}:${String(((m % 1440) + 1440) % 60).padStart(2, "0")}`;
    const events = scheduleEventsForBand(band, dst, baseDateKey);
    const majorEvents = events.filter((event) => event.major);
    const eventRows = events.map((event) => `
      <li class="slot-event${event.major ? " is-major" : " is-notice"}">
        <time>${esc(event.time)}</time>
        <span class="slot-event-currency">${esc(event.currency)}</span>
      <span class="slot-event-title">${esc(event.titles.join("・"))}</span>
        <span class="slot-event-status">${iconSvg(event.major ? "spark" : "pulse")}${event.major ? "最優先" : "注目"}</span>
      </li>`).join("");
    const hasNotice = events.some((event) => !event.major);
    return `
      <li class="slot band${majorEvents.length ? " has-major" : hasNotice ? " has-notice" : ""}" data-band="${band.id}">
        <p class="range">${fmt(s)}–${fmt(e)}</p>
        <p class="name">${esc(band.label)}</p>
        <p class="hint">${esc(band.pair)} ｜ ${esc(band.hint)}</p>
        ${majorEvents.length ? `<div class="slot-tier is-major"><strong>${iconSvg("spark")} 高ボラ警戒</strong><p>${esc(scheduleFocusNote(majorEvents))}</p></div>` : hasNotice ? `<div class="slot-tier is-notice"><strong>${iconSvg("pulse")} 注目</strong></div>` : ""}
        ${eventRows ? `<ul class="slot-events" aria-label="時間帯内の経済指標・市場イベント">${eventRows}</ul>` : ""}
        <p class="slot-state">待機</p>
      </li>`;
  }).join("");
  renderScheduleComparison(dst, baseDateKey);
  renderedSchedulePayload = state.payload;
  renderedScheduleCycle = baseDateKey;
  renderedScheduleDst = dst;
}

function tickClock() {
  const now = jstParts();
  clockEl.textContent = `日本時間 ${now.clock}`;
}

function tickSchedule() {
  const now = jstParts();
  clockEl.textContent = `日本時間 ${now.clock}`;
  const minute = now.hour * 60 + now.minute;
  const dst = state.market?.session?.dst ?? false;
  const cycleDate = scheduleCycleDate(now);
  if (!slotsEl.children.length || renderedSchedulePayload !== state.payload
    || renderedScheduleCycle !== cycleDate || renderedScheduleDst !== dst) {
    renderSlots(dst);
  }
  let live = null, next = null;
  document.querySelectorAll("#slots .slot").forEach((slot, i) => {
    const band = BANDS[i];
    slot.classList.remove("live", "done");
    const label = slot.querySelector(".slot-state");
    if (bandActive(band, minute, dst)) {
      slot.classList.add("live");
      label.textContent = "いま攻略時間";
      live = band;
    } else {
      const { e } = bandWindow(band, dst);
      const probe = minute < 360 ? minute + 1440 : minute;
      if (probe >= e) {
        slot.classList.add("done");
        label.textContent = "終了";
      } else {
        label.textContent = "このあと";
        if (!next) next = band;
      }
    }
  });
  if (live) statusEl.textContent = `いまは「${live.label}」。${live.pair} ｜ ${live.hint}`;
  else if (next) statusEl.textContent = `次の攻略時間は「${next.label}」。`;
  else statusEl.textContent = "本日の攻略タイムラインは終了しています。";
}

// ---------- ヒーロー：いまの狙い目判定 ----------

function renderHero() {
  const verdict = state.market?.verdict;
  const session = state.market?.session;
  // 最上部バーは「時間帯ベースの基本戦略」を主役にし、個別チャートのトレンド判定を優先する旨を明示する
  if (session) {
    heroTitleEl.textContent = `${session.label}（個別チャートのトレンド優先）`;
    heroHintEl.textContent = `${session.hint}。実際のエントリーは各チャートのパーフェクトオーダー（トレンド）判定を優先してください。`;
  } else {
    heroTitleEl.textContent = "相場データを取得中です";
    heroHintEl.textContent = "リアルタイムティックとボラティリティを解析しています。";
  }
  if (verdict) {
    const scores = verdict.scores || {};
    scoreNzdEl.textContent = scores.nzdjpy != null ? `${scores.nzdjpy}pt` : "--";
    scoreGbpEl.textContent = scores.gbpjpy != null ? `${scores.gbpjpy}pt` : "--";
    heroEventEl.textContent = verdict.event_title ? `直近指標「${eventDisplayName({ title: verdict.event_title })}」ブースト中` : "";
  } else {
    heroEventEl.textContent = "";
    scoreNzdEl.textContent = "--";
    scoreGbpEl.textContent = "--";
  }
  if (session) {
    const sessionSummary = `${session.label}（${session.start}–${session.end}）`;
    heroSessionEl.textContent = sessionSummary;
    verdictSessionEl.textContent = `${sessionSummary}${session.dst ? " · 夏時間(DST)" : ""}`;
    heroDstEl.textContent = session.dst ? "夏時間（米国DST）検出：全時間帯を1時間前倒しで判定中" : "冬時間基準で判定中";
  } else {
    heroSessionEl.textContent = "--";
    verdictSessionEl.textContent = "時間帯判定中";
    heroDstEl.textContent = "";
  }
  updateSlimSummary();
}

function refreshStreamBadge() {
  const ok = state.directConnected || state.streamConnected;
  if (streamDotEl) streamDotEl.classList.toggle("on", ok);
  if (streamLabelEl) {
    const standalone = !SERVER_MODE;
    streamLabelEl.textContent = ok ? "LIVE" : standalone ? "保存データ" : "再接続中";
    streamLabelEl.title = state.directConnected
      ? "Yahoo Finance WebSocket直結中。ブローカーとの価格差・配信遅延が生じる場合があります"
      : state.streamConnected
        ? "サーバー配信（TradingView FXCM系／Yahoo補完）。ブローカーとの価格一致は保証されません"
        : standalone
          ? "ローカルに同梱された最新の保存済みデータを表示中"
          : "リアルタイムフィードを再接続中。配信元・ブローカーによる価格差や遅延が生じる場合があります";
  }
}

function updateStreamStatus(connected) {
  state.streamConnected = connected;
  refreshStreamBadge();
}

// ---------- リアルタイムチャート & アルゴリズム判定 ----------

const TF_LIST = [
  { id: "1m", label: "1分", iv: "1m" },
  { id: "5m", label: "5分", iv: "5m" },
  { id: "15m", label: "15分", iv: "15m" },
  { id: "30m", label: "30分", iv: "30m" },
  { id: "60m", label: "1時間", iv: "60m" },
  { id: "240m", label: "4時間", iv: "60m", agg: 4 },
  { id: "1d", label: "日足", iv: "1d" },
  { id: "1wk", label: "週足", iv: "1wk" },
  { id: "1mo", label: "月足", iv: "1mo" },
];
const TF_SEC = { "1m": 60, "5m": 300, "15m": 900, "30m": 1800, "60m": 3600, "240m": 14400 };

const CHARTS = {
  nzdjpy: {
    tf: "15m", candles: [], live1m: new Map(), chart: null, resizeObserver: null,
    series: {}, ohlcEl: null, priceEl: null, ohlcPriceEl: null, noteEl: null, updEl: null,
    dirty: false, fullReset: true, loading: false, histAt: 0, lastRenderedLen: 0,
  },
  gbpjpy: {
    tf: "15m", candles: [], live1m: new Map(), chart: null, resizeObserver: null,
    series: {}, ohlcEl: null, priceEl: null, ohlcPriceEl: null, noteEl: null, updEl: null,
    dirty: false, fullReset: true, loading: false, histAt: 0, lastRenderedLen: 0,
  },
};
const HOURLY_ANALYSIS = {
  nzdjpy: { candles: [], snapshot: null, loading: false, pending: null, histAt: 0, error: null },
  gbpjpy: { candles: [], snapshot: null, loading: false, pending: null, histAt: 0, error: null },
};

const UP_COLOR = "#FF4757";    // 陽線・上昇＝赤
const DOWN_COLOR = "#2ED573";  // 陰線・下落＝緑
const MA_COLORS = { 5: "#E8D08C", 25: "#CBD5E1", 75: "#8A96AB" };

// 時間足の個別保存・復元（Web公開時に閲覧者ごとに独立させる）
function tfStoreKey(key) {
  return `fx-tf-${key}`;
}

for (const key of Object.keys(CHARTS)) {
  try {
    const saved = localStorage.getItem(tfStoreKey(key));
    if (saved && TF_LIST.some((t) => t.id === saved)) CHARTS[key].tf = saved;
  } catch { /* noop */ }
}

function bucketStart(ts, tf) {
  // 日/週/月はUTC夏時間等による23:00ズレ対策として+6h補正後に暦日算出
  if (tf === "1d") {
    const d = new Date((ts + 6 * 3600) * 1000);
    return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) / 1000;
  }
  if (tf === "1wk") {
    const d = new Date((ts + 6 * 3600) * 1000);
    const dow = (d.getUTCDay() + 6) % 7;
    return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - dow) / 1000;
  }
  if (tf === "1mo") {
    const d = new Date((ts + 6 * 3600) * 1000);
    return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1) / 1000;
  }
  const secs = TF_SEC[tf];
  return secs ? Math.floor(ts / secs) * secs : ts;
}

function aggregateBars(bars, tf) {
  const out = new Map();
  const items = bars instanceof Map ? [...bars.values()] : bars;
  const sorted = [...items].sort((a, b) => (Array.isArray(a) ? a[0] : a.time) - (Array.isArray(b) ? b[0] : b.time));
  for (const b of sorted) {
    const [ts, o, h, l, c, v] = Array.isArray(b) ? b : [b.time, b.open, b.high, b.low, b.close, b.volume || 0];
    if (o == null || h == null || l == null || c == null) continue;
    const bk = bucketStart(ts, tf);
    const cur = out.get(bk);
    if (!cur) {
      out.set(bk, { time: bk, open: o, high: h, low: l, close: c, volume: v || 0 });
    } else {
      cur.high = Math.max(cur.high, h);
      cur.low = Math.min(cur.low, l);
      cur.close = c;
      cur.volume += v || 0;
    }
  }
  return [...out.values()].sort((a, b) => a.time - b.time);
}

function sma(values, span) {
  const out = new Array(values.length).fill(null);
  let sum = 0;
  for (let i = 0; i < values.length; i++) {
    sum += values[i];
    if (i >= span) sum -= values[i - span];
    if (i >= span - 1) out[i] = sum / span;
  }
  return out;
}

function calculateRsi(values, period = 14) {
  if (values.length <= period) return null;
  let gains = 0;
  let losses = 0;
  for (let i = 1; i <= period; i++) {
    const change = values[i] - values[i - 1];
    gains += Math.max(change, 0);
    losses += Math.max(-change, 0);
  }
  let averageGain = gains / period;
  let averageLoss = losses / period;
  for (let i = period + 1; i < values.length; i++) {
    const change = values[i] - values[i - 1];
    averageGain = (averageGain * (period - 1) + Math.max(change, 0)) / period;
    averageLoss = (averageLoss * (period - 1) + Math.max(-change, 0)) / period;
  }
  if (averageLoss === 0) return averageGain === 0 ? 50 : 100;
  return 100 - 100 / (1 + averageGain / averageLoss);
}

function calculateTechnicalSnapshot(candles, currentPrice) {
  const closes = candles.map((c) => c.close);
  const latest = candles[candles.length - 1];
  const ma5 = sma(closes, 5).at(-1) ?? null;
  const ma25 = sma(closes, 25).at(-1) ?? null;
  const ma75 = sma(closes, 75).at(-1) ?? null;
  const availableMas = [ma5, ma25, ma75].every(Number.isFinite);
  const price = currentPrice ?? latest?.close ?? null;
  const perfectOrder = !availableMas
    ? "判定不可（足データ不足）"
    : ma5 > ma25 && ma25 > ma75
      ? "強気PO成立（MA5＞MA25＞MA75）"
      : ma5 < ma25 && ma25 < ma75
        ? "弱気PO成立（MA5＜MA25＜MA75）"
        : "PO不成立（MA配列混在）";
  let trend = "判定不可（データ不足）";
  if (availableMas && price != null) {
    if (ma5 > ma25 && ma25 > ma75) trend = price >= ma25 ? "上昇トレンド" : "上昇PO・MA25下";
    else if (ma5 < ma25 && ma25 < ma75) trend = price <= ma25 ? "下降トレンド" : "下降PO・MA25上";
    else if (price > ma25) trend = "上向き（MA25上・PO未成立）";
    else if (price < ma25) trend = "下向き（MA25下・PO未成立）";
    else trend = "方向感なし（MA25付近）";
  }
  const recent = candles.slice(-24);
  return {
    ma5,
    ma25,
    ma75,
    rsi: calculateRsi(closes),
    high: recent.length ? Math.max(...recent.map((c) => c.high)) : null,
    low: recent.length ? Math.min(...recent.map((c) => c.low)) : null,
    perfectOrder,
    trend,
  };
}

function pairMeta(key) {
  return (state.market?.pairs || []).find((p) => p.key === key) || {};
}

function triggerFlash(el, dir) {
  if (!el || !dir) return;
  el.classList.remove("flash-up", "flash-down");
  void el.offsetWidth; // reflow
  el.classList.add(dir > 0 ? "flash-up" : "flash-down");
}

function quoteReferenceSpread(key) {
  // UI fallback estimates only; these are not broker-sourced or executable quotes.
  const reference = {
    matsui: { nzdjpy: 0.7, gbpjpy: 1.0 },
    rakuten: { nzdjpy: 0.7, gbpjpy: 0.9 },
  };
  const perAccount = state.account === "both"
    ? Math.max(reference.matsui[key] || 1, reference.rakuten[key] || 1)
    : reference[state.account]?.[key] || 1;
  return isCoreTime() ? perAccount : perAccount + NONCORE_SPREAD_PIPS;
}

function makeQuote(key, price) {
  const mid = Math.round(Number(price) * 1000) / 1000;
  if (!Number.isFinite(mid) || mid <= 0) return null;

  const referenceSpread = quoteReferenceSpread(key);
  const spreadTicks = Math.max(1, Math.round(referenceSpread * 10));
  const bidTicks = Math.round(mid * 1000) - Math.floor(spreadTicks / 2);
  const askTicks = bidTicks + spreadTicks;
  const bid = bidTicks / 1000;
  const ask = askTicks / 1000;

  return {
    bid,
    mid,
    ask,
    spreadPips: spreadTicks / 10,
    source: "estimated",
  };
}

function renderQuotePanel(key) {
  const price = state.lastPrice[key] ?? pairMeta(key).price;
  let quote = state.quotes[key];
  if (!quote && price != null) {
    quote = makeQuote(key, price);
    state.quotes[key] = quote;
  }
  if (!quote) return;

  const values = { bid: quote.bid, mid: quote.mid, ask: quote.ask };
  for (const [side, value] of Object.entries(values)) {
    const el = document.getElementById(`quote-${side}-${key}`);
    if (!el) continue;
    const previous = Number(el.dataset.quoteValue);
    el.textContent = fmtPrice(value);
    if (Number.isFinite(previous) && previous !== value) {
      triggerFlash(el, value > previous ? 1 : -1);
    }
    el.dataset.quoteValue = String(value);
  }

  const spreadEl = document.getElementById(`quote-spread-${key}`);
  if (spreadEl) spreadEl.textContent = `SP ${quote.spreadPips.toFixed(1)} pips`;
  const sourceEl = document.getElementById(`quote-source-${key}`);
  if (sourceEl) {
    sourceEl.textContent = "口座基準の参考推定";
    sourceEl.title = "中値と選択口座・時間帯の基準スプレッドから算出した参考値です。実際の取引会社の提示価格ではありません";
  }
}

function updateLiveBarFromPrice(key, price, bar) {
  const st = CHARTS[key];
  if (!st) return;
  if (bar && Array.isArray(bar) && bar.length >= 5) {
    const prev = st.live1m.get(bar[0]);
    if (prev) {
      st.live1m.set(bar[0], [
        bar[0],
        prev[1],
        Math.max(prev[2], bar[2], price ?? bar[4]),
        Math.min(prev[3], bar[3], price ?? bar[4]),
        price ?? bar[4],
        Math.max(prev[5] || 0, bar[5] || 0),
      ]);
    } else {
      st.live1m.set(bar[0], bar);
    }
  } else if (price != null) {
    const bucketTs = Math.floor(Date.now() / 1000 / 60) * 60;
    const prev = st.live1m.get(bucketTs);
    if (prev) {
      st.live1m.set(bucketTs, [
        bucketTs,
        prev[1],
        Math.max(prev[2], price),
        Math.min(prev[3], price),
        price,
        prev[5] || 0,
      ]);
    } else {
      st.live1m.set(bucketTs, [bucketTs, price, price, price, price, 0]);
    }
  }
  if (st.live1m.size > 900) {
    const keys = [...st.live1m.keys()].sort((a, b) => a - b);
    for (const k of keys.slice(0, keys.length - 900)) st.live1m.delete(k);
  }
}

function applyIncomingPrice(key, newPrice, bar) {
  if (newPrice == null || Number.isNaN(Number(newPrice))) return;
  const quote = makeQuote(key, newPrice);
  if (!quote) return;
  const price = quote.mid;
  const prevPrice = state.lastPrice[key];
  const dir = prevPrice != null && price !== prevPrice ? (price > prevPrice ? 1 : -1) : 0;
  state.lastPrice[key] = price;
  state.quotes[key] = quote;
  if (!SERVER_MODE) {
    try { localStorage.setItem(PRICE_CACHE_KEY, JSON.stringify(state.lastPrice)); } catch { /* quota or file-origin storage */ }
  }
  updateLiveBarFromPrice(key, price, bar);
  updateHourlyAnalysis(key);
  recordPriceSample(key, price);

  const st = CHARTS[key];
  if (dir !== 0) {
    triggerFlash(st?.priceEl, dir);
    triggerFlash(st?.ohlcPriceEl, dir);
  }
  // 最終更新時刻（秒単位）を毎回更新し、レートと同時にフラッシュさせる
  if (st?.updEl) {
    st.updEl.textContent = `最終更新 ${jstParts().hms}`;
    if (dir !== 0) triggerFlash(st.updEl, dir);
  }
  scheduleRender(key, false);
}

// ---------- FX攻略アルゴリズム（IF-THENルール） ----------

function computeAlgoSignal(key, candles) {
  const meta = pairMeta(key);
  const ind = meta.indicators || {};
  const closes = candles.map((c) => c.close);
  const lastCandle = candles[candles.length - 1];
  const currentPrice = state.lastPrice[key] ?? lastCandle?.close ?? meta.price;

  const ma5Arr = sma(closes, 5);
  const ma25Arr = sma(closes, 25);
  const ma75Arr = sma(closes, 75);

  const ma5 = ma5Arr[ma5Arr.length - 1] ?? ind.ma5 ?? currentPrice;
  const ma25 = ma25Arr[ma25Arr.length - 1] ?? ind.ma25 ?? currentPrice;
  const ma75 = ma75Arr[ma75Arr.length - 1] ?? ind.ma75 ?? currentPrice;

  const swingSlice = candles.slice(-24);
  let swingHigh = swingSlice.length ? Math.max(...swingSlice.map((c) => c.high)) : (ind.swing_high ?? currentPrice);
  let swingLow = swingSlice.length ? Math.min(...swingSlice.map((c) => c.low)) : (ind.swing_low ?? currentPrice);
  if (currentPrice != null) {
    swingHigh = Math.max(swingHigh, currentPrice);
    swingLow = Math.min(swingLow, currentPrice);
  }

  const atr = ind.atr || Math.max(0.05, (swingHigh - swingLow) * 0.25);
  const clampPips = (p, minP = 12, maxP = 85) => Math.min(maxP, Math.max(minP, p));

  let regime = "レンジ（5–15分足の押し目/戻り回転優位）";
  let regimeCls = "is-range";
  let maOrderText = `MA5 ${fmtPrice(ma5)} / MA25 ${fmtPrice(ma25)} / MA75 ${fmtPrice(ma75)}`;
  let entryLabel = "押し目/戻り回転目安";
  let entryPrice = currentPrice;
  let tpPips = 18.0;
  let slPips = 14.0;
  let ruleHtml = "";

  if (ma5 != null && ma25 != null && ma75 != null && currentPrice != null) {
    if (ma5 > ma25 && ma25 > ma75) {
      regime = "上昇パーフェクトオーダー（順張り買い優位）";
      regimeCls = "is-bull";
      const distBreak = Math.abs(swingHigh - currentPrice);
      const distPullback = Math.abs(currentPrice - ma25);
      const usePullback = currentPrice > ma25 && distPullback < distBreak * 1.4;
      entryLabel = usePullback ? "押し目買い目安 (MA25)" : "上抜けブレイク目安";
      entryPrice = usePullback ? ma25 : swingHigh;
      const rawSl = Math.abs(entryPrice - swingLow) * 100;
      slPips = clampPips(Math.max(rawSl, atr * 100 * 1.2), 12, 70);
      tpPips = Number((slPips * 1.8).toFixed(1));
      slPips = Number(slPips.toFixed(1));
      ruleHtml = `<span class="kw-inline">IF</span> MA5＞MA25＞MA75維持中に <b>${fmtPrice(entryPrice)}</b> 付近での反発/上抜け確認 → <span class="kw-inline">THEN</span> 順張り買い（利確目安 <b>+${tpPips}pips</b> / 損切り目安 <b>-${slPips}pips</b>）`;
    } else if (ma5 < ma25 && ma25 < ma75) {
      regime = "下降パーフェクトオーダー（順張り売り優位）";
      regimeCls = "is-bear";
      const distBreak = Math.abs(currentPrice - swingLow);
      const distPullback = Math.abs(ma25 - currentPrice);
      const usePullback = currentPrice < ma25 && distPullback < distBreak * 1.4;
      entryLabel = usePullback ? "戻り売り目安 (MA25)" : "下抜けブレイク目安";
      entryPrice = usePullback ? ma25 : swingLow;
      const rawSl = Math.abs(swingHigh - entryPrice) * 100;
      slPips = clampPips(Math.max(rawSl, atr * 100 * 1.2), 12, 70);
      tpPips = Number((slPips * 1.8).toFixed(1));
      slPips = Number(slPips.toFixed(1));
      ruleHtml = `<span class="kw-inline">IF</span> MA5＜MA25＜MA75維持中に <b>${fmtPrice(entryPrice)}</b> 付近での反落/下抜け確認 → <span class="kw-inline">THEN</span> 順張り売り（利確目安 <b>+${tpPips}pips</b> / 損切り目安 <b>-${slPips}pips</b>）`;
    } else {
      const mid = (swingHigh + swingLow) / 2;
      const nearHigh = Math.abs(swingHigh - currentPrice) <= Math.abs(currentPrice - swingLow);
      entryLabel = nearHigh ? "上限逆張り売り目安" : "下限逆張り買い目安";
      entryPrice = nearHigh ? swingHigh : swingLow;
      const halfRangePips = Math.abs(entryPrice - mid) * 100;
      tpPips = Number(clampPips(halfRangePips, 10, 45).toFixed(1));
      slPips = Number(clampPips(tpPips * 0.7, 8, 30).toFixed(1));
      ruleHtml = `<span class="kw-inline">IF</span> レンジ上限 <b>${fmtPrice(swingHigh)}</b> / 下限 <b>${fmtPrice(swingLow)}</b> 到達後に反転 → <span class="kw-inline">THEN</span> 中心(${fmtPrice(mid)})向け押し目/戻り回転（利確 <b>+${tpPips}pips</b> / 損切り <b>-${slPips}pips</b>）`;
    }
  }

  // 非コアタイム（翌3:00〜9:00）は松井・楽天ともスプレッド拡大のため利確目安に上乗せ
  const spreadBuf = coreSpreadBuffer();
  if (spreadBuf > 0) {
    tpPips = Number((tpPips + spreadBuf).toFixed(1));
    if (ruleHtml) ruleHtml += ` <span class="algo-noncore">非コアタイム：スプレッド拡大分 +${spreadBuf}pips を利確目安に上乗せ</span>`;
  }

  return {
    regime,
    regimeCls,
    maOrderText,
    entryLabel,
    entryPrice,
    swingHigh,
    swingLow,
    tpPips,
    slPips,
    rr: (tpPips / slPips).toFixed(2),
    ruleHtml,
  };
}

function updateAlgoPanel(key, candles) {
  const panel = document.getElementById(`algo-${key}`);
  if (!panel) return;
  const sig = computeAlgoSignal(key, candles);
  const regEl = document.getElementById(`algo-regime-${key}`);
  if (regEl) {
    regEl.textContent = sig.regime;
    regEl.className = `algo-regime ${sig.regimeCls}`;
  }
  const maEl = document.getElementById(`algo-ma-${key}`);
  if (maEl) maEl.textContent = sig.maOrderText;
  const ruleEl = document.getElementById(`algo-rule-${key}`);
  if (ruleEl) ruleEl.innerHTML = sig.ruleHtml;
  const entryLblEl = document.getElementById(`algo-entry-lbl-${key}`);
  if (entryLblEl) entryLblEl.textContent = sig.entryLabel;
  const entryValEl = document.getElementById(`algo-entry-${key}`);
  if (entryValEl) entryValEl.textContent = fmtPrice(sig.entryPrice);
  const tpEl = document.getElementById(`algo-tp-${key}`);
  if (tpEl) tpEl.textContent = `+${sig.tpPips} pips (RR 1:${sig.rr})`;
  const slEl = document.getElementById(`algo-sl-${key}`);
  if (slEl) slEl.textContent = `-${sig.slPips} pips`;
  const swingEl = document.getElementById(`algo-swing-${key}`);
  if (swingEl) swingEl.textContent = `${fmtPrice(sig.swingLow)} – ${fmtPrice(sig.swingHigh)}`;
}

// ---------- チャートカード描画 ----------

function updatePairCardMetrics(pair) {
  const key = pair.key;
  const card = marketGridEl.querySelector(`.pair-card[data-key="${key}"]`);
  if (!card) return;
  const dot = card.querySelector(".live-dot");
  if (dot) dot.classList.toggle("on", Boolean(pair.live || state.lastPrice[key] != null));

  const price = state.lastPrice[key] ?? pair.price;
  const priceEl = document.getElementById(`price-${key}`);
  if (priceEl && price != null) priceEl.textContent = fmtPrice(price);

  const chgEl = card.querySelector(".chg");
  if (chgEl && price != null) {
    const baseClose = pair.prev_close || (pair.price - pair.change);
    const liveChg = baseClose ? price - baseClose : pair.change;
    const livePct = baseClose ? (liveChg / baseClose) * 100 : pair.change_pct;
    chgEl.textContent = `${liveChg >= 0 ? "+" : ""}${liveChg.toFixed(3)}（${livePct >= 0 ? "+" : ""}${livePct.toFixed(2)}%）`;
    chgEl.className = `chg ${liveChg >= 0 ? "up" : "down"}`;
  }

  const indEl = document.getElementById(`ind-${key}`);
  if (indEl && pair.indicators) {
    indEl.innerHTML = `
      <span>RSI <b>${pair.indicators.rsi}</b></span>
      <span>ATR <b>${fmtPrice(pair.indicators.atr)}</b></span>
      <span>ボラ倍率 <b>${pair.indicators.vol_ratio}x</b></span>
      <span>勢い <b>${pair.indicators.momentum}</b></span>
      <span>1時間値幅 <b>${fmtPrice(pair.indicators.hour_range)}</b></span>
      <span>推奨上限 <b>${pair.session_max_units ? pair.session_max_units.toLocaleString() + "通貨" : "--"}</b></span>
    `;
  }

  updateProMetrics(pair);
  const updatedEl = document.getElementById(`upd-${key}`);
  const updatedAt = pair.updated_at || state.market?.generated_at;
  if (updatedEl && updatedAt && updatedEl.textContent.endsWith("--:--:--")) {
    updatedEl.textContent = `最終更新 ${jstParts(new Date(updatedAt)).hms}`;
  }
}

function renderMarketShell() {
  const pairs = state.market?.pairs || [];
  if (!pairs.length) {
    marketGridEl.innerHTML = '<p class="empty">保存済みの相場データを読み込んでいます。</p>';
    return;
  }

  const existing = [...marketGridEl.querySelectorAll(".pair-card")].map((el) => el.dataset.key).sort().join(",");
  const wanted = pairs.map((p) => p.key).sort().join(",");
  if (existing === wanted && marketGridEl.querySelector(".pair-card")) {
    pairs.forEach(updatePairCardMetrics);
    return;
  }

  marketGridEl.innerHTML = pairs.map((pair) => `
    <article class="pair-card" data-key="${pair.key}">
      <header class="pair-head">
        <div class="pair-title">
          <span class="pair-flag" aria-hidden="true">${iconSvg("globe")}</span>
          <strong>${esc(pair.name)}</strong>
          <span class="pair-short">${esc(pair.short)}</span>
          <span class="live-dot ${pair.live ? "on" : ""}" title="${pair.live ? "リアルタイム配信中" : "履歴データ"}"></span>
        </div>
        <div class="pair-price">
          <span class="price" id="price-${pair.key}">${fmtPrice(state.lastPrice[pair.key] ?? pair.price)}</span>
          <span class="chg ${pair.change >= 0 ? "up" : "down"}">${pair.change >= 0 ? "+" : ""}${pair.change.toFixed(3)}（${pair.change_pct >= 0 ? "+" : ""}${pair.change_pct.toFixed(2)}%）</span>
          <span class="pair-upd" id="upd-${pair.key}">最終更新 ${pair.updated_at ? jstParts(new Date(pair.updated_at)).hms : "--:--:--"}</span>
        </div>
      </header>

      <div class="ind-row" id="ind-${pair.key}">
        <span>RSI <b>${pair.indicators.rsi}</b></span>
        <span>ATR <b>${fmtPrice(pair.indicators.atr)}</b></span>
        <span>ボラ倍率 <b>${pair.indicators.vol_ratio}x</b></span>
        <span>勢い <b>${pair.indicators.momentum}</b></span>
        <span>1時間値幅 <b>${fmtPrice(pair.indicators.hour_range)}</b></span>
        <span>推奨上限 <b>${pair.session_max_units ? pair.session_max_units.toLocaleString() + "通貨" : "--"}</b></span>
      </div>

      <!-- プロ仕様指標：キリ番接近距離 ＆ ADR値幅消化率メーター -->
      <div class="pro-metrics" id="pro-${pair.key}">
        <div class="pm-card pm-round">
          <div class="pm-head"><span class="pm-lbl">キリ番（0.50円刻み）接近距離</span><span class="pm-tag" id="roundtag-${pair.key}">5pips以内で自動アラート</span></div>
          <div class="pm-round-body" id="roundbody-${pair.key}"><span class="pm-near">計算中…</span></div>
        </div>
        <div class="pm-card pm-adr">
          <div class="pm-head"><span class="pm-lbl">ADR値幅消化率</span><span class="pm-adr-val" id="adrval-${pair.key}">--%</span></div>
          <div class="pm-adr-track"><i class="pm-adr-fill" id="adrfill-${pair.key}"></i></div>
          <span class="pm-adr-note" id="adrnote-${pair.key}">ADRデータ取得中…</span>
        </div>
      </div>

      <!-- FX攻略アルゴリズム（IF-THENルール）パネル -->
      <div class="algo-panel" id="algo-${pair.key}">
        <div class="algo-top">
          <span class="algo-regime is-range" id="algo-regime-${pair.key}">環境認識を算出中…</span>
          <span class="algo-ma-state" id="algo-ma-${pair.key}">MA5 -- / MA25 -- / MA75 --</span>
        </div>
        <div class="algo-rule" id="algo-rule-${pair.key}">チャートデータからIF-THEN実行ルールを算出しています。</div>
        <div class="algo-metrics">
          <div class="algo-metric">
            <span class="algo-lbl" id="algo-entry-lbl-${pair.key}">エントリー目安</span>
            <span class="algo-val is-gold" id="algo-entry-${pair.key}">--</span>
          </div>
          <div class="algo-metric">
            <span class="algo-lbl">利確目安 (TP)</span>
            <span class="algo-val is-tp" id="algo-tp-${pair.key}">--</span>
          </div>
          <div class="algo-metric">
            <span class="algo-lbl">損切り目安 (SL)</span>
            <span class="algo-val is-sl" id="algo-sl-${pair.key}">--</span>
          </div>
          <div class="algo-metric">
            <span class="algo-lbl">直近スイング安値–高値</span>
            <span class="algo-val" id="algo-swing-${pair.key}">--</span>
          </div>
        </div>
      </div>

      <div class="chart-toolbar" id="tfbar-${pair.key}">
        <div class="tf-group">
          ${TF_LIST.map((tf) => `<button type="button" class="tf-btn" data-tf="${tf.id}">${tf.label}</button>`).join("")}
        </div>
        <div class="ma-legend">
          <span><i class="ma-dot" style="background:#E8D08C"></i>MA5</span>
          <span><i class="ma-dot" style="background:#CBD5E1"></i>MA25</span>
          <span><i class="ma-dot" style="background:#8A96AB"></i>MA75</span>
        </div>
      </div>

      <div class="chart-wrap">
        <div class="chart" id="chart-${pair.key}"></div>
        <aside class="ohlc-panel" id="ohlc-${pair.key}">
          <div>
            <p class="ohlc-kicker">LIVE RATE · MID</p>
            <div class="ohlc-price" id="ohlc-price-${pair.key}">--</div>
          </div>
          <div class="quote-strip" role="group" aria-label="Bid・Mid・Ask・リアルタイムスプレッド">
            <div class="quote-cell quote-bid">
              <span class="quote-label">BID <small>売値</small></span>
              <strong id="quote-bid-${pair.key}">--</strong>
            </div>
            <div class="quote-cell quote-mid">
              <span class="quote-label">MID <small>中値</small></span>
              <strong id="quote-mid-${pair.key}">--</strong>
              <span class="quote-spread" id="quote-spread-${pair.key}">SP -- pips</span>
            </div>
            <div class="quote-cell quote-ask">
              <span class="quote-label">ASK <small>買値</small></span>
              <strong id="quote-ask-${pair.key}">--</strong>
            </div>
            <span class="quote-source" id="quote-source-${pair.key}">アプリ内参考推定</span>
          </div>
          <table>
            <tr><td>始値</td><td id="ohlc-o-${pair.key}">--</td></tr>
            <tr><td>高値</td><td id="ohlc-h-${pair.key}">--</td></tr>
            <tr><td>安値</td><td id="ohlc-l-${pair.key}">--</td></tr>
            <tr><td>終値</td><td id="ohlc-c-${pair.key}">--</td></tr>
            <tr><td>高安値差</td><td id="ohlc-range-${pair.key}">--</td></tr>
            <tr><td>終始値差</td><td id="ohlc-diff-${pair.key}">--</td></tr>
            <tr><td>MA5</td><td id="ohlc-ma5-${pair.key}">--</td></tr>
            <tr><td>MA25</td><td id="ohlc-ma25-${pair.key}">--</td></tr>
            <tr><td>MA75</td><td id="ohlc-ma75-${pair.key}">--</td></tr>
          </table>
        </aside>
      </div>
      <p class="chart-note" id="chart-note-${pair.key}">履歴を読み込み中…</p>
    </article>
  `).join("");

  pairs.forEach((pair) => {
    const st = CHARTS[pair.key];
    st.ohlcEl = document.getElementById(`ohlc-${pair.key}`);
    st.priceEl = document.getElementById(`price-${pair.key}`);
    st.ohlcPriceEl = document.getElementById(`ohlc-price-${pair.key}`);
    st.noteEl = document.getElementById(`chart-note-${pair.key}`);
    st.updEl = document.getElementById(`upd-${pair.key}`);
    document.querySelectorAll(`#tfbar-${pair.key} .tf-btn`).forEach((btn) => {
      btn.classList.toggle("is-on", btn.dataset.tf === st.tf);
      btn.addEventListener("click", () => setTimeframe(pair.key, btn.dataset.tf));
    });
    ensureChart(pair.key);
    loadHistory(pair.key, true);
    loadHourlyAnalysis(pair.key);
    updateProMetrics(pair);
  });

  applyMobileFocus(); // スマホモード時は選択中ペアのみ表示
}

function ensureChart(key) {
  const st = CHARTS[key];
  const el = document.getElementById(`chart-${key}`);
  if (!el || st.chart || typeof LightweightCharts === "undefined") return;

  const w = el.clientWidth || 520;
  const h = el.clientHeight || 430;
  st.chart = LightweightCharts.createChart(el, {
    width: w,
    height: h,
    layout: {
      backgroundColor: "#090E18",
      textColor: "#94A3B8",
      fontSize: 11,
    },
    grid: {
      vertLines: { color: "rgba(198, 170, 114, 0.06)" },
      horzLines: { color: "rgba(198, 170, 114, 0.06)" },
    },
    timeScale: {
      timeVisible: true,
      secondsVisible: false,
      borderColor: "rgba(198, 170, 114, 0.22)",
      rightOffset: 6,
    },
    rightPriceScale: {
      borderColor: "rgba(198, 170, 114, 0.22)",
      scaleMargins: { top: 0.12, bottom: 0.12 },
    },
    crosshair: {
      mode: LightweightCharts.CrosshairMode.Normal,
      vertLine: { color: "rgba(198, 170, 114, 0.35)", width: 1, style: 2 },
      horzLine: { color: "rgba(198, 170, 114, 0.35)", width: 1, style: 2 },
    },
    localization: {
      priceFormatter: (p) => Number(p).toFixed(3),
    },
  });

  st.series.candle = st.chart.addCandlestickSeries({
    upColor: UP_COLOR,
    downColor: DOWN_COLOR,
    borderUpColor: UP_COLOR,
    borderDownColor: DOWN_COLOR,
    wickUpColor: UP_COLOR,
    wickDownColor: DOWN_COLOR,
    priceFormat: { type: "price", precision: 3, minMove: 0.001 },
  });

  for (const span of [5, 25, 75]) {
    st.series[`ma${span}`] = st.chart.addLineSeries({
      color: MA_COLORS[span],
      lineWidth: 1.5,
      priceLineVisible: false,
      lastValueVisible: false,
      crosshairMarkerVisible: false,
      priceFormat: { type: "price", precision: 3, minMove: 0.001 },
    });
  }

  const tickFormatters = {
    Year: new Intl.DateTimeFormat("ja-JP", { timeZone: "Asia/Tokyo", year: "numeric" }),
    Month: new Intl.DateTimeFormat("ja-JP", { timeZone: "Asia/Tokyo", month: "numeric" }),
    DayOfMonth: new Intl.DateTimeFormat("ja-JP", { timeZone: "Asia/Tokyo", month: "numeric", day: "numeric" }),
    Time: new Intl.DateTimeFormat("ja-JP", {
      timeZone: "Asia/Tokyo", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
    }),
  };
  st.chart.applyOptions({
    timeScale: {
      tickMarkFormatter: (time, tickMarkType) => {
        const timestamp = typeof time === "number"
          ? time
          : Date.UTC(time.year, time.month - 1, time.day) / 1000;
        const formatter = tickFormatters[tickMarkType] || tickFormatters.Time;
        return formatter.format(new Date(timestamp * 1000));
      },
    },
  });

  // LightweightCharts v3.8.0 用 ResizeObserver
  if (typeof ResizeObserver !== "undefined") {
    st.resizeObserver = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const cw = Math.floor(entry.contentRect.width);
        const ch = Math.floor(entry.contentRect.height);
        if (cw > 0 && ch > 0 && st.chart) {
          st.chart.resize(cw, ch);
        }
      }
    });
    st.resizeObserver.observe(el);
  }
}

async function loadHistory(key, force = false) {
  const st = CHARTS[key];
  const tf = TF_LIST.find((t) => t.id === st.tf);
  if (!tf || st.loading) return;
  if (!force && Date.now() - st.histAt < 120000) {
    renderChartData(key, false);
    return;
  }
  st.loading = true;
  try {
    const url = SERVER_MODE
      ? `/api/history?symbol=${key}&interval=${tf.iv}`
      : staticData(`history-${key}-${tf.iv}.json`);
    const data = await loadJson(url, `history-${key}-${tf.iv}.json`);
    let candles = Array.isArray(data.candles) ? data.candles.filter((candle) => {
      const values = [candle.time, candle.open, candle.high, candle.low, candle.close].map(Number);
      return values.every(Number.isFinite)
        && values[0] > 0
        && values[0] <= Date.now() / 1000 + 60
        && values[1] > 0
        && values[2] >= Math.max(values[1], values[3], values[4])
        && values[3] <= Math.min(values[1], values[2], values[4]);
    }) : [];
    // 日足・週足・月足・4時間足すべてタイムスタンプバケットを正規化
    candles = aggregateBars(candles, tf.id);
    st.candles = candles.slice(-600);
    st.histAt = Date.now();
    st.fullReset = true;
  } catch {
    if (!st.candles.length) {
      const price = state.lastPrice[key] ?? pairMeta(key).price;
      if (Number.isFinite(Number(price))) {
        const time = Math.floor(Date.now() / 60_000) * 60;
        st.candles = [{ time, open: price, high: price, low: price, close: price }];
      }
    }
  } finally {
    st.loading = false;
    renderChartData(key, true);
  }
}

function buildHourlyCandles(key) {
  const history = HOURLY_ANALYSIS[key].candles;
  const merged = new Map(history.map((c) => [c.time, { ...c }]));
  const historyLast = history.length ? history[history.length - 1].time : 0;
  for (const candle of aggregateBars(CHARTS[key].live1m, "60m")) {
    const existing = merged.get(candle.time);
    if (existing) {
      merged.set(candle.time, {
        ...existing,
        high: Math.max(existing.high, candle.high),
        low: Math.min(existing.low, candle.low),
        close: candle.close,
      });
    } else if (candle.time >= historyLast) {
      merged.set(candle.time, { ...candle });
    }
  }
  return [...merged.values()].sort((a, b) => a.time - b.time).slice(-600);
}

function updateHourlyAnalysis(key) {
  const hourly = HOURLY_ANALYSIS[key];
  hourly.snapshot = calculateTechnicalSnapshot(
    buildHourlyCandles(key),
    state.lastPrice[key] ?? pairMeta(key).price,
  );
}

async function loadHourlyAnalysis(key, force = false) {
  const hourly = HOURLY_ANALYSIS[key];
  if (!hourly) return;
  if (hourly.pending) return hourly.pending;
  if (!force && Date.now() - hourly.histAt < 120000) {
    updateHourlyAnalysis(key);
    return;
  }
  hourly.loading = true;
  hourly.error = null;
  hourly.pending = (async () => {
    try {
      const url = SERVER_MODE
        ? `/api/history?symbol=${key}&interval=60m`
        : staticData(`history-${key}-60m.json`);
      const data = await loadJson(url, `history-${key}-60m.json`);
      hourly.candles = aggregateBars(data.candles || [], "60m").slice(-600);
      hourly.histAt = Date.now();
      updateHourlyAnalysis(key);
    } catch (error) {
      hourly.error = error.message || "1時間足データを取得できません";
      updateHourlyAnalysis(key);
    } finally {
      hourly.loading = false;
      hourly.pending = null;
    }
  })();
  return hourly.pending;
}

function setTimeframe(key, tfId) {
  const st = CHARTS[key];
  if (st.tf === tfId) return;
  st.tf = tfId;
  st.fullReset = true;
  try { localStorage.setItem(tfStoreKey(key), tfId); } catch { /* noop */ }
  document.querySelectorAll(`#tfbar-${key} .tf-btn`).forEach((b) => b.classList.toggle("is-on", b.dataset.tf === tfId));
  loadHistory(key, true);
}

function buildDisplayCandles(st) {
  const tf = TF_LIST.find((t) => t.id === st.tf);
  const liveAgg = aggregateBars(st.live1m, tf.id);
  const merged = new Map();
  for (const c of st.candles) merged.set(c.time, { ...c });
  const histLast = st.candles.length ? st.candles[st.candles.length - 1].time : 0;

  for (const c of liveAgg) {
    const existing = merged.get(c.time);
    if (existing) {
      merged.set(c.time, {
        time: c.time,
        open: existing.open,
        high: Math.max(existing.high, c.high),
        low: Math.min(existing.low, c.low),
        close: c.close,
        volume: (existing.volume || 0) + (c.volume || 0),
      });
    } else if (c.time >= histLast) {
      merged.set(c.time, { ...c });
    }
  }

  const out = [...merged.values()].sort((a, b) => a.time - b.time).slice(-600);
  // 現在価格が確定している場合、最新バーの終値・高安も即座に揃える
  return out;
}

let renderFrame = null;
function scheduleRender(key, forceFull = false) {
  const st = CHARTS[key];
  if (!st) return;
  st.dirty = true;
  if (forceFull) st.fullReset = true;
  if (renderFrame !== null) return;
  renderFrame = requestAnimationFrame(() => {
    renderFrame = null;
    for (const k of Object.keys(CHARTS)) {
      if (CHARTS[k].dirty) {
        CHARTS[k].dirty = false;
        renderChartData(k, CHARTS[k].fullReset);
        CHARTS[k].fullReset = false;
      }
    }
  });
}

function renderChartData(key, fullReset = false) {
  const st = CHARTS[key];
  if (!st.chart || !st.series.candle) return;

  const rawCandles = buildDisplayCandles(st);
  if (!rawCandles.length) return;

  const candles = rawCandles.map((c) => ({
    time: c.time,
    open: c.open,
    high: c.high,
    low: c.low,
    close: c.close,
  }));
  const closes = candles.map((c) => c.close);

  const needFullSet = fullReset || st.lastRenderedLen === 0 || Math.abs(candles.length - st.lastRenderedLen) > 2;
  if (needFullSet) {
    st.series.candle.setData(candles);
    for (const span of [5, 25, 75]) {
      const vals = sma(closes, span);
      st.series[`ma${span}`].setData(
        candles.map((c, i) => ({ time: c.time, value: vals[i] })).filter((d) => d.value != null),
      );
    }
    st.chart.timeScale().scrollToRealTime();
  } else {
    const last = candles[candles.length - 1];
    st.series.candle.update(last);
    for (const span of [5, 25, 75]) {
      const vals = sma(closes, span);
      const val = vals[vals.length - 1];
      if (val != null) {
        st.series[`ma${span}`].update({ time: last.time, value: val });
      }
    }
  }
  st.lastRenderedLen = candles.length;

  updateOhlc(key, candles);
  updateAlgoPanel(key, candles);

  if (st.noteEl) {
    const tf = TF_LIST.find((t) => t.id === st.tf);
    const tfName = tf.label.endsWith("足") ? tf.label : `${tf.label}足`;
    const updatedClock = jstParts().clock;
    const liveStatus = state.directConnected || state.streamConnected ? "リアルタイム更新中" : "リアルタイム待機";
    st.noteEl.textContent = `${tfName} ・ ${candles.length}本表示 ・ ${liveStatus} ・ 最終更新 ${updatedClock}`;
  }
}

function updateOhlc(key, candles) {
  const st = CHARTS[key];
  if (!st.ohlcEl || !candles.length) return;
  const last = candles[candles.length - 1];
  const price = state.lastPrice[key] ?? pairMeta(key).price ?? last.close;

  const set = (id, text, cls) => {
    const node = document.getElementById(`${id}-${key}`);
    if (!node) return;
    node.textContent = text;
    if (cls) {
      // フラッシュクラスを消さずに色クラスを更新
      node.classList.remove("up", "down");
      node.classList.add(cls);
    }
  };

  renderQuotePanel(key);
  set("ohlc-price", fmtPrice(price), price >= last.open ? "up" : "down");
  set("ohlc-o", fmtPrice(last.open));
  set("ohlc-h", fmtPrice(last.high));
  set("ohlc-l", fmtPrice(last.low));
  set("ohlc-c", fmtPrice(last.close));

  const pips = (v) => (v * 100).toFixed(1);
  set("ohlc-range", `${pips(last.high - last.low)} pips`);
  const diff = last.close - last.open;
  set("ohlc-diff", `${diff >= 0 ? "+" : ""}${pips(diff)} pips`, diff >= 0 ? "up" : "down");

  const closes = candles.map((c) => c.close);
  for (const span of [5, 25, 75]) {
    const vals = sma(closes, span);
    set(`ohlc-ma${span}`, vals[vals.length - 1] != null ? fmtPrice(vals[vals.length - 1]) : "--");
  }

  // ペアヘッダーの現在値＆前比もリアルタイム同期
  const meta = pairMeta(key);
  if (st.priceEl && price != null) {
    st.priceEl.textContent = fmtPrice(price);
    const chgEl = st.priceEl.parentElement?.querySelector(".chg");
    const baseClose = meta.prev_close || (meta.price != null && meta.change != null ? meta.price - meta.change : null);
    if (chgEl && baseClose) {
      const liveChg = price - baseClose;
      const livePct = (liveChg / baseClose) * 100;
      chgEl.textContent = `${liveChg >= 0 ? "+" : ""}${liveChg.toFixed(3)}（${livePct >= 0 ? "+" : ""}${livePct.toFixed(2)}%）`;
      chgEl.className = `chg ${liveChg >= 0 ? "up" : "down"}`;
    }
  }
}

// ---------- SSEリアルタイム受信＋1.5秒フォールバック保証 ----------

let eventSource = null;
function connectStream() {
  if (!SERVER_MODE) return; // 静的ホスティング時はサーバーSSEを使わず直結フィードのみで動作
  if (eventSource) eventSource.close();
  eventSource = new EventSource("/api/stream");
  eventSource.onopen = () => updateStreamStatus(true);
  eventSource.onmessage = (ev) => {
    state.lastStreamAt = Date.now();
    let msg;
    try { msg = JSON.parse(ev.data); } catch { return; }

    if (msg.type === "snapshot") {
      updateStreamStatus(Boolean(msg.connected ?? true));
      for (const [key, info] of Object.entries(msg.symbols || {})) {
        const st = CHARTS[key];
        if (!st) continue;
        st.live1m = new Map((info.bars1m || []).map((b) => [b[0], b]));
        if (info.price != null && !state.directConnected) applyIncomingPrice(key, info.price, null);
        scheduleRender(key, false);
      }
    } else if (msg.type === "bar") {
      updateStreamStatus(true);
      if (state.directConnected) return; // 直結フィードを優先
      const st = CHARTS[msg.sym];
      if (!st || !msg.bar) return;
      applyIncomingPrice(msg.sym, msg.price ?? msg.bar[4], msg.bar);
    } else if (msg.type === "tick") {
      updateStreamStatus(true);
      if (state.directConnected) return; // 直結フィードを優先
      applyIncomingPrice(msg.sym, msg.price, msg.bar || null);
    } else if (msg.type === "pulse") {
      updateStreamStatus(Boolean(msg.connected ?? true));
      if (state.directConnected) return; // 直結フィードを優先
      for (const [key, info] of Object.entries(msg.symbols || {})) {
        if (info?.price != null) {
          applyIncomingPrice(key, info.price, info.bar || null);
        }
      }
    }
  };
  eventSource.onerror = () => {
    updateStreamStatus(false);
  };
}

// SSEが一時的に途切れても1.5秒以内に確実に /api/quote から補完する
async function fallbackQuotePoll() {
  if (!SERVER_MODE) return; // 静的ホスティング時はサーバー補完を使わない（直結フィードを優先）
  if (state.directConnected) return; // 直結フィード稼働中はサーバー取得を停止
  if (Date.now() - state.lastStreamAt < 2500) return;
  try {
    const res = await fetch("/api/quote", { cache: "no-store" });
    if (!res.ok) return;
    const snap = await res.json();
    updateStreamStatus(Boolean(snap.connected));
    for (const [key, info] of Object.entries(snap.symbols || {})) {
      const lastBar = info.bars1m?.length ? info.bars1m[info.bars1m.length - 1] : null;
      if (info.price != null) applyIncomingPrice(key, info.price, lastBar);
    }
  } catch {
    // 次回再試行
  }
}

// ---------- ブラウザ直結リアルタイムフィード（サーバー非経由） ----------

function startDirectFeed() {
  if (!window.FXDirect) return;
  window.FXDirect.start({
    onPrice: (key, price) => {
      if (!CHARTS[key]) return;
      applyIncomingPrice(key, price, null);
    },
    onStatus: (connected) => {
      state.directConnected = connected;
      refreshStreamBadge();
    },
  });
}

// ---------- 実戦アラート：重要指標カウントダウン＋スプレッド警戒 ----------

// 現在時刻から先24時間以内（翌日早朝00:00〜06:00の米FOMC・政策金利・CPI等を含む）の
// 最も近い高インパクト指標を返す。
function within24h(t, nowMs) {
  return t > nowMs && t <= nowMs + 24 * 60 * 60 * 1000;
}

function nextHighImpactEvent() {
  const events = state.payload?.events || [];
  const nowMs = Date.now();
  let best = null;
  for (const event of events) {
    if (event.all_day || event.impact !== "high") continue;
    const t = new Date(event.datetime_jst).getTime();
    if (Number.isNaN(t) || !within24h(t, nowMs)) continue;
    if (!best || t < best.t) best = { t, event };
  }
  return best;
}

// 「最大級イベント」判定キーワード（FOMC・政策金利・CPI・雇用統計など）
function majorRank(event) {
  if (!isTopTierScheduleEvent(event)) return 0;
  const title = event.title || "";
  if (/FOMC|Federal Funds|Fed Funds|Federal Open/i.test(title)) return 100;
  if (/Rate Statement|Official Cash Rate|Interest Rate|Rate Decision|Overnight Rate|Bank Rate|Policy Rate|Cash Rate|政策金利/i.test(title)) return 95;
  if (/CPI|Consumer Price|消費者物価/i.test(title)) return 90;
  return 85;
}

// 24時間以内で「最大級」のイベント（FOMC・政策金利・CPI等）を返す。
function nextMajorEvent() {
  const events = state.payload?.events || [];
  const nowMs = Date.now();
  let best = null;
  for (const event of events) {
    if (event.all_day) continue;
    const t = new Date(event.datetime_jst).getTime();
    if (Number.isNaN(t) || !within24h(t, nowMs)) continue;
    const rank = majorRank(event);
    if (rank < 80) continue; // 最大級のみを対象
    if (!best || rank > best.rank || (rank === best.rank && t < best.t)) best = { t, event, rank };
  }
  return best;
}

function fmtCountdown(ms) {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = String(Math.floor(total / 3600)).padStart(2, "0");
  const m = String(Math.floor((total % 3600) / 60)).padStart(2, "0");
  const s = String(total % 60).padStart(2, "0");
  return `${h}:${m}:${s}`;
}

function spreadRiskActive() {
  const now = jstParts();
  const minute = now.hour * 60 + now.minute;
  if (minute >= 6 * 60 && minute < 7 * 60 + 30) return true; // 早朝 06:00–07:30
  const events = state.payload?.events || [];
  const nowMs = Date.now();
  for (const event of events) {
    if (event.all_day || event.impact !== "high") continue;
    const t = new Date(event.datetime_jst).getTime();
    if (Number.isNaN(t)) continue;
    if (Math.abs(t - nowMs) <= 5 * 60 * 1000) return true; // 重要指標の前後5分
  }
  return false;
}

function tickAlerts() {
  // 24時間以内の最大級イベント（FOMC・政策金利・CPI等）を併記して見逃しをゼロにする
  const major = nextMajorEvent();
  if (cdMajorEl) {
    if (major) {
      const mname = eventDisplayName(major.event);
      cdMajorEl.hidden = false;
      cdMajorEl.innerHTML = `${iconSvg("spark")} 高ボラ警戒：<b>${esc(mname)}</b>（あと ${fmtCountdown(major.t - Date.now())} / ${esc(fmtJstHm(major.t))}）`;
    } else {
      cdMajorEl.hidden = true;
      cdMajorEl.textContent = "";
    }
  }
  // ロンドンフィックス30分前〜：専用の警戒モードを最優先で表示
  const fix = nextLondonFix();
  const fixRemain = fix ? fix.t - Date.now() : Infinity;
  if (fixRemain > 0 && fixRemain <= 30 * 60 * 1000) {
    countdownEl.classList.add("is-london");
    countdownEl.classList.remove("is-soon", "is-notice");
    countdownEl.classList.add("is-major");
    cdLabelEl.textContent = "（ロンドンフィックス｜ポンド/円 急変・大荒れ警戒）まで";
    cdTimeEl.textContent = fmtCountdown(fixRemain);
    countdownEl.querySelector(".cd-kicker").innerHTML = `${iconSvg("spark")} ロンドンフィックス警戒`;
    if (fixRemain <= 15 * 60 * 1000) {
      fireAlert({
        kind: "indicator",
        key: `londonfix:${fix.t}`,
        cooldownMs: 60 * 60 * 1000, // フィックス1回につき1度だけ通知
        icon: "spark",
        title: "ロンドンフィックスまであと15分",
        message: "ポンド/円 急変・大荒れ警戒",
        notifyTitle: "ロンドンフィックス警戒",
      });
    }
  } else {
    countdownEl.classList.remove("is-london");
    countdownEl.querySelector(".cd-kicker").textContent = "次の指標";
    const best = nextHighImpactEvent();
    if (best) {
      const remain = best.t - Date.now();
      const topTier = isTopTierScheduleEvent(best.event);
      const name = eventDisplayName(best.event);
      countdownEl.querySelector(".cd-kicker").innerHTML = `${iconSvg(topTier ? "spark" : "pulse")} ${topTier ? "高ボラ警戒" : "次の注目指標"}`;
      cdLabelEl.textContent = `（${name}）まで`;
      cdTimeEl.textContent = fmtCountdown(remain);
      countdownEl.classList.toggle("is-soon", remain <= 15 * 60 * 1000);
      countdownEl.classList.toggle("is-major", topTier);
      countdownEl.classList.toggle("is-notice", !topTier);
    } else {
      cdLabelEl.textContent = "（対象期間内に高インパクト指標の予定なし）";
      cdTimeEl.textContent = "";
      countdownEl.classList.remove("is-soon");
      countdownEl.classList.remove("is-major", "is-notice");
    }
  }
  spreadWarnEl.hidden = !spreadRiskActive();
  updateSlimSummary();
}

// ---------- 緊急アラート：急変動・トレンド・指標直前 ----------

const ALERT_COOLDOWN_MS = 10 * 60 * 1000; // 同一シグナルの再通知防止（10分）
const SURGE_WINDOW_MS = 5 * 60 * 1000;    // 急変動の監視窓（直近5分）
const ALERT_PAIRS = {
  nzdjpy: { name: "NZドル/円", surgePips: 15 },
  gbpjpy: { name: "ポンド/円", surgePips: 30 },
};

const priceHist = { nzdjpy: [], gbpjpy: [] }; // {t, p} のローリング履歴
const alertState = {
  enabled: true,
  lastFired: {},   // シグナルキー -> 最終発報時刻
  lastRegime: {},  // ペア -> 'bull' | 'bear' | 'range'
};

function recordPriceSample(key, price) {
  const arr = priceHist[key];
  if (!arr) return;
  const now = Date.now();
  const last = arr[arr.length - 1];
  if (last && now - last.t < 350 && last.p === price) return; // 同一値の連投を抑制
  arr.push({ t: now, p: price });
  const cutoff = now - SURGE_WINDOW_MS - 60000;
  while (arr.length && arr[0].t < cutoff) arr.shift();
}

// 【1】急変動（暴落・急騰）検知：直近5分の値幅がしきい値以上
function detectSurge(key) {
  const cfg = ALERT_PAIRS[key];
  const arr = priceHist[key];
  if (!cfg || !arr || arr.length < 4) return null;
  const cutoff = Date.now() - SURGE_WINDOW_MS;
  const win = arr.filter((s) => s.t >= cutoff);
  if (win.length < 4) return null;
  let min = win[0];
  let max = win[0];
  for (const s of win) {
    if (s.p < min.p) min = s;
    if (s.p > max.p) max = s;
  }
  const swingPips = (max.p - min.p) * 100;
  const threshold = Number(alertConfig[key]) || cfg.surgePips;
  if (swingPips < threshold) return null;
  const up = max.t >= min.t; // 直近側の極値が高値 → 急騰、安値 → 急落
  return { dir: up ? "急騰" : "急落", pips: up ? swingPips : -swingPips };
}

// 【2】トレンド発生：表示中チャートのMA5/25/75パーフェクトオーダー切替
function detectTrend(key) {
  const cfg = ALERT_PAIRS[key];
  const st = CHARTS[key];
  if (!cfg || !st) return null;
  const candles = buildDisplayCandles(st);
  if (candles.length < 30) return null;
  const sig = computeAlgoSignal(key, candles);
  const stateName = sig.regimeCls === "is-bull" ? "bull" : sig.regimeCls === "is-bear" ? "bear" : "range";
  const prev = alertState.lastRegime[key];
  alertState.lastRegime[key] = stateName; // OFF時も基準を更新しておく
  if (prev == null || stateName === prev || stateName === "range") return null;
  const label = stateName === "bull"
    ? "上昇パーフェクトオーダー発生・順張り買いチャンス"
    : "下降パーフェクトオーダー発生・順張り売りチャンス";
  return { label };
}

// 【3】指標直前：重要指標の15分前・5分前・1分前
function detectIndicator() {
  const best = nextHighImpactEvent();
  if (!best) return null;
  const minutes = (best.t - Date.now()) / 60000;
  for (const m of [15, 5, 1]) {
    if (minutes <= m && minutes > m - 1) {
      const id = best.event.id || `${best.event.country_name || ""}${best.event.title || ""}`;
      return { key: `ind:${id}:${m}`, event: best.event, minutes: m };
    }
  }
  return null;
}

function fireAlert(sig) {
  if (!alertState.enabled) return; // OFF時はクールダウンを消費しない
  const now = Date.now();
  const cooldown = sig.cooldownMs || ALERT_COOLDOWN_MS;
  if (alertState.lastFired[sig.key] && now - alertState.lastFired[sig.key] < cooldown) return;
  alertState.lastFired[sig.key] = now;
  pushTicker(sig);
  if (SERVER_MODE) {
    // ローカル実行：バックエンド経由でmacOS通知（音付き）を出す
    fetch("/api/notify", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title: sig.notifyTitle, message: sig.message || "" }),
    }).catch(() => { /* 通知失敗は無視 */ });
  } else {
    // 静的ホスティング（GitHub Pages等）：ブラウザ通知＋ビープ音で通知する
    webNotify(sig.notifyTitle, sig.message || "");
  }
}

// ---------- ブラウザ通知（サーバーが無い環境でのフォールバック） ----------

let _audioCtx = null;
function beep() {
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    _audioCtx = _audioCtx || new Ctx();
    const ctx = _audioCtx;
    if (ctx.state === "suspended") ctx.resume();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.value = 880;
    gain.gain.value = 0.05;
    osc.connect(gain).connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.18);
  } catch { /* 音が出せない環境では無視 */ }
}

function webNotify(title, message) {
  beep();
  try {
    if ("Notification" in window && window.Notification && Notification.permission === "granted") {
      const note = new Notification(title || "FXモニター", { body: message || "", tag: "fx-monitor", silent: true });
      note.onclick = () => { try { window.focus(); note.close(); } catch { /* noop */ } };
    }
  } catch { /* 通知非対応環境では無視 */ }
}

function ensureNotifyPermission() {
  if (SERVER_MODE) return;
  try {
    if ("Notification" in window && Notification.permission === "default") Notification.requestPermission();
  } catch { /* noop */ }
}

function pushTicker(sig) {
  if (!urgentTickerEl) return;
  urgentTickerEl.hidden = false;
  const item = document.createElement("div");
  item.className = `ut-item ut-${sig.kind}`;
  item.innerHTML =
    `<span class="ut-icon">${iconSvg(sig.icon)}</span>` +
    `<span class="ut-text"><b>${esc(sig.title)}</b>${sig.message ? `<span class="ut-msg"> ${esc(sig.message)}</span>` : ""}</span>` +
    `<span class="ut-time">${jstParts().hms}</span>`;
  urgentTickerEl.prepend(item);
  while (urgentTickerEl.children.length > 6) urgentTickerEl.lastElementChild.remove();
  requestAnimationFrame(() => item.classList.add("ut-blink"));
  setTimeout(() => item.classList.remove("ut-blink"), 6000);
}

function scanAlerts() {
  for (const key of Object.keys(ALERT_PAIRS)) {
    const cfg = ALERT_PAIRS[key];
    const surge = detectSurge(key);
    if (surge) {
      fireAlert({
        kind: "surge",
        key: `surge:${key}`,
        icon: "alert",
        title: `${cfg.name} ${surge.dir}中！`,
        message: `${surge.pips >= 0 ? "+" : ""}${surge.pips.toFixed(0)}pips（直近5分）`,
        notifyTitle: `${cfg.name} ${surge.dir}中！`,
      });
    }
    const trend = detectTrend(key);
    if (trend) {
      fireAlert({
        kind: "notice",
        key: `trend:${key}`,
        icon: "pulse",
        title: `トレンド発生｜${cfg.name} ${trend.label}`,
        message: "順張りエントリー好機",
        notifyTitle: `トレンド発生｜${cfg.name}`,
      });
    }
    const round = detectRoundNumber(key);
    if (round) {
      fireAlert({
        kind: "round",
        key: `round:${key}:${round.level.toFixed(3)}`,
        icon: "target",
        title: `${cfg.name} キリ番接近`,
        message: `${round.level.toFixed(3)}のキリ番まであと${Math.round(round.pips)}pips（反発・突破警戒）`,
        notifyTitle: `${cfg.name} キリ番接近`,
      });
    }
  }
  const ind = detectIndicator();
  if (ind) {
    const name = eventDisplayName(ind.event);
    const topTier = isTopTierScheduleEvent(ind.event);
    fireAlert({
      kind: topTier ? "indicator-major" : "notice",
      key: ind.key,
      icon: topTier ? "spark" : "pulse",
      title: `まもなく${topTier ? "高ボラ指標" : "注目指標"}（${ind.minutes}分前）`,
      message: `${name} 発表前後の値動きに警戒`,
      notifyTitle: `${topTier ? "高ボラ指標" : "注目指標"} ${ind.minutes}分前`,
    });
  }
}

function initNotifyToggle() {
  let saved = null;
  try { saved = localStorage.getItem("fx-notify-enabled"); } catch { /* noop */ }
  alertState.enabled = saved == null ? true : saved === "1";
  const apply = () => {
    if (notifToggleEl) notifToggleEl.checked = alertState.enabled;
    if (notifToggleWrapEl) notifToggleWrapEl.classList.toggle("is-on", alertState.enabled);
    if (notifToggleLabelEl) notifToggleLabelEl.textContent = alertState.enabled ? "通知 ON" : "通知 OFF";
  };
  apply();
  if (notifToggleEl) {
    notifToggleEl.addEventListener("change", () => {
      alertState.enabled = notifToggleEl.checked;
      try { localStorage.setItem("fx-notify-enabled", alertState.enabled ? "1" : "0"); } catch { /* noop */ }
      if (alertState.enabled) ensureNotifyPermission();
      apply();
    });
  }
}

// ---------- リアルタイム通貨強弱（GBP / NZD / JPY） ----------

const STRENGTH_CAP_MIN = 0.15; // バー表示スケールの下限（%）

function priceMinutesAgo(key, minutes) {
  const st = CHARTS[key];
  if (!st || !st.live1m.size) return null;
  const target = Math.floor(Date.now() / 1000) - minutes * 60;
  let best = null;
  let bestDiff = Infinity;
  for (const [ts, bar] of st.live1m) {
    const diff = Math.abs(ts - target);
    if (diff < bestDiff) { bestDiff = diff; best = bar; }
  }
  if (!best || bestDiff > 20 * 60) return null; // 20分以上ズレたサンプルは不採用
  return best[4];
}

function pairDayChangePct(key) {
  const p = pairMeta(key);
  const price = state.lastPrice[key] ?? p.price;
  const base = p.prev_close || (p.price != null && p.change != null ? p.price - p.change : null);
  if (price == null || !base) return null;
  return ((price - base) / base) * 100;
}

function pairHourChangePct(key) {
  const price = state.lastPrice[key] ?? pairMeta(key).price;
  if (price == null) return null;
  let old = priceMinutesAgo(key, 60);
  if (old == null) {
    // live1m履歴が浅い場合は価格サンプルのローリング履歴から近似する（"--"を出さない）
    const arr = priceHist[key];
    if (arr && arr.length) {
      const target = Date.now() - 60 * 60 * 1000;
      let best = null;
      let bestDiff = Infinity;
      for (const s of arr) {
        const diff = Math.abs(s.t - target);
        if (diff < bestDiff) { bestDiff = diff; best = s; }
      }
      if (best) old = best.p;
    }
  }
  if (old == null) return null;
  return ((price - old) / old) * 100;
}

// GBP/JPY と NZD/JPY の変化率から 3通貨の相対強弱を逆算（合計≒0の制約）
function solveStrength(a, b) {
  if (a == null || b == null) return null;
  return { GBP: (2 * a - b) / 3, NZD: (2 * b - a) / 3, JPY: -(a + b) / 3 };
}

function combinedStrength() {
  const day = solveStrength(pairDayChangePct("gbpjpy"), pairDayChangePct("nzdjpy"));
  const hour = solveStrength(pairHourChangePct("gbpjpy"), pairHourChangePct("nzdjpy"));
  if (!day && !hour) return null;
  const scores = {};
  for (const k of ["GBP", "NZD", "JPY"]) {
    const d = day ? day[k] : null;
    const h = hour ? hour[k] : null;
    scores[k] = d != null && h != null ? d * 0.4 + h * 0.6 : (d != null ? d : h);
  }
  return { scores, day, hour };
}

function strengthVerdict(s) {
  const { GBP: g, NZD: n, JPY: j } = s;
  const weakest = j <= g && j <= n;
  const strongest = j >= g && j >= n;
  if (weakest && g > 0 && n > 0) return "円全面安＝両方買い優位";
  if (strongest && g < 0 && n < 0) return "円全面高＝両通貨売り（円買い）優位";
  if (weakest) return "円安主導＝円売りクロスが優勢";
  if (strongest) return "円買い優勢＝上値は重い";
  if (g >= n && g > j) return "ポンド単独高騰＝ポンド/円一点集中が優位";
  if (n > g && n > j) return "NZドル主導＝NZドル/円が主役";
  return "方向感なし＝レンジ回転が有効";
}

function fmtSignedPct(v) {
  return `${v >= 0 ? "+" : ""}${v.toFixed(2)}%`;
}

function renderStrength() {
  if (!strengthBarEl || !sbChipsEl) return;
  const data = combinedStrength();
  if (!data) return;
  const s = data.scores;
  const keys = ["GBP", "NZD", "JPY"];
  const maxAbs = Math.max(STRENGTH_CAP_MIN, ...keys.map((k) => Math.abs(s[k])));
  const ordered = [...keys].sort((x, y) => s[y] - s[x]);
  sbChipsEl.innerHTML = keys.map((k) => {
    const v = s[k];
    const rank = ordered.indexOf(k);
    const state = rank === 0 ? ["最強", "is-best"] : rank === keys.length - 1 ? ["最弱", "is-worst"] : ["中立", "is-mid"];
    const dir = v >= 0 ? "up" : "down";
    const width = Math.min(50, (Math.abs(v) / maxAbs) * 50).toFixed(1);
    return `<span class="sb-chip ${state[1]}">
      <b>${k}</b><em class="sb-rank">${state[0]}</em>
      <span class="sb-mini"><i class="sb-fill ${dir}" style="width:${width}%"></i></span>
      <strong class="sb-val ${dir}">${fmtSignedPct(v)}</strong>
    </span>`;
  }).join("");
  if (sbVerdictEl) sbVerdictEl.textContent = strengthVerdict(s);
  updateSlimSummary();
}

// ---------- ロンドンフィックス（16:00 London）特別警戒 ----------

let _londonFmt = null;

function londonOffsetHours(date = new Date()) {
  try {
    if (!_londonFmt) {
      _londonFmt = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", timeZoneName: "shortOffset" });
    }
    const tz = _londonFmt.formatToParts(date).find((p) => p.type === "timeZoneName")?.value || "GMT";
    const m = /GMT([+-]\d+)/.exec(tz);
    return m ? Number(m[1]) : 0;
  } catch {
    return 0;
  }
}

// JSTの壁時計時刻 → UTCエポックms（JSTは常にUTC+9固定）
function jstWallToMs(year, month, day, hour, minute = 0) {
  return Date.UTC(Number(year), Number(month) - 1, Number(day), hour, minute) - 9 * 3600 * 1000;
}

function nextLondonFix(now = new Date()) {
  for (let add = 0; add <= 2; add++) {
    const probe = new Date(now.getTime() + add * 86400000);
    const offset = londonOffsetHours(probe); // 0=冬時間 / 1=夏時間
    const jstHour = (((25 - offset) % 24) + 24) % 24; // 冬=01:00, 夏=00:00（JST）
    const jp = jstParts(probe);
    const t = jstWallToMs(jp.year, jp.month, jp.day, jstHour);
    if (t > now.getTime() + 1000) return { t, jstHour, offset };
  }
  return null;
}

// ---------- 使用口座モード（松井証券FX / 楽天FX / 2社併用）＆2社固有の警戒 ----------

const ACCOUNT_LABELS = { matsui: "松井証券FX", rakuten: "楽天FX", both: "2社併用" };

// 非コアタイム（翌3:00〜9:00）に上乗せするスプレッド拡大分（pips）
const NONCORE_SPREAD_PIPS = 8;

function accountLabel(mode = state.account) {
  return ACCOUNT_LABELS[mode] || "2社併用";
}

function initAccountToggle() {
  let saved = null;
  try { saved = localStorage.getItem("fx-account-mode"); } catch { /* noop */ }
  if (saved && ACCOUNT_LABELS[saved]) state.account = saved;
  const btns = accountBarEl ? [...accountBarEl.querySelectorAll(".ab-btn")] : [];
  const apply = () => btns.forEach((b) => b.classList.toggle("is-on", b.dataset.account === state.account));
  apply();
  btns.forEach((b) => b.addEventListener("click", () => {
    state.account = b.dataset.account;
    try { localStorage.setItem("fx-account-mode", state.account); } catch { /* noop */ }
    apply();
    refreshEstimatedQuotes();
    tickAccountBar();
  }));
}

function refreshEstimatedQuotes() {
  for (const key of ["nzdjpy", "gbpjpy"]) {
    const current = state.quotes[key];
    if (!current) continue;
    state.quotes[key] = makeQuote(key, current.mid);
    renderQuotePanel(key);
  }
}

// コアタイム：9:00〜翌3:00（両社ともスプレッド縮小）。非コア：翌3:00〜9:00（拡大）
function isCoreTime(now = new Date()) {
  const jp = jstParts(now);
  const m = jp.hour * 60 + jp.minute;
  return m >= 9 * 60 || m < 3 * 60;
}

function coreSpreadBuffer(now = new Date()) {
  return isCoreTime(now) ? 0 : NONCORE_SPREAD_PIPS;
}

function fmtJstHm(ms) {
  const jp = jstParts(new Date(ms));
  return `${String(jp.hour).padStart(2, "0")}:${String(jp.minute).padStart(2, "0")}`;
}

// 2社固有の取引制限・メンテナンス窓（JST・start=0:00からの分, dur=分）
function maintenanceWindows(now = new Date()) {
  const dst = state.market?.session?.dst ?? false;
  const specs = [
    { account: "matsui", label: "松井 データ一括処理（新規・決済 注文不可）", start: dst ? 5 * 60 + 55 : 6 * 60 + 55, dur: 15 },
    { account: "rakuten", label: "楽天 定期メンテナンス（7:30〜7:40）", start: 7 * 60 + 30, dur: 10 },
    { account: "rakuten", label: "楽天 システム切替（瞬断 5:00〜6:00）", start: 5 * 60, dur: 60 },
  ];
  const accounts = state.account === "both" ? ["matsui", "rakuten"] : [state.account];
  const list = [];
  for (let add = 0; add <= 1; add++) {
    const jp = jstParts(new Date(now.getTime() + add * 86400000));
    for (const s of specs) {
      if (!accounts.includes(s.account)) continue;
      const startMs = jstWallToMs(jp.year, jp.month, jp.day, Math.floor(s.start / 60), s.start % 60);
      list.push({ ...s, startMs, endMs: startMs + s.dur * 60000 });
    }
  }
  return list.filter((w) => w.endMs > now.getTime()).sort((a, b) => a.startMs - b.startMs);
}

// 10分前から警告対象となる、最も近いメンテナンス窓
function activeMaintenance(now = new Date()) {
  return maintenanceWindows(now).find((w) => now.getTime() >= w.startMs - 10 * 60000) || null;
}

function tickAccountBar() {
  const now = new Date();
  if (abCoreEl) {
    const core = isCoreTime(now);
    abCoreEl.classList.toggle("is-core", core);
    abCoreEl.classList.toggle("is-noncore", !core);
    abCoreEl.textContent = core
      ? `${accountLabel()}｜コアタイム中（9:00〜翌3:00：スプレッド縮小）`
      : "非コアタイム中（松井・楽天ともスプレッド拡大時間帯：目標値幅を大きく設定）";
  }
  if (abMaintEl) {
    const w = activeMaintenance(now);
    if (w) {
      const active = now.getTime() >= w.startMs;
      abMaintEl.hidden = false;
      abMaintEl.classList.toggle("is-active", active);
      abMaintEl.textContent = active
        ? `${w.label} 実施中（〜${fmtJstHm(w.endMs)}）`
        : `まもなく ${w.label}｜あと ${fmtCountdown(w.startMs - now.getTime())}`;
    } else {
      abMaintEl.hidden = true;
    }
  }
}

// ---------- 3大市場リアルタイム開閉バー（日本時間・サマータイム自動判定） ----------

// 各市場の現地取引時間（分）とIANAタイムゾーン。DSTはIntlが現在時刻から自動吸収する。
const MARKET_SESSIONS = [
  { id: "oceania", label: "ウェリントン/シドニー", zones: ["Pacific/Auckland", "Australia/Sydney"], open: 9 * 60, close: 17 * 60 },
  { id: "tokyo", label: "東京", zones: ["Asia/Tokyo"], open: 9 * 60, close: 17 * 60 },
  { id: "london", label: "ロンドン", zones: ["Europe/London"], open: 8 * 60, close: 17 * 60 },
  { id: "newyork", label: "ニューヨーク", zones: ["America/New_York"], open: 8 * 60, close: 17 * 60 },
];
const MC_SOON_MINUTES = 120; // 「まもなく開場」と表示する残り分数のしきい値

const _zoneFmtCache = new Map();
function zoneFmt(tz) {
  let f = _zoneFmtCache.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", {
      timeZone: tz, hour: "2-digit", minute: "2-digit", weekday: "short", hourCycle: "h23",
      year: "numeric", month: "2-digit", day: "2-digit",
    });
    _zoneFmtCache.set(tz, f);
  }
  return f;
}

function zoneLocalParts(tz, date) {
  const parts = Object.fromEntries(zoneFmt(tz).formatToParts(date).map((p) => [p.type, p.value]));
  let hour = Number(parts.hour);
  if (hour === 24) hour = 0;
  const wd = parts.weekday;
  return {
    year: Number(parts.year), month: Number(parts.month), day: Number(parts.day),
    minute: hour * 60 + Number(parts.minute),
    weekend: wd === "Sat" || wd === "Sun",
  };
}

// tz における「現地日 00:00」の UTC ミリ秒を求めるためのオフセット（分）
function tzOffsetMinutes(tz, date) {
  const p = zoneLocalParts(tz, date);
  const asUTC = Date.UTC(p.year, p.month - 1, p.day, Math.floor(p.minute / 60), p.minute % 60);
  return Math.round((asUTC - date.getTime()) / 60000);
}

// 次に開場する時刻（UTCミリ秒）。最大7日先まで走査し、週末はスキップする。
function nextOpenMs(tz, openMinute, now) {
  const nowMs = now.getTime();
  for (let add = 0; add <= 7; add++) {
    const probe = new Date(nowMs + add * 86400000);
    const lp = zoneLocalParts(tz, probe);
    if (lp.weekend) continue;
    if (add === 0 && lp.minute >= openMinute) continue;
    const offset = tzOffsetMinutes(tz, probe);
    const openMs = Date.UTC(lp.year, lp.month - 1, lp.day) - offset * 60000 + openMinute * 60000;
    if (openMs > nowMs) return openMs;
  }
  return null;
}

function zoneState(tz, open, close, now) {
  const lp = zoneLocalParts(tz, now);
  if (!lp.weekend && lp.minute >= open && lp.minute < close) return { open: true, mins: 0 };
  const openMs = nextOpenMs(tz, open, now);
  const mins = openMs == null ? null : Math.max(0, Math.round((openMs - now.getTime()) / 60000));
  return { open: false, mins };
}

// 複数のタイムゾーンをまとめた市場の状態（いずれかが開場中なら開場中）
function marketSessionState(session, now) {
  let open = false;
  let bestMins = null;
  for (const tz of session.zones) {
    const s = zoneState(tz, session.open, session.close, now);
    if (s.open) open = true;
    if (s.mins != null) bestMins = bestMins == null ? s.mins : Math.min(bestMins, s.mins);
  }
  if (open) return { state: "open", mins: 0 };
  if (bestMins != null && bestMins <= MC_SOON_MINUTES) return { state: "soon", mins: bestMins };
  return { state: "closed", mins: bestMins };
}

function renderMarketClock() {
  if (!mcChipsEl) return;
  const now = new Date();
  const states = MARKET_SESSIONS.map((s) => ({ session: s, st: marketSessionState(s, now) }));
  mcChipsEl.innerHTML = states.map(({ session, st }) => {
    let cls = "mc-chip";
    let badge;
    let sub;
    if (st.state === "open") { cls += " is-open"; badge = "開場中"; sub = "稼働"; }
    else if (st.state === "soon") { cls += " is-soon"; badge = "まもなく"; sub = `あと${st.mins}分`; }
    else { cls += " is-closed"; badge = "閉場"; sub = st.mins != null && st.mins <= 720 ? `あと${Math.round(st.mins / 60)}h` : "休場"; }
    return `<span class="${cls}" title="${esc(session.label)} 現地 ${String(Math.floor(session.open / 60)).padStart(2, "0")}:${String(session.open % 60).padStart(2, "0")}〜">`
      + `<span class="mc-flag" aria-hidden="true">${iconSvg("globe")}</span>`
      + `<b>${esc(session.label)}</b><em>${badge}</em><i>${sub}</i></span>`;
  }).join("");
  if (mcNoteEl) {
    const openNames = states.filter((s) => s.st.state === "open").map((s) => s.session.label);
    mcNoteEl.textContent = openNames.length ? `開場中: ${openNames.join("・")}` : "全市場クローズ（インターバンク休場）";
  }
}

// ---------- プロ仕様指標：キリ番接近距離 ＆ ADR値幅消化率 ----------

const ROUND_STEP = 0.5;      // 0.50円刻みのキリ番
const ROUND_ALERT_PIPS = 5;  // 5pips以内で接近アラート

// 現在値の直近上下にあるキリ番（0.50円刻み）と距離(pips)
function nearestRounds(price, step = ROUND_STEP) {
  const down = Math.floor(price / step) * step;
  const up = down + step;
  const dDown = (price - down) * 100;
  const dUp = (up - price) * 100;
  const near = dDown <= dUp
    ? { side: "down", level: down, pips: dDown }
    : { side: "up", level: up, pips: dUp };
  return { down: { level: down, pips: dDown }, up: { level: up, pips: dUp }, near };
}

// ADR（20日平均値幅）に対する当日値幅の消化率
function adrMetrics(pair) {
  const ind = pair.indicators || {};
  const adr = Number(ind.adr);
  if (!adr) return null;
  const price = state.lastPrice[pair.key] ?? pair.price;
  if (price == null) return null;
  const hi = Math.max(Number(ind.day_high) || price, price);
  const lo = Math.min(Number(ind.day_low) || price, price);
  const range = hi - lo;
  return { adr, range, hi, lo, pct: (range / adr) * 100 };
}

function adrVerdict(pct) {
  if (pct == null || Number.isNaN(pct)) return { text: "--", cls: "" };
  if (pct >= 100) return { text: "動きすぎ・反落注意", cls: "is-hot" };
  if (pct >= 80) return { text: "終盤・反転警戒", cls: "is-warm" };
  if (pct >= 50) return { text: "標準的な進行", cls: "" };
  return { text: "まだ大きく伸びる余地あり", cls: "is-cool" };
}

function updateProMetrics(pair) {
  const key = pair.key;
  const price = state.lastPrice[key] ?? pair.price;

  const roundEl = document.getElementById(`roundbody-${key}`);
  if (roundEl && price != null) {
    const nr = nearestRounds(price);
    const alert = nr.near.pips <= ROUND_ALERT_PIPS;
    roundEl.className = `pm-round-body${alert ? " is-alert" : ""}`;
    roundEl.innerHTML =
      `<span class="pm-lv is-down"><b>${nr.down.level.toFixed(3)}</b><em>あと${nr.down.pips.toFixed(1)}p</em></span>`
      + `<span class="pm-near">直近キリ番 <b>${nr.near.level.toFixed(3)}</b> まで <strong>${nr.near.pips.toFixed(1)}pips</strong></span>`
      + `<span class="pm-lv is-up"><b>${nr.up.level.toFixed(3)}</b><em>あと${nr.up.pips.toFixed(1)}p</em></span>`;
  }

  const adr = adrMetrics(pair);
  const valEl = document.getElementById(`adrval-${key}`);
  const fillEl = document.getElementById(`adrfill-${key}`);
  const noteEl = document.getElementById(`adrnote-${key}`);
  if (adr && valEl && fillEl && noteEl) {
    const v = adrVerdict(adr.pct);
    valEl.textContent = `${adr.pct.toFixed(0)}%`;
    valEl.className = `pm-adr-val ${v.cls}`;
    fillEl.style.width = `${Math.min(100, Math.max(3, adr.pct))}%`;
    fillEl.className = `pm-adr-fill ${v.cls}`;
    noteEl.textContent = `本日値幅 ${adr.range.toFixed(3)} / 20日ADR ${adr.adr.toFixed(3)}（${v.text}）`;
  } else if (noteEl) {
    noteEl.textContent = "ADRデータ取得中…";
  }
}

// キリ番まで5pips以内なら接近アラートを返す
function detectRoundNumber(key) {
  const cfg = ALERT_PAIRS[key];
  if (!cfg) return null;
  const price = state.lastPrice[key] ?? pairMeta(key)?.price;
  if (price == null) return null;
  const nr = nearestRounds(price);
  if (nr.near.pips > ROUND_ALERT_PIPS) return null;
  return { level: nr.near.level, pips: nr.near.pips };
}

// ---------- Google AI分析用プロンプト・ワンクリックコピー ----------

function buildAiPrompt() {
  const now = jstParts();
  const L = [];
  L.push("以下はFXリアルタイム監視端末が表示している現在の相場状況です。NZドル/円とポンド/円について、今後数時間に「暴落・急騰」が起きる可能性を分析し、警戒シナリオとエントリー判断を教えてください。");
  L.push("");
  L.push(`■ 現在時刻（日本時間）: ${now.clock}`);
  L.push(`■ 使用口座モード: ${accountLabel()}`);
  const core = isCoreTime();
  L.push(`■ コアタイム状態: ${core
    ? "コアタイム中（9:00〜翌3:00／松井・楽天ともスプレッド縮小）"
    : "非コアタイム中（翌3:00〜9:00／松井・楽天ともスプレッド拡大。目標値幅は拡大設定）"}`);
  const mw = activeMaintenance();
  if (mw) {
    const mActive = Date.now() >= mw.startMs;
    L.push(`■ 取引制限・メンテナンス警戒: ${mw.label}（${mActive ? "実施中" : `あと ${fmtCountdown(mw.startMs - Date.now())}`}）`);
  }
  const session = state.market?.session;
  if (session) L.push(`■ 時間帯の基本戦略: ${session.label}${session.dst ? "（夏時間）" : ""}｜${session.hint || ""}`);

  L.push("");
  L.push("■ 現在レート（当日始値比・直近1時間変化）");
  for (const key of ["nzdjpy", "gbpjpy"]) {
    const p = pairMeta(key);
    const price = state.lastPrice[key] ?? p.price;
    const quote = state.quotes[key] || makeQuote(key, price);
    const day = pairDayChangePct(key);
    const hour = pairHourChangePct(key);
    const ind = p.indicators || {};
    L.push(`・${p.name || key}: ${fmtPrice(price)}（当日 ${day == null ? "--" : fmtSignedPct(day)} / 直近1時間 ${hour == null ? "--" : fmtSignedPct(hour)}） RSI ${ind.rsi ?? "--"}・ATR ${ind.atr != null ? fmtPrice(ind.atr) : "--"}・1時間値幅 ${ind.hour_range != null ? fmtPrice(ind.hour_range) : "--"}`);
    if (quote) {
      const source = quote.source === "feed" ? "配信気配" : quote.source === "mixed" ? "片側配信＋参考値" : "アプリ内参考推定";
      L.push(`　Bid ${fmtPrice(quote.bid)} / Mid ${fmtPrice(quote.mid)} / Ask ${fmtPrice(quote.ask)}（SP ${quote.spreadPips.toFixed(1)} pips・${source}）`);
    }
  }

  L.push("");
  L.push("■ キリ番（0.50円刻みの節目）接近距離 ＆ ADR値幅消化率");
  for (const key of ["nzdjpy", "gbpjpy"]) {
    const p = pairMeta(key);
    const price = state.lastPrice[key] ?? p.price;
    if (price == null) continue;
    const nr = nearestRounds(price);
    let line = `・${p.name || key}: キリ番 下 ${nr.down.level.toFixed(3)}(あと${nr.down.pips.toFixed(1)}pips) / 上 ${nr.up.level.toFixed(3)}(あと${nr.up.pips.toFixed(1)}pips)`
      + `（直近キリ番 ${nr.near.level.toFixed(3)} まで ${nr.near.pips.toFixed(1)}pips）`;
    const adr = adrMetrics(p);
    if (adr) {
      const v = adrVerdict(adr.pct);
      line += ` ｜ ADR値幅消化率 ${adr.pct.toFixed(0)}%（本日値幅 ${adr.range.toFixed(3)} / 20日ADR ${adr.adr.toFixed(3)}：${v.text}）`;
    }
    L.push(line);
  }

  const strength = combinedStrength();
  if (strength) {
    const s = strength.scores;
    L.push("");
    L.push("■ 通貨強弱スコア（正=強い / 負=弱い）");
    L.push(`・GBP ${fmtSignedPct(s.GBP)} / NZD ${fmtSignedPct(s.NZD)} / JPY ${fmtSignedPct(s.JPY)}　→　${strengthVerdict(s)}`);
  }

  L.push("");
  L.push("■ 短期足（表示中チャート）のテクニカル判定");
  for (const key of ["nzdjpy", "gbpjpy"]) {
    const p = pairMeta(key);
    const candles = buildDisplayCandles(CHARTS[key]);
    const tf = TF_LIST.find((item) => item.id === CHARTS[key].tf);
    const timeframe = tf?.label.endsWith("足") ? tf.label : `${tf?.label || "表示中"}足`;
    const snapshot = calculateTechnicalSnapshot(candles, state.lastPrice[key] ?? p.price);
    const maOrder = [snapshot.ma5, snapshot.ma25, snapshot.ma75].every(Number.isFinite)
      ? snapshot.perfectOrder
      : "判定不可（データ不足）";
    L.push(`・${p.name || key}（${timeframe}）: MA5 ${fmtPrice(snapshot.ma5)} / MA25 ${fmtPrice(snapshot.ma25)} / MA75 ${fmtPrice(snapshot.ma75)}（${maOrder}） RSI14 ${snapshot.rsi == null ? "--" : snapshot.rsi.toFixed(1)} / 直近24本高値 ${fmtPrice(snapshot.high)}・安値 ${fmtPrice(snapshot.low)} / ${snapshot.trend}`);
    if (candles.length >= 30) {
      const sig = computeAlgoSignal(key, candles);
      L.push(`　${sig.regime}（${sig.entryLabel} ${fmtPrice(sig.entryPrice)} / 利確 +${sig.tpPips}pips / 損切り -${sig.slPips}pips）`);
    }
  }

  L.push("");
  L.push("■ 1時間足（1H）上位足トレンド分析（NZドル/円・ポンド/円それぞれの1H MA5/25/75位置・1H RSI・1H直近高安値・トレンド判定）");
  for (const key of ["nzdjpy", "gbpjpy"]) {
    const p = pairMeta(key);
    const hourly = HOURLY_ANALYSIS[key];
    const snapshot = hourly.snapshot || calculateTechnicalSnapshot(
      buildHourlyCandles(key),
      state.lastPrice[key] ?? p.price,
    );
    if (hourly.error && !hourly.candles.length) {
      L.push(`・${p.name || key}: 1Hデータ取得失敗（${hourly.error}）`);
      continue;
    }
    L.push(`・${p.name || key}: MA5 ${fmtPrice(snapshot.ma5)} / MA25 ${fmtPrice(snapshot.ma25)} / MA75 ${fmtPrice(snapshot.ma75)}（${snapshot.perfectOrder}） RSI14 ${snapshot.rsi == null ? "--" : snapshot.rsi.toFixed(1)} / 直近24時間高値 ${fmtPrice(snapshot.high)}・安値 ${fmtPrice(snapshot.low)} / トレンド ${snapshot.trend}`);
    if (hourly.error) L.push(`　1Hヒストリー更新エラー: ${hourly.error}`);
    if (hourly.loading && !hourly.candles.length) L.push("　1Hヒストリー取得中");
  }

  L.push("");
  const best = nextHighImpactEvent();
  if (best) {
    const name = eventDisplayName(best.event);
    const rank = isTopTierScheduleEvent(best.event) ? "高ボラ指標" : "注目指標";
    L.push(`■ 次の${rank}: ${name} まで ${fmtCountdown(best.t - Date.now())}（${best.event.display_time || ""}）`);
  } else {
    L.push("■ 次の重要指標: 対象期間内に高インパクト指標の予定なし");
  }
  const fix = nextLondonFix();
  if (fix) L.push(`■ ロンドンフィックス: あと ${fmtCountdown(fix.t - Date.now())}（ポンド/円 急変警戒）`);

  L.push("");
  L.push("■ 発注前提（規約遵守）: 5分足〜15分足ベースの短期順張り・押し目/戻り回転（保有時間 数分〜数十分）。松井証券FX 取引規程第22条・楽天FX 高頻度取引制限に対応するため、数秒単位の超高速スキャルピングは前提としない。");

  L.push("");
  L.push("上記のリアルタイム数値・1時間足（上位足）トレンド・キリ番距離・ADR値幅消化率・重要指標スケジュールをもとに、以下の形式で具体的かつ簡潔に回答してください：");
  L.push("(1) 今後数時間の方向性判定：「そのまま下落する」か「高騰（ブレイク）する」かの確率（％目安）と、主役となる通貨ペア");
  L.push("(2) 1時間足（上位足）と短期足の連動シナリオ・根拠（下落優勢の理由と、高騰へ切り替わるブレイクライン）");
  L.push("(3) 具体的なエントリー・利確（TP）・損切り（SL）の数値目安（楽天FX/松井証券FXの5〜15分足回転前提）");
  L.push("(4) 今すぐ警戒すべきポイント（ダマシ・キリ番攻防・指標時間）");
  return L.join("\n");
}

async function copyAiPrompt() {
  await Promise.all(["nzdjpy", "gbpjpy"].map((key) => loadHourlyAnalysis(key)));
  const text = buildAiPrompt();
  let ok = false;
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      ok = true;
    }
  } catch { ok = false; }
  if (!ok) {
    try {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.focus();
      ta.select();
      ok = document.execCommand("copy");
      ta.remove();
    } catch { ok = false; }
  }
  if (!aiCopyEl) return;
  const txt = aiCopyEl.querySelector(".aib-txt");
  const original = aiCopyEl.dataset.label || "AI分析用に状況コピー";
  aiCopyEl.classList.toggle("is-done", ok);
  if (txt) txt.textContent = ok ? "コピーしました" : "コピー失敗";
  clearTimeout(aiCopyEl._t);
  aiCopyEl._t = setTimeout(() => {
    aiCopyEl.classList.remove("is-done");
    if (txt) txt.textContent = original;
  }, 1800);
}

// ---------- 経済指標ブレイク一覧 ----------

const PAIR_CURRENCIES = {
  nzdjpy: new Set(["NZD", "JPY", "USD", "AUD", "CAD"]),
  gbpjpy: new Set(["GBP", "JPY", "USD", "AUD", "CAD"]),
};

function visibleEvents() {
  const events = state.payload?.events || [];
  const nowMs = Date.now();
  return events.filter((event) => {
    if (state.pair !== "all" && !PAIR_CURRENCIES[state.pair]?.has(event.currency)) return false;
    if (state.highOnly && event.impact !== "high") return false;
    if (state.hidePast && !event.all_day && new Date(event.datetime_jst).getTime() < nowMs) return false;
    return true;
  });
}

function shiftDateKey(dateKey, days) {
  const [year, month, day] = dateKey.split("-").map(Number);
  const shifted = new Date(Date.UTC(year, month - 1, day + days));
  const mm = String(shifted.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(shifted.getUTCDate()).padStart(2, "0");
  return `${shifted.getUTCFullYear()}-${mm}-${dd}`;
}

function dayHeading(dateKey, nowKey) {
  const [year, month, day] = dateKey.split("-").map(Number);
  const weekday = WEEK[new Date(Date.UTC(year, month - 1, day)).getUTCDay()];
  const stamp = `${String(month).padStart(2, "0")}/${String(day).padStart(2, "0")}(${weekday})`;
  if (dateKey === nowKey) return `今日 ${stamp}`;
  if (dateKey === shiftDateKey(nowKey, 1)) return `明日 ${stamp}`;
  return stamp;
}

function phaseLabel(event, now) {
  if (event.all_day) return "終日";
  const when = new Date(event.datetime_jst).getTime();
  const current = Date.now();
  if (when < current) return "経過";
  if (when - current <= 60 * 60 * 1000) return "まもなく";
  return now.key === event.date_jst ? "本日" : "翌日";
}

function renderEvents() {
  const now = jstParts();
  const events = visibleEvents();
  const total = state.payload?.counts?.total ?? (state.payload?.events || []).length;
  summaryEl.textContent = state.payload ? `表示 ${events.length} / ${total}件` : "読み込み中";
  if (!state.payload) { eventsEl.innerHTML = '<p class="empty">指標を読み込んでいます。</p>'; return; }
  if (!events.length) { eventsEl.innerHTML = '<p class="empty">この条件では、今日と明日の対象指標がありません。</p>'; return; }

  const groups = new Map();
  events.forEach((event) => {
    if (!groups.has(event.date_jst)) groups.set(event.date_jst, []);
    groups.get(event.date_jst).push(event);
  });

  const html = [...groups.entries()].map(([dateKey, rows]) => {
    const body = rows.map((event) => {
      const past = !event.all_day && new Date(event.datetime_jst).getTime() < Date.now();
      const topTier = isTopTierScheduleEvent(event);
      const nums = [
        event.forecast ? `予想 <b>${esc(event.forecast)}</b>` : "",
        event.previous ? `前回 <b>${esc(event.previous)}</b>` : "",
        event.actual ? `結果 <b>${esc(event.actual)}</b>` : "",
      ].filter(Boolean).join(" · ");
      const eventName = eventDisplayName(event);
      const title = event.url
        ? `<a href="${esc(event.url)}" target="_blank" rel="noopener noreferrer">${esc(eventName)}</a>`
        : esc(eventName);
      const tier = topTier ? "major" : "notice";
      const tierLabel = topTier ? "高ボラ警戒" : "注目";
      const tierIcon = iconSvg(topTier ? "spark" : "pulse");
      return `
        <article class="row ${esc(event.impact)} is-${tier} ${past ? "past" : ""}">
          <div class="when">${esc(event.display_time)}<small>${esc(phaseLabel(event, now))}</small></div>
          <div class="who">
            <span class="country-mark" aria-hidden="true">${iconSvg("globe")}</span>
            <span class="ccy">${esc(event.country_name)} ${esc(event.currency)}</span>
            <span class="badge target">${esc(event.target || "両方同時狙い")}</span>
            <span class="badge ${esc(event.impact)}">${esc(event.impact_label)}</span>
          </div>
          <div>
            <h3 class="event-title">${title}</h3>
            <span class="event-rank is-${tier}">${tierIcon}${tierLabel}</span>
            ${nums ? `<p class="nums">${nums}</p>` : ""}
          </div>
          <p class="comment">${esc(event.commentary)}</p>
        </article>`;
    }).join("");
    return `
      <section class="day">
        <div class="day-head">
          <h2>${esc(dayHeading(dateKey, now.key))} <span>${rows.length}件</span></h2>
        </div>
        <div class="columns"><span>日時</span><span>国・対象</span><span>イベント</span><span>ブレイク攻略ポイント</span></div>
        ${body}
      </section>`;
  }).join("");
  eventsEl.innerHTML = html;
}

function renderMeta() {
  const payload = state.payload;
  if (!payload) return;
  const messages = [];
  if (SERVER_MODE && payload.error) messages.push(`取得エラー: ${payload.error}`);
  if (SERVER_MODE && payload.source?.stale) messages.push("通信待機中のため、保存済みの最新カレンダーを表示しています。");
  bannerEl.hidden = messages.length === 0;
  bannerEl.textContent = messages.join(" ");
  const generated = payload.generated_at ? jstParts(new Date(payload.generated_at)).clockShort : "未取得";
  metaEl.textContent = SERVER_MODE
    ? `最終更新 ${generated}（日本時間） · 出典 Forex Factory 週次カレンダー（30分間隔自動更新） · 対象は今日と明日`
    : `最終更新 ${generated}（日本時間） · 保存済みデータ（ローカル同梱） · 対象は今日と明日`;
}

async function loadEvents() {
  const url = SERVER_MODE ? "/api/events" : staticData("events.json");
  try {
    state.payload = await loadJson(url, "events.json");
  } catch {
    state.payload = state.payload
      || readStaticCache("events.json")
      || window.FX_STATIC_DATA?.["events.json"]
      || { events: [], counts: { total: 0 } };
  }
  if (!state.payload) state.payload = { events: [], counts: { total: 0 } };
  renderMeta();
  renderEvents();
  tickSchedule();
}

async function loadMarket() {
  try {
    const url = SERVER_MODE ? "/api/market" : staticData("market.json");
    state.market = await loadJson(url, "market.json");
  } catch {
    state.market = state.market
      || readStaticCache("market.json")
      || window.FX_STATIC_DATA?.["market.json"]
      || { pairs: [], errors: [] };
  }
  if (!state.market) state.market = { pairs: [], errors: [] };
  for (const pair of state.market.pairs || []) {
    if (state.lastPrice[pair.key] == null && Number.isFinite(Number(pair.price))) {
      state.lastPrice[pair.key] = Number(pair.price);
    }
  }
  renderHero();
  renderMarketShell();
  renderStrength();
  tickSchedule();
}

document.querySelectorAll(".chip").forEach((button) => {
  button.addEventListener("click", () => {
    if (button.dataset.pair) {
      state.pair = button.dataset.pair;
      document.querySelectorAll("[data-pair]").forEach((item) => item.classList.toggle("is-on", item === button));
    } else if (button.dataset.impact === "high") {
      state.highOnly = !state.highOnly;
      button.classList.toggle("is-on", state.highOnly);
    } else if (button.dataset.toggle === "past") {
      state.hidePast = !state.hidePast;
      button.classList.toggle("is-on", state.hidePast);
      button.textContent = state.hidePast ? "すべて表示" : "終了済みを隠す";
    }
    renderEvents();
  });
});

refreshBtn.addEventListener("click", async () => {
  if (!SERVER_MODE) {
    // 静的ホスティング時はサーバー更新ができないため、公開データを再読込する
    await loadEvents().catch(() => {});
    await loadMarket();
    return;
  }
  refreshBtn.disabled = true;
  refreshBtn.textContent = "更新中…";
  try {
    const response = await fetch("/api/refresh", { method: "POST" });
    const body = await response.json();
    if (!response.ok || body.ok === false) throw new Error(body.log || "更新に失敗しました。");
    await loadEvents();
    await loadMarket();
  } catch (error) {
    bannerEl.hidden = false;
    bannerEl.textContent = error.message || "更新に失敗しました。";
  } finally {
    refreshBtn.disabled = false;
    refreshBtn.textContent = "データを更新";
  }
});

window.addEventListener("error", (event) => {
  if (SERVER_MODE && bannerEl) {
    bannerEl.hidden = false;
    bannerEl.textContent = `画面エラー: ${event.message || "unknown"}`;
  } else {
    console.warn("FX Monitor rendering issue:", event.message || "unknown");
  }
});

document.querySelectorAll(".tab").forEach((tab) => {
  tab.addEventListener("click", () => {
    document.querySelectorAll(".tab").forEach((t) => {
      const active = t === tab;
      t.classList.toggle("is-on", active);
      t.setAttribute("aria-selected", active ? "true" : "false");
    });
    document.querySelectorAll(".tabpage").forEach((page) => {
      page.classList.toggle("is-on", page.id === `tab-${tab.dataset.tab}`);
    });
    syncMobileNav(tab.dataset.tab);
    if (tab.dataset.tab === "chart") {
      requestAnimationFrame(() => {
        for (const key of Object.keys(CHARTS)) {
          const el = document.getElementById(`chart-${key}`);
          if (el && CHARTS[key].chart) {
            CHARTS[key].chart.resize(el.clientWidth || 520, el.clientHeight || 430);
            CHARTS[key].chart.timeScale().scrollToRealTime();
          }
          scheduleRender(key, false);
        }
      });
    }
  });
});

// ================================================================
// 管理者画面：FXロゴ3秒長押し → 認証 → 管理パネル（4大機能）
// ================================================================

// ローカルホスト以外（Web公開アクセス）では管理者機能を自動ロックする
const HOLD_MS = 3000;
const RING_LEN = 100.53;

let adminUnlocked = false;
let adminSessionToken = "";
let holding = false;
let holdDone = false;
let holdRaf = 0;
let holdStartAt = 0;
let healthTimer = 0;
let publishTimer = 0;
let accessLogTimer = 0;
let reconnectAt = 0;

function setRingProgress(p) {
  if (beProgressEl) beProgressEl.style.strokeDashoffset = String(RING_LEN * (1 - Math.max(0, Math.min(1, p))));
}

function resetEmblem() {
  holding = false;
  holdDone = false;
  if (holdRaf) cancelAnimationFrame(holdRaf);
  holdRaf = 0;
  setRingProgress(0);
  if (brandEmblemEl) brandEmblemEl.classList.remove("is-holding", "is-ready");
}

// ---------- 3秒長押し（プログレスリング付き） ----------

function startHold() {
  if (holding || holdDone) return;
  if (!ADMIN_LOCAL) return; // Web公開（非ローカル）時は長押し無効
  holding = true;
  holdStartAt = performance.now();
  if (brandEmblemEl) brandEmblemEl.classList.add("is-holding");
  const step = () => {
    if (!holding) return;
    const p = (performance.now() - holdStartAt) / HOLD_MS;
    setRingProgress(p);
    if (p >= 1) { finishHold(); return; }
    holdRaf = requestAnimationFrame(step);
  };
  holdRaf = requestAnimationFrame(step);
}

function cancelHold() {
  if (!holding) return;
  holding = false;
  if (holdRaf) cancelAnimationFrame(holdRaf);
  holdRaf = 0;
  if (holdDone) return; // 成立済みはビジュアル維持
  setRingProgress(0);
  if (brandEmblemEl) brandEmblemEl.classList.remove("is-holding");
}

function finishHold() {
  holding = false;
  holdDone = true;
  if (holdRaf) cancelAnimationFrame(holdRaf);
  holdRaf = 0;
  setRingProgress(1);
  if (brandEmblemEl) brandEmblemEl.classList.add("is-ready");
  setTimeout(() => { if (brandEmblemEl) brandEmblemEl.classList.remove("is-holding", "is-ready"); }, 500);
  openAdmin();
}

function openAdmin() {
  if (!adminModalEl || !ADMIN_LOCAL) return;
  adminModalEl.hidden = false;
  if (adminUnlocked) {
    enterAdminBody();
  } else {
    if (adminLockEl) adminLockEl.hidden = false;
    if (adminBodyEl) adminBodyEl.hidden = true;
    adminErr("");
    if (adminAuthHintEl) adminAuthHintEl.hidden = true;
    if (adminPassInputEl) adminPassInputEl.value = "";
    adminTouchIdEl?.focus();
  }
}

function closeAdmin() {
  if (!adminModalEl) return;
  adminModalEl.hidden = true;
  stopHealthPoll();
  stopPublishPoll();
  stopAccessLogPoll();
  resetEmblem();
}

function enterAdminBody() {
  adminUnlocked = true;
  if (adminLockEl) adminLockEl.hidden = true;
  if (adminBodyEl) adminBodyEl.hidden = false;
  loadAdminConfig();
  startHealthPoll();
  refreshHealth();
  refreshPublish();
  startPublishPoll();
  loadAccessVisitors();
  startAccessLogPoll();
}

// ---------- 認証（Mac Touch ID／パスコード） ----------

function adminErr(message) {
  if (!adminErrEl) return;
  if (!message) { adminErrEl.hidden = true; return; }
  adminErrEl.hidden = false;
  adminErrEl.textContent = message;
}

async function authSystem() {
  if (!adminTouchIdEl) return;
  adminErr("");
  adminTouchIdEl.disabled = true;
  if (adminAuthHintEl) { adminAuthHintEl.hidden = false; adminAuthHintEl.textContent = "Macの認証ダイアログで本人確認しています…"; }
  try {
    const res = await fetch("/api/admin/auth", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ method: "system" }),
    });
    const body = await res.json();
    if (body.ok) {
      adminSessionToken = body.session || "";
      enterAdminBody();
    }
    else adminErr(body.error || "認証に失敗しました。");
  } catch {
    adminErr("認証通信に失敗しました。");
  } finally {
    adminTouchIdEl.disabled = false;
    if (adminAuthHintEl) adminAuthHintEl.hidden = true;
  }
}

async function authPasscode(passcode) {
  adminErr("");
  try {
    const res = await fetch("/api/admin/auth", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ passcode }),
    });
    const body = await res.json();
    if (body.ok) {
      adminSessionToken = body.session || "";
      enterAdminBody();
    }
    else adminErr(body.error || "パスコードが正しくありません。");
  } catch {
    adminErr("認証通信に失敗しました。");
  }
}

// ---------- ① システム健全性モニター ----------

function healthRow(dot, label, value) {
  return `<div class="health-item">
    <span class="hi-label"><i class="hi-dot ${dot}"></i>${esc(label)}</span>
    <span class="hi-val ${dot}">${esc(value)}</span>
  </div>`;
}

function fmtUptime(sec) {
  if (sec == null) return "--";
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  if (h) return `${h}時間${m}分`;
  return `${m}分${Math.floor(sec % 60)}秒`;
}

function renderHealth(d) {
  if (!healthListEl) return;
  const rows = [];
  const recv = d.last_received_ms;
  const ws = Boolean(d.ws_connected);
  let wsCls = ws ? "ok" : "err";
  let wsTxt = ws ? "接続中" : "切断";
  if (ws && recv != null && recv > 8000) { wsCls = "warn"; wsTxt = "遅延"; }
  rows.push(healthRow(wsCls, "WebSocket（0.5秒配信）", wsTxt));
  const recvCls = recv == null ? "warn" : recv < 3000 ? "ok" : recv < 10000 ? "warn" : "err";
  rows.push(healthRow(recvCls, "最終受信からの経過", recv == null ? "--" : `${Math.round(recv)} ms`));

  const ev = d.events || {};
  let evCls = "ok";
  if (ev.error) evCls = "err";
  else if (!ev.exists) evCls = "err";
  else if (ev.stale) evCls = "warn";
  const evTxt = ev.age_sec != null ? `${Math.round(ev.age_sec / 60)}分前更新` : (ev.error ? "エラー" : "正常");
  rows.push(healthRow(evCls, "経済指標キャッシュ", evTxt));

  const cpu = d.cpu_pct;
  const cpuCls = cpu == null ? "warn" : cpu < 50 ? "ok" : cpu < 85 ? "warn" : "err";
  rows.push(healthRow(cpuCls, "CPU使用率", cpu == null ? "--" : `${cpu.toFixed(1)} %`));

  const memPct = d.mem_pct;
  const memCls = memPct == null ? "warn" : memPct < 60 ? "ok" : memPct < 85 ? "warn" : "err";
  const memTxt = memPct == null
    ? (d.mem_mb != null ? `${d.mem_mb} MB` : "--")
    : `${memPct} % / ${d.mem_mb ?? "--"} MB`;
  rows.push(healthRow(memCls, "メモリ使用率", memTxt));

  const errs = d.errors || [];
  rows.push(healthRow(errs.length ? "warn" : "ok", "エラーログ", errs.length ? `${errs.length} 件` : "なし"));

  healthListEl.innerHTML = rows.join("");
  if (healthUpdatedEl) healthUpdatedEl.textContent = `最終診断 ${jstParts().hms}・稼働 ${fmtUptime(d.uptime_sec)}`;

  // 接続切れを検知したら自動再接続を試みる（12秒間隔）
  if (!state.directConnected && !ws && Date.now() - reconnectAt > 12000) {
    reconnectAt = Date.now();
    connectStream();
  }
}

function renderHealthError(message) {
  if (!healthListEl) return;
  healthListEl.innerHTML = healthRow("err", "バックエンド接続", message || "取得失敗");
  if (healthUpdatedEl) healthUpdatedEl.textContent = "自動再接続を試行中…";
}

function startHealthPoll() {
  if (healthTimer) return;
  refreshHealth();
  healthTimer = setInterval(refreshHealth, 2000);
}

function stopHealthPoll() {
  if (healthTimer) { clearInterval(healthTimer); healthTimer = 0; }
}

async function refreshHealth() {
  if (!adminBodyEl || adminBodyEl.hidden) return;
  try {
    const res = await fetch("/api/status", { cache: "no-store" });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    renderHealth(await res.json());
  } catch (error) {
    renderHealthError(error.message);
  }
}

// ---------- ② リアルタイム通知＆運用設定 ----------

function saveAlertCfgLocal() {
  try { localStorage.setItem(ALERT_CFG_KEY, JSON.stringify(alertConfig)); } catch { /* noop */ }
}

function syncAlertSliders() {
  if (cfgSurgeNzdEl) cfgSurgeNzdEl.value = String(alertConfig.nzdjpy);
  if (cfgSurgeNzdValEl) cfgSurgeNzdValEl.textContent = String(alertConfig.nzdjpy);
  if (cfgSurgeGbpEl) cfgSurgeGbpEl.value = String(alertConfig.gbpjpy);
  if (cfgSurgeGbpValEl) cfgSurgeGbpValEl.textContent = String(alertConfig.gbpjpy);
}

function applyAlertCfg(cfg) {
  if (!cfg) return;
  if (cfg.surge_nzdjpy != null) alertConfig.nzdjpy = Number(cfg.surge_nzdjpy);
  if (cfg.surge_gbpjpy != null) alertConfig.gbpjpy = Number(cfg.surge_gbpjpy);
  syncAlertSliders();
  saveAlertCfgLocal();
}

async function loadAdminConfig() {
  syncAlertSliders();
  try {
    const res = await fetch("/api/config", { cache: "no-store" });
    const body = await res.json();
    if (body.config) applyAlertCfg(body.config);
  } catch { /* noop */ }
}

async function pushAlertCfg() {
  try {
    await fetch("/api/config", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ surge_nzdjpy: alertConfig.nzdjpy, surge_gbpjpy: alertConfig.gbpjpy }),
    });
  } catch { /* noop */ }
}

function cfgMsg(text, ok) {
  if (!cfgMsgEl) return;
  cfgMsgEl.hidden = !text;
  cfgMsgEl.textContent = text || "";
  cfgMsgEl.style.color = ok ? "var(--down)" : "";
}

function initAdminConfigUI() {
  syncAlertSliders();

  cfgSurgeNzdEl?.addEventListener("input", () => {
    alertConfig.nzdjpy = Number(cfgSurgeNzdEl.value);
    if (cfgSurgeNzdValEl) cfgSurgeNzdValEl.textContent = cfgSurgeNzdEl.value;
  });
  cfgSurgeNzdEl?.addEventListener("change", () => { saveAlertCfgLocal(); pushAlertCfg(); });
  cfgSurgeGbpEl?.addEventListener("input", () => {
    alertConfig.gbpjpy = Number(cfgSurgeGbpEl.value);
    if (cfgSurgeGbpValEl) cfgSurgeGbpValEl.textContent = cfgSurgeGbpEl.value;
  });
  cfgSurgeGbpEl?.addEventListener("change", () => { saveAlertCfgLocal(); pushAlertCfg(); });

  cfgRefreshEventsEl?.addEventListener("click", async () => {
    cfgRefreshEventsEl.disabled = true;
    cfgMsg("指標キャッシュを更新しています…", false);
    try {
      const res = await fetch("/api/refresh", { method: "POST" });
      const body = await res.json();
      if (!res.ok || body.ok === false) throw new Error(body.log || "更新に失敗しました。");
      await loadEvents();
      cfgMsg("指標キャッシュを更新しました。", true);
    } catch (error) {
      cfgMsg(error.message || "更新に失敗しました。", false);
    } finally {
      cfgRefreshEventsEl.disabled = false;
    }
  });

  cfgTestNotifyEl?.addEventListener("click", async () => {
    const title = "FXモニター テスト通知";
    const message = "管理者画面からのテスト通知です。正常に受信できています。";
    pushTicker({ kind: "notice", icon: "bell", title, message });
    try {
      await fetch("/api/notify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title, message }),
      });
      cfgMsg("テスト通知を送信しました。", true);
    } catch {
      cfgMsg("通知の送信に失敗しました。", false);
    }
  });

  cfgPassFormEl?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const current = (cfgPassCurrentEl?.value || "").trim();
    const next = (cfgPassNextEl?.value || "").trim();
    if (!current || !next) { cfgMsg("現在と新しいパスコードを入力してください。", false); return; }
    try {
      const res = await fetch("/api/admin/passcode", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ current, next }),
      });
      const body = await res.json();
      if (body.ok) {
        cfgMsg("パスコードを変更しました。", true);
        if (cfgPassCurrentEl) cfgPassCurrentEl.value = "";
        if (cfgPassNextEl) cfgPassNextEl.value = "";
      } else {
        cfgMsg(body.error || "変更に失敗しました。", false);
      }
    } catch {
      cfgMsg("通信に失敗しました。", false);
    }
  });
}

// ---------- ③ GitHub Pages（明示操作時のみWeb公開） ----------

function applyPublish(d) {
  const published = Boolean(d && d.published);
  if (publishSwitchEl) publishSwitchEl.setAttribute("aria-pressed", published ? "true" : "false");
  if (publishSwitchEl && typeof d?.authorized === "boolean") publishSwitchEl.disabled = !d.authorized;
  if (publishSwitchLabelEl) publishSwitchLabelEl.textContent = published ? "Web公開 ON" : "Web公開 OFF";
  if (publishUrlEl) publishUrlEl.value = d?.url || "";
  if (publishSyncEl) publishSyncEl.disabled = !published || !d?.pages_enabled;
  if (publishCopyEl) publishCopyEl.disabled = !d?.url;
  if (!publishMsgEl) return;
  publishMsgEl.textContent = d?.error || d?.message || "公開状態を取得できませんでした。";
}

function expireAdminSession(message) {
  adminSessionToken = "";
  adminUnlocked = false;
  if (adminLockEl) adminLockEl.hidden = false;
  if (adminBodyEl) adminBodyEl.hidden = true;
  adminErr(message || "管理者認証の有効期限が切れました。再認証してください。");
}

async function publishAction(action) {
  try {
    const res = await fetch("/api/web-publish", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${adminSessionToken}`,
      },
      body: JSON.stringify({ action }),
    });
    const body = await res.json();
    if (res.status === 401) {
      expireAdminSession(body.error);
      return null;
    }
    if (!body.ok) {
      applyPublish({ ...body, published: publishSwitchEl?.getAttribute("aria-pressed") === "true" });
      return body;
    }
    applyPublish(body);
    return body;
  } catch (error) {
    applyPublish({
      published: publishSwitchEl?.getAttribute("aria-pressed") === "true",
      error: `GitHub Pagesとの通信に失敗しました: ${error.message}`,
    });
    return null;
  }
}

let publishBusy = false;
async function onPublishToggle() {
  if (publishBusy) return;
  const published = publishSwitchEl?.getAttribute("aria-pressed") === "true";
  const action = published ? "disable" : "enable";
  const confirmation = published
    ? "GitHub Pagesを停止し、fx-monitor-system リポジトリを非公開にします。続行しますか？"
    : "最新の docs/ をGitHubへ同期し、fx-monitor-system を一般公開します。公開先は https://mopfyui99201-ui.github.io/fx-monitor-system/ です。続行しますか？";
  if (!window.confirm(confirmation)) return;
  publishBusy = true;
  if (publishSwitchEl) publishSwitchEl.disabled = true;
  if (publishSyncEl) publishSyncEl.disabled = true;
  if (publishMsgEl) publishMsgEl.textContent = action === "enable" ? "ビルドとGitHub Pagesの公開設定を実行しています…" : "GitHub Pagesを停止して非公開にしています…";
  await publishAction(action);
  publishBusy = false;
  if (publishSwitchEl) publishSwitchEl.disabled = false;
}

async function syncPublish() {
  if (publishBusy) return;
  publishBusy = true;
  if (publishSyncEl) publishSyncEl.disabled = true;
  if (publishMsgEl) publishMsgEl.textContent = "docs/ をビルドしてGitHub Pagesへ同期しています…";
  await publishAction("sync");
  publishBusy = false;
}

function refreshPublish() {
  if (publishSwitchEl) publishSwitchEl.disabled = true;
  publishAction("status");
}

function startPublishPoll() {
  if (publishTimer) return;
  publishTimer = setInterval(() => {
    if (adminBodyEl && !adminBodyEl.hidden) refreshPublish();
  }, 30000);
}

function stopPublishPoll() {
  if (publishTimer) { clearInterval(publishTimer); publishTimer = 0; }
}

function startAccessLogPoll() {
  if (accessLogTimer) return;
  accessLogTimer = setInterval(() => {
    if (adminBodyEl && !adminBodyEl.hidden) loadAccessVisitors();
  }, 30000);
}

function stopAccessLogPoll() {
  if (accessLogTimer) { clearInterval(accessLogTimer); accessLogTimer = 0; }
}

async function copyPublishUrl() {
  const url = publishUrlEl?.value || "";
  if (!url) return;
  let ok = false;
  try {
    if (navigator.clipboard && window.isSecureContext) { await navigator.clipboard.writeText(url); ok = true; }
  } catch { ok = false; }
  if (!ok) {
    try { publishUrlEl.select(); ok = document.execCommand("copy"); } catch { ok = false; }
  }
  if (publishMsgEl && ok) publishMsgEl.textContent = "GitHub PagesのURLをコピーしました。";
}

function renderAccessVisitors(visitors) {
  if (!accessLogRowsEl) return;
  if (!visitors.length) {
    accessLogRowsEl.innerHTML = '<tr><td colspan="6">記録はありません。</td></tr>';
    return;
  }
  accessLogRowsEl.innerHTML = visitors.map((item) => {
    const time = item.last_seen ? new Date(item.last_seen).toLocaleString("ja-JP", { timeZone: "Asia/Tokyo" }) : "不明";
    const visitorId = String(item.visitor_id || "");
    const mode = item.mode === "mobile" ? "スマホ" : "PC";
    const terminal = [item.device, item.os].filter(Boolean).join(" / ") || "不明";
    const network = [item.ip_hint, item.region].filter(Boolean).join(" · ") || "未取得";
    const visitType = item.visitor_type || (Number(item.visit_count) > 1 ? "リピート" : "初回");
    return `<tr>
      <td><time>${esc(time)}</time><small>${esc(visitorId.slice(0, 8) || "不明")} · ${esc(visitType)} · ${esc(item.source || "")}</small></td>
      <td>${esc(terminal)}</td>
      <td>${esc(item.browser || "不明")}</td>
      <td>${mode}</td>
      <td>${esc(String(item.visit_count ?? 1))}</td>
      <td>${esc(network)}</td>
    </tr>`;
  }).join("");
}

async function loadAccessVisitors() {
  if (!accessLogStatusEl || !adminSessionToken) return;
  accessLogRefreshEl && (accessLogRefreshEl.disabled = true);
  try {
    const response = await fetch("/api/access-log", {
      headers: { Authorization: `Bearer ${adminSessionToken}` },
      cache: "no-store",
    });
    const body = await response.json();
    if (response.status === 401) {
      expireAdminSession(body.error);
      return;
    }
    if (!response.ok || !body.ok) throw new Error(body.error || `HTTP ${response.status}`);
    const visitors = Array.isArray(body.visitors) ? body.visitors : [];
    renderAccessVisitors(visitors);
    const localCount = Number(body.local_count || 0);
    const remoteCount = Math.max(0, visitors.length - localCount);
    const detail = body.remote_error
      ? ` 公開サイトログ: ${body.remote_error}`
      : !body.remote_configured
        ? " 公開サイトの共通記録先は未設定です。"
        : "";
    accessLogStatusEl.textContent = `表示 ${visitors.length}件（このMac ${localCount}件 / 公開サイト ${remoteCount}件）。90日で自動削除します。${detail}`;
  } catch (error) {
    accessLogStatusEl.textContent = `アクセス記録の取得に失敗しました: ${error.message}`;
  } finally {
    if (accessLogRefreshEl) accessLogRefreshEl.disabled = false;
  }
}

async function clearAccessVisitors() {
  if (!window.confirm("このMacと設定済みの公開サイト受信先のアクセスログを削除します。元に戻せません。よろしいですか？")) return;
  if (accessLogClearEl) accessLogClearEl.disabled = true;
  try {
    const response = await fetch("/api/access-log", {
      method: "DELETE",
      headers: { Authorization: `Bearer ${adminSessionToken}` },
    });
    const body = await response.json();
    if (response.status === 401) {
      expireAdminSession(body.error);
      return;
    }
    if (body.local_cleared) renderAccessVisitors([]);
    if (!response.ok || !body.ok) {
      if (accessLogStatusEl) accessLogStatusEl.textContent = body.error || `HTTP ${response.status}`;
      return;
    }
    renderAccessVisitors([]);
    if (accessLogStatusEl) accessLogStatusEl.textContent = body.message || "アクセスログを削除しました。";
  } catch (error) {
    if (accessLogStatusEl) accessLogStatusEl.textContent = `ログ削除に失敗しました: ${error.message}`;
  } finally {
    if (accessLogClearEl) accessLogClearEl.disabled = false;
  }
}

// ---------- ④ システムの完全終了 ----------

async function shutdownSystem() {
  if (!shutdownBtnEl) return;
  if (!window.confirm("バックエンドのPythonサーバーと関連プロセスを終了します。よろしいですか？")) return;
  shutdownBtnEl.disabled = true;
  if (shutdownMsgEl) { shutdownMsgEl.hidden = false; shutdownMsgEl.textContent = "バックエンドを終了しています…"; }
  try { await fetch("/api/shutdown", { method: "POST" }); } catch { /* 接続断は想定内 */ }
  setTimeout(() => {
    if (shutdownMsgEl) shutdownMsgEl.textContent = "サーバーを終了しました。この画面は閉じて構いません。";
    if (shutdownBtnEl) shutdownBtnEl.disabled = false;
  }, 1800);
}

// ---------- 管理者画面の初期化 ----------

function initAdminPanel() {
  if (!brandEmblemEl) return;
  if (!ADMIN_LOCAL) brandEmblemEl.title = "管理者機能はローカル（127.0.0.1）専用です";

  // ローカル専用機能（Web公開スイッチ・システム完全終了）は静的ホスティングでは自動ロック（非表示）にする
  if (!SERVER_MODE) {
    const shutdownSec = shutdownBtnEl?.closest(".admin-sec");
    if (shutdownSec) shutdownSec.hidden = true;
    const publishSec = publishSwitchEl?.closest(".admin-sec");
    if (publishSec) publishSec.hidden = true;
  }

  brandEmblemEl.addEventListener("pointerdown", (event) => {
    if (event.button != null && event.button !== 0) return;
    event.preventDefault();
    startHold();
  });
  brandEmblemEl.addEventListener("pointerup", cancelHold);
  brandEmblemEl.addEventListener("pointerleave", cancelHold);
  brandEmblemEl.addEventListener("pointercancel", cancelHold);
  brandEmblemEl.addEventListener("contextmenu", (event) => event.preventDefault());
  brandEmblemEl.addEventListener("keydown", (event) => {
    if (event.key === "Enter" || event.key === " ") { event.preventDefault(); startHold(); }
  });
  brandEmblemEl.addEventListener("keyup", (event) => {
    if (event.key === "Enter" || event.key === " ") cancelHold();
  });

  adminTouchIdEl?.addEventListener("click", authSystem);
  adminPassFormEl?.addEventListener("submit", (event) => {
    event.preventDefault();
    const passcode = (adminPassInputEl?.value || "").trim();
    if (!passcode) { adminErr("パスコードを入力してください。"); return; }
    authPasscode(passcode);
  });
  adminCancelEl?.addEventListener("click", closeAdmin);
  adminCloseEl?.addEventListener("click", closeAdmin);
  adminModalEl?.addEventListener("click", (event) => { if (event.target === adminModalEl) closeAdmin(); });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && adminModalEl && !adminModalEl.hidden) closeAdmin();
  });

  publishSwitchEl?.addEventListener("click", onPublishToggle);
  publishSyncEl?.addEventListener("click", syncPublish);
  publishCopyEl?.addEventListener("click", copyPublishUrl);
  accessLogRefreshEl?.addEventListener("click", loadAccessVisitors);
  accessLogClearEl?.addEventListener("click", clearAccessVisitors);
  shutdownBtnEl?.addEventListener("click", shutdownSystem);

  initAdminConfigUI();
}

// ================================================================
// VIPエントランス ＆ 閲覧モード（PC / スマホ）
// ================================================================

const VIEW_MODE_KEY = "fx-view-mode";
const ACCESS_CONSENT_KEY = "fx-access-consent-v1";
const VISITOR_ID_KEY = "fx-anonymous-visitor-v1";
let viewMode = "pc";
let accessModeReady = false;
let accessDataReady = false;
let accessVisitSent = false;
let accessConsent = "unknown";

function accessLogEndpoint() {
  const endpoint = String(window.FX_ACCESS_LOG_CONFIG?.endpoint || "").trim();
  if (!endpoint) return "";
  try {
    const parsed = new URL(endpoint);
    return parsed.protocol === "https:" ? parsed.href.replace(/\/+$/, "") : "";
  } catch {
    return "";
  }
}

function updateAccessConsentCopy() {
  if (!accessConsentTextEl) return;
  const storage = SERVER_MODE
    ? "ローカル利用ではこのMacに保存し、接続元IPは/24または/48にマスクします（地域は取得しません）。"
    : accessLogEndpoint()
      ? "公開利用では設定済みのCloudflare Workerへ送信します。Cloudflareは通信時にIPを処理しますが、Workerには/24または/48にマスクした範囲と国・地域のみを保存します。"
      : "この静的ページには共通の記録先が未設定のため、アクセス情報は送信・保存されません。";
  accessConsentTextEl.textContent = `同意した場合、端末区分・OS・ブラウザー・選択モード・日時とランダムな匿名IDを記録します。アプリ側では生のIP・正確な機種名・GPSを保存しません。${storage}`;
  updateAccessConsentVisibility();
}

function updateAccessConsentVisibility() {
  const enabled = SERVER_MODE || Boolean(accessLogEndpoint());
  if (accessPrivacySettingsEl) accessPrivacySettingsEl.hidden = !enabled;
  if (!accessConsentEl) return;
  accessConsentEl.hidden = !enabled || accessConsent !== "unknown";
}

function createVisitorId() {
  if (crypto?.randomUUID) return crypto.randomUUID();
  if (!crypto?.getRandomValues) return "";
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = [...bytes].map((value) => value.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function getVisitorId() {
  try {
    const saved = localStorage.getItem(VISITOR_ID_KEY);
    if (saved && /^[0-9a-f-]{36}$/i.test(saved)) return saved;
    const created = createVisitorId();
    if (created) localStorage.setItem(VISITOR_ID_KEY, created);
    return created;
  } catch {
    return createVisitorId();
  }
}

function setAccessConsent(value) {
  accessConsent = value;
  try { localStorage.setItem(ACCESS_CONSENT_KEY, value); } catch { /* session-only consent */ }
}

async function maybeRecordAccess() {
  if (!accessDataReady || !accessModeReady || accessConsent !== "accepted" || accessVisitSent) return;
  const visitorId = getVisitorId();
  if (!visitorId) {
    if (accessConsentStatusEl) accessConsentStatusEl.textContent = "安全な匿名IDを生成できないため記録していません。";
    return;
  }
  if (!SERVER_MODE && !accessLogEndpoint()) {
    accessVisitSent = true;
    if (accessConsentStatusEl) accessConsentStatusEl.textContent = "同意設定を保存しました。共通記録先が未設定のため、今回は送信していません。";
    return;
  }

  accessVisitSent = true;
  const local = SERVER_MODE;
  const url = local ? "/api/access-log" : `${accessLogEndpoint()}/visit`;
  try {
    const response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ visitor_id: visitorId, mode: viewMode }),
      mode: local ? "same-origin" : "cors",
      credentials: "omit",
      keepalive: true,
    });
    const body = await response.json();
    if (!response.ok || !body.ok) throw new Error(body.error || `HTTP ${response.status}`);
    if (accessConsentStatusEl) accessConsentStatusEl.textContent = "同意済み。今回のアクセス記録を送信しました。";
  } catch (error) {
    accessVisitSent = false;
    if (accessConsentStatusEl) {
      accessConsentStatusEl.textContent = `アクセス記録を送信できませんでした: ${error.message}`;
      if (accessConsentEl) accessConsentEl.hidden = false;
    }
  }
}

function initAccessConsent() {
  try {
    const saved = localStorage.getItem(ACCESS_CONSENT_KEY);
    if (saved === "accepted" || saved === "declined") accessConsent = saved;
  } catch { /* consent is session-only when storage is unavailable */ }
  updateAccessConsentCopy();
  if (accessConsentEl) accessConsentEl.hidden = true;
  accessPrivacySettingsEl?.addEventListener("click", () => {
    updateAccessConsentCopy();
    if (accessConsentStatusEl) accessConsentStatusEl.textContent = "";
    if (accessConsentEl) accessConsentEl.hidden = false;
  });
  accessConsentAcceptEl?.addEventListener("click", () => {
    setAccessConsent("accepted");
    accessVisitSent = false;
    if (accessConsentEl) accessConsentEl.hidden = true;
    maybeRecordAccess();
  });
  accessConsentDeclineEl?.addEventListener("click", () => {
    setAccessConsent("declined");
    accessVisitSent = true;
    if (accessConsentEl) accessConsentEl.hidden = true;
  });
}

function isNarrowViewport() {
  return window.matchMedia("(max-width: 640px)").matches;
}

function detectRecommendedMode() {
  return isNarrowViewport() || (navigator.maxTouchPoints || 0) > 0 ? "mobile" : "pc";
}

function isMobileLayout() {
  return document.body.classList.contains("is-mobile");
}

function updateViewToggleUI() {
  if (viewToggleIcoEl) viewToggleIcoEl.innerHTML = iconSvg(viewMode === "mobile" ? "desktop" : "mobile");
  if (viewToggleTxtEl) viewToggleTxtEl.textContent = viewMode === "mobile" ? "PC表示" : "スマホ表示";
}

// 狭い画面ではレイアウトをスマホ向けに保ち、選択モードは別に記憶する。
function refreshViewModeClass() {
  const mobile = viewMode === "mobile" || isNarrowViewport();
  document.body.classList.toggle("is-mobile", mobile);
  updateViewToggleUI();
}

function resizeAllCharts() {
  requestAnimationFrame(() => {
    for (const key of Object.keys(CHARTS)) {
      const st = CHARTS[key];
      const el = document.getElementById(`chart-${key}`);
      if (el && st.chart) {
        try { st.chart.resize(el.clientWidth || 520, el.clientHeight || 430); } catch { /* noop */ }
      }
      scheduleRender(key, false);
    }
  });
}

// スマホモードでは選択中ペアのカードだけを表示し、切替ボタンの活性状態を同期する
function applyMobileFocus() {
  const mobile = isMobileLayout();
  const focusKey = state.mobilePair || "nzdjpy";
  if (marketGridEl) {
    marketGridEl.classList.toggle("is-mfocus", mobile);
    marketGridEl.querySelectorAll(".pair-card").forEach((card) => {
      card.classList.toggle("is-hidden", mobile && card.dataset.key !== focusKey);
    });
  }
  syncMobilePairButtons();
}

function syncMobilePairButtons() {
  const focusKey = state.mobilePair || "nzdjpy";
  document.querySelectorAll("[data-mpair]").forEach((el) => {
    const on = el.dataset.mpair === focusKey;
    el.classList.toggle("is-on", on);
    if (el.getAttribute("role") === "tab") el.setAttribute("aria-selected", on ? "true" : "false");
  });
}

function syncMobileNav(tabId) {
  document.querySelectorAll("#mobileNav .mn-btn[data-tab]").forEach((btn) => {
    btn.classList.toggle("is-on", btn.dataset.tab === tabId);
  });
}

// スマホ上部の特大レート・通貨強弱・カウントダウンを描画する
function renderMobileHero() {
  if (!mobileHeroEl || !isMobileLayout()) return;
  for (const key of ["nzdjpy", "gbpjpy"]) {
    const p = pairMeta(key);
    const price = state.lastPrice[key] ?? p.price;
    const priceEl = key === "nzdjpy" ? mhPriceNzdEl : mhPriceGbpEl;
    const chgEl = key === "nzdjpy" ? mhChgNzdEl : mhChgGbpEl;
    if (priceEl) priceEl.textContent = fmtPrice(price);
    if (chgEl) {
      const day = pairDayChangePct(key);
      if (day == null) {
        chgEl.textContent = "--";
        chgEl.classList.remove("up", "down");
      } else {
        chgEl.textContent = `${day >= 0 ? "+" : ""}${day.toFixed(2)}%`;
        chgEl.classList.toggle("up", day >= 0);
        chgEl.classList.toggle("down", day < 0);
      }
    }
  }

  const strength = combinedStrength();
  if (strength) {
    const scores = Object.values(strength.scores);
    const scale = Math.max(...scores.map((v) => Math.abs(v)), 0.0001);
    mhSbEls.forEach((el) => {
      const v = strength.scores[el.dataset.c];
      const em = el.querySelector("em");
      if (em && v != null) em.textContent = `${v >= 0 ? "+" : ""}${v.toFixed(2)}%`;
      el.classList.remove("is-strong", "is-weak", "is-mid");
      if (v == null) el.classList.add("is-mid");
      else if (v >= scale * 0.5) el.classList.add("is-strong");
      else if (v <= -scale * 0.5) el.classList.add("is-weak");
      else el.classList.add("is-mid");
    });
  }

  if (mhCdLabelEl && mhCdTimeEl) {
    const best = nextHighImpactEvent();
    if (best) {
      const name = eventDisplayName(best.event);
      const topTier = isTopTierScheduleEvent(best.event);
      if (mhCdKickerEl) mhCdKickerEl.innerHTML = `${iconSvg(topTier ? "spark" : "pulse")} ${topTier ? "高ボラ警戒" : "次の注目指標"}`;
      mhCdLabelEl.textContent = `（${name}）まで`;
      mhCdTimeEl.textContent = fmtCountdown(best.t - Date.now());
    } else {
      if (mhCdKickerEl) mhCdKickerEl.textContent = "次の指標";
      mhCdLabelEl.textContent = "（対象期間内に高インパクト指標なし）";
      mhCdTimeEl.textContent = "--:--:--";
    }
  }

  if (mhMajorEl) {
    const major = nextMajorEvent();
    if (major) {
      const mname = eventDisplayName(major.event);
      mhMajorEl.hidden = false;
      mhMajorEl.innerHTML = `${iconSvg("spark")} 高ボラ警戒：<b>${esc(mname)}</b>（あと ${fmtCountdown(major.t - Date.now())} / ${esc(fmtJstHm(major.t))}）`;
    } else {
      mhMajorEl.hidden = true;
    }
  }
}

function openVipGate() {
  if (!vipGateEl) return;
  const rec = detectRecommendedMode();
  if (vipBadgeMobileEl) vipBadgeMobileEl.hidden = rec !== "mobile";
  if (vipBadgePcEl) vipBadgePcEl.hidden = rec !== "pc";
  vipGateEl.querySelectorAll(".vip-mode").forEach((btn) => {
    btn.classList.toggle("is-saved", btn.dataset.mode === viewMode);
  });
  vipGateEl.hidden = false;
  document.body.classList.add("vip-open");
}

function closeVipGate() {
  if (!vipGateEl) return;
  vipGateEl.hidden = true;
  document.body.classList.remove("vip-open");
}

function applyViewMode(mode, { persist = true } = {}) {
  viewMode = mode === "mobile" ? "mobile" : "pc";
  if (persist) { try { localStorage.setItem(VIEW_MODE_KEY, viewMode); } catch { /* noop */ } }
  refreshViewModeClass();
  applyMobileFocus();
  renderMobileHero();
  resizeAllCharts();
}

function initViewMode() {
  let saved = null;
  try { saved = localStorage.getItem(VIEW_MODE_KEY); } catch { /* noop */ }
  if (saved === "pc" || saved === "mobile") {
    // 保存済みモードでそのまま入室
    viewMode = saved;
    accessModeReady = true;
    refreshViewModeClass();
    applyMobileFocus();
    renderMobileHero();
  } else {
    // 初回訪問：推奨モードを下地に適用したうえでVIPエントランスを表示
    viewMode = detectRecommendedMode();
    refreshViewModeClass();
    applyMobileFocus();
    openVipGate();
  }

  vipGateEl?.querySelectorAll(".vip-mode").forEach((btn) => {
    btn.addEventListener("click", () => {
      applyViewMode(btn.dataset.mode, { persist: true });
      closeVipGate();
      accessModeReady = true;
      maybeRecordAccess();
    });
  });

  // ヘッダーの PC ⇄ スマホ ワンクリック切替
  viewToggleEl?.addEventListener("click", () => {
    applyViewMode(viewMode === "mobile" ? "pc" : "mobile", { persist: true });
  });

  // VIP入口の再表示
  vipReopenEl?.addEventListener("click", openVipGate);
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && vipGateEl && !vipGateEl.hidden) closeVipGate();
  });

  // レート特大表示／ペア切替タブ：同じ通貨ペア集中表示を操作
  document.querySelectorAll("[data-mpair]").forEach((el) => {
    el.addEventListener("click", () => {
      const same = state.mobilePair === el.dataset.mpair;
      state.mobilePair = el.dataset.mpair;
      applyMobileFocus();
      if (mobilePairSwitchEl && !mobilePairSwitchEl.contains(el) && !same) {
        const card = marketGridEl?.querySelector(`.pair-card[data-key="${state.mobilePair}"]`);
        if (card) card.scrollIntoView({ behavior: "smooth", block: "start" });
      }
    });
  });

  // 下部固定ナビ：タブ切替＋AIコピー
  document.querySelectorAll("#mobileNav .mn-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      if (btn.id === "mnAi") { copyAiPrompt(); return; }
      const tab = document.querySelector(`.tab[data-tab="${btn.dataset.tab}"]`);
      if (tab) tab.click();
      else syncMobileNav(btn.dataset.tab);
      window.scrollTo({ top: 0, behavior: "smooth" });
    });
  });

  window.addEventListener("resize", () => {
    const before = isMobileLayout();
    refreshViewModeClass();
    if (before !== isMobileLayout()) {
      applyMobileFocus();
      renderMobileHero();
      resizeAllCharts();
    }
  });
}

tickSchedule();
tickAlerts();
renderStrength();
tickAccountBar();
initNotifyToggle();
initAccountToggle();
initStatusPanelToggle();
// VIPエントランス（PC/スマホ選択ゲート）＆閲覧モード初期化
initViewMode();
initAccessConsent();
if (aiCopyEl) aiCopyEl.addEventListener("click", copyAiPrompt);
renderMarketClock();
setInterval(tickClock, 1000);
setInterval(tickAlerts, 500);
setInterval(renderStrength, 1000);
setInterval(tickAccountBar, 1000);
setInterval(renderMarketClock, 1000);
// プロ仕様指標（キリ番距離・ADR消化率）をライブ価格へ追随させる
setInterval(() => { for (const pair of state.market?.pairs || []) updateProMetrics(pair); }, 1000);
setInterval(scanAlerts, 500);
// スマホモード時は特大レート／強弱／カウントダウンを定期更新
setInterval(() => { if (isMobileLayout()) renderMobileHero(); }, 1000);
setInterval(() => {
  tickSchedule();
  if (state.payload) renderEvents();
}, 15000);
setInterval(loadMarket, 30000);
setInterval(loadEvents, 30000);
setInterval(() => {
  for (const k of Object.keys(CHARTS)) {
    loadHistory(k);
    loadHourlyAnalysis(k);
  }
}, 120000);
setInterval(fallbackQuotePoll, 1500);

async function initializeDataSources() {
  SERVER_MODE = await detectLocalServer();
  ADMIN_LOCAL = SERVER_MODE;
  accessDataReady = true;
  updateAccessConsentCopy();
  maybeRecordAccess();
  initAdminPanel();
  if (refreshBtn) refreshBtn.hidden = !SERVER_MODE;
  refreshStreamBadge();
  if (SERVER_MODE) connectStream();

  await Promise.all([loadEvents(), loadMarket()]);
  if (location.protocol !== "file:") startDirectFeed();
}

initializeDataSources();
