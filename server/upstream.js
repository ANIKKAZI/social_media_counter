async function readJson(response) {
  try { return await response.json(); } catch (_) { return {}; }
}

async function fetchInstagramProfile(token, fetchImpl = fetch) {
  const url = `https://graph.instagram.com/v25.0/me?fields=id,username,followers_count,profile_picture_url&access_token=${encodeURIComponent(token)}`;
  const response = await fetchImpl(url);
  const data = await readJson(response);
  if (!response.ok || data.error) throw new Error(data.error?.message || `Meta API HTTP ${response.status}`);
  return {
    id: data.id,
    username: data.username,
    followers: Number(data.followers_count) || 0,
    profilePictureUrl: data.profile_picture_url || null,
    updatedAt: new Date().toISOString(),
  };
}

// Long-lived Instagram tokens last 60 days and can be renewed once they are at least 24 hours old.
async function refreshInstagramToken(token, fetchImpl = fetch) {
  const url = `https://graph.instagram.com/refresh_access_token?grant_type=ig_refresh_token&access_token=${encodeURIComponent(token)}`;
  const response = await fetchImpl(url);
  const data = await readJson(response);
  if (!response.ok || data.error || !data.access_token) throw new Error(data.error?.message || `Token refresh HTTP ${response.status}`);
  return { accessToken: data.access_token, expiresInSec: Number(data.expires_in) || 60 * 24 * 60 * 60 };
}

async function fetchGooglePlace(apiKey, placeId, fetchImpl = fetch) {
  const response = await fetchImpl(`https://places.googleapis.com/v1/places/${encodeURIComponent(placeId)}`, {
    headers: { 'X-Goog-Api-Key': apiKey, 'X-Goog-FieldMask': 'id,displayName,rating,userRatingCount' },
  });
  const body = await readJson(response);
  if (!response.ok || body.error) throw new Error(body.error?.message || `Google Places HTTP ${response.status}`);
  return {
    placeId: body.id || placeId,
    name: body.displayName?.text || '',
    rating: Number(body.rating) || 0,
    reviewCount: Number(body.userRatingCount) || 0,
    updatedAt: new Date().toISOString(),
  };
}

module.exports = { fetchInstagramProfile, refreshInstagramToken, fetchGooglePlace };
