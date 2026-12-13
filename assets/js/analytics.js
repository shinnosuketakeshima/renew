(function () {
  'use strict';

  function sendEvent(name, params) {
    if (typeof window.gtag !== 'function') return;
    window.gtag('event', name, params || {});
  }

  function isThanksPage() {
    return /thanks\.html$/i.test(location.pathname) || /\/thanks\/?$/i.test(location.pathname);
  }

  // 送信完了（キーイベント: generate_lead）
  // thanks.html 先頭の計測が動いていればそちらに任せ、未計測のときだけ送る。
  (function trackGenerateLead() {
    if (window.__beLeadTracked) return;
    var params;
    try {
      params = new URLSearchParams(location.search);
    } catch (e) {
      return;
    }
    var sent = params.get('sent') === '1';
    if (!sent && !isThanksPage()) return;
    var token = params.get('t') || (sent ? 'sent' : 'thanks');
    var onceKey = 'ga_lead_' + token;
    try {
      if (sessionStorage.getItem(onceKey)) return;
    } catch (e) {}
    sendEvent('generate_lead', {
      method: 'postmail',
      transport_type: 'beacon'
    });
    window.__beLeadTracked = true;
    try {
      sessionStorage.setItem(onceKey, '1');
      sessionStorage.setItem('ga_lead_sent', '1');
    } catch (e) {}
  })();

  // 資料請求CTAボタン クリック（キーイベント: cta_click）
  document.addEventListener('click', function (e) {
    var el = e.target.closest(
      'a.site-header__cta, a.btn--accent[href*="postmail"], a[href="postmail.html"], a[href$="/postmail.html"]'
    );
    if (!el) return;
    // 完了ページ上のクリックは資料請求の意図ではないので数えない
    if (isThanksPage()) return;

    var href = el.getAttribute('href') || '';
    if (href.indexOf('postmail') === -1 && !el.classList.contains('site-header__cta')) return;
    if (/postmail\.html$/i.test(location.pathname) && href.indexOf('postmail') !== -1) return;

    sendEvent('cta_click', {
      link_text: (el.textContent || '').trim().substring(0, 50),
      link_url: el.href,
      page_location: location.href
    });
  });

  // ナビリンク クリック
  document.addEventListener('click', function (e) {
    var el = e.target.closest('.site-nav a');
    if (!el) return;
    sendEvent('nav_click', {
      link_text: (el.textContent || '').trim(),
      link_url: el.href
    });
  });

  // 外部リンク クリック
  document.addEventListener('click', function (e) {
    var el = e.target.closest('a[href^="http"]');
    if (!el || el.hostname === location.hostname) return;
    sendEvent('click', {
      link_url: el.href,
      outbound: true,
      transport_type: 'beacon'
    });
  });

  // スクロール深度 (25 / 50 / 75 / 90%)
  var milestones = [25, 50, 75, 90];
  var reached = {};
  window.addEventListener('scroll', function () {
    var pct = (window.scrollY + window.innerHeight) / document.documentElement.scrollHeight * 100;
    milestones.forEach(function (m) {
      if (!reached[m] && pct >= m) {
        reached[m] = true;
        sendEvent('scroll_depth', {
          percent_scrolled: m
        });
      }
    });
  }, { passive: true });

  // チャット 体験談リンク クリック
  document.addEventListener('click', function (e) {
    var el = e.target.closest('a[data-chat-source]');
    if (!el) return;
    sendEvent('chat_source_click', {
      chat_source: el.getAttribute('data-chat-source').substring(0, 100),
      link_url: el.href
    });
  });

  // メールアドレス（mailto:）クリック
  document.addEventListener('click', function (e) {
    var el = e.target.closest('a[href^="mailto:"]');
    if (!el) return;
    sendEvent('mailto_click', {
      link_location: el.closest('footer') ? 'footer' : 'body',
      page_location: location.href
    });
  });

  // コラム・関連ページ導線 クリック
  // 決まった案内ブロックのリンクと、ページのどこにあっても新コラム4本へのリンクを数える。
  // ヘッダーとフッターのリンクは数えない。
  var RELATED_SELECTOR = [
    '.column-index__related a',
    '.home-columns__card-link',
    '.column-next a',
    'a[href*="column-total-cost.html"]',
    'a[href*="column-short-stay.html"]',
    'a[href*="column-choose-country.html"]',
    'a[href*="column-solo-women.html"]'
  ].join(', ');

  // リンクがページのどこにあるか（GA4 で link_location として見る）
  function relatedLinkLocation(el) {
    if (el.closest('.home-columns')) return 'home_columns';
    if (el.closest('.column-index-section')) return 'column_index';
    if (el.closest('.column-next')) return 'column_next';
    if (el.closest('.faq-accordion')) return 'faq_answer';
    if (el.closest('#srilanka-price, #nepal-price')) return 'country_price';
    if (/\/column-[^/]*$/.test(location.pathname)) return 'column_body';
    return 'body';
  }

  document.addEventListener('click', function (e) {
    var el = e.target.closest(RELATED_SELECTOR);
    if (!el || el.closest('header, footer, .site-header, .site-footer--simple')) return;
    sendEvent('related_page_click', {
      link_text: (el.textContent || '').replace(/\s+/g, ' ').trim().substring(0, 50),
      link_url: el.href,
      link_location: relatedLinkLocation(el),
      page_location: location.href
    });
  });
})();
