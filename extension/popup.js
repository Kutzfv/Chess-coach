const status = document.getElementById('status'), text = document.getElementById('stext'), auto = document.getElementById('auto');
chrome.storage.sync.get({ auto: false }).then((v) => { auto.checked = !!v.auto; });
auto.addEventListener('change', () => chrome.storage.sync.set({ auto: auto.checked }));
chrome.runtime.sendMessage({ type: 'hello' }, (r) => {
  const ok = !chrome.runtime.lastError && r && r.ok;
  status.className = 'status ' + (ok ? 'on' : 'off');
  text.textContent = ok ? 'Chess Coach is running on this computer.' : 'Chess Coach is not running. Double-click START-CHESS-COACH.bat first.';
});
