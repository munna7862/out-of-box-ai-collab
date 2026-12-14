// Offline regression heuristic. It flags source text that looks like it reaches the
// network. It is NOT a proof or a firewall: obfuscated code can slip past a regex.
// Real offline behaviour is checked separately by running the app with no network.

const RULES = [
  { id: 'node-net-import', re: /\bfrom\s*['"](?:node:)?(?:http|https|http2|net|dgram|tls|dns)['"]/ },
  { id: 'node-net-require', re: /\brequire\s*\(\s*['"](?:node:)?(?:http|https|http2|net|dgram|tls|dns)['"]\s*\)/ },
  { id: 'node-net-dynamic-import', re: /\bimport\s*\(\s*['"](?:node:)?(?:http|https|http2|net|dgram|tls|dns)['"]\s*\)/ },
  { id: 'fetch', re: /\bfetch\s*\(/ },
  { id: 'xhr', re: /\bXMLHttpRequest\b/ },
  { id: 'websocket', re: /\bWebSocket\b/ },
  { id: 'event-source', re: /\bEventSource\b/ },
  { id: 'send-beacon', re: /\bsendBeacon\s*\(/ },
  { id: 'webrtc', re: /\bRTCPeerConnection\b/ },
  { id: 'import-scripts-remote', re: /\bimportScripts\s*\(\s*['"`](?:https?:)?\/\//i },
  { id: 'remote-module-import', re: /\b(?:import|from)\s*\(?\s*['"`](?:https?:)?\/\/[^'"`]+['"`]/i },
  { id: 'remote-html-resource', re: /<(?:script|img|link|iframe|audio|video|source|embed|object)\b[^>]*\b(?:src|href|data)\s*=\s*['"]?(?:https?:)?\/\//i },
  { id: 'remote-css-url', re: /url\(\s*['"]?(?:https?:)?\/\//i },
  { id: 'remote-css-import', re: /@import\s+(?:url\()?\s*['"]?(?:https?:)?\/\//i },
];

/**
 * @param {string} text
 * @returns {{rule: string, line: number}[]}
 */
export function scanText(text) {
  const findings = [];
  const lines = text.split('\n');
  lines.forEach((line, i) => {
    for (const { id, re } of RULES) if (re.test(line)) findings.push({ rule: id, line: i + 1 });
  });
  return findings;
}
