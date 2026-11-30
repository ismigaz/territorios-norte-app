const blockId = /^(?:[A-I]-\d{1,3}|[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/;
const maxLinkLength = 1800;

export function readBlockLink(location) {
  const params = new URL(location).searchParams;
  const value = params.get('cuadras');
  if (value === null) return null;
  const ids = value.length <= maxLinkLength ? value.split('.').filter(id => blockId.test(id)) : [];
  return { ids: new Set(ids) };
}

export function buildBlockLink(location, ids) {
  // Keep the URL short enough to travel through sign-in redirects.
  const url = new URL(location);
  url.search = '';
  url.hash = '';
  const shareIds = [...new Set(ids)].filter(id => blockId.test(id));
  url.searchParams.set('cuadras', shareIds.join('.'));
  return shareIds.length && url.href.length <= maxLinkLength ? url.href : null;
}
