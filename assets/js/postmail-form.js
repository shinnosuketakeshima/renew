(function () {
  'use strict';

  function initPostmailForm() {
    var form = document.getElementById('postmail-form');
    var emailInput = document.getElementById('postmail-email');
    var nameInput = document.getElementById('postmail-name');
    var submitBtn = document.getElementById('postmail-submit-btn');
    var confirmPanel = document.getElementById('postmail-confirm');
    var confirmName = document.getElementById('postmail-confirm-name');
    var confirmEmail = document.getElementById('postmail-confirm-email');
    var confirmBack = document.getElementById('postmail-confirm-back');
    var resetBtn = form ? form.querySelector('input[type="reset"]') : null;

    if (!form || !emailInput || !submitBtn || !confirmPanel || !confirmName || !confirmEmail) {
      return;
    }

    submitBtn.type = 'button';

    // 住所は、資料を「希望しない」と明示した場合を除き必須（未選択でも必須）
    function addressRequired() {
      var no = form.querySelector('input[name="留学資料"][value="希望しない"]');
      return !(no && no.checked);
    }

    // 「希望しない」を選んだときは住所欄ごと隠す（入力済みの内容は消す）
    function addressHidden() {
      var no = form.querySelector('input[name="留学資料"][value="希望しない"]');
      return !!(no && no.checked);
    }

    function updateAddressMarks() {
      var show = addressRequired();
      var hide = addressHidden();
      var blocks = form.querySelectorAll('[data-addr-field]');
      for (var b = 0; b < blocks.length; b++) {
        blocks[b].hidden = hide;
        if (hide) {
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

      confirmName.textContent = name;
      confirmEmail.textContent = email;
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

    if (resetBtn) {
      resetBtn.addEventListener('click', hideConfirmPanel);
      resetBtn.addEventListener('click', function () { setTimeout(updateAddressMarks, 0); });
    }

    form.addEventListener('submit', function (e) {
      if (confirmPanel.hidden) {
        e.preventDefault();
        showConfirmPanel();
      }
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initPostmailForm);
  } else {
    initPostmailForm();
  }
})();
