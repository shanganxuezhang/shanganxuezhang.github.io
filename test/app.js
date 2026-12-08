/* 尚岸学长的学业摸底 · 主逻辑
   —— 三视图（封面 / 答题 / 报告），状态存在 localStorage，关掉再开能续答 */
(function () {
'use strict';

var WX_ID = 'shang_an_baaa';
var LIMIT = 90 * 60;                 // 90 分钟，到点不强制交卷
var K_STATE = 'ss_test_state_v1';
var K_REPORT = 'ss_test_report_v1';

/* 微信二维码：页面一进来就预载，成绩卡绘制时直接同步用。
   同源加载不会污染 canvas，toDataURL 正常。没加载好就退化成纯文字（不影响出图）。 */
var QR_IMG = new Image();
var QR_READY = false;
var QR_WAITERS = [];
QR_IMG.onload = function () {
  QR_READY = true;
  QR_WAITERS.splice(0).forEach(function (f) { try { f(); } catch (e) {} });
};
QR_IMG.onerror = function () { QR_WAITERS.splice(0).forEach(function (f) { try { f(); } catch (e) {} }); };
QR_IMG.src = 'assets/qr.png';

function whenQR(cb) {
  if (QR_READY) return cb();
  QR_WAITERS.push(cb);
  setTimeout(function () { if (!QR_READY) cb(); }, 3000);   // 兜底：3 秒还没好就先出图
}

var $ = function (id) { return document.getElementById(id); };
var esc = function (s) {
  return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
};
function store(k, v) { try { v === undefined ? localStorage.removeItem(k) : localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
function load(k) { try { var s = localStorage.getItem(k); return s ? JSON.parse(s) : null; } catch (e) { return null; } }

/* ---------------- 题库组装 ---------------- */
var MATH = (window.BANK_MATH || []).map(function (q, i) { return Object.assign({}, q, { uid: 'M' + i, subj: 'math' }); });
var EN = (window.BANK_EN || []).map(function (q, i) { return Object.assign({}, q, { uid: 'E' + i, subj: 'en' }); });

var SUBJ_NAME = { math: '数学', en: '英语' };

function poolOf(mode) {
  if (mode === 'math') return MATH.slice();
  if (mode === 'en') return EN.slice();
  return MATH.concat(EN);
}

/* ---------------- 状态 ---------------- */
var S = {
  view: 'start',
  mode: 'all',
  name: '',
  list: [],
  i: 0,
  ans: {},      // uid -> 0..3
  mark: {},     // uid -> 1
  elapsed: 0,
  submitted: false
};

function saveState() {
  store(K_STATE, {
    mode: S.mode, name: S.name, i: S.i, ans: S.ans, mark: S.mark,
    elapsed: S.elapsed, submitted: S.submitted, ts: Date.now()
  });
}
function clearState() { store(K_STATE, undefined); }

/* ---------------- 视图切换 ---------------- */
function show(v) {
  S.view = v;
  $('v-start').classList.toggle('hide', v !== 'start');
  $('v-quiz').classList.toggle('hide', v !== 'quiz');
  $('v-report').classList.toggle('hide', v !== 'report');
  window.scrollTo(0, 0);
}

/* ---------------- 计时 ---------------- */
var timerId = null, warned = false;
function startTimer() {
  stopTimer();
  timerId = setInterval(function () {
    S.elapsed++;
    renderTimer();
    if (S.elapsed % 20 === 0) saveState();
  }, 1000);
  renderTimer();
}
function stopTimer() { if (timerId) { clearInterval(timerId); timerId = null; } }

function renderTimer() {
  var left = LIMIT - S.elapsed;
  var el = $('qTimer');
  if (left <= 0) {
    el.textContent = '已超时';
    el.classList.add('warn');
    if (!warned) {
      warned = true;
      // 不强制交卷，只提醒一次
      var tip = document.createElement('div');
      tip.style.cssText = 'position:fixed;left:50%;top:64px;transform:translateX(-50%);z-index:99;' +
        'background:#1A1A1A;color:#fff;font-size:13px;padding:10px 16px;border-radius:10px;max-width:86vw;text-align:center';
      tip.textContent = '90 分钟到了，但你可以继续做完 —— 这本来就是摸底，不是考试。';
      document.body.appendChild(tip);
      setTimeout(function () { tip.remove(); }, 5200);
    }
    return;
  }
  var m = Math.floor(left / 60), s = left % 60;
  el.textContent = (m < 10 ? '0' : '') + m + ':' + (s < 10 ? '0' : '') + s;
  el.classList.toggle('warn', left < 300);
}

/* ---------------- 渲染答题 ---------------- */
function renderQ() {
  var q = S.list[S.i];
  if (!q) return;
  var total = S.list.length;
  var answered = Object.keys(S.ans).length;

  $('qSubj').textContent = SUBJ_NAME[q.subj];
  $('qProg').textContent = '已答 ' + answered + ' / ' + total;
  $('qNo').textContent = '第 ' + (S.i + 1) + ' 题 · 共 ' + total + ' 题';
  $('qLv').textContent = { L1: '基础层', L2: '高中层', L3: '大一层', L4: '考纲层' }[q.lv] || q.lv;
  $('qLv').className = 'pill lv-' + q.lv;
  $('qMod').textContent = q.mod;
  $('qText').innerHTML = q.q;

  var picked = S.ans[q.uid];
  var html = '';
  for (var k = 0; k < q.o.length; k++) {
    html += '<button class="opt' + (picked === k ? ' on' : '') + '" data-k="' + k + '">' +
      '<span class="k">' + 'ABCD'[k] + '</span><span class="t">' + q.o[k] + '</span></button>';
  }
  $('qOpts').innerHTML = html;

  $('progBar').style.width = (answered / total * 100).toFixed(1) + '%';
  $('btnPrev').disabled = S.i === 0;
  var last = S.i === total - 1;
  $('btnNext').textContent = last ? '交卷看报告' : '下一题';
  $('btnMark').textContent = S.mark[q.uid] ? '已标记' : '标记';
  $('btnMark').style.color = S.mark[q.uid] ? '#E25C00' : '';
}

$('qOpts').addEventListener('click', function (e) {
  var b = e.target.closest('.opt');
  if (!b) return;
  var q = S.list[S.i];
  var k = +b.dataset.k;
  var from = S.i;                       // 记下点击时所在的题，防止快速连点时多跳
  S.ans[q.uid] = (S.ans[q.uid] === k) ? undefined : k;
  if (S.ans[q.uid] === undefined) delete S.ans[q.uid];
  saveState();
  renderQ();
  // 选完自动跳下一题（最后一题不跳）；若这期间用户已手动翻页，就不再跳
  if (from < S.list.length - 1) {
    setTimeout(function () {
      if (S.i === from && S.ans[q.uid] === k) go(from + 1);
    }, 240);
  }
});

function go(n) {
  if (n < 0 || n >= S.list.length) return;
  S.i = n; saveState(); renderQ();
}
$('btnPrev').onclick = function () { go(S.i - 1); };
$('btnNext').onclick = function () {
  if (S.i === S.list.length - 1) submit();
  else go(S.i + 1);
};
$('btnMark').onclick = function () {
  var q = S.list[S.i];
  if (S.mark[q.uid]) delete S.mark[q.uid]; else S.mark[q.uid] = 1;
  saveState(); renderQ(); renderSheet();
};

/* ---------------- 答题卡 ---------------- */
function renderSheet() {
  var html = '';
  for (var i = 0; i < S.list.length; i++) {
    var q = S.list[i];
    var cls = 'grid-btn';
    if (S.ans[q.uid] !== undefined) cls += ' done';
    if (S.mark[q.uid]) cls += ' mark';
    if (i === S.i) cls += ' cur';
    html += '<button class="' + cls + '" data-i="' + i + '">' + (i + 1) + '</button>';
  }
  $('sheetGrid').innerHTML = html;
}
$('sheetGrid').addEventListener('click', function (e) {
  var b = e.target.closest('button');
  if (!b) return;
  go(+b.dataset.i);
  closeSheet();
});
function openSheet() { renderSheet(); $('mask').classList.add('on'); $('sheet').classList.add('on'); }
function closeSheet() { $('mask').classList.remove('on'); $('sheet').classList.remove('on'); }
$('btnSheet').onclick = openSheet;
$('mask').onclick = closeSheet;

/* ---------------- 交卷 ---------------- */
function submit() {
  var total = S.list.length, answered = 0;
  for (var i = 0; i < total; i++) if (S.ans[S.list[i].uid] !== undefined) answered++;
  var miss = total - answered;
  var msg = miss > 0
    ? '还有 ' + miss + ' 题没答，未答按错算。确定现在交卷？'
    : '全部答完了，交卷看报告？';
  if (!confirm(msg)) return;

  stopTimer();
  S.submitted = true;
  var res = grade();
  store(K_REPORT, res);
  clearState();
  renderReport(res);
  show('report');
  window.scrollTo(0, 0);
}
$('btnSubmitTop').onclick = submit;
$('btnSubmitSheet').onclick = function () { closeSheet(); submit(); };

/* ---------------- 判分 ---------------- */
function grade() {
  var subs = { math: { key: 'math', name: '数学', c: 0, t: 0, lv: {}, mods: {} }, en: { key: 'en', name: '英语', c: 0, t: 0, lv: {}, mods: {} } };
  var items = [];
  S.list.forEach(function (q) {
    var s = subs[q.subj];
    s.t++;
    s.lv[q.lv] = s.lv[q.lv] || { c: 0, t: 0 };
    s.lv[q.lv].t++;
    s.mods[q.mod] = s.mods[q.mod] || { c: 0, t: 0 };
    s.mods[q.mod].t++;
    var picked = S.ans[q.uid];
    var ok = picked === q.a;
    if (ok) { s.c++; s.lv[q.lv].c++; s.mods[q.mod].c++; }
    items.push({ uid: q.uid, q: q, picked: picked, ok: ok });
  });
  var subList = [];
  ['math', 'en'].forEach(function (k) { if (subs[k].t > 0) subList.push(subs[k]); });

  var score = 0, answered = 0, total = S.list.length;
  subList.forEach(function (s) { score += s.c; });
  items.forEach(function (it) { if (it.picked !== undefined) answered++; });

  return {
    v: 1, ts: Date.now(), name: S.name, mode: S.mode,
    total: total, answered: answered, score: score,
    elapsed: S.elapsed, subs: subList, items: items,
    code: 'SX-' + codeDate() + '-' + String(Math.floor(Math.random() * 9000) + 1000)
  };
}
function codeDate() {
  var d = new Date();
  return (d.getMonth() + 1) + '' + (d.getDate() < 10 ? '0' : '') + d.getDate();
}

/* ---------------- 判定 ---------------- */
function rate(lv) { return lv.t ? lv.c / lv.t : 0; }

function subjectVerdict(s) {
  var L1 = rate(s.lv.L1 || { c: 0, t: 1 }), L2 = rate(s.lv.L2 || { c: 0, t: 1 });
  var L3 = rate(s.lv.L3 || { c: 0, t: 1 }), L4 = rate(s.lv.L4 || { c: 0, t: 1 });
  var M = {
    math: [
      [L1 < 0.55, '基础断层', '初中到高一的运算和函数还没扎住。这时候直接刷高数真题，等于在沙地上盖楼 —— 先把因式分解、二次函数、指数对数练到不出错，两周就能补回来。'],
      [L2 < 0.45, '高中断层', '基础运算没问题，但高中函数、三角、数列这块是断的。专转本的高数全靠这三样撑着，跳过它们去学极限会很痛苦。'],
      [L3 < 0.45, '大一没跟上', '高中底子还在，但极限和求导没真正学进去。这是专转本分值最大的一块，也是最能短期见效的一块 —— 集中两周攻下来，分数会有明显变化。'],
      [L4 < 0.45, '考纲不熟', '极限和导数你摸到门了，卡在积分和应用。说明公式会背，但没练过成套的计算 —— 缺的是手上的熟练度，不是理解。'],
      [true, '可以直接上真题', '四层都没触发断层，知识点不用再系统补了。接下来练套卷节奏和计算准确率，把考纲层（积分和应用）最后那点分磨上去。']
    ],
    en: [
      [L1 < 0.55, '语法地基不稳', '时态、主谓一致、介词搭配这些最基础的东西还在丢分。这类题不用读懂文章就能拿分，是英语里最好捡的分，先把它们捡回来。'],
      [L2 < 0.45, '从句和非谓语是坎', '简单句没问题，一到从句、非谓语、虚拟语气就开始猜。这两块是专转本英语的分水岭，过了这一关，阅读和翻译会跟着好起来。'],
      [L3 < 0.45, '单词和搭配拖后腿', '语法框架有了，但词汇量和固定搭配跟不上 —— 句子能读个大概，选项选不准。这个只能靠每天固定投入，没有捷径。'],
      [L4 < 0.45, '长文章读不动', '单句没问题，一遇到成篇阅读就乱。缺的不是词汇，是"先看题干、回原文定位"的方法和耐心。'],
      [true, '整体过关', '各层都过了线，基础语法和词汇不用再补。接下来练阅读速度和真题手感，掉分的地方做题时自己记下来。']
    ]
  };
  var arr = M[s.key];
  for (var i = 0; i < arr.length; i++) if (arr[i][0]) return { tag: arr[i][1], text: arr[i][2] };
  return { tag: '待评估', text: '' };
}

function overallVerdict(res) {
  if (res.subs.length === 2) {
    var a = res.subs[0], b = res.subs[1];
    var ra = a.c / a.t, rb = b.c / b.t;
    var low = ra < rb ? a : b, high = ra < rb ? b : a;
    if (ra < 0.4 && rb < 0.4) return '两科都还没到及格线，但这不是坏事 —— 摸底的价值就在于，你现在知道该从哪一块开始，而不是到处乱抓。';
    if (Math.abs(ra - rb) > 0.25) return '两科不均衡：' + high.name + '明显强于' + low.name + '。提分策略要分开走 —— ' + low.name + '先补地基，' + high.name + '保持手感就行，别平均用力。';
    return '两科水平比较接近，说明你的学习投入是均衡的，接下来拼的是效率和方法，不是时间。';
  }
  return '单科测试只能看一半，建议抽时间把另一科也测一遍 —— 专转本是两科一起算分的，短板决定结果。';
}

/* ---------------- 报告渲染 ---------------- */
function pct(x) { return Math.round(x * 100); }
function barCls(p) { return p < 50 ? 'low' : (p < 75 ? 'mid' : 'high'); }

function renderReport(res) {
  var h = '';
  var conv = res.subs.map(function (s) { return Math.round(s.c / s.t * 150); });
  var convSum = conv.reduce(function (a, b) { return a + b; }, 0);

  /* ① 分数 */
  h += '<div class="rep-hero">';
  h += '<div class="k">' + (res.name ? esc(res.name) + '的' : '你的') + '学业摸底结果</div>';
  h += '<div class="score-big">' + res.score + '<small> / ' + res.total + '</small></div>';
  h += '<div class="conv">' + (res.subs.length === 2
    ? '按专转本公共课 <b>150 分制</b>折算：数学约 <b>' + conv[0] + '</b> 分，英语约 <b>' + conv[1] + '</b> 分（合计 ' + convSum + ' / 300）'
    : res.subs[0].name + '按 <b>150 分制</b>折算约 <b>' + conv[0] + '</b> 分') + '</div>';
  h += '<div class="conv" style="color:#9B9B9B;font-size:12.5px">答了 ' + res.answered + ' / ' + res.total + ' 题 · 用时 ' +
    Math.floor(res.elapsed / 60) + ' 分 ' + (res.elapsed % 60) + ' 秒</div>';
  h += '<button class="btn card-btn" id="btnCard">生成我的成绩卡 · 可保存图片</button>';
  h += '</div>';

  /* 判定 */
  var verds = res.subs.map(subjectVerdict);
  var mainIdx = 0;
  if (res.subs.length === 2) {
    mainIdx = (res.subs[0].c / res.subs[0].t) <= (res.subs[1].c / res.subs[1].t) ? 0 : 1;
  }
  if (res.answered === 0) {
    h += '<div class="verdict" style="background:#FEF2F2;border-color:#FECACA"><div class="t" style="color:#DC2626">这份报告参考价值有限</div>' +
      '<div class="d" style="color:#7F1D1D">你一道题都没答就交卷了，下面的分层正确率全是 0%，诊断也就没意义。' +
      '回去把题做一遍再来 —— 不会的题可以随便选一个，但<b>至少要让系统看到你答到哪一题</b>。</div></div>';
  }
  var bothGood = res.subs.every(function (x) { return x.c / x.t >= 0.7; });
  var headTxt = (res.subs.length === 2 && bothGood)
    ? '诊断结论 · 两科都稳，可以冲真题了'
    : '诊断结论 · ' + res.subs[mainIdx].name + '是当前短板';
  h += '<div class="verdict"><div class="t">' + headTxt + '</div>' +
    '<div class="d"><b>' + verds[mainIdx].tag + '。</b>' + verds[mainIdx].text + '</div></div>';
  h += '<div class="verdict" style="background:#fff;border-color:#EEEEEE"><div class="t" style="color:#565656">整体判断</div>' +
    '<div class="d" style="color:#1A1A1A">' + overallVerdict(res) + '</div></div>';

  /* ② 分科 */
  h += '<div class="card"><h2><span class="n">1</span>分科得分</h2><div class="subj-row">';
  res.subs.forEach(function (s, i) {
    h += '<div class="subj"><div class="n">' + s.name + '</div><div class="s">' + s.c + '<small> / ' + s.t + '</small></div>' +
      '<div class="c2">折算 ' + conv[i] + ' / 150　正确率 ' + pct(s.c / s.t) + '%</div></div>';
  });
  h += '</div>';
  if (res.subs.length === 2) {
    h += '<div class="verdict" style="margin-top:16px;background:#FAFAFA;border-color:#EEEEEE;padding:13px 15px">' +
      '<div class="d" style="color:#565656;font-size:13.5px"><b>' + res.subs[mainIdx].name + '：</b>' + verds[mainIdx].text + '</div></div>';
    var oi = mainIdx === 0 ? 1 : 0;
    h += '<div class="verdict" style="margin-top:10px;background:#FAFAFA;border-color:#EEEEEE;padding:13px 15px">' +
      '<div class="d" style="color:#565656;font-size:13.5px"><b>' + res.subs[oi].name + '：</b>' + verds[oi].text + '</div></div>';
  }
  h += '</div>';

  /* ③ 四层 */
  h += '<div class="card"><h2><span class="n">2</span>四层正确率<span class="tip">看断层在哪一层</span></h2>';
  var LVNAME = { L1: '基础层', L2: '高中层', L3: '大一层', L4: '考纲层' };
  res.subs.forEach(function (s) {
    h += '<div style="font-size:13px;color:#9B9B9B;margin:4px 0 10px">' + s.name + '</div>';
    ['L1', 'L2', 'L3', 'L4'].forEach(function (k) {
      var v = s.lv[k]; if (!v) return;
      var p = pct(v.c / v.t);
      h += '<div class="lvrow"><div class="nm"><b>' + LVNAME[k] + '</b></div>' +
        '<div class="bar"><i class="' + barCls(p) + '" style="width:' + p + '%"></i></div>' +
        '<div class="pct">' + p + '%</div></div>';
    });
    h += '<div style="height:10px"></div>';
  });
  h += '<div class="hintline">绿 ≥75%，黄 50–74%，红 &lt;50%。<b>第一个变红的层，就是你的起点</b> —— 从它开始补，别从考纲往里钻。</div></div>';

  /* ④ 雷达 */
  h += '<div class="card"><h2><span class="n">3</span>模块掌握度<span class="tip">哪块是空的，一眼看得出</span></h2>';
  res.subs.forEach(function (s) {
    var names = Object.keys(s.mods);
    var vals = names.map(function (n) { return pct(s.mods[n].c / s.mods[n].t); });
    h += '<div style="font-size:13px;color:#9B9B9B;margin:2px 0 6px">' + s.name + '</div>';
    h += '<div class="radar-wrap">' + radarSVG(names, vals, s.mods) + '</div>';
  });
  h += '</div>';

  /* ⑤ 失分结构 */
  var lossAll = [];
  res.subs.forEach(function (s) {
    Object.keys(s.mods).forEach(function (n) {
      var v = s.mods[n];
      var lost = v.t - v.c;
      if (lost > 0) lossAll.push({ name: n, subj: s.name, lost: lost, t: v.t });
    });
  });
  lossAll.sort(function (a, b) { return b.lost - a.lost; });
  var maxLost = lossAll.length ? lossAll[0].lost : 1;
  h += '<div class="card"><h2><span class="n">4</span>失分结构<span class="tip">分都丢在哪了</span></h2>';
  if (!lossAll.length) {
    h += '<div class="hintline">全对，没有失分项。</div>';
  } else {
    h += '<div class="loss">';
    lossAll.slice(0, 8).forEach(function (x) {
      h += '<div class="loss-row"><div class="nm">' + x.name + '</div>' +
        '<div class="bar"><i style="width:' + (x.lost / maxLost * 100) + '%"></i></div>' +
        '<div class="v">' + x.lost + ' / ' + x.t + '</div></div>';
    });
    h += '</div>';
    var top2 = lossAll.slice(0, 2).map(function (x) { return x.name; });
    h += '<div class="hintline" style="margin-top:14px">丢分最集中的是 <b>' + top2.join('、') + '</b>。' +
      '这部分一共丢了 ' + lossAll.slice(0, 2).reduce(function (a, b) { return a + b.lost; }, 0) +
      ' 题的分数 —— 先把这两个洞堵上，比什么都快。</div>';
  }
  h += '</div>';

  /* ⑥ 错题 */
  var wrongs = res.items.filter(function (it) { return !it.ok; });
  h += '<div class="card"><h2><span class="n">5</span>错题逐题解析<span class="tip">共 ' + wrongs.length + ' 题</span></h2>';
  if (!wrongs.length) {
    h += '<div class="hintline">一道没错。这份卷子对你来说偏简单了，直接去刷真题套卷吧。</div>';
  } else {
    h += '<div id="wrongList">';
    wrongs.forEach(function (it, idx) {
      var q = it.q;
      var cls = idx >= 10 ? ' wrong-item hide extra-wrong' : ' wrong-item';
      h += '<div class="' + cls + '">';
      var origNo = parseInt(q.uid.slice(1), 10) + 1;
      h += '<div class="wt"><span class="idx">' + (q.subj === 'math' ? '数学' : '英语') + ' ' + origNo + '题</span>' + q.q + '</div>';
      h += '<div class="ans">';
      if (it.picked === undefined) {
        h += '<span class="skip">未作答</span>';
      } else {
        h += '<span class="bad">你选 ' + 'ABCD'[it.picked] + '. ' + q.o[it.picked] + '</span>';
      }
      h += '<span class="ok">正确 ' + 'ABCD'[q.a] + '. ' + q.o[q.a] + '</span>';
      h += '</div>';
      h += '<div class="exp">' + q.e + '</div>';
      h += '</div>';
    });
    h += '</div>';
    if (wrongs.length > 10) {
      h += '<button class="btn ghost more-wrong" id="btnMoreWrong">展开剩下 ' + (wrongs.length - 10) + ' 道错题</button>';
    }
  }
  h += '</div>';

  /* ⑦ 学习规划 + 学业规划 + 微信 */
  h += buildPlan(res, lossAll);

  /* 底部 */
  h += '<div class="rep-foot">报告编号 <span class="code">' + res.code + '</span><br>' +
    '这份报告只存在你这台设备的浏览器里，不会上传，也不会有人看到。<br>' +
    '过 3 周再做一遍，对比一下就知道有没有真进步。</div>';
  h += '<div class="rep-actions"><button class="btn ghost" id="btnAgain">再测一次</button>' +
    '<button class="btn" id="btnTop">回到顶部</button></div>';

  $('repBody').innerHTML = h;

  /* 事件 */
  var more = $('btnMoreWrong');
  if (more) more.onclick = function () {
    document.querySelectorAll('.extra-wrong').forEach(function (el) { el.classList.remove('hide'); });
    more.remove();
  };
  $('btnAgain').onclick = function () {
    if (!confirm('重新测一次？当前这份报告会被覆盖。')) return;
    resetAll();
  };
  $('btnTop').onclick = function () { window.scrollTo({ top: 0, behavior: 'smooth' }); };
  var cp = $('wxCopy');
  if (cp) cp.onclick = function () { copyText(WX_ID, cp); };
  var bc = $('btnCard');
  if (bc) bc.onclick = function () { openCard(res); };
}

/* ---------------- 成绩卡（Canvas 手绘，1080×1440） ---------------- */
function drawScoreCard(res) {
  var W = 1080, H = 1440;
  var cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  var g = cv.getContext('2d');
  var F = '"PingFang SC","Hiragino Sans GB","Microsoft YaHei",-apple-system,sans-serif';

  function rr(x, y, w, h, r) {
    g.beginPath();
    g.moveTo(x + r, y);
    g.arcTo(x + w, y, x + w, y + h, r);
    g.arcTo(x + w, y + h, x, y + h, r);
    g.arcTo(x, y + h, x, y, r);
    g.arcTo(x, y, x + w, y, r);
    g.closePath();
  }
  function wrap(text, maxW, font) {
    g.font = font;
    var lines = [], cur = '';
    for (var i = 0; i < text.length; i++) {
      var t = cur + text[i];
      if (g.measureText(t).width > maxW && cur) { lines.push(cur); cur = text[i]; }
      else cur = t;
    }
    if (cur) lines.push(cur);
    // 孤立的标点（只剩"。"这种）并回上一行，别让它单独占一行
    if (lines.length > 1 && /^[。，、；：！？…—）】」』]{1,2}$/.test(lines[lines.length - 1])) {
      lines[lines.length - 2] += lines.pop();
    }
    return lines;
  }

  /* 背景 */
  var bg = g.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, '#FFFFFF'); bg.addColorStop(.66, '#FFFFFF'); bg.addColorStop(1, '#FFF4EC');
  g.fillStyle = bg; g.fillRect(0, 0, W, H);
  g.fillStyle = '#F97316'; g.fillRect(0, 0, W, 8);

  g.textAlign = 'center'; g.textBaseline = 'middle';

  /* 顶部标签 */
  var label = '江苏专转本 · 学业摸底';
  g.font = '500 28px ' + F;
  var lw = g.measureText(label).width + 64;
  g.fillStyle = '#FFF4EC'; rr((W - lw) / 2, 60, lw, 58, 29); g.fill();
  g.strokeStyle = '#FFD9BE'; g.lineWidth = 2; g.stroke();
  g.fillStyle = '#E25C00'; g.fillText(label, W / 2, 89);

  /* 名字 */
  if (res.name) {
    g.font = '400 28px ' + F; g.fillStyle = '#9B9B9B';
    g.fillText(res.name + '的摸底成绩', W / 2, 162);
  }

  /* 大分数 */
  g.font = '800 168px ' + F;
  var scoreTxt = String(res.score);
  var sw = g.measureText(scoreTxt).width;
  g.font = '600 46px ' + F;
  var totalTxt = ' / ' + res.total;
  var tw = g.measureText(totalTxt).width;
  var sX = (W - sw - tw) / 2;
  g.textAlign = 'left';
  g.font = '800 168px ' + F; g.fillStyle = '#F97316';
  g.fillText(scoreTxt, sX, 294);
  g.font = '600 46px ' + F; g.fillStyle = '#B4B4B4';
  g.fillText(totalTxt, sX + sw, 344);
  g.textAlign = 'center';

  /* 折算 */
  var convTxt = res.subs.length === 2
    ? '按专转本公共课 150 分制折算：数学 ' + Math.round(res.subs[0].c / res.subs[0].t * 150) +
      ' · 英语 ' + Math.round(res.subs[1].c / res.subs[1].t * 150)
    : res.subs[0].name + '折算 ' + Math.round(res.subs[0].c / res.subs[0].t * 150) + ' / 150';
  g.font = '400 29px ' + F; g.fillStyle = '#565656';
  g.fillText(convTxt, W / 2, 392);

  /* 作答完整度：没答完必须让看的人知道，否则像真实水平 */
  var incomplete = res.answered < res.total;
  g.font = '400 23px ' + F;
  g.fillStyle = incomplete ? '#D97706' : '#9B9B9B';
  var mins = Math.floor(res.elapsed / 60);
  g.fillText('已答 ' + res.answered + ' / ' + res.total + ' 题 · ' +
    (mins < 1 ? '用时不到 1 分钟' : '用时 ' + mins + ' 分'), W / 2, 428);

  /* 分隔线 */
  g.strokeStyle = '#EEEEEE'; g.lineWidth = 2;
  g.beginPath(); g.moveTo(76, 462); g.lineTo(W - 76, 462); g.stroke();

  /* 分科卡 */
  var n = res.subs.length;
  var cw = n === 2 ? (W - 152 - 24) / 2 : (W - 152);
  res.subs.forEach(function (s, i) {
    var x = 76 + i * (cw + 24);
    g.fillStyle = '#FAFAFA'; rr(x, 480, cw, 148, 18); g.fill();
    g.textAlign = 'center';
    g.font = '400 27px ' + F; g.fillStyle = '#9B9B9B';
    g.fillText(s.name, x + cw / 2, 516);
    g.font = '700 46px ' + F; g.fillStyle = '#1A1A1A';
    var st = s.c + ' / ' + s.t;
    g.fillText(st, x + cw / 2, 568);
    g.font = '400 25px ' + F; g.fillStyle = '#565656';
    g.fillText('正确率 ' + pct(s.c / s.t) + '%', x + cw / 2, 603);
  });

  /* 四层 */
  g.textAlign = 'left';
  g.font = '600 27px ' + F; g.fillStyle = '#9B9B9B';
  g.fillText('四层正确率', 76, 668);

  var LV = [['L1', '基础层'], ['L2', '高中层'], ['L3', '大一层'], ['L4', '考纲层']];
  var rowY = 708;
  LV.forEach(function (k) {
    var votes = [];
    res.subs.forEach(function (s) { if (s.lv[k[0]]) votes.push({ c: s.lv[k[0]].c, t: s.lv[k[0]].t }); });
    if (!votes.length) return;
    var cc = votes.reduce(function (a, b) { return a + b.c; }, 0);
    var tt = votes.reduce(function (a, b) { return a + b.t; }, 0);
    var p = pct(cc / tt);
    var color = p < 50 ? '#EF4444' : (p < 75 ? '#F59E0B' : '#16A34A');

    g.textAlign = 'left';
    g.font = '400 28px ' + F; g.fillStyle = '#565656';
    g.fillText(k[1], 76, rowY);

    var bx = 210, bw = 700, bh = 15;
    g.fillStyle = '#EEEEEE'; rr(bx, rowY - bh / 2, bw, bh, 8); g.fill();
    if (p > 0) {
      g.fillStyle = color; rr(bx, rowY - bh / 2, Math.max(bw * p / 100, bh), bh, 8); g.fill();
    }
    g.textAlign = 'right';
    g.font = '600 28px ' + F; g.fillStyle = color;
    g.fillText(p + '%', W - 76, rowY);
    rowY += 60;
  });

  /* 诊断一句话 */
  var verds = res.subs.map(subjectVerdict);
  var mi = 0;
  if (res.subs.length === 2) mi = (res.subs[0].c / res.subs[0].t) <= (res.subs[1].c / res.subs[1].t) ? 0 : 1;
  var headLine = verds[mi].tag;
  var body = verds[mi].text;

  g.strokeStyle = '#FFD9BE'; g.lineWidth = 2;
  g.beginPath(); g.moveTo(76, 932); g.lineTo(W - 76, 932); g.stroke();

  g.textAlign = 'left';
  g.font = '700 31px ' + F; g.fillStyle = '#E25C00';
  g.fillText('诊断：' + headLine, 76, 974);

  g.font = '400 28px ' + F; g.fillStyle = '#565656';
  var allLines = wrap(body, W - 152, '400 28px ' + F);
  var lines = allLines.slice(0, 3);
  if (allLines.length > 3) lines[2] = lines[2].slice(0, -1) + '…';
  // 末行只剩两三个字（比如"来。"）很难看，直接省掉并在上一行收省略号
  if (lines.length === 3 && lines[2].replace(/[。，、；：！？]/g, '').length < 6) {
    lines = lines.slice(0, 2);
    lines[1] = lines[1].replace(/[。，、；：！？]$/, '') + '…';
  }
  lines.forEach(function (L, i) { g.fillText(L, 76, 1016 + i * 40); });

  /* 扫码区：二维码 + 行动号召 */
  g.strokeStyle = '#FFD9BE'; g.lineWidth = 2;
  g.beginPath(); g.moveTo(76, 1140); g.lineTo(W - 76, 1140); g.stroke();

  var TX = 76;
  if (QR_READY) {
    g.fillStyle = '#FFFFFF';
    rr(76, 1160, 196, 196, 22); g.fill();
    g.strokeStyle = '#FFE0C8'; g.lineWidth = 2; g.stroke();
    var sm = g.imageSmoothingEnabled;
    g.imageSmoothingEnabled = false;          // 336→168 是整数倍，硬边不糊
    g.drawImage(QR_IMG, 90, 1174, 168, 168);
    g.imageSmoothingEnabled = sm;
    TX = 302;
  }

  g.textAlign = 'left';
  g.font = '700 30px ' + F; g.fillStyle = '#1A1A1A';
  g.fillText('想按你的时间排一份补漏计划？', TX, 1204);
  g.font = '400 25px ' + F; g.fillStyle = '#565656';
  g.fillText('扫码加我，把报告编号发来', TX, 1244);
  g.font = '400 23px ' + F; g.fillStyle = '#9B9B9B';
  g.fillText('尚岸学长 · 微信 ' + WX_ID, TX, 1282);
  g.font = '400 22px ' + F; g.fillStyle = '#ADADAD';
  g.fillText('报告 ' + res.code, TX, 1318);

  return cv;
}

function openCard(res) {
  whenQR(function () { renderCardModal(res); });
}

function renderCardModal(res) {
  var cv = drawScoreCard(res);
  var url;
  try { url = cv.toDataURL('image/png'); }
  catch (e) { alert('生成图片失败，可能是浏览器限制：' + e.message); return; }

  var mask = document.createElement('div');
  mask.className = 'cardmask';
  mask.innerHTML =
    '<div class="cardbox">' +
      '<img src="' + url + '" alt="学业摸底成绩卡">' +
      '<div class="cardbtns">' +
        '<button class="btn" id="btnSaveImg">保存图片</button>' +
        '<button class="btn ghost" id="btnCloseCard">关闭</button>' +
      '</div>' +
      '<div class="cardhint">电脑上点「保存图片」直接下载；手机（尤其微信里）长按上图 → 保存到相册。</div>' +
    '</div>';
  document.body.appendChild(mask);

  function close() { mask.remove(); }
  mask.addEventListener('click', function (e) { if (e.target === mask) close(); });
  mask.querySelector('#btnCloseCard').onclick = close;
  mask.querySelector('#btnSaveImg').onclick = function () {
    var a = document.createElement('a');
    a.href = url;
    a.download = '学业摸底成绩卡_' + res.code + '.png';
    document.body.appendChild(a);
    a.click();
    a.remove();
  };
}

/* 模块 → 具体怎么补 */
var FIX = {
  '数与式': '因式分解、二次函数、指数对数运算，每天 10 分钟练到不出错',
  '函数与图像': '把一次、二次、指数、对数四类图像各画三遍，定义域值域先弄清楚',
  '三角': '特殊角三角函数值和诱导公式，先背熟表格再谈技巧',
  '数列': '等差等比的通项公式和前 n 项和公式，各刷 20 道基础题',
  '极限与连续': '0/0 型先因式分解约分，再用等价无穷小；两个重要极限必须背死',
  '导数': '16 个基本求导公式默写到纸上，复合函数求导至少练 30 道',
  '积分': '基本积分表 + 定积分算面积，先保证算对，再谈速度',
  '综合应用': '切线、极值、面积三类应用题各 10 道，全是套路，练完就有分',
  '基础语法': '时态、主谓一致、介词搭配三块，每块刷 50 道基础题',
  '时态与语态': '画一张时态表，把 yesterday / since / by the time 这些标志词一个个对应上去',
  '非谓语与从句': '两步走：先判断逻辑主语是主动还是被动，再看从句缺什么成分，能解决八成题',
  '词汇与搭配': '每天 20 个固定搭配，重点记"动词 + 介词"的组合，比如 accuse of / charge with',
  '特殊句式': '虚拟、倒装、强调三种，每种背 3 个典型例句，考来考去就那几种变体',
  '阅读理解': '先看题干划关键词，再回原文定位，别逐词翻译整篇文章'
};

function buildPlan(res, lossAll) {
  var top = lossAll.slice(0, 2);
  var h = '';
  h += '<div class="card plan"><h2><span class="n">6</span>你的学习规划　<span class="tip">按你这份卷子定的</span></h2>';

  if (top.length) {
    h += '<p class="lead2">这份卷子最有价值的地方，不是 ' + res.score + ' 分这个数字，而是它告诉你<b>该先动哪儿</b>。按你的失分结构，我建议就按这个顺序来：</p>';
    h += '<ol>';
    top.forEach(function (x, i) {
      h += '<li><b>第 ' + (i + 1) + ' 步 · 攻 ' + x.name + '</b>（这次丢了 ' + x.lost + ' 题）<br>' +
        (FIX[x.name] || '先把这一块的基础题做透，再往上加难度') + '。</li>';
    });
    h += '<li><b>第 3 步 · 回头测一次</b><br>补完这两块，隔 3 周再做一遍这份卷子 —— 分数涨没涨不重要，重要的是那两层红条有没有变绿。</li>';
    h += '</ol>';
  } else {
    h += '<p class="lead2">这张卷子你没留下明显的洞。接下来不用补知识点，直接上真题套卷，练时间和手感。</p>';
  }

  h += '<div class="ask"><div class="h">但这份规划还只是"框架"，要变成你自己的时间表，我还需要三件事：</div>' +
    '<ul><li>你哪年考（2027 届还是 2028 届）</li>' +
    '<li>什么专业大类（决定考高数还是语文，也决定专业课怎么配）</li>' +
    '<li>每周大概能挤出几个小时（大三有没有实习、课多课少，差别很大）</li></ul></div>';

  h += '<p class="lead2" style="margin-bottom:12px">这三件事一定，我就能给你排出：<b>到考试前每个月该干什么</b>、' +
    '<b>目标院校定在哪一档</b>（省控线之上多少分才稳）、<b>专业课什么时候开始准备不晚</b>。' +
    '这不是发资料，是把你这份报告变成一张能照着走的表。</p>';

  h += '<div class="wxbox"><div><div class="lbl">加我微信，把这三句发我</div>' +
    '<div class="id">' + WX_ID + '</div></div>' +
    '<button class="cp" id="wxCopy">复制</button></div>';
  h += '<div class="qrline"><img src="assets/qr.png" alt="微信二维码" loading="lazy">' +
    '<div><div class="qt">或者直接扫码加</div><div class="qs">手机长按二维码也能识别</div></div></div>';
  h += '<div class="hintline" style="margin-top:10px">发的时候带上报告编号就行，我能看到你这份卷子的全部错题结构，不用你复述。</div>';

  h += '</div>';
  return h;
}

/* ---------------- 雷达图 ---------------- */
function radarSVG(names, vals, mods) {
  var n = names.length;
  if (!n) return '';
  var W = 340, cx = W / 2, cy = 158, R = 88;
  function pt(i, r) {
    var a = -Math.PI / 2 + i * 2 * Math.PI / n;
    return [cx + r * Math.cos(a), cy + r * Math.sin(a)];
  }
  var s = '<svg class="radar" viewBox="0 0 ' + W + ' 320" xmlns="http://www.w3.org/2000/svg">';

  // 网格
  [0.25, 0.5, 0.75, 1].forEach(function (f) {
    var p = [];
    for (var i = 0; i < n; i++) p.push(pt(i, R * f).join(','));
    s += '<polygon points="' + p.join(' ') + '" fill="none" stroke="#EEEEEE" stroke-width="1"/>';
  });
  // 轴
  for (var i = 0; i < n; i++) {
    var e = pt(i, R);
    s += '<line x1="' + cx + '" y1="' + cy + '" x2="' + e[0] + '" y2="' + e[1] + '" stroke="#EEEEEE" stroke-width="1"/>';
  }
  // 数据
  var dp = [];
  for (var j = 0; j < n; j++) dp.push(pt(j, Math.max(2, R * vals[j] / 100)).join(','));
  s += '<polygon points="' + dp.join(' ') + '" fill="rgba(249,115,22,.18)" stroke="#F97316" stroke-width="2" stroke-linejoin="round"/>';
  for (var k = 0; k < n; k++) {
    var p2 = pt(k, Math.max(2, R * vals[k] / 100));
    s += '<circle cx="' + p2[0] + '" cy="' + p2[1] + '" r="3" fill="#F97316"/>';
  }
  // 标签
  for (var m = 0; m < n; m++) {
    var lp = pt(m, R + 24);
    var cos = Math.cos(-Math.PI / 2 + m * 2 * Math.PI / n);
    var anchor = Math.abs(cos) < 0.25 ? 'middle' : (cos > 0 ? 'start' : 'end');
    var dy = Math.sin(-Math.PI / 2 + m * 2 * Math.PI / n) > 0.5 ? 10 : (Math.sin(-Math.PI / 2 + m * 2 * Math.PI / n) < -0.5 ? -2 : 4);
    s += '<text x="' + lp[0] + '" y="' + (lp[1] + dy) + '" text-anchor="' + anchor + '" ' +
      'font-size="10.5" fill="#565656" font-family="-apple-system,PingFang SC,Microsoft YaHei,sans-serif">' + names[m] + '</text>';
  }
  s += '</svg>';
  return s;
}

/* ---------------- 复制 ---------------- */
function copyText(t, btn) {
  var done = function () {
    var old = btn.textContent;
    btn.textContent = '已复制';
    setTimeout(function () { btn.textContent = old; }, 1600);
  };
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(t).then(done, function () { legacy(); });
  } else legacy();

  function legacy() {
    var ta = document.createElement('textarea');
    ta.value = t;
    ta.setAttribute('readonly', '');
    ta.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0';
    document.body.appendChild(ta);
    ta.select(); ta.setSelectionRange(0, t.length);
    var ok = false;
    try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
    ta.remove();
    if (ok) done();
    else { btn.textContent = '请长按号码复制'; setTimeout(function () { btn.textContent = '复制'; }, 2200); }
  }
}

/* ---------------- 启动 / 恢复 ---------------- */
function startQuiz(mode, name) {
  S.mode = mode;
  S.name = name || '';
  S.list = poolOf(mode);
  S.i = 0; S.ans = {}; S.mark = {}; S.elapsed = 0; S.submitted = false; warned = false;
  saveState();
  show('quiz');
  startTimer();
  renderQ();
}

$('btnStart').onclick = function () {
  startQuiz(S.mode, $('fName').value.trim());
};

$('fMode').addEventListener('click', function (e) {
  var b = e.target.closest('button');
  if (!b) return;
  Array.prototype.forEach.call($('fMode').children, function (x) { x.classList.remove('on'); });
  b.classList.add('on');
  S.mode = b.dataset.m;
});

function resetAll() {
  clearState();
  stopTimer();
  S.i = 0; S.ans = {}; S.mark = {}; S.elapsed = 0;
  show('start');
  checkResume();
}

function checkResume() {
  var st = load(K_STATE);
  if (st && !st.submitted && Object.keys(st.ans || {}).length + (st.i || 0) > 0) {
    // 有未完成的进度
    var mins = Math.floor((st.elapsed || 0) / 60);
    var goOn = confirm('你上次做到第 ' + ((st.i || 0) + 1) + ' 题，已用了 ' + mins + ' 分钟。接着做吗？\n（点"取消"会重新开始一份新的）');
    if (goOn) {
      S.mode = st.mode || 'all';
      S.name = st.name || '';
      S.list = poolOf(S.mode);
      S.i = Math.min(st.i || 0, S.list.length - 1);
      S.ans = st.ans || {}; S.mark = st.mark || {}; S.elapsed = st.elapsed || 0;
      $('fName').value = S.name;
      Array.prototype.forEach.call($('fMode').children, function (x) {
        x.classList.toggle('on', x.dataset.m === S.mode);
      });
      show('quiz');
      startTimer();
      renderQ();
      return;
    }
    clearState();
  }
  var rep = load(K_REPORT);
  if (rep && rep.items) {
    $('lnkLast').classList.remove('hide');
    $('lnkLast').onclick = function (e) {
      e.preventDefault();
      renderReport(rep);
      show('report');
    };
  }
}

/* 刷新页面保护 */
window.addEventListener('beforeunload', function () {
  if (S.view === 'quiz') saveState();
});

checkResume();

})();
