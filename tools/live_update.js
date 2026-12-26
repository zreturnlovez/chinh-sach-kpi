// Ghi live.json: doanh số từng ngày của từng nhân viên, mỗi người khóa bằng khóa dữ liệu riêng (KPI_DATA_KEYS).
// CLI: node live_update.js <data_keys.json> <live.json vào|-> <live.json ra> <ten_ma.json> ngay_A.json [ngay_B.json ...]
// ten_ma.json: {"Công Hoàng Thành":"SALE01", ...}. Tệp ngày: {ky, chot_so_luc, thang_chua_ket_thuc, nhan_vien:[{nv, ngay:{"YYYY-MM-DD":{thuan, so_hd, khach_moi}}}]}
const fs = require("fs"); const { webcrypto: c } = require("crypto");
const te = new TextEncoder(), td = new TextDecoder();
const b64 = (u) => Buffer.from(u).toString("base64"), ub = (s) => new Uint8Array(Buffer.from(s, "base64"));
const liveId = async (ma) => Buffer.from(await c.subtle.digest("SHA-256", te.encode("kpi27live|" + ma))).toString("hex").slice(0, 32);
async function seal(raw, obj) { const iv = c.getRandomValues(new Uint8Array(12)); const k = await c.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt"]); return { i: b64(iv), c: b64(new Uint8Array(await c.subtle.encrypt({ name: "AES-GCM", iv }, k, te.encode(JSON.stringify(obj))))) }; }
async function unseal(raw, e) { const k = await c.subtle.importKey("raw", raw, "AES-GCM", false, ["decrypt"]); return JSON.parse(td.decode(await c.subtle.decrypt({ name: "AES-GCM", iv: ub(e.i) }, k, ub(e.c)))); }
async function writeLive(keys, oldLive, tenMa = {}, months) {
  const out = { v: 1, luc: new Date().toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" }), nv: {} };
  for (const [ma, kk] of Object.entries(keys)) {
    const k = typeof kk === "string" ? kk : kk.k; if (kk && kk.kv) tenMa = { ...tenMa, [kk.kv]: ma };
    const id = await liveId(ma); let cur = { ma, thang: {} };
    if (oldLive?.nv?.[id]) try { cur = await unseal(ub(k), oldLive.nv[id]); } catch {}
    for (const f of months) {
      const ts = (x) => String(x || "").replace("T", " ").slice(0, 16), inner = f.vat || f.thu_no || f.cham_cong || f.cong_no_kh || f;
      const chot = [ts(inner.chot_so_luc), ts(inner.du_lieu_toi), ts(inner.dong_bo_luc)].sort().pop(); // giờ đọc mới nhất của tệp
      if (f.cong_no_kh && chot) f.cong_no_kh.chot_so_luc = chot;
      if (f.data_khach) { // đối chiếu file data khách: GD thấy cả đội, sale chỉ thấy khách của mình
        const mine = Object.entries(f.nv).find(([t]) => tenMa[t] === ma)?.[1];
        if (ma === "GD") (cur.thang[f.ky] ||= {}).data_kh = { chot, nv: f.nv }; else if (mine) (cur.thang[f.ky] ||= {}).data_kh = { ...mine, chot };
        continue;
      }
      if (f.cong_no_kh) { if (ma === "GD") cur.no_kh = f.cong_no_kh; continue; } // công nợ từng khách: chỉ gói GD
      if (f.vat) { // hóa đơn VAT từ app hepony: chỉ gói GD
        if (ma === "GD") { const x = f.vat; (cur.thang[x.ky] ||= {}).vat = { chot, tam_tinh: !!x.thang_chua_ket_thuc,
          hd: x.hd.map((h) => ({ hd: h.ma_don, ngay: String(h.ngay_ban || "").slice(0, 10), nv: h.nv || "", kh: h.ma_kh || "", ten: h.ten_kh || "", tien: h.tien || 0, tt: h.trang_thai, gui: h.ngay_gui_ke_toan || null, xuat: h.ngay_xuat || null, so: h.so_hd_vat || "" })) }; }
        else { const x = f.vat, mine = x.hd.filter((h) => tenMa[h.nv] === ma); // sale: chỉ hóa đơn của chính mình, không tiền, không SĐT
          if (mine.length || cur.thang[x.ky]?.vat) (cur.thang[x.ky] ||= {}).vat = { chot, tam_tinh: !!x.thang_chua_ket_thuc,
            hd: mine.map((h) => ({ hd: h.ma_don, ngay: String(h.ngay_ban || "").slice(0, 10), kh: h.ma_kh || "", ten: h.ten_kh || "", tt: h.trang_thai, gui: h.ngay_gui_ke_toan || null, xuat: h.ngay_xuat || null })) }; }
        continue;
      }
      if (f.cham_cong) { // chấm công: chỉ gói GD (số ngày, không chi tiết giờ)
        if (ma === "GD") { const x = f.cham_cong; (cur.thang[x.ky] ||= {}).cham_cong = { chot, tam_tinh: !!x.thang_chua_ket_thuc,
          nv: Object.fromEntries(x.nv.map((n) => [n.ten, { chuan: n.ngay_cong_chuan, cong: n.ngay_cong_thuc_te, phep: n.nghi_phep || 0, kp: n.nghi_khong_phep || 0, nghi: n.nghi_tong || 0, xem: n.chua_cham_cong_can_xem || 0, tre: n.di_tre_lan || 0, tre_phut: n.di_tre_tong_phut || 0,
            xem_ngay: (n.chi_tiet || []).filter((c) => /can_xem/.test(c.trang_thai || "")).map((c) => c.ngay).filter(Boolean) }])) }; }
        else { const x = f.cham_cong, n = x.nv.find((n) => tenMa[n.ten] === ma); // sale: chỉ số ngày nghỉ, đi trễ của chính mình
          if (n) (cur.thang[x.ky] ||= {}).cham_cong = { chot, tam_tinh: !!x.thang_chua_ket_thuc, phep: n.nghi_phep || 0, kp: n.nghi_khong_phep || 0, nghi: n.nghi_tong || 0, tre: n.di_tre_lan || 0 }; }
        continue;
      }
      if (f.thu_no) { // thu nợ theo hóa đơn (tên khách, không SĐT): chỉ gói GD
        if (ma === "GD") { const x = f.thu_no; (cur.thang[x.ky] ||= {}).thu_no = { chot, tam_tinh: !!x.thang_chua_ket_thuc,
          hd: x.hd.map((h) => ({ hd: h.ma_hd, loai: h.loai, ngay: String(h.ngay_ban || "").slice(0, 10), nv: h.nv || h.phu_trach_kh || "", kh: h.ma_kh || "", ten: h.ten_kh || "", tong: h.tong || 0, dau: h.con_no_dau_thang || 0, ps: h.phat_sinh_trong_thang || 0, cuoi: h.con_no_cuoi_ky || 0,
            tt: (h.thanh_toan || []).map((t) => [String(t.ngay).slice(0, 10), t.so_tien, t.loai || ""]) })) }; }
        else { const x = f.thu_no, mine = x.hd.filter((h) => tenMa[h.nv || h.phu_trach_kh] === ma); // sale: nợ hóa đơn của mình, chỉ mã khách để tra hạn, không tên, không SĐT
          if (mine.length || cur.thang[x.ky]?.thu_no) (cur.thang[x.ky] ||= {}).thu_no = { chot, tam_tinh: !!x.thang_chua_ket_thuc,
            hd: mine.map((h) => ({ kh: h.ma_kh || "", ngay: String(h.ngay_ban || "").slice(0, 10), dau: h.con_no_dau_thang || 0, ps: h.phat_sinh_trong_thang || 0, cuoi: h.con_no_cuoi_ky || 0, tt: (h.thanh_toan || []).map((t) => [String(t.ngay).slice(0, 10), t.so_tien]) })) }; }
        continue;
      }
      if (ma === "GD") {
        const t = (cur.thang[f.ky] ||= {});
        if (f.don) t.sdt = { ...(t.sdt || {}), ...Object.fromEntries(f.don.filter((d) => d.ma_kh && d.sdt).map((d) => [d.ma_kh, d.sdt])) };
        if (f.gd_khach) { t.khach = f.gd_khach; t.chot = chot; }
        continue;
      }
      if (f.don) { // đơn của người bán này (không có SĐT)
        const mine = f.don.filter((d) => tenMa[d.nv] === ma).map((d) => ({ hd: d.hd, ngay: String(d.ngay).slice(0, 10), kh: d.ma_kh || "", ten: d.ten_kh || "Khách lẻ", tien: d.tien, tra: d.loai === "tra" ? 1 : 0 }));
        const t = (cur.thang[f.ky] ||= {}); t.don = mine;
        const sdt = Object.fromEntries(f.don.filter((d) => tenMa[d.nv] === ma && d.ma_kh && d.sdt).map((d) => [d.ma_kh, d.sdt])); if (Object.keys(sdt).length) t.sdt = sdt; // SĐT khách của chính sale này (anh cho sale nhắn Zalo khách)
        t.chot = chot || t.chot; t.tam_tinh = !!f.thang_chua_ket_thuc; if (f.du_lieu_toi) t.du_lieu_toi = String(f.du_lieu_toi).replace("T", " ");
        if (!f.nhan_vien) { t.ngay = {}; for (const d of mine) { const x = (t.ngay[d.ngay] ||= { thuan: 0, so_hd: 0 }); x.thuan += d.tien; if (!d.tra) x.so_hd++; } }
      }
      if (!f.nhan_vien) continue;
      const r = f.nhan_vien.find((x) => tenMa[x.nv] === ma); if (!r) continue;
      cur.thang[f.ky] = { ...(cur.thang[f.ky] || {}), ngay: r.ngay, chot, tam_tinh: !!f.thang_chua_ket_thuc, khong_dung_khach_moi: !!f.khong_dung_khach_moi || process.env.NO_LIVE_K === "1" };
    }
    out.nv[id] = await seal(ub(k), cur);
  }
  return out;
}
module.exports = { writeLive };
if (require.main === module) (async () => {
  const [, , kF, inF, outF, tmF, ...files] = process.argv;
  const old = inF !== "-" && fs.existsSync(inF) ? JSON.parse(fs.readFileSync(inF, "utf8")) : null;
  const L = await writeLive(JSON.parse(fs.readFileSync(kF, "utf8")), old, JSON.parse(fs.readFileSync(tmF, "utf8")), files.map((f) => { const x = JSON.parse(fs.readFileSync(f, "utf8")); return x.khach && x.tong_no != null ? { cong_no_kh: x } : Array.isArray(x.hd) && x.ky && x.hd[0] && "trang_thai" in x.hd[0] ? { vat: x } : Array.isArray(x.hd) && x.ky ? { thu_no: x } : Array.isArray(x.nv) && x.nv[0] && "nghi_tong" in x.nv[0] ? { cham_cong: x } : x; }));
  fs.writeFileSync(outF, JSON.stringify(L)); console.log("ok", L.luc, Object.keys(L.nv).length, "nhân viên");
})().catch((e) => { console.error("LỖI", e.message); process.exit(1); });
