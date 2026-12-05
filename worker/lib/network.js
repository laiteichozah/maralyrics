// Does a request look like it comes from a VPN, a proxy or a hosting provider?
//
// The Buy Me a Coffee button does not open from those networks, so the site hides it for them (public/app.js asks GET /api/v1/network).
// Cloudflare sends no "this is a VPN" flag with a request, so this is a best guess from the visitor's network: its number (ASN) and
// its name, both of which Cloudflare does send (request.cf.asn, request.cf.asOrganization). It recognises the big commercial VPNs and
// the cloud and hosting providers most other VPNs and proxies run on. It cannot see a VPN that exits through an ordinary home or
// mobile network: that visitor looks like anyone else. Real readers almost never browse from a hosting network, so a wrong guess
// costs very little (one missing button). Nothing about the visitor is stored.

// Networks that are hosting or VPN infrastructure, not people's connections. Cloudflare's own number (13335) is where Cloudflare
// WARP, the free 1.1.1.1 VPN, comes out.
const HOSTING_ASNS = new Set([
  13335,  // Cloudflare (WARP)
  14061,  // DigitalOcean
  16509, 14618,  // Amazon (AWS)
  15169, 396982,  // Google (Cloud)
  8075,   // Microsoft (Azure)
  16276,  // OVH
  24940,  // Hetzner
  63949,  // Linode (Akamai Connected Cloud)
  20473,  // Vultr / Choopa
  9009,   // M247 (behind many VPNs)
  60068,  // Datacamp / CDN77 (behind many VPNs)
  31898,  // Oracle Cloud
  45090,  // Tencent Cloud
  37963, 45102,  // Alibaba Cloud
]);

// Names of well-known VPN services and hosting providers, matched in the network's name.
const HOSTING_NAME = /\b(?:vpn|proxy|nord(?:vpn| security)|express ?vpn|proton ?(?:vpn|ag)|mullvad|31173 services|surfshark|private internet access|cyberghost|windscribe|ipvanish|hotspot shield|purevpn|tunnelbear|hide\.me|torguard|ivpn|astrill|psiphon|tor project|m247|datacamp|cdn77|choopa|vultr|digitalocean|linode|ovh|hetzner|leaseweb|amazon|google cloud|microsoft|alibaba|tencent|oracle|ibm cloud|softlayer|contabo|scaleway|clouvider|worldstream|packethub|tefincom|hosting|data ?cent(?:er|re))\b/i;

/** `cf` is request.cf (undefined when not behind Cloudflare, e.g. in tests): without it, or without a match, the answer is false. */
export function looksLikeVpn(cf) {
  if (!cf || typeof cf !== 'object') return false;
  if (HOSTING_ASNS.has(Number(cf.asn))) return true;
  return HOSTING_NAME.test(String(cf.asOrganization || ''));
}
