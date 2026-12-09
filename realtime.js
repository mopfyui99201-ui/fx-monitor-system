/*
 * FXモニター フロント直結リアルタイムフィード
 * サーバーを経由せず、ブラウザから Yahoo Finance の公開ストリーマーへ
 * WebSocket で直接接続し、1秒未満間隔の実勢レートを受信する。
 *   - 接続先: wss://streamer.finance.yahoo.com/?version=2（APIキー不要・Origin制限なし）
 *   - メッセージは base64 化された protobuf（PricingData）。最小限のデコーダを内蔵。
 *   - 8秒以上メッセージが途絶えたら自動再接続し、状態をコールバックで通知する。
 */
(function () {
  "use strict";

  // アプリ内部キー ⇔ Yahoo Finance シンボル
  var SYMBOLS = { nzdjpy: "NZDJPY=X", gbpjpy: "GBPJPY=X" };
  var BY_ID = { "NZDJPY=X": "nzdjpy", "GBPJPY=X": "gbpjpy" };
  var URL = "wss://streamer.finance.yahoo.com/?version=2";
  var STALE_MS = 8000;

  var handlers = { onPrice: null, onStatus: null };
  var ws = null;
  var stopped = true;
  var retry = 0;
  var retryTimer = null;
  var watchTimer = null;
  var lastMsgAt = 0;
  var connected = false;

  function base64ToBytes(b64) {
    var bin = atob(b64);
    var len = bin.length;
    var bytes = new Uint8Array(len);
    for (var i = 0; i < len; i++) bytes[i] = bin.charCodeAt(i);
    return bytes;
  }

  // protobuf (PricingData) の最小デコーダ。必要なフィールドのみ取り出す。
  //   field1=id(string) field2=price(float32) field8=changePercent(float32)
  //   field19=bid(float32) field20=ask(float32)
  function decodePricing(bytes) {
    var buf = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
    var dv = new DataView(buf);
    var i = 0;
    var out = {};
    function varint() {
      var shift = 0, val = 0;
      while (i < dv.byteLength) {
        var b = dv.getUint8(i++);
        val += (b & 0x7f) * Math.pow(2, shift);
        if (!(b & 0x80)) break;
        shift += 7;
      }
      return val;
    }
    while (i < dv.byteLength) {
      var key = varint();
      var field = key >> 3;
      var wire = key & 7;
      if (wire === 0) {
        varint();
      } else if (wire === 5) {
        var f = dv.getFloat32(i, true); i += 4;
        if (field === 2) out.price = f;
        else if (field === 8) out.changePct = f;
        else if (field === 19) out.bid = f;
        else if (field === 20) out.ask = f;
      } else if (wire === 1) {
        i += 8;
      } else if (wire === 2) {
        var ln = varint();
        if (field === 1) {
          out.id = new TextDecoder("utf-8").decode(bytes.subarray(i, i + ln));
        }
        i += ln;
      } else {
        break;
      }
    }
    return out;
  }

  function setStatus(value) {
    if (connected === value) return;
    connected = value;
    if (handlers.onStatus) handlers.onStatus(value);
  }

  function scheduleRetry() {
    if (stopped || retryTimer) return;
    var delay = Math.min(15000, 1000 * Math.pow(2, retry));
    retry = Math.min(retry + 1, 4);
    retryTimer = setTimeout(function () {
      retryTimer = null;
      connect();
    }, delay);
  }

  function connect() {
    if (stopped) return;
    try {
      ws = new WebSocket(URL);
    } catch (e) {
      scheduleRetry();
      return;
    }
    ws.onopen = function () {
      retry = 0;
      lastMsgAt = Date.now();
      try {
        ws.send(JSON.stringify({ subscribe: Object.keys(SYMBOLS).map(function (k) { return SYMBOLS[k]; }) }));
      } catch (e) { /* noop */ }
      setStatus(true);
    };
    ws.onmessage = function (ev) {
      lastMsgAt = Date.now();
      setStatus(true);
      var msg;
      try { msg = JSON.parse(ev.data); } catch (e) { return; }
      if (!msg || msg.type !== "pricing" || !msg.message) return;
      var data;
      try { data = decodePricing(base64ToBytes(msg.message)); } catch (e) { return; }
      var key = BY_ID[data.id];
      if (!key || data.price == null || !isFinite(data.price)) return;
      if (handlers.onPrice) {
        handlers.onPrice(key, data.price, {
          changePct: data.changePct,
          bid: data.bid,
          ask: data.ask,
        });
      }
    };
    ws.onerror = function () { try { ws.close(); } catch (e) { /* noop */ } };
    ws.onclose = function () {
      ws = null;
      setStatus(false);
      scheduleRetry();
    };
  }

  function start(opts) {
    handlers.onPrice = (opts && opts.onPrice) || null;
    handlers.onStatus = (opts && opts.onStatus) || null;
    if (!stopped) return;
    stopped = false;
    retry = 0;
    connect();
    if (!watchTimer) {
      // 無音検知（Yahoo側の停止/スリープ対策）と死活監視
      watchTimer = setInterval(function () {
        if (stopped) return;
        if (ws && ws.readyState === 1 && Date.now() - lastMsgAt > STALE_MS) {
          try { ws.close(); } catch (e) { /* noop */ }
        } else if (!ws) {
          connect();
        }
      }, 3000);
    }
  }

  function stop() {
    stopped = true;
    if (retryTimer) { clearTimeout(retryTimer); retryTimer = null; }
    if (watchTimer) { clearInterval(watchTimer); watchTimer = null; }
    if (ws) { try { ws.close(); } catch (e) { /* noop */ } ws = null; }
    setStatus(false);
  }

  window.FXDirect = {
    start: start,
    stop: stop,
    isConnected: function () { return connected; },
  };
})();
