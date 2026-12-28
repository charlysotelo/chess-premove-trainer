// Light and dark theme toggle, shared with charlysotelo.github.io.
// Both pages are on the same origin, so the 'theme' key in localStorage carries over.
(function () {
    const root = document.documentElement;
    const btn = document.getElementById('themeBtn');
    const darkQuery = matchMedia('(prefers-color-scheme: dark)');
    const isDark = () => (root.dataset.theme ? root.dataset.theme === 'dark' : darkQuery.matches);
    const sync = () => btn.setAttribute('aria-label', isDark() ? 'Switch to light theme' : 'Switch to dark theme');
    btn.addEventListener('click', () => {
        const next = isDark() ? 'light' : 'dark';
        root.dataset.theme = next;
        try {
            localStorage.setItem('theme', next);
        } catch (e) {
            /* storage may be unavailable */
        }
        sync();
    });
    darkQuery.addEventListener('change', sync);
    sync();
})();
