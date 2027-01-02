/* Lõi tính báo cáo marketing, dùng chung cho trang của nhân viên (bao-cao/) và trang lương của giám đốc (luong/).
   Mỗi dòng gửi lên đã mã hóa bằng khóa riêng của từng nhân viên, chỉ thêm chứ không sửa, xóa được. Giờ nộp lấy theo giờ máy chủ.
   Quyết định của giám đốc có thêm dấu xác thực (MAC) chỉ giám đốc tạo được, nên nhân viên không tự duyệt cho mình được. */
"use strict";
const MKT = (() => {
  // Mức có thể đổi nhanh
  const M = { gioBC: "18:00", gioKH: "09:00", videoMoiNgay: 3, soTam: 5, thuVideo: 5, muc: { de: 0, vua: 100000, kho: 200000 }, cachMa: 30, cachTu: "2027-01-04" }; // cachMa: mỗi mã cách nhau ít nhất 30 ngày mới được tính video hàng hóa, anh duyệt 02/01/2027, áp từ cachTu
  const LE = ["2027-01-01", "2027-04-30", "2027-05-01", "2027-09-02"]; // nghỉ lễ cố định, giám đốc bật tắt được từng ngày
  const LOAI = { anh: "Bộ ảnh", vh: "Video hàng hóa", hai: "Video kịch hài", ed: "Video đã edit", k: "Việc khác" };
  const TAM = ["Ảnh chính nền sạch", "Bao bì, thông tin trên nhãn", "Quy cách thùng, kích thước", "Đang sử dụng", "Có giá hoặc điểm nổi bật"];
  const te = new TextEncoder(), td = new TextDecoder();
  const ub = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0)), b64 = (u) => btoa(String.fromCharCode(...new Uint8Array(u)));
  const khoa = async (raw, dung) => crypto.subtle.importKey("raw", raw, "AES-GCM", false, [dung]);
  const hkdf = async (dk, info) => new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt: new Uint8Array(0), info: te.encode(info) }, await crypto.subtle.importKey("raw", typeof dk === "string" ? ub(dk) : dk, "HKDF", false, ["deriveBits"]), 256));
  const khoaNV = (dk, ma) => hkdf(dk, "mkt27|" + ma), khoaGD = (dk) => hkdf(dk, "mkt27gd");
  const idNV = async (ma) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", te.encode("mkt27|" + ma)))].map((x) => x.toString(16).padStart(2, "0")).join("").slice(0, 32);
  const hmac = (raw) => crypto.subtle.importKey("raw", raw, { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
  async function dong(raw, o) { // bảng tính có thể hiểu ô bắt đầu bằng dấu + là công thức, nên mã hóa lại tới khi không gặp
    const k = await khoa(raw, "encrypt"); for (;;) { const iv = crypto.getRandomValues(new Uint8Array(12)), i = b64(iv), c = b64(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, k, te.encode(JSON.stringify(o)))); if (/^[A-Za-z]/.test(i) && /^[A-Za-z]/.test(c)) return { i, c }; }
  }
  const mo = async (raw, e) => JSON.parse(td.decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: ub(e.i) }, await khoa(raw, "decrypt"), ub(e.c))));
  async function gui(url, ma, raw, o, gd) {
    if (gd) { const p = JSON.stringify(o); o = { t: "gd", p, m: b64(await crypto.subtle.sign("HMAC", await hmac(gd), te.encode(ma + "|" + p))) }; }
    const e = await dong(raw, o); if (e.c.length > 3000) throw new Error("Nội dung dài quá, chia làm nhiều lần nộp");
    let j = {}; try { j = await (await fetch(url, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify({ id: await idNV(ma), ...e }) })).json(); } catch { throw new Error("Gửi chưa được, kiểm tra mạng rồi thử lại"); }
    if (!j.ok) throw new Error("Gửi chưa được, thử lại sau");
  }
  // Đọc mọi dòng của các nhân viên trong ds: [{ma, k}]. Có khóa gd thì chỉ nhận quyết định đúng dấu xác thực
  async function tai(url, ds, gd) {
    let j; try { j = await (await fetch(url + (url.includes("?") ? "&" : "?") + "t=" + Date.now(), { cache: "no-store" })).json(); } catch { throw new Error("Chưa tải được báo cáo, kiểm tra mạng rồi thử lại"); }
    if (!Array.isArray(j.rows)) throw new Error("Chưa tải được báo cáo, thử lại sau");
    const hk = gd && await hmac(gd), R = {};
    for (const p of ds) { const id = await idNV(p.ma); R[p.ma] = [];
      for (const x of j.rows) if (x.id === id) try { let o = await mo(p.k, x); const g = o.t === "gd"; if (g) { if (hk && !await crypto.subtle.verify("HMAC", hk, ub(o.m), te.encode(p.ma + "|" + o.p))) continue; o = JSON.parse(o.p); } R[p.ma].push({ ...o, gd: g, luc: new Date(x.luc).toISOString() }); } catch {}
      R[p.ma].sort((a, b) => a.luc < b.luc ? -1 : a.luc > b.luc ? 1 : 0); }
    return R;
  }
  const vn = (iso) => new Date(iso).toLocaleString("sv-SE", { timeZone: "Asia/Ho_Chi_Minh" }), ngayOf = (iso) => vn(iso).slice(0, 10), gioOf = (iso) => vn(iso).slice(11, 16);
  const cong = (d, n) => { const x = new Date(d + "T00:00:00Z"); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); }, thu = (d) => new Date(d + "T00:00:00Z").getUTCDay();
  const tuanOf = (d) => cong(d, -((thu(d) + 6) % 7)), dmy = (d) => d.slice(8, 10) + "/" + d.slice(5, 7);
  const thuT = (d) => ["Chủ nhật", "Thứ Hai", "Thứ Ba", "Thứ Tư", "Thứ Năm", "Thứ Sáu", "Thứ Bảy"][thu(d)];
  function chuanLink(u) { try { const x = new URL(String(u).trim()); if (!/^https?:$/.test(x.protocol) || !x.hostname.includes(".")) return null; for (const k of [...x.searchParams.keys()]) if (/^(utm_|fbclid|mibextid|igsh|si$|_t$|_r$|rdid|share_url|is_from_webapp|sender_device|usp$)/.test(k)) x.searchParams.delete(k); x.hash = ""; return x.href; } catch { return null; } }
  const soLink = (u) => { const c = chuanLink(u); return c && c.replace(/^https?:\/\/(www\.|m\.|web\.)?/, "").replace(/\/(?=\?|$)/, ""); };
  // "Video đã edit" chỉ ghi nhận công việc, không tính tiền. Cùng một link, sau khi đăng vẫn nộp được ở mục video, nên không xét trùng chéo
  const maLink = (x) => { const s = soLink(x.u); return s && (x.l === "ed" ? "ed " : "") + s; };
  const maSP = (s) => String(s || "").trim().replace(/\s+/g, " ").toUpperCase(), cachNgay = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);
  // Ngày gần nhất mã này đã có video được tính, nếu chưa đủ 30 ngày. truoc: Map mã -> ngày
  const ganNgay = (truoc, sp, ng) => { const d = truoc.get(maSP(sp)); return ng >= M.cachTu && d && cachNgay(d, ng) < M.cachMa ? d : null; };
  const nghiCua = (rows) => { const o = {}; for (const r of rows) if (r.gd && r.t === "n") o[r.ngay] = !!r.co; return (d) => o[d] ?? (thu(d) === 0 || LE.includes(d)); };
  const lamTuan = (t, nghi) => [0, 1, 2, 3, 4, 5, 6].map((i) => cong(t, i)).filter((d) => !nghi(d));
  const kip = (iso, ngay, gio) => vn(iso).slice(0, 16) < ngay + " " + gio || vn(iso).slice(0, 16) === ngay + " " + gio;
  // Gom dữ liệu một lần cho mọi tháng
  function gom(R) {
    const P = {}, thay = new Map(), moi = [];
    for (const [ma, rows] of Object.entries(R)) {
      const p = P[ma] = { nghi: nghiCua(rows), kh: {}, tk: {}, it: [], bc: {}, yt: {}, qd: {}, mt: null }, co = new Set();
      for (const r of rows) if (r.gd) { if (r.t === "d") p.qd[r.id] = r; if (r.t === "mt") p.mt = r; }
      for (const r of rows) { if (r.gd) continue; const ng = ngayOf(r.luc);
        if (r.t === "kh" && Array.isArray(r.d) && /^\d{4}-\d\d-\d\d$/.test(r.tuan)) p.kh[r.tuan] ||= { luc: r.luc, d: r.d.slice(0, 40).map((x) => ({ k: x.k === "v" ? "v" : "k", ten: String(x.ten || ""), sl: x.k === "v" ? Math.max(1, Math.min(200, Math.round(+x.sl) || 1)) : 1 })) };
        if (r.t === "tk" && /^\d{4}-\d\d-\d\d$/.test(r.tuan)) p.tk[r.tuan] ||= { luc: r.luc, txt: String(r.txt || "") };
        if (r.t === "yt" && r.id && !co.has(r.id)) { co.add(r.id); p.yt[r.id] = { ...r, ng, kq: [] }; }
        if (r.t === "kq" && r.id && !co.has(r.id) && p.yt[r.yt]) { co.add(r.id); p.yt[r.yt].kq.push({ ...r, ng }); }
        if (r.t === "bc") { const b = p.bc[ng] ||= { luc: r.luc, gc: [] }; if (r.gc) b.gc.push(String(r.gc)); for (const x of r.it || []) if (x.id && !co.has(x.id) && LOAI[x.l] && soLink(x.u)) { co.add(x.id); const it = { ...x, ma, ng, luc: r.luc, qd: p.qd[x.id]?.kq || null, ghi: p.qd[x.id]?.ghi || "" }; p.it.push(it); moi.push(it); } }
      } }
    // Link trùng (kể cả giữa hai bạn): chỉ tính lần nộp đầu, trừ khi lần đầu bị trả lại
    moi.sort((a, b) => a.luc < b.luc ? -1 : 1); for (const x of moi) { const s = maLink(x); if (thay.has(s)) x.trung = thay.get(s); else if (x.qd !== "lai" && x.qd !== "loai") thay.set(s, x); }
    // Video hàng hóa trùng mã trong 30 ngày: chờ giám đốc bấm Đạt (ví dụ video anh giao) mới tính
    const truoc = new Map(); for (const x of moi) { if (x.l !== "vh" || x.trung) continue; x.gan = ganNgay(truoc, x.sp, x.ng); if (tinhDuoc(x)) truoc.set(maSP(x.sp), x.ng); }
    return P;
  }
  const tinhDuoc = (x) => !x.trung && x.qd !== "lai" && x.qd !== "loai" && (x.qd === "dat" || (x.l === "vh" && !x.gan) || x.l === "ed" || x.l === "k");
  function tuanCua(p, t, nay) { // kế hoạch và kết quả một tuần
    const lam = lamTuan(t, p.nghi), kh = p.kh[t], san = lam.length * M.videoMoiNgay; if (!lam.length) return { t, nghi: true };
    const kipKH = !!kh && kip(kh.luc, lam[0], M.gioKH), I = p.it.filter((x) => tuanOf(x.ng) === t), d = (kh?.d || []).map((k, i) => ({ ...k, lam: I.filter((x) => (x.l === "vh" ? "v" : x.l) === k.k && +x.kh === i && x.kh !== null && x.kh !== "" && tinhDuoc(x)).length }));
    const phai = d.reduce((a, k) => a + k.sl, 0) + Math.max(0, san - d.filter((k) => k.k === "v").reduce((a, k) => a + k.sl, 0)), xong = d.reduce((a, k) => a + Math.min(k.sl, k.lam), 0);
    const cuoi = lam[lam.length - 1], tk = p.tk[t];
    return { t, lam, kh, kip: kipKH, san, d, phai, xong, pct: kipKH ? Math.round(xong / phai * 1000) / 10 : 0, het: !kip(nay, lam[0], M.gioKH), cuoi, tk, tkKip: !!tk && ngayOf(tk.luc) === cuoi && kip(tk.luc, cuoi, M.gioBC), tkHet: !kip(nay, cuoi, M.gioBC) };
  }
  function tienYT(y, p) { // nửa cho đúng hạn, nửa cho đạt con số đã ghi. Chỉ trả khi giám đốc bấm Đạt ở kết quả
    const q = p.qd[y.id], k = y.kq.find((x) => p.qd[x.id]?.kq === "dat"); if (q?.kq !== "dat" || !k) return null;
    const muc = M.muc[q.muc] ?? 0, can = q.so ?? y.so; return { ng: k.ng, tien: (k.ng <= y.han ? muc / 2 : 0) + (+k.so >= +can ? muc / 2 : 0) };
  }
  // Kết quả tháng ky của mọi người tới thời điểm nay
  function thang(P, ky, nay = new Date().toISOString()) {
    const o = {}, hai = Object.values(P).flatMap((p) => p.it).filter((x) => x.l === "hai" && x.ng.startsWith(ky) && tinhDuoc(x)).length, homNay = ngayOf(nay);
    for (const [ma, p] of Object.entries(P)) {
      const ngay = []; for (let d = ky + "-01"; d.startsWith(ky); d = cong(d, 1)) { const b = p.bc[d], phai = !p.nghi(d), I = p.it.filter((x) => x.ng === d); if (phai || b) ngay.push({ d, phai, b, it: I, kip: I.some((x) => !x.trung && kip(x.luc, d, M.gioBC)), het: !kip(nay, d, M.gioBC) }); }
      const T = []; for (let t = tuanOf(ky + "-01"); t <= ky + "-31"; t = cong(t, 7)) if (t.startsWith(ky)) { const w = tuanCua(p, t, nay); if (!w.nghi) T.push(w); }
      const D = ngay.filter((x) => x.phai), it = p.it.filter((x) => x.ng.startsWith(ky)), bc = D.filter((x) => x.kip).length + T.filter((x) => x.tkKip).length, yt = Object.values(p.yt).map((y) => tienYT(y, p)).filter((x) => x && x.ng.startsWith(ky));
      o[ma] = { ngay, T, it, hai, bc, bcPhai: D.length + T.length, bcToi: D.filter((x) => x.het || x.kip).length + T.filter((x) => x.tkHet || x.tkKip).length, anh: it.filter((x) => x.l === "anh" && tinhDuoc(x)).length, vh: it.filter((x) => x.l === "vh" && tinhDuoc(x)).length, kh: T.length ? Math.round(T.reduce((a, w) => a + w.pct, 0) / T.length * 10) / 10 : 0, yt: yt.reduce((a, x) => a + x.tien, 0), sai: it.filter((x) => x.qd === "loai").length, nay: ngay.find((x) => x.d === homNay) || null };
    }
    return o;
  }
  // Việc chờ giám đốc bấm
  function cho(p, ma) {
    const L = p.it.filter((x) => (x.l === "anh" || x.l === "hai" || x.gan) && !x.qd && !x.trung).map((x) => ({ loai: x.l, ma, x }));
    for (const y of Object.values(p.yt)) { const q = p.qd[y.id]; if (!q) L.push({ loai: "yt", ma, x: y }); else if (q.kq === "dat" && !y.kq.some((k) => p.qd[k.id]?.kq === "dat")) { const k = y.kq[y.kq.length - 1]; if (k && !p.qd[k.id]) L.push({ loai: "kq", ma, x: k, y }); } }
    return L;
  }
  const bam = (s) => { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; };
  const thuVideo = (p, t) => p.it.filter((x) => x.l === "vh" && !x.trung && !x.gan && tuanOf(x.ng) === t).sort((a, b) => bam(a.id + t) - bam(b.id + t)).slice(0, M.thuVideo);
  return { M, LOAI, TAM, idNV, khoaNV, khoaGD, gui, tai, gom, thang, tuanCua, cho, thuVideo, tinhDuoc, tienYT, chuanLink, soLink, maLink, maSP, ganNgay, tuanOf, ngayOf, gioOf, cong, dmy, thuT, lamTuan, kip, mo, ub, b64 };
})();
if (typeof module !== "undefined") module.exports = MKT;
