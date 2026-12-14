const $ = id => document.getElementById(id);
const sheets = [
  ['A101', 'Floor plan', '2024-02-19', 'plan'],
  ['A201', 'Exterior elevations', '2024-03-08', 'elevations'],
];
const tasks = [
  ['Upcoming', 'Entry door inspection', '2027-01-14', 'Check the weather seal and record any drafts.'],
  ['In review', 'Exterior finishes', '2026-11-18', 'Review the sample paint finish at the entry.'],
  ['Complete', 'Window maintenance', '2026-08-04', 'Window seals inspected and cleaned.'],
];
export function recordViewer(current) {
  const dialog = $('records');
  const body = $('record-body');
  function open(title) {
    const item = current();
    $('record-context').textContent = [item.id,item.name].filter(Boolean).join('  /  ');
    $('records-title').textContent = title;
    body.replaceChildren();
    dialog.showModal();
  }
  $('drawings').onclick = () => {
    open('Drawings');
    const nav = document.createElement('nav');
    const viewport = document.createElement('div');
    const image = document.createElement('img');
    viewport.className = 'sheet';
    viewport.append(image);
    const zoom = document.createElement('button');
    zoom.textContent = 'Zoom in';
    zoom.onclick = () => {
      zoom.textContent = viewport.classList.toggle('large') ? 'Fit sheet' : 'Zoom in';
    };
    const download = document.createElement('a');
    download.textContent = 'Download SVG';
    for (const [code,title,date,file] of sheets) {
      const button = document.createElement('button');
      button.textContent = code+' · '+title;
      button.onclick = () => {
        for (const choice of nav.querySelectorAll('button')) choice.setAttribute('aria-pressed',String(choice===button));
        image.src = new URL('../demo/'+file+'.svg',import.meta.url).href;
        image.alt = 'Fictional sample '+title+', issued '+date;
        download.href = image.src;
        download.download = 'Demo-'+code+'.svg';
        viewport.scrollTo(0,0);
      };
      nav.append(button);
    }
    nav.append(zoom,download);
    body.append(nav,viewport);
    nav.firstChild.click();
  };
  $('facilities').onclick = () => {
    open('Facility management');
    const list = document.createElement('section');
    list.className = 'task-list';
    for (const [state,title,date,note] of tasks) {
      const details = document.createElement('details');
      const summary = document.createElement('summary');
      const status = document.createElement('small');
      status.textContent = state;
      const time = document.createElement('time');
      time.textContent = date;
      summary.append(status,title,time);
      const text = document.createElement('p');
      text.textContent = note;
      details.append(summary,text);
      list.append(details);
    }
    list.firstChild.open = true;
    body.append(list);
  };
}
