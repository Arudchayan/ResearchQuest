// Last-resort fallback when the host has no SPA rewrite (Vercel root
// Vercel rewrites should normally serve index.html instead).
// Stash the deep link so main.tsx → restoreRedirectPath() can soft-recover
// after this forced reload to "/".
sessionStorage.setItem('redirectPath', window.location.pathname + window.location.search + window.location.hash);
window.location.replace('/');
