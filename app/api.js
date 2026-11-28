const enc = function (o) {
  if (!o) return '';
  var p = new URLSearchParams();
  Object.keys(o).forEach(function (k) {
    var v = o[k];
    if (v === undefined || v === null || v === '') return;
    if (Object.prototype.toString.call(v) === '[object Array]') { v.forEach(function (x) { if (x !== '' && x != null) p.append(k, x); }); return; }
    p.set(k, v);
  });
  var s = p.toString();
  return s ? ('?' + s) : '';
};
export async function api(path, opt) {
  opt = opt || {};
  var init = { credentials: 'same-origin', headers: {} };
  if (opt.body !== undefined) {
    init.method = 'POST';
    init.headers['content-type'] = 'application/json';
    init.body = JSON.stringify(opt.body);
  }
  var r = await fetch('/api' + path + enc(opt.query), init);
  var data = {};
  try { data = await r.json(); } catch (e) {}
  if (!r.ok) throw new Error((data && data.error) ? data.error : ('请求失败 ' + r.status));
  if (data && data.error) throw new Error(data.error);
  return data;
}
export function get(p, q) { return api(p, { query: q }); }
export function post(p, b) { return api(p, { body: b || {} }); }
