// Empties localStorage and the service worker's caches, as the sign-out answer's Clear-Site-Data asks the browser to,
// then loads the page again, so the theme, the install offers and the worker start fresh.
export async function clearSiteData() {
  localStorage.clear();

  for (const name of await caches.keys()) {
    await caches.delete(name);
  }

  location.reload();
}
