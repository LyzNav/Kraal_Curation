const families = [
  { name: 'Cloete Family', file: 'cloete.pdf' },
  { name: 'Cupido Family (Koubuit)', file: 'cupido-koubuit.pdf' },
  { name: 'Dirkse Family', file: 'dirkse.pdf' },
  { name: 'Link Family (Kate)', file: 'link-kate.pdf' },
  { name: 'Links Family (Antie Pop)', file: 'links-antie-pop.pdf' }
];

export function mountMemoryBoxes(root) {
  root.innerHTML = `
    <section class="memory-boxes__panel" data-family-list>
      <h3>Family Memory Boxes</h3>
      <ul class="rows well">${families.map((family, index) => `
        <li><button type="button" data-family="${index}">${family.name}</button></li>`).join('')}
      </ul>
    </section>
    <section class="memory-boxes__panel" data-family-detail hidden>
      <button type="button" class="btn95" data-back>← All family boxes</button>
      <h3 data-family-name></h3>
      <form class="memory-boxes__form" data-unlock>
        <label for="memory-box-passcode">Family Passcode</label>
        <div class="memory-boxes__controls">
          <input class="field95" id="memory-box-passcode" type="password" required
            maxlength="127" autocomplete="off" autocapitalize="none" spellcheck="false">
          <button type="submit" class="btn95">Open Memory Box</button>
        </div>
      </form>
      <p role="status" data-memory-status hidden></p>
      <div class="memory-boxes__panel" data-viewer hidden>
        <div class="memory-boxes__controls" aria-label="PDF page controls">
          <button type="button" class="btn95" data-prev>Previous page</button>
          <span data-page aria-live="polite"></span>
          <button type="button" class="btn95" data-next>Next page</button>
        </div>
        <div class="memory-boxes__page well" data-page-frame tabindex="-1"></div>
        <a data-protected-download download>Download protected PDF</a>
      </div>
    </section>`;

  const list = root.querySelector('[data-family-list]');
  const detail = root.querySelector('[data-family-detail]');
  const name = root.querySelector('[data-family-name]');
  const back = root.querySelector('[data-back]');
  const form = root.querySelector('[data-unlock]');
  const passcode = form.querySelector('input');
  const submit = form.querySelector('button');
  const status = root.querySelector('[data-memory-status]');
  const viewer = root.querySelector('[data-viewer]');
  const previous = root.querySelector('[data-prev]');
  const next = root.querySelector('[data-next]');
  const pageText = root.querySelector('[data-page]');
  const pageFrame = root.querySelector('[data-page-frame]');
  const download = root.querySelector('[data-protected-download]');
  let active;

  function showStatus(message) {
    status.textContent = message;
    status.hidden = !message;
  }

  function setSubmitting(submitting) {
    passcode.disabled = submitting;
    submit.disabled = submitting;
  }

  function clearBox() {
    const session = active;
    active = undefined;
    session?.render?.cancel();
    session?.loading?.destroy().catch(() => {});
    passcode.value = '';
    passcode.removeAttribute('aria-invalid');
    download.removeAttribute('href');
    pageFrame.replaceChildren();
    pageText.textContent = '';
    setSubmitting(false);
    showStatus('');
  }

  list.addEventListener('click', event => {
    const button = event.target.closest('button[data-family]');
    if (!button) return;
    clearBox();
    const family = families[Number(button.dataset.family)];
    const url = new URL(family.file, import.meta.url).href;
    active = { family, url, button, page: 0 };
    name.textContent = family.name;
    list.hidden = true;
    detail.hidden = false;
    form.hidden = false;
    viewer.hidden = true;
    passcode.focus();
  });

  back.addEventListener('click', () => {
    const selectedButton = active?.button;
    clearBox();
    list.hidden = false;
    detail.hidden = true;
    selectedButton?.focus();
  });

  async function renderPage(session, number) {
    const count = session.pdf.numPages;
    previous.disabled = true;
    next.disabled = true;
    try {
      const page = await session.pdf.getPage(number);
      if (session !== active) return;
      const canvas = document.createElement('canvas');
      const original = page.getViewport({ scale: 1 });
      const scale = Math.min(1400 / original.width, 2800 / original.height);
      const viewport = page.getViewport({ scale });
      canvas.width = Math.ceil(viewport.width);
      canvas.height = Math.ceil(viewport.height);
      canvas.setAttribute('role', 'img');
      canvas.setAttribute('aria-label', `Page ${number} of ${count}`);
      session.render = page.render({ canvas, canvasContext: canvas.getContext('2d'), viewport });
      await session.render.promise;
      if (session !== active) return;
      pageFrame.replaceChildren(canvas);
      session.page = number;
      pageText.textContent = `Page ${number} of ${count}`;
      showStatus('');
    } catch {
      if (session === active) showStatus('This page could not load. Try again or download the protected PDF.');
    } finally {
      if (session === active) {
        session.render = undefined;
        previous.disabled = session.page <= 1;
        next.disabled = session.page >= count;
      }
    }
  }

  previous.addEventListener('click', () => renderPage(active, active.page - 1));
  next.addEventListener('click', () => renderPage(active, active.page + 1));

  form.addEventListener('submit', async event => {
    event.preventDefault();
    const session = active;
    const password = passcode.value.trim();
    if (!session || !password || submit.disabled) return;
    passcode.value = '';
    passcode.removeAttribute('aria-invalid');
    setSubmitting(true);
    showStatus('Opening Memory Box…');

    try {
      if (session.retryPassword) {
        const retry = session.retryPassword;
        session.retryPassword = undefined;
        retry(password);
        return;
      }

      const pdfjs = await import('./pdf.js');
      if (session !== active) return;
      pdfjs.GlobalWorkerOptions.workerSrc = new URL('./pdf.worker.js', import.meta.url).href;
      let firstPasscode = password;
      let challenged = false;
      session.loading = pdfjs.getDocument({
        url: session.url,
        enableXfa: false,
        isEvalSupported: false,
        disableWorkerRendering: true,
        useWasm: false
      });
      session.loading.onPassword = (retry, reason) => {
        if (session !== active) return;
        if (!challenged) {
          challenged = true;
          const submitted = firstPasscode;
          firstPasscode = undefined;
          retry(submitted);
          return;
        }
        session.retryPassword = retry;
        setSubmitting(false);
        if (reason === pdfjs.PasswordResponses.INCORRECT_PASSWORD) {
          passcode.setAttribute('aria-invalid', 'true');
          showStatus('That Family Passcode is incorrect. Try again.');
        } else {
          showStatus('Enter your Family Passcode to continue.');
        }
        passcode.focus();
      };

      const pdf = await session.loading.promise;
      if (session !== active) return;
      if (!challenged) throw new Error('The Memory Box PDF has no open password.');
      session.pdf = pdf;
      form.hidden = true;
      viewer.hidden = false;
      download.href = session.url;
      await renderPage(session, 1);
      if (session === active && session.page) pageFrame.focus({ preventScroll: true });
    } catch {
      if (session !== active) return;
      session.loading?.destroy().catch(() => {});
      session.loading = undefined;
      session.retryPassword = undefined;
      setSubmitting(false);
      showStatus('The Memory Box could not load. Try again.');
      passcode.focus();
    }
  });

  return clearBox;
}
