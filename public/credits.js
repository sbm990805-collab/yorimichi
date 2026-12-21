'use strict';
(() => {
  const words = {
    ja: {
      title: '写真・ライセンス',
      intro:
        '写真のクレジットはこのページにまとめています。掲載写真の利用条件はそのまま維持しています。',
      language: '言語',
      skip: '本文へ',
      back: 'お店を探す',
      author: '撮影者',
      work: '作品名',
      license: 'ライセンス',
      source: '出典',
      original: '元の写真',
      taken: '撮影日',
      changes: '変更内容',
      sourceLink: 'ファイルの出典',
      originalLink: '原寸の写真',
      note: '写真は撮影当時のものです。現在の外観・料理・営業状況を示すものではありません。',
      share:
        'CC BY-SAの写真を加工して配布する場合は、同じライセンス条件が適用されます。これは写真の利用条件であり、アプリ全体のライセンスではありません。',
      cc0: '著作者表示が任意のCC0写真は、画面上のクレジットを省略しています。元資料と利用条件はプロジェクトの記録に保管しています。',
    },
    ko: {
      title: '사진·라이선스',
      intro: '사진 크레딧은 이 페이지에 모았습니다. 사진에 적용되는 사용 조건은 그대로 유지합니다.',
      language: '언어',
      skip: '본문으로',
      back: '가게 찾기',
      author: '촬영자',
      work: '작품명',
      license: '라이선스',
      source: '출처',
      original: '원본 사진',
      taken: '촬영일',
      changes: '변경 사항',
      sourceLink: '사진 파일 출처',
      originalLink: '원본 크기 사진',
      note: '사진은 촬영 당시 모습입니다. 현재 외관·음식·영업 상태를 보장하지 않습니다.',
      share:
        'CC BY-SA 사진의 수정본을 배포할 때는 같은 라이선스 조건을 따릅니다. 사진에 대한 조건이며 앱 전체의 코드 라이선스와는 별개입니다.',
      cc0: '저작자 표시가 선택 사항인 CC0 사진은 화면 크레딧을 생략했습니다. 원본 자료와 사용 조건은 프로젝트 기록에 보관합니다.',
    },
    en: {
      title: 'Photos & licenses',
      intro:
        'Required photograph credits are collected here. The original usage terms remain in effect.',
      language: 'Language',
      skip: 'Skip to content',
      back: 'Discover restaurants',
      author: 'Photographer',
      work: 'Work title',
      license: 'License',
      source: 'Source',
      original: 'Original photo',
      taken: 'Taken',
      changes: 'Changes',
      sourceLink: 'Source file page',
      originalLink: 'Full-size original',
      note: 'These are historical photographs, not a guarantee of current appearance, dishes or opening status.',
      share:
        'Adapted CC BY-SA photographs remain under the same license conditions. These conditions apply to the photographs, not to the entire application code.',
      cc0: 'Optional author credits for CC0 photographs are omitted from the interface. Original material and usage terms remain in the project records.',
    },
  };
  const $ = (s) => document.querySelector(s),
    esc = (v) =>
      String(v ?? '').replace(
        /[&<>"']/g,
        (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]
      );
  const safe = (url) => {
    try {
      const u = new URL(url);
      return u.protocol === 'https:' ? esc(u.href) : '#';
    } catch {
      return '#';
    }
  };
  const link = (url, text) =>
    '<a href="' + safe(url) + '" target="_blank" rel="noopener noreferrer">' + esc(text) + '</a>';
  let lang = new URL(location.href).searchParams.get('lang');
  if (!words[lang]) {
    try {
      lang = JSON.parse(localStorage.getItem('ym-lang'));
    } catch {}
  }
  if (!words[lang]) lang = 'ja';
  function render() {
    const t = words[lang],
      tr = (x) => x?.[lang] || x?.ja || '',
      records = globalThis.YM_PHOTO_CREDITS?.entries || [];
    document.documentElement.lang = lang;
    document.title = t.title + ' | YORIMICHI';
    $('#credits-language').value = lang;
    $('#credits-language').setAttribute('aria-label', t.language);
    $('#credits-language-label').textContent = t.language;
    $('#credits-skip').textContent = t.skip;
    $('#credits-back').textContent = t.back;
    $('#credits-main').innerHTML =
      '<section class="credits-intro"><span class="eyebrow">YORIMICHI</span><h1>' +
      esc(t.title) +
      '</h1><p>' +
      esc(t.intro) +
      '</p></section>' +
      records
        .map(
          (p) =>
            '<article class="credit-entry" id="' +
            esc(p.id) +
            '"><img src="' +
            esc(p.imageUrl) +
            '" alt="' +
            esc(tr(p.name)) +
            '" loading="lazy"><div><h2>' +
            esc(tr(p.name)) +
            (lang !== 'ja' ? ' <span class="ja-name">(' + esc(p.name.ja) + ')</span>' : '') +
            '</h2><dl><div><dt>' +
            esc(t.author) +
            '</dt><dd>' +
            esc(p.author) +
            '</dd></div><div><dt>' +
            esc(t.work) +
            '</dt><dd>' +
            esc(p.workTitle) +
            '</dd></div><div><dt>' +
            esc(t.license) +
            '</dt><dd>' +
            link(p.licenseUrl, p.license) +
            '</dd></div><div><dt>' +
            esc(t.source) +
            '</dt><dd>' +
            link(p.pageUrl, t.sourceLink) +
            '</dd></div><div><dt>' +
            esc(t.original) +
            '</dt><dd>' +
            link(p.originalUrl, t.originalLink) +
            '</dd></div><div><dt>' +
            esc(t.taken) +
            '</dt><dd>' +
            esc(p.takenAt) +
            '</dd></div><div><dt>' +
            esc(t.changes) +
            '</dt><dd>' +
            esc(tr(p.modifications)) +
            '</dd></div></dl></div></article>'
        )
        .join('') +
      '<aside class="credits-notes"><p>' +
      esc(t.note) +
      '</p><p>' +
      esc(t.share) +
      '</p><p>' +
      esc(t.cc0) +
      '</p></aside>';
  }
  $('#credits-language').addEventListener('change', (e) => {
    lang = words[e.target.value] ? e.target.value : 'ja';
    try {
      localStorage.setItem('ym-lang', JSON.stringify(lang));
    } catch {}
    const url = new URL(location.href);
    url.searchParams.set('lang', lang);
    history.replaceState({}, '', url);
    render();
  });
  render();
})();
