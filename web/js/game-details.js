// Edit a game's favourite / tags / notes / "which side was me".
import { html, modal, toast, confirmDialog, esc, $ } from './ui.js';
import { api } from './api.js';

export async function openGameDetails(id, onChange) {
  const g = await api.get(`/api/games/${id}`);
  const m = modal(html`
    <h2>${g.white} vs ${g.black}</h2>
    <p class="muted">${g.date || 'Unknown date'} · ${g.time_control || 'no time control'} · ${g.opening || 'opening unknown'}</p>
    <div class="stack">
      <label class="field">Tags <span class="dim">(comma separated, e.g. "hung queen, good attack")</span>
        <input class="input" id="gd-tags" value="${g.tags.join(', ')}" placeholder="Add tags to find this game later"></label>
      <label class="field">Notes<textarea class="input" id="gd-notes" placeholder="What do you remember about this game?">${esc(g.notes)}</textarea></label>
      <label class="field">Which side were you?
        <select class="input" id="gd-color">
          <option value="" ${!g.my_color ? 'selected' : ''}>Not me (a game I'm studying)</option>
          <option value="white" ${g.my_color === 'white' ? 'selected' : ''}>White (${g.white})</option>
          <option value="black" ${g.my_color === 'black' ? 'selected' : ''}>Black (${g.black})</option>
        </select></label>
    </div>
    <div class="actions">
      <button class="btn danger" id="gd-del" style="margin-right:auto">Delete game</button>
      <button class="btn ghost" data-close>Cancel</button><button class="btn primary" id="gd-save">Save</button>
    </div>`);
  $('#gd-save', m.el).addEventListener('click', async () => {
    const color = $('#gd-color', m.el).value || null;
    await api.patch(`/api/games/${id}`, { tags: $('#gd-tags', m.el).value.split(','), notes: $('#gd-notes', m.el).value, ...(color !== g.my_color ? { myColor: color } : {}) });
    toast('Saved.', 'ok'); m.close(); onChange?.();
  });
  $('#gd-del', m.el).addEventListener('click', async () => {
    if (await confirmDialog({ title: 'Delete this game?', body: 'The game, its review and its PGN file will be removed from this computer. Your Chess.com account is not touched. A later sync would bring it back.', confirm: 'Delete game', danger: true })) {
      await api.del(`/api/games/${id}`); m.close(); toast('Game deleted.', 'ok'); onChange?.();
    }
  });
}
