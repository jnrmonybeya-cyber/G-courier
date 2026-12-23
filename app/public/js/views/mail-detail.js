import { api } from '../api.js';
import {
  toast, esc, statusBadge, priorityBadge, directionBadge, skeletonRows,
  ACTION_LABELS, fmtDate, asidePanel, asideSkeleton, rowDot, openAssignDialog
} from '../ui.js';

/** Fiche courrier : zone centrale = détail + timeline, panneau droit = actions workflow. */
export function renderMailDetail(root, ctx, id) {
  root.innerHTML = `
  <section class="view-block">
    <div class="section-head"><h3>Fiche du courrier</h3><a class="see-all" href="/courriers">← Registre</a></div>
    <div class="card" id="detail">${skeletonRows(8)}</div>
  </section>
  <section class="view-block">
    <div class="section-head"><h3>Historique horodaté</h3></div>
    <div class="card"><ul class="timeline" id="timeline">${skeletonRows(5)}</ul></div>
  </section>`;

  asidePanel(asideSkeleton());

  (async () => {
    try {
      const { mail, events } = await api.mail(id);
      const isChef = ctx.permissions.isChef;

      root.querySelector('#detail').innerHTML = `
        <div style="display:flex;align-items:center;gap:14px;margin-bottom:16px">
          ${rowDot(mail)}
          <div>
            <h3 style="font-size:16px">${esc(mail.reference)}</h3>
            <div class="actions" style="margin-top:6px">
              ${directionBadge(mail.direction)} ${statusBadge(mail.status)} ${priorityBadge(mail.priority)}
            </div>
          </div>
        </div>
        <table class="list">
          <tr><th>Objet</th><td>${esc(mail.subject)}</td></tr>
          <tr><th>${mail.direction === 'IN' ? 'Expéditeur' : 'Destinataire'}</th><td>${esc(mail.correspondent)}</td></tr>
          <tr><th>Date de réception / émission</th><td>${esc(mail.received_date || '—')}</td></tr>
          <tr><th>Date du document</th><td>${esc(mail.document_date || '—')}</td></tr>
          ${mail.summary ? `<tr><th>Résumé</th><td>${esc(mail.summary)}</td></tr>` : ''}
          <tr><th>Saisi par</th><td>${esc(mail.created_by || '—')}</td></tr>
          <tr><th>Assigné à</th><td>${esc(mail.assigned_to || 'Non assigné')}
            ${mail.assignment_note ? `<div class="small muted">${esc(mail.assignment_note)}</div>` : ''}</td></tr>
          ${mail.rejection_reason ? `<tr><th>Motif de rejet</th><td style="color:var(--coral)">${esc(mail.rejection_reason)}</td></tr>` : ''}
          <tr><th>Pièce jointe</th><td>${mail.has_attachment
            ? `<a class="see-all" href="/api/mails/${mail.id}/attachment" target="_blank">📎 ${esc(mail.attachment_name)}</a>`
            : 'Aucune'}</td></tr>
        </table>`;

      root.querySelector('#timeline').innerHTML = events.length
        ? events.map(e => `<li>
            <div class="when">${esc(fmtDate(e.created_at))} — ${esc(e.actor)}</div>
            <div class="what">${esc(ACTION_LABELS[e.action] || e.action)}</div>
            ${e.comment ? `<p class="note">${esc(e.comment)}</p>` : ''}
          </li>`).join('')
        : '<li class="muted small">Aucun événement enregistré.</li>';

      if (isChef) {
        const { users } = await api.users();
        const agents = users.filter(u => u.is_active);
        renderChefPanel(mail, agents, ctx);
      } else {
        // Opérateur : re-soumission uniquement si rejeté.
        asidePanel(mail.status === 'REJETE'
          ? `<div class="panel-block">
              <h4 class="panel-title">Correction de la saisie</h4>
              ${mail.rejection_reason ? `<div class="promo-card"><span class="promo-emoji">⚠️</span><h4>Motif du rejet</h4><p>${esc(mail.rejection_reason)}</p></div>` : ''}
              <div class="promo-card">
                <span class="promo-emoji">✏️</span>
                <h4>Courrier rejeté</h4>
                <p>Corrigez les informations et re-soumettez au Chef de Service.</p>
                <a class="btn accent small" href="/saisie/${mail.id}">Corriger et re-soumettre</a>
              </div>
            </div>`
          : `<div class="panel-block">
              <h4 class="panel-title">Suivi en lecture seule</h4>
              <div class="promo-card">
                <span class="promo-emoji">👀</span>
                <h4>${mail.status === 'ARCHIVE' ? 'Dossier archivé' : 'En cours de traitement'}</h4>
                <p>Validation, assignation et archivage sont réservés au Chef de Service.</p>
              </div>
            </div>`);
      }
    } catch (err) { toast(err.message, 'error'); }
  })();
}

