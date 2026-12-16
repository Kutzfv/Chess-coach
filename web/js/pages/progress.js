import { html, mount, emptyState, icon } from '../ui.js';
export default async function render(view) { mount(view, html`<div class="page-head"><h1>progress</h1></div>${emptyState({ art: 'info', title: 'Coming together', body: 'This screen is built in a later phase.' })}`); }
