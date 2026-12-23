// Enquiry form on /ai-setup.html. "Sent" is shown only when the server says the email went; anything else shows an error and keeps what was typed.
(function () {
  var form = document.getElementById('aiform'), status = document.getElementById('aistatus');
  if (!form) return;
  var button = form.querySelector('button'), URL_TO = 'https://passcyber.co.uk/api/ai-enquiry';
  var start = location.search.slice(0, 200), from = document.referrer.slice(0, 80);
  function say(text) { status.textContent = text; }
  form.addEventListener('submit', function (ev) {
    ev.preventDefault();
    var bad = null;
    ['name', 'business', 'email', 'job'].forEach(function (n) {
      var f = form.elements[n], ok = f.value.trim() && f.checkValidity();
      f.setAttribute('aria-invalid', ok ? 'false' : 'true');
      if (!ok && !bad) bad = f;
    });
    if (bad) { say(bad.name === 'email' ? 'Check the email address, then send again.' : 'Fill in the marked box, then send again.'); bad.focus(); return; }
    var data = { source: '/ai-setup.html' + start + (from ? ' from ' + from : '') };
    ['name', 'business', 'email', 'phone', 'town', 'staff', 'job', 'company_website'].forEach(function (n) { data[n] = form.elements[n].value; });
    var stop = new AbortController(), timer = setTimeout(function () { stop.abort(); }, 15000);
    button.disabled = true; say('Sending');
    fetch(URL_TO, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data), signal: stop.signal })
      .then(function (r) { return r.json().then(function (j) { if (!r.ok || !j.ok) throw new Error('not sent'); }); })
      .then(function () {
        form.reset(); say('Sent. You will have a reply within one working day.');
        document.dispatchEvent(new CustomEvent('ai-enquiry-sent'));   // the advert conversion hangs on this, and only this
      })
      .catch(function () { say('That did not send. Your answers are still here: try again, or use the email address below.'); })
      .then(function () { clearTimeout(timer); button.disabled = false; });
  });
})();