function renderChefPanel(mail, agents, ctx) {
  if (mail.status === 'ARCHIVE') {
    asidePanel(`<div class="panel-block">
      <h4 class="panel-title">Dossier archivé</h4>
      <div class="promo-card"><span class="promo-emoji">📦</span>
        <h4>Lecture seule</h4><p>Ce courrier est archivé. Aucune action n\u2019est possible.</p>
      </div></div>`);
    return;
  }

  // Transitions disponibles selon l\u2019état actuel (machine à états Prompt 3)
  const actions = [];
  if (['RECU', 'ASSIGNE'].includes(mail.status)) actions.push(['VALIDER', 'Valider']);
  if (['RECU', 'REJETE'].includes(mail.status))  actions.push(['ASSIGNER', 'Assigner']);
  if (['RECU', 'ASSIGNE'].includes(mail.status)) actions.push(['REJETER', 'Rejeter']);
  if (['VALIDE', 'ASSIGNE'].includes(mail.status)) actions.push(['ARCHIVER', 'Archiver']);

  asidePanel(`
    <div class="panel-block">
      <h4 class="panel-title">Actions du Chef de Service</h4>
      <form class="stack" id="act-form">
        <label class="input-field">Action
          <select name="action" id="act-select">
            ${actions.map(([v, l]) => `<option value="${v}">${l}</option>`).join('')}
          </select>
        </label>
        <label class="input-field" id="agent-row">Agent de traitement *
          <select name="assignedToId">
            <option value="">— Choisir un agent —</option>
            ${agents.map(u => `<option value="${u.id}">${esc(u.full_name)}${u.department ? ` — ${esc(u.department)}` : ''}</option>`).join('')}
          </select>
        </label>
        <label class="input-field">Commentaire <span id="comment-required"></span>
          <textarea name="comment" rows="3" placeholder="Motif, consigne de traitement…"></textarea>
        </label>
        <button class="btn accent block" type="submit">Appliquer l\u2019action</button>
      </form>
    </div>
    <div class="promo-card">
      <span class="avatar av-amber" style="width:38px;height:38px;font-size:14px">${esc(String(mail.created_by || '?').trim()[0].toUpperCase())}</span>
      <h4>Saisi par ${esc(mail.created_by || 'un agent')}</h4>
      <p>Chaque action est horodatée dans l\u2019historique à gauche.</p>
    </div>`);

  const form = document.getElementById('act-form');
  const agentRow = document.getElementById('agent-row');
  const commentReq = document.getElementById('comment-required');
  const actSel = document.getElementById('act-select');

  const toggleFields = () => {
    const a = actSel.value;
    agentRow.hidden = a !== 'ASSIGNER';
    commentReq.textContent = a === 'REJETER' ? '(obligatoire, 5 car. min.)' : '(optionnel)';
  };
  actSel.addEventListener('change', toggleFields);
  toggleFields();

  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const fd = new FormData(form);
    const action = fd.get('action');
    const comment = String(fd.get('comment') || '').trim();
    const body = { action, comment };
    if (action === 'ASSIGNER') {
      const aId = Number(fd.get('assignedToId'));
      if (!aId) { toast('Sélectionnez un agent de traitement avant d\u2019assigner.', 'error'); return; }
      body.assignedToId = aId;
    }
    if (action === 'REJETER' && comment.length < 5) {
      toast('Le motif de rejet est obligatoire (5 caractères minimum).', 'error'); return;
    }
    try {
      await api.act(mail.id, body);
      toast('Action enregistrée dans l\u2019historique.');
      ctx.refresh();
    } catch (err) { toast(err.message, 'error'); }
  });
}
