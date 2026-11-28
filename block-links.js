const blockId = /^(?:[A-I]-\d{1,3}|[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/;
const campaignId = /^(?:previous|[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/;
const maxLinkLength = 1800;

export function readBlockLink(location) {
  const params = new URL(location).searchParams;
  const value = params.get('cuadras');
  if (value === null) return null;
  const ids = value.length <= maxLinkLength ? value.split('.').filter(id => blockId.test(id)) : [];
  const campaign = params.get('campania');
  return { ids: new Set(ids), campaign: campaignId.test(campaign ?? '') ? campaign : '' };
}

export function buildBlockLink(location, ids, campaign) {
  // Keep the URL short enough to travel through sign-in redirects.
  const url = new URL(location);
  url.search = '';
  url.hash = '';
  const shareIds = [...new Set(ids)].filter(id => blockId.test(id));
  url.searchParams.set('cuadras', shareIds.join('.'));
  if (campaignId.test(campaign)) url.searchParams.set('campania', campaign);
  return shareIds.length && url.href.length <= maxLinkLength ? url.href : null;
}
