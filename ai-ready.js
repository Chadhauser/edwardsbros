/* Edwards Bros AI-ready check: scoring logic.
   Runs entirely in the visitor's browser. Nothing in this file sends data anywhere.
   Also loads under Node for the tests (tests/ai-ready.test.js). */
(function (root) {
  'use strict';

  // ---------- CSV ----------
  function parseCSV(text) {
    if (text.charCodeAt(0) === 0xFEFF) text = text.slice(1);
    var first = text.split(/\r?\n/, 1)[0] || '';
    var delim = ',';
    var counts = { ',': 0, ';': 0, '\t': 0 };
    var q = false;
    for (var i = 0; i < first.length; i++) {
      var ch = first[i];
      if (ch === '"') q = !q;
      else if (!q && counts.hasOwnProperty(ch)) counts[ch]++;
    }
    if (counts[';'] > counts[delim]) delim = ';';
    if (counts['\t'] > counts[delim]) delim = '\t';

    var rows = [], row = [], cell = '', inQ = false;
    for (var j = 0; j < text.length; j++) {
      var c = text[j];
      if (inQ) {
        if (c === '"') {
          if (text[j + 1] === '"') { cell += '"'; j++; } else inQ = false;
        } else cell += c;
      } else if (c === '"') inQ = true;
      else if (c === delim) { row.push(cell); cell = ''; }
      else if (c === '\n' || c === '\r') {
        if (c === '\r' && text[j + 1] === '\n') j++;
        row.push(cell); rows.push(row); row = []; cell = '';
      } else cell += c;
    }
    if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
    // drop fully empty lines
    return rows.filter(function (r) { return r.some(function (v) { return String(v).trim() !== ''; }); });
  }

  // ---------- helpers ----------
  var NAME_RE = /(^|\b|_)(name|company|customer|supplier|client|account|product|description|title|organisation|organization)(\b|_|$)/i;
  var EMAIL_COL = /e-?mail/i;
  var PC_COL = /post\s*-?code|postcode|zip/i;
  var DATE_COL = /date|dob|created|updated|joined|expiry|expires|due/i;
  var EMAIL_OK = /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i;
  var UK_PC_OK = /^(GIR ?0AA|[A-PR-UWYZ][A-HK-Y]?\d[A-Z\d]? ?\d[ABD-HJLNP-UW-Z]{2})$/i;
  var LEGAL = /\b(limited|ltd|plc|llp|llc|inc|co|company|the|and|uk|group)\b/g;

  function blank(v) { return v == null || String(v).trim() === ''; }

  function normName(v) {
    return String(v).toLowerCase()
      .replace(/&/g, ' and ')
      .replace(/[^a-z0-9 ]+/g, ' ')
      .replace(LEGAL, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function dateShape(v) {
    var s = String(v).trim();
    if (!s) return null;
    if (/^\d{4}-\d{1,2}-\d{1,2}([ T].*)?$/.test(s)) return 'yyyy-mm-dd';
    if (/^\d{1,2}\/\d{1,2}\/\d{4}$/.test(s)) return 'dd/mm/yyyy';
    if (/^\d{1,2}\/\d{1,2}\/\d{2}$/.test(s)) return 'dd/mm/yy';
    if (/^\d{1,2}-\d{1,2}-\d{2,4}$/.test(s)) return 'dd-mm-yyyy';
    if (/^\d{1,2}\.\d{1,2}\.\d{2,4}$/.test(s)) return 'dd.mm.yyyy';
    if (/^\d{1,2}[ -][A-Za-z]{3,9}[ -]\d{2,4}$/.test(s)) return 'd mmm yyyy';
    if (/^[A-Za-z]{3,9} \d{1,2},? \d{4}$/.test(s)) return 'mmm d yyyy';
    return 'other';
  }

  function pct(n, d) { return d ? Math.round((n / d) * 1000) / 10 : 0; }

  // ---------- data profile ----------
  function profile(rows) {
    if (!rows || rows.length < 2) return { ok: false, message: 'The file needs a heading row and at least one row of records.' };
    var head = rows[0].map(function (h) { return String(h).trim(); });
    var body = rows.slice(1);
    var nCols = head.length;
    var nRows = body.length;

    // exact duplicates
    var seen = Object.create(null), exactDup = 0;
    body.forEach(function (r) {
      var key = r.map(function (v) { return String(v).trim().toLowerCase(); }).join('\u0001');
      if (seen[key]) exactDup++; else seen[key] = 1;
    });

    // likely duplicates on the name column
    var nameIdx = -1;
    for (var i = 0; i < nCols; i++) if (NAME_RE.test(head[i])) { nameIdx = i; break; }
    var likelyDup = 0, dupExamples = [];
    if (nameIdx >= 0) {
      var groups = Object.create(null);
      body.forEach(function (r) {
        var raw = r[nameIdx];
        if (blank(raw)) return;
        var k = normName(raw);
        if (!k) return;
        (groups[k] = groups[k] || []).push(String(raw).trim());
      });
      Object.keys(groups).forEach(function (k) {
        var g = groups[k];
        if (g.length > 1) {
          likelyDup += g.length - 1;
          if (dupExamples.length < 3) {
            var uniq = g.filter(function (v, ix) { return g.indexOf(v) === ix; });
            dupExamples.push(uniq.slice(0, 3).join(' / ') + (g.length > 1 ? ' (' + g.length + ' records)' : ''));
          }
        }
      });
    }

    // blanks
    var blankCells = 0, columns = [];
    for (var c = 0; c < nCols; c++) {
      var b = 0;
      body.forEach(function (r) { if (blank(r[c])) b++; });
      blankCells += b;
      columns.push({ name: head[c] || ('Column ' + (c + 1)), blank: b, blankPct: pct(b, nRows) });
    }
    var gappy = columns.filter(function (col) { return col.blankPct >= 5 && col.blankPct < 100; })
      .sort(function (a, b2) { return b2.blankPct - a.blankPct; });
    var emptyCols = columns.filter(function (col) { return col.blankPct === 100; }).map(function (col) { return col.name; });

    // emails, postcodes, dates, stray spaces
    var emailChecked = 0, emailBad = 0, pcChecked = 0, pcBad = 0, spaces = 0;
    var dateCols = [];
    for (var k2 = 0; k2 < nCols; k2++) {
      var isEmail = EMAIL_COL.test(head[k2]);
      var isPc = PC_COL.test(head[k2]);
      var isDate = DATE_COL.test(head[k2]);
      var shapes = Object.create(null), dated = 0;
      body.forEach(function (r) {
        var v = r[k2];
        if (blank(v)) return;
        var s = String(v);
        if (s !== s.trim()) spaces++;
        var t = s.trim();
        if (isEmail) { emailChecked++; if (!EMAIL_OK.test(t)) emailBad++; }
        if (isPc) { pcChecked++; if (!UK_PC_OK.test(t.replace(/\s+/g, ' '))) pcBad++; }
        if (isDate) { var sh = dateShape(t); if (sh) { shapes[sh] = (shapes[sh] || 0) + 1; dated++; } }
      });
      if (isDate && dated) {
        var kinds = Object.keys(shapes);
        dateCols.push({ name: head[k2], formats: kinds.length, shapes: shapes });
      }
    }
    var mixedDateCols = dateCols.filter(function (d) { return d.formats > 1; });

    var totalCells = nRows * nCols;
    var blankPct = pct(blankCells, totalCells);
    var dupPct = pct(Math.max(exactDup, likelyDup), nRows);
    var invalidPct = pct(emailBad + pcBad, emailChecked + pcChecked);
    var spacePct = pct(spaces, totalCells);

    var score = 100
      - Math.min(40, dupPct * 2)
      - Math.min(30, blankPct)
      - Math.min(15, invalidPct * 1.5)
      - (mixedDateCols.length ? 10 : 0)
      - Math.min(5, spacePct);
    score = Math.max(0, Math.min(100, Math.round(score)));

    return {
      ok: true,
      rows: nRows, columns: nCols,
      nameColumn: nameIdx >= 0 ? head[nameIdx] : null,
      exactDuplicates: exactDup,
      likelyDuplicates: likelyDup, duplicateExamples: dupExamples, duplicatePct: dupPct,
      blankCells: blankCells, blankPct: blankPct, gappyColumns: gappy, emptyColumns: emptyCols,
      emailsChecked: emailChecked, emailsInvalid: emailBad,
      postcodesChecked: pcChecked, postcodesInvalid: pcBad,
      dateColumns: dateCols, mixedDateColumns: mixedDateCols.map(function (d) { return d.name; }),
      strayspaces: spaces,
      score: score
    };
  }

  // ---------- the ten questions ----------
  // safe: the answer that means "no risk here". weight: how much it matters.
  var QUESTIONS = [
    { id: 'tools', q: 'Do you know which AI tools your staff use for work?', safe: 'yes', weight: 2,
      fix: 'List the AI tools staff actually use. Ask them: a two-minute survey usually finds three or four you did not know about.' },
    { id: 'paste', q: 'Is there a written rule on what staff may paste into AI tools, such as customer, payroll or client details?', safe: 'yes', weight: 3,
      fix: 'Write a one-page AI rule: which tools are allowed, and what must never be pasted in (personal data, payroll, client files, passwords).' },
    { id: 'accounts', q: 'Do staff use business AI accounts rather than free personal ones?', safe: 'yes', weight: 2,
      fix: 'Move AI use onto business accounts, so the firm controls the data and it is not used to train public models.' },
    { id: 'callback', q: 'Before paying a supplier whose bank details have changed, does someone ring back on a number you already hold?', safe: 'yes', weight: 3,
      fix: 'Bring in a call-back rule: changed bank details are confirmed by phone on a number already on file, never one from the email.' },
    { id: 'voice', q: 'If "the boss" phoned or video-called asking for an urgent payment, would it be checked another way first?', safe: 'yes', weight: 3,
      fix: 'Agree that urgent payment requests by phone or video are confirmed another way first. Voices and faces can now be faked cheaply.' },
    { id: 'mfa', q: 'Is two-step login switched on for email, banking and the accounts system?', safe: 'yes', weight: 3,
      fix: 'Switch on two-step login for email, banking and the accounts system. It stops most stolen-password attacks.' },
    { id: 'assistant', q: 'If an AI assistant reads your email or documents, has it been tested against hidden instructions in what it reads?', safe: 'yes', weight: 2, na: true,
      fix: 'Test any AI assistant that reads email with harmless trick messages carrying hidden instructions, and tighten what it is allowed to do.' },
    { id: 'onesystem', q: 'Is your main customer, supplier or product data kept in one system rather than several spreadsheets?', safe: 'yes', weight: 2,
      fix: 'Bring the main records into one system. AI tools give wrong answers when three spreadsheets disagree.' },
    { id: 'checked', q: 'Has anyone checked that data for duplicates and gaps in the last twelve months?', safe: 'yes', weight: 2,
      fix: 'Run a full check of the main data file for duplicates, gaps and bad formats before connecting any AI tool to it.' },
    { id: 'where', q: 'Do you know where your data goes when an AI tool processes it, and whether it is kept?', safe: 'yes', weight: 2,
      fix: 'Check each AI tool\'s data terms: where data is held, how long it is kept, and whether it trains their models.' }
  ];

  function scoreAnswers(answers) {
    var got = 0, max = 0, answered = 0, fails = [];
    QUESTIONS.forEach(function (qq) {
      var a = answers ? answers[qq.id] : null;
      if (!a) return;
      answered++;
      if (a === 'na' && qq.na) return;
      max += qq.weight;
      if (a === qq.safe) got += qq.weight;
      else fails.push({ id: qq.id, weight: qq.weight, fix: qq.fix, unsure: a === 'unsure' });
    });
    return { answered: answered, score: max ? Math.round((got / max) * 100) : null, fails: fails };
  }

  // ---------- data fixes, ranked by size ----------
  function dataFixes(p) {
    var f = [];
    if (!p || !p.ok) return f;
    var dups = Math.max(p.exactDuplicates, p.likelyDuplicates);
    if (dups) f.push({ weight: Math.min(4, 1 + p.duplicatePct / 5), fix: 'Merge ' + dups.toLocaleString('en-GB') + ' likely duplicate record' + (dups === 1 ? '' : 's') + ' (' + p.duplicatePct + '% of the file).' });
    if (p.blankPct >= 5) f.push({ weight: Math.min(4, 1 + p.blankPct / 10), fix: 'Fill the gaps: ' + p.blankPct + '% of cells are empty' + (p.gappyColumns[0] ? ', worst in "' + p.gappyColumns[0].name + '" (' + p.gappyColumns[0].blankPct + '% blank).' : '.') });
    var bad = p.emailsInvalid + p.postcodesInvalid;
    if (bad) f.push({ weight: 2, fix: 'Correct ' + bad.toLocaleString('en-GB') + ' email address' + (bad === 1 ? ' or postcode' : 'es or postcodes') + ' in the wrong format.' });
    if (p.mixedDateColumns.length) f.push({ weight: 2, fix: 'Put dates in one format: "' + p.mixedDateColumns[0] + '" mixes ' + p.dateColumns.filter(function (d) { return d.name === p.mixedDateColumns[0]; })[0].formats + ' different formats.' });
    return f;
  }

  function combine(profileResult, answers) {
    var a = scoreAnswers(answers);
    var dataScore = profileResult && profileResult.ok ? profileResult.score : null;
    var overall;
    if (dataScore != null && a.score != null) overall = Math.round((dataScore + a.score) / 2);
    else overall = dataScore != null ? dataScore : a.score;
    var all = dataFixes(profileResult).concat(a.fails.map(function (x) { return { weight: x.weight, fix: x.fix }; }));
    all.sort(function (x, y) { return y.weight - x.weight; });
    var band = overall == null ? null : overall >= 80 ? 'Ready, with small fixes' : overall >= 55 ? 'Nearly ready' : 'Not ready yet';
    return { overall: overall, band: band, dataScore: dataScore, aiScore: a.score, answered: a.answered, topFixes: all.slice(0, 3).map(function (x) { return x.fix; }), allFixes: all.length };
  }

  var api = { parseCSV: parseCSV, profile: profile, QUESTIONS: QUESTIONS, scoreAnswers: scoreAnswers, combine: combine, normName: normName, dateShape: dateShape };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.AIReady = api;
})(this);
