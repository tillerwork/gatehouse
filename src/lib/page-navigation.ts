/**
 * A full page load to `path` on this origin. Used after switching accounts,
 * so nothing rendered for the previous account (client state, cached server
 * components) is kept. Its own module so component tests can replace it;
 * jsdom does not implement navigation.
 */
export function loadPage(path: string): void {
  window.location.assign(path);
}
