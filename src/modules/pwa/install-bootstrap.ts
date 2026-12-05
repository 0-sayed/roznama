export const installChanged = 'roznama:install-change';

interface InstallPromptEvent extends Event {
  prompt(): Promise<unknown>;
}

declare global {
  interface Window {
    roznamaInstall?: { installed: boolean; prompt?: InstallPromptEvent };
  }
}

// The browser can fire beforeinstallprompt while the React bundle is loading.
export const installBootstrap = `(() => {
  if (window.roznamaInstall) return;
  const key = 'roznama:pwa-installed';
  const state = window.roznamaInstall = { installed: false };
  let installedOnPage = false;
  try { state.installed = window.localStorage.getItem(key) === 'true'; } catch {}
  function changed() {
    window.dispatchEvent(new Event('${installChanged}'));
  }
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    if (installedOnPage) return;
    state.prompt = event;
    state.installed = false;
    try { window.localStorage.removeItem(key); } catch {}
    changed();
  });
  window.addEventListener('appinstalled', () => {
    installedOnPage = state.installed = true;
    delete state.prompt;
    try { window.localStorage.setItem(key, 'true'); } catch {}
    changed();
  });
  window.addEventListener('storage', (event) => {
    if (event.key !== key || installedOnPage) return;
    state.installed = event.newValue === 'true';
    if (state.installed) delete state.prompt;
    changed();
  });
})();`;
