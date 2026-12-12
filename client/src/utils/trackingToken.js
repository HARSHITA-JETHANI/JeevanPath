// The patient's tracking link looks like /track/JVP-7K3QX9#t=<token>. The part after # is never sent to the
// server by the browser. The token is also kept in this device's localStorage so the page still works if the
// link is reopened without the #t= part.

const storageKey = (publicId) => `jeevanpath:tracking:${publicId}`;

export function saveTrackingToken(publicId, token) {
  try {
    localStorage.setItem(storageKey(publicId), token);
  } catch {
    // Private browsing / storage disabled: the link itself still works.
  }
}

export function readTrackingToken(publicId, hash = window.location.hash) {
  const fromHash = new URLSearchParams(hash.replace(/^#/, '')).get('t');
  if (fromHash) {
    saveTrackingToken(publicId, fromHash);
    return fromHash;
  }
  try {
    return localStorage.getItem(storageKey(publicId));
  } catch {
    return null;
  }
}

export const trackingUrl = (publicId, token) => `${window.location.origin}/track/${publicId}#t=${token}`;
