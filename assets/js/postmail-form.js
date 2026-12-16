(function () {
  'use strict';

  function initPostmailForm() {
    var form = document.getElementById('postmail-form');
    var emailInput = document.getElementById('postmail-email');
    var nameInput = document.getElementById('postmail-name');
    var submitBtn = document.getElementById('postmail-submit-btn');
    var confirmPanel = document.getElementById('postmail-confirm');
    var confirmSummary = document.getElementById('postmail-confirm-summary');
    var confirmBack = document.getElementById('postmail-confirm-back');

    if (!form || !emailInput || !submitBtn || !confirmPanel || !confirmSummary) {
      return;
    }

    submitBtn.type = 'button';

    // スパム対策：表示からの経過秒数を js_token に入れる（mail.php が 3 秒未満と値なしを捨てる）
    var tokenInput = document.getElementById('postmail-js-token');
    var loadedAt = Date.now();
    function updateToken() {
      if (!tokenInput) return;
      var elapsed = Math.max(0, Math.floor((Date.now() - loadedAt) / 1000));
      tokenInput.value = 'bei1-' + elapsed;
    }
    updateToken();

    // 住所欄は、資料を「希望する」を選んだときだけ表示して必須にする
    function addressRequired() {
      var yes = form.querySelector('input[name="留学資料"][value="希望する"]');
      return !!(yes && yes.checked);
    }

    function updateAddressMarks() {
      var show = addressRequired();
      var blocks = form.querySelectorAll('[data-addr-field]');
      for (var b = 0; b < blocks.length; b++) {
        blocks[b].hidden = !show;
        if (!show) {
          var inputs = blocks[b].querySelectorAll('input, select, textarea');
          for (var k = 0; k < inputs.length; k++) inputs[k].value = '';
        }
      }
      var marks = form.querySelectorAll('.postmail-req--addr');
      for (var i = 0; i < marks.length; i++) marks[i].hidden = !show;
      var ids = ['postmail-zip', 'postmail-addr1', 'postmail-addr2'];
      for (var j = 0; j < ids.length; j++) {
        var field = document.getElementById(ids[j]);
        if (!field) continue;
        if (show) field.setAttribute('aria-required', 'true');
        else field.removeAttribute('aria-required');
      }
    }

    var materialRadios = form.querySelectorAll('input[name="留学資料"]');
    for (var r = 0; r < materialRadios.length; r++) {
      materialRadios[r].addEventListener('change', updateAddressMarks);
    }
    updateAddressMarks();

    function isValidEmail(value) {
      var trimmed = (value || '').trim();
      if (!trimmed) return false;
      var parts = trimmed.split('@');
      if (parts.length !== 2) return false;
      if (!parts[0] || !parts[1]) return false;
      if (parts[1].indexOf('.') === -1) return false;
      return true;
    }

    // 確認パネルに、入力内容をフォームと同じ順で並べる（住所は資料を希望したときだけ）
    function fieldValue(id) {
      var el = document.getElementById(id);
      return el ? el.value.trim() : '';
    }

    function radioValue(name) {
      var checked = form.querySelector('input[name="' + name + '"]:checked');
      return checked ? checked.value : '';
    }

    function fillConfirmSummary() {
      var rows = [['留学資料希望', radioValue('留学資料')], ['お名前', fieldValue('postmail-name')], ['お客様属性', radioValue('お客様属性')]];
      if (addressRequired()) {
        rows.push(['郵便番号', fieldValue('postmail-zip')]);
        rows.push(['都道府県', fieldValue('postmail-addr1')]);
        rows.push(['ご住所', fieldValue('postmail-addr2')]);
      }
      rows.push(['お電話番号', fieldValue('postmail-tel')]);
      rows.push(['E-mail', fieldValue('postmail-email')]);
      rows.push(['お問合わせ内容', fieldValue('postmail-body')]);

      while (confirmSummary.firstChild) confirmSummary.removeChild(confirmSummary.firstChild);
      for (var i = 0; i < rows.length; i++) {
        var row = document.createElement('div');
        row.className = 'postmail-confirm__row';
        var dt = document.createElement('dt');
        dt.textContent = rows[i][0];
        var dd = document.createElement('dd');
        if (rows[i][1]) {
          dd.textContent = rows[i][1];
        } else {
          dd.textContent = '未入力';
          dd.className = 'postmail-confirm__empty';
        }
        row.appendChild(dt);
        row.appendChild(dd);
        confirmSummary.appendChild(row);
      }
    }

    function showConfirmPanel() {
      var name = nameInput ? nameInput.value.trim() : '';
      var email = emailInput.value.trim();

      if (!name) {
        alert('お名前をご入力ください。');
        if (nameInput) nameInput.focus();
        return;
      }

      if (!isValidEmail(email)) {
        alert('E-mailアドレスを正しい形式（例: name@example.com）でご入力ください。');
        emailInput.focus();
        return;
      }

      if (addressRequired()) {
        var req = [['postmail-zip', '郵便番号'], ['postmail-addr1', '都道府県'], ['postmail-addr2', 'ご住所２（以降の住所）']];
        for (var i = 0; i < req.length; i++) {
          var el = document.getElementById(req[i][0]);
          if (el && !el.value.trim()) {
            alert('住所は「' + req[i][1] + '」をご入力ください（資料が不要な場合は「希望しない」をお選びください）。');
            el.focus();
            return;
          }
        }
      }

      fillConfirmSummary();
      confirmPanel.hidden = false;
      confirmPanel.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      var confirmSend = document.getElementById('postmail-confirm-send');
      if (confirmSend) confirmSend.focus();
    }

    function hideConfirmPanel() {
      confirmPanel.hidden = true;
    }

    submitBtn.addEventListener('click', showConfirmPanel);

    if (confirmBack) {
      confirmBack.addEventListener('click', function () {
        hideConfirmPanel();
        submitBtn.focus();
      });
    }

    form.addEventListener('submit', function (e) {
      if (confirmPanel.hidden) {
        e.preventDefault();
        showConfirmPanel();
        return;
      }
      updateToken();
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initPostmailForm);
  } else {
    initPostmailForm();
  }
})();
