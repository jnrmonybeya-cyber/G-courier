import { api } from '../api.js';
import { toast, esc, iconUpload, asidePanel } from '../ui.js';

/** Formulaire de saisie — création ou correction d\u2019un courrier rejeté (Prompt 3). */
export function renderSaisie(root, ctx, id) {
  const today = new Date().toISOString().slice(0, 10);
  const preDir = new URLSearchParams(location.search).get('direction') || '';

  root.innerHTML = `
  <section class="view-block">
    <div class="section-head">
      <h3 id="form-title">${id ? 'Correction d\u2019une saisie rejetée' : 'Enregistrement d\u2019un courrier'}</h3>
    </div>
    <div class="card" style="max-width:860px">
      <form class="stack" id="mail-form">
        <div class="form-row">
          <label class="input-field">Type de flux *
            <select name="direction" required>
              <option value="IN"  ${preDir === 'IN'  ? 'selected' : ''}>Courrier entrant (réception)</option>
              <option value="OUT" ${preDir === 'OUT' ? 'selected' : ''}>Courrier sortant (émission)</option>
            </select>
          </label>
          <label class="input-field">Priorité *
            <select name="priority">
              <option value="BASSE">Basse</option>
              <option value="NORMALE" selected>Normale</option>
              <option value="URGENTE">Urgente</option>
            </select>
          </label>
        </div>
        <div class="form-row">
          <label class="input-field">Date de réception / d\u2019émission *
            <input type="date" name="received_date" value="${today}" required>
          </label>
          <label class="input-field">Date du document
            <input type="date" name="document_date">
          </label>
        </div>
        <label class="input-field" id="corresp-label">Expéditeur *
          <input name="correspondent" required placeholder="Ex. : Cabinet du Ministre">
        </label>
        <label class="input-field">Objet * (3–140 caractères)
          <input name="subject" required minlength="3" maxlength="140" placeholder="Résumé court et explicite du courrier">
        </label>
        <label class="input-field">Résumé / notes internes (optionnel)
          <textarea name="summary" rows="3" placeholder="Contexte, précisions utiles pour la validation…"></textarea>
        </label>
        <label class="input-field">Pièce jointe numérisée
          <span class="drop-zone" id="drop-zone">
            ${iconUpload()}
            <span class="dz-title">Glissez le scan ici ou cliquez pour parcourir</span>
            <span class="dz-sub">PDF, PNG ou JPG — 12 Mo maximum</span>
            <span class="dz-name" id="dz-name" hidden></span>
            <input type="file" name="attachment" accept=".pdf,.png,.jpg,.jpeg">
          </span>
        </label>
        <p id="form-error" class="field error" hidden></p>
        <div class="actions">
          <button class="btn accent" type="submit">Enregistrer — statut REÇU</button>
          <a class="btn ghost" href="/courriers">Annuler</a>
        </div>
        <p class="hint">La référence (COUR-ENT-AAAA-0001 / COUR-SOR-AAAA-0001) est générée automatiquement. Le courrier sera visible par le Chef de Service dès l\u2019enregistrement.</p>
      </form>
    </div>
  </section>`;

  // Panneau droit : aide contextuelle.
  asidePanel(`
    <div class="panel-block">
      <h4 class="panel-title">Aide à la saisie</h4>
      <div class="promo-card">
        <span class="promo-emoji">📋</span>
        <h4>Champs obligatoires</h4>
        <p>Type de flux, correspondant (expéditeur ou destinataire), objet (3–140 car.) et date de réception ou d\u2019émission.</p>
      </div>
      <div class="promo-card">
        <span class="promo-emoji">🔄</span>
        <h4>Circuit de validation</h4>
        <p>Statut initial : <strong>REÇU</strong>. Le Chef de Service valide, assigne ou rejette (motif obligatoire). En cas de rejet, corrigez et re-soumettez.</p>
      </div>
      <div class="promo-card">
        <span class="promo-emoji">📎</span>
        <h4>Pièce jointe</h4>
        <p>Joignez le scan PDF, PNG ou JPG (12 Mo max). Glisser-déposer accepté.</p>
      </div>
    </div>`);

  const form = root.querySelector('#mail-form');

  // Label dynamique : Expéditeur (entrant) ou Destinataire (sortant).
  const updateLabel = () => {
    const dir = form.elements.direction.value;
    const lbl = root.querySelector('#corresp-label');
    if (lbl) lbl.firstChild.textContent = dir === 'OUT' ? 'Destinataire * ' : 'Expéditeur * ';
  };
  form.elements.direction.addEventListener('change', updateLabel);
  updateLabel();

  // Drop zone
  const fileInput = form.elements.attachment;
  const dropZone  = root.querySelector('#drop-zone');
  const dzName    = root.querySelector('#dz-name');
  const showFile  = () => { if (fileInput.files[0]) { dzName.hidden = false; dzName.textContent = `Prêt : ${fileInput.files[0].name}`; } };
  fileInput.addEventListener('change', showFile);
  ['dragenter', 'dragover'].forEach(e => dropZone.addEventListener(e, (ev) => { ev.preventDefault(); dropZone.classList.add('dragover'); }));
  ['dragleave', 'drop'].forEach(e => dropZone.addEventListener(e, (ev) => { ev.preventDefault(); dropZone.classList.remove('dragover'); }));
  dropZone.addEventListener('drop', (ev) => { if (ev.dataTransfer?.files.length) { fileInput.files = ev.dataTransfer.files; showFile(); } });
  dropZone.addEventListener('click', () => fileInput.click());

  // Pré-remplissage pour la correction d\u2019un courrier rejeté.
  if (id) {
    api.mail(id).then(({ mail }) => {
      if (mail.status !== 'REJETE') { toast('Ce courrier ne peut plus être corrigé.', 'error'); ctx.navigate('/courriers'); return; }
      root.querySelector('#form-title').textContent = `Correction — ${mail.reference} (rejeté : ${esc(mail.rejection_reason || 'motif non précisé')})`;
      for (const key of ['direction', 'priority', 'received_date', 'document_date', 'correspondent', 'subject', 'summary']) {
        if (form.elements[key] && mail[key] != null) form.elements[key].value = mail[key];
      }
      updateLabel();
    }).catch(err => toast(err.message, 'error'));
  }

  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const fd = new FormData(form);
    const payload = {
      direction:     fd.get('direction'),
      priority:      fd.get('priority'),
      received_date: fd.get('received_date'),
      document_date: fd.get('document_date') || null,
      correspondent: fd.get('correspondent'),
      subject:       fd.get('subject'),
      summary:       fd.get('summary') || null
    };
    const file = fileInput.files[0];
    if (file) payload.attachment = { name: file.name, data: await fileToBase64(file) };
    const errBox = root.querySelector('#form-error');
    errBox.hidden = true;
    try {
      const out = id
        ? await api.patchMail(id, payload)
        : await api.createMail(payload);
      toast(`Courrier enregistré : ${out.mail.reference} — statut REÇU.`);
      ctx.navigate('/courriers');
    } catch (err) {
      errBox.hidden = false;
      errBox.textContent = err.message;
      toast(err.message, 'error');
    }
  });
}

function fileToBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload  = () => resolve(String(reader.result).split(',')[1]);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}
