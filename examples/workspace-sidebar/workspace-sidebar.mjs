// Only the shell owns navigation. Page selection, storage and commands stay with the host.
const paths = {
  classroom: 'M3 4h18v13H3z M8 21l4-4 4 4 M7 9h10 M7 12h5',
  study: 'M12 6Q8 3 2 5v14q6-2 10 1 4-3 10-1V5q-6-2-10 1v14',
  wrongbook: 'M12 20H5V3h10l3 3v4 M8 7h5 M8 10h3 M19 16a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0 M18 18.5l3 3',
  feedback: 'M5 4h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H9l-6 3V6a2 2 0 0 1 2-2z M7 9h10 M7 13h6',
  mastery: 'M4 20h17 M5 16v-4 M12 16V9 M19 16V5 M4 8l6-4 3 1 6-3',
  promo: 'M3 10v5h6l11 4V5L9 9H4a1 1 0 0 0-1 1 M9 9v6 M5 15l2 6h4l-2-6',
  scores: 'M8 5H5v16h14V5h-3 M9 3h6v4H9z M8.5 13l2.5 2.5 4.5-5',
  recording: 'M5 6h9a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2z M16 10l5-3v10l-5-3',
  more: 'M4 4h6v6H4z M14 4h6v6h-6z M4 14h6v6H4z M14 14h6v6h-6z',
  chevron: 'M7 10l5 5 5-5',
  menu: 'M3 6h18 M3 12h18 M3 18h18',
  close: 'M6 6l12 12 M18 6L6 18',
  search: 'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0 M15 15l6 6',
  jobs: 'M3 5l2 2 3-4 M11 5h10 M3 12l2 2 3-4 M11 12h10 M3 19l2 2 3-4 M11 19h10'
};
const icon = key => `<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.75"><path d="${paths[key]}"/></svg>`;

// All markup and escaped route labels come from the workbench template.
export function sidebarHTML({emblem, labels, saveIndicator}) {
  const button = key => labels[key] ? `<button type="button" data-nav="${key}">${paths[key] ? icon(key) : ''}<span>${labels[key]}</span></button>` : '';
  return `<aside class="wb-sidebar" aria-label="工作台">
    <div class="wb-identity">
      <button type="button" data-sidebar-open aria-label="打开主导航" aria-controls="wb-drawer" aria-expanded="false">${icon('menu')}</button>
      <div class="travertine-emblem" aria-hidden="true">${emblem}</div><h1>张老师物理</h1>
    </div>
    <dialog id="wb-drawer" aria-label="工作台导航">
      <div class="wb-drawer-head">张老师物理<button type="button" data-sidebar-close aria-label="关闭主导航">${icon('close')}</button></div>
    </dialog>
    <nav class="nav wb-links" aria-label="主导航">
      ${['classroom','study','wrongbook','feedback','mastery','promo','scores','recording'].map(button).join('')}
      <details class="wb-more" data-travertine-menu="more">
        <summary>${icon('more')}<span>更多</span>${icon('chevron')}</summary>
        <div class="wb-group">测评与分析</div>
        ${['overview','knowledge','pdf'].map(button).join('')}
        <div class="wb-group">题库与智能</div>
        ${['exam','ai','agent'].map(button).join('')}
        <details class="wb-backup" data-detail="backup">
          <summary>数据与备份${icon('chevron')}</summary>
          <button type="button" data-export-state>导出面板数据</button>
          <label>导入面板数据<input class="sr-file" type="file" accept=".json" data-import-state></label>
          <p>名单、反馈与进度持续保存在本机。</p>
        </details>
      </details>
    </nav>
    <div class="wb-utilities">
      <button type="button" data-travertine-search title="全局检索 (⌘K)">${icon('search')}检索<kbd>⌘K</kbd></button>
      <button type="button" data-travertine-jobs title="任务中心">${icon('jobs')}任务</button>
      <div class="wb-status">
        <div role="status" data-save-indicator>${saveIndicator}</div>
        <button type="button" data-save-retry hidden>重试保存</button>
      </div>
    </div>
  </aside>`;
}

export function bindSidebar(side) {
  const nav = side.querySelector('.wb-links');
  const more = nav.querySelector('.wb-more');
  const drawer = side.querySelector('#wb-drawer');
  const opener = side.querySelector('[data-sidebar-open]');
  const narrow = matchMedia('(max-width: 959px)');
  function positionNav() {
    if (narrow.matches) drawer.append(nav);
    else {
      drawer.close();
      drawer.after(nav);
    }
  }
  positionNav();
  narrow.addEventListener('change', positionNav);
  opener.addEventListener('click', () => {
    drawer.showModal();
    opener.setAttribute('aria-expanded','true');
    nav.querySelector('[aria-current="page"]')?.focus();
  });
  drawer.addEventListener('close', () => opener.setAttribute('aria-expanded','false'));
  drawer.addEventListener('click', event => {
    if (event.target.closest('[data-sidebar-close],[data-nav]') ||
        (event.target === drawer && event.clientX >= drawer.getBoundingClientRect().right)) drawer.close();
  });
  nav.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || !more.open) return;
    event.preventDefault();
    more.open = false;
    more.querySelector('summary').focus();
  });
  for (const section of nav.querySelectorAll('details')) {
    section.addEventListener('toggle', () => {
      if (!section.open || !nav.clientHeight) return;
      // Reveal the expanded rows without moving the lesson underneath.
      const room = nav.getBoundingClientRect().bottom;
      const bounds = section.getBoundingClientRect();
      nav.scrollTop += Math.max(0, Math.min(bounds.bottom - room, bounds.top - nav.getBoundingClientRect().top));
    });
  }
}

export function syncSidebar(side) {
  const current = side.querySelector('[aria-current="page"]');
  if (!current || side.dataset.pageKey === current.dataset.nav) return;
  side.dataset.pageKey = current.dataset.nav;
  const more = side.querySelector('.wb-more');
  more.open = more.contains(current);
  const nav = side.querySelector('.wb-links');
  if (nav.clientHeight) {
    const bounds = current.getBoundingClientRect(), area = nav.getBoundingClientRect();
    if (bounds.top < area.top) nav.scrollTop -= area.top - bounds.top;
    if (bounds.bottom > area.bottom) nav.scrollTop += bounds.bottom - area.bottom;
  }
}
