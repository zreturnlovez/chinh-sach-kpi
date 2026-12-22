// Máy tự động: lấy doanh số từng ngày theo người bán từ KiotViet (chỉ đọc), khóa theo từng nhân viên, ghi live.json.
// Chạy bởi GitHub Actions. KHÔNG in số liệu ra log (kho công khai). Biến môi trường (Secrets):
//   KIOTVIET_CLIENT_ID, KIOTVIET_CLIENT_SECRET, KIOTVIET_RETAILER, KPI_DATA_KEYS ({"SALE01":{"k":"…","kv":"Tên trên KiotViet"}})
const fs = require("fs"), { writeLive } = require("./live_update.js");
const env = (k) => { const v = process.env[k]; if (!v) throw new Error("Thiếu secret " + k); return v.trim(); };
const pad = (n) => String(n).padStart(2, "0");
const vnNow = () => new Date(Date.now() + 7 * 3600e3); // giờ Việt Nam
async function token() {
  const r = await fetch("https://id.kiotviet.vn/connect/token", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ scopes: "PublicApi.Access", grant_type: "client_credentials", client_id: env("KIOTVIET_CLIENT_ID"), client_secret: env("KIOTVIET_CLIENT_SECRET") }) });
  if (!r.ok) throw new Error("Không lấy được mã truy cập KiotViet: " + r.status);
  return (await r.json()).access_token;
}
async function all(tok, path, params) {
  const out = []; for (let cur = 0; ; cur += 100) {
    const q = new URLSearchParams({ ...params, pageSize: "100", currentItem: String(cur) });
    const r = await fetch(`https://public.kiotapi.com/${path}?${q}`, { headers: { Retailer: env("KIOTVIET_RETAILER"), Authorization: "Bearer " + tok } });
    if (!r.ok) throw new Error(`KiotViet ${path} lỗi ${r.status}`);
    const j = await r.json(), d = j.data || []; out.push(...d);
    if (!d.length || out.length >= (j.total ?? 0)) break;
    if (cur > 50000) throw new Error("quá nhiều trang");
  }
  return out;
}
(async () => {
  if (!process.env.KIOTVIET_CLIENT_ID || !process.env.KPI_DATA_KEYS) { console.log("Chưa cài mã KiotViet hoặc khóa dữ liệu, bỏ qua."); return; }
  const keys = JSON.parse(env("KPI_DATA_KEYS")), names = Object.fromEntries(Object.entries(keys).map(([ma, x]) => [x.kv, ma]));
  const now = vnNow(), tok = await token(), months = [];
  const list = [[now.getUTCFullYear(), now.getUTCMonth() + 1]];
  if (now.getUTCDate() <= 3) { const p = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1)); list.push([p.getUTCFullYear(), p.getUTCMonth() + 1]); }
  for (const [y, m] of list) {
    const ky = `${y}-${pad(m)}`, last = new Date(Date.UTC(y, m, 0)).getUTCDate(), cur = ky === `${now.getUTCFullYear()}-${pad(now.getUTCMonth() + 1)}`;
    const to = cur ? `${ky}-${pad(now.getUTCDate())}T23:59:59` : `${ky}-${pad(last)}T23:59:59`;
    const inv = await all(tok, "invoices", { fromPurchaseDate: `${ky}-01T00:00:00`, toPurchaseDate: to });
    const ret = await all(tok, "returns", { fromReturnDate: `${ky}-01T00:00:00`, toReturnDate: to }).catch(() => []);
    const nv = {};
    const addTo = (name, day, f, v) => { if (!names[name] || !day.startsWith(ky)) return; const n = (nv[name] ||= { nv: name, ngay: {} }); const d = (n.ngay[day] ||= { thuan: 0, so_hd: 0, khach_moi: 0 }); d[f] = (d[f] || 0) + v; };
    for (const x of inv) { if (x.status !== 1) continue; const day = String(x.purchaseDate).slice(0, 10); addTo(x.soldByName, day, "thuan", Math.round(x.total || 0)); addTo(x.soldByName, day, "so_hd", 1); }
    for (const x of ret) { if (x.status !== 1) continue; const day = String(x.returnDate || x.purchaseDate).slice(0, 10); addTo(x.soldByName || x.receivedByName, day, "thuan", -Math.round(x.totalPayment ?? x.returnTotal ?? 0)); }
    // Khách mới (anh chốt 22/12): hồ sơ tạo trong tháng VÀ giao dịch đầu tiên trong tháng, trước đó chưa từng mua.
    const first = {};
    for (const x of inv) { if (x.status !== 1 || !x.customerId || !names[x.soldByName]) continue; const day = String(x.purchaseDate).slice(0, 10); if (!first[x.customerId] || day < first[x.customerId].day) first[x.customerId] = { day, nv: x.soldByName }; }
    let km = 0;
    for (const [id, f] of Object.entries(first)) {
      try {
        const r = await fetch(`https://public.kiotapi.com/customers/${id}`, { headers: { Retailer: env("KIOTVIET_RETAILER"), Authorization: "Bearer " + tok } });
        if (!r.ok) continue; const cus = await r.json();
        if (!String(cus.createdDate || "").startsWith(ky)) continue;
        const before = await all(tok, "invoices", { customerIds: id, toPurchaseDate: `${ky}-01T00:00:00`, fromPurchaseDate: "2020-01-01T00:00:00" });
        if (before.some((b) => b.status === 1)) continue;
        addTo(f.nv, f.day, "khach_moi", 1); km++;
      } catch {}
    }
    for (const n of Object.values(nv)) for (const d of Object.values(n.ngay)) d.khach_moi ??= 0;
    months.push({ ky, chot_so_luc: cur ? `${ky}-${pad(now.getUTCDate())} ${pad(now.getUTCHours())}:${pad(now.getUTCMinutes())}` : "", thang_chua_ket_thuc: cur, nhan_vien: Object.values(nv) });
    console.log(`${ky}: ${inv.length} hóa đơn, ${ret.length} phiếu trả, ${Object.keys(nv).length} nhân viên khớp tên, ${km} khách mới`);
  }
  const old = fs.existsSync("live.json") ? JSON.parse(fs.readFileSync("live.json", "utf8")) : null;
  fs.writeFileSync("live.json", JSON.stringify(await writeLive(keys, old, {}, months)));
  console.log("Đã ghi live.json");
})().catch((e) => { console.error("LỖI:", e.message); process.exit(1); });
