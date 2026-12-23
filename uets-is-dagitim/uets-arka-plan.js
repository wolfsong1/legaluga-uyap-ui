'use strict';
// Panel sekmesini açar. Tek panel tutulur; açıksa öne getirilir.
const PANEL = chrome.runtime.getURL('panel.html');

async function panelAc(oneGetir) {
  const acik = (await chrome.runtime.getContexts({ contextTypes: ['TAB'] })).find(c => c.documentUrl?.startsWith(PANEL));
  if (!acik) return chrome.tabs.create({ url: PANEL });
  if (oneGetir) {
    await chrome.tabs.update(acik.tabId, { active: true });
    await chrome.windows.update(acik.windowId, { focused: true });
  }
}

chrome.action.onClicked.addListener(() => panelAc(true));
chrome.runtime.onMessage.addListener((ileti, gonderen) => {
  if (gonderen.id !== chrome.runtime.id || !gonderen.tab) return;
  if (ileti?.t === 'panelAc') { panelAc(true); return; }
  if (ileti?.t !== 'yeniTebligat') return;
  chrome.storage.local.get('ayarlar').then(({ ayarlar }) => { if (ayarlar?.otomatikAc !== false) return panelAc(true); });
});
