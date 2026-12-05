// Empties localStorage and the service worker's caches, as the sign-out answer's Clear-Site-Data asks the browser to,
// then, with shouldReload, loads the page again, so the theme, the install offers and the worker start fresh.
export async function clearSiteData(shouldReload: boolean) {
  localStorage.clear();

  for (const name of await caches.keys()) {
    await caches.delete(name);
  }

  if (shouldReload) {
    location.reload();
  }
}
