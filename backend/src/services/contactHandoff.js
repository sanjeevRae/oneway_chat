const { isIP } = require('node:net');

const HANDOFF_MARKER = '<CONTACT_HANDOFF>';
const HANDOFF_REPLY = 'Sorry, I couldn’t answer that from the information I have.';

function internationalPhone(value) {
  if (typeof value !== 'string' || value.length > 45 || !/^(?:\+|00)?[\d(). \t-]+$/.test(value.trim())) return null;
  const digits = value.trim().replace(/^00/, '').replace(/\D/g, '');
  return /^[1-9]\d{6,14}$/.test(digits) ? digits : null;
}

function makeWhatsApp(phone) {
  return { kind: 'whatsapp', label: 'Ask on WhatsApp', href: `https://api.whatsapp.com/send/?phone=${phone}` };
}

function whatsappFromUrl(value) {
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.username || url.password || url.port) return null;
    if (url.hostname === 'wa.me' && /^\/\d+\/?$/.test(url.pathname)) {
      return internationalPhone(url.pathname.split('/')[1]);
    }
    if (['api.whatsapp.com', 'web.whatsapp.com'].includes(url.hostname) && /^\/send\/?$/.test(url.pathname)) {
      return internationalPhone(url.searchParams.get('phone'));
    }
  } catch { /* the candidate was not a URL */ }
  return null;
}

function emailContact(value) {
  if (!/^[\w.%+-]+@[a-z\d-]+(?:\.[a-z\d-]+)*\.[a-z]{2,63}$/i.test(value)) return null;
  return { kind: 'email', label: 'Email the team', href: `mailto:${encodeURIComponent(value).replace('%40', '@')}` };
}

function websiteContact(value, sourceUrl) {
  try {
    const source = new URL(sourceUrl);
    const url = new URL(value);
    const host = url.hostname.replace(/\.$/, '');
    if (url.protocol !== 'https:' || url.origin !== source.origin || url.username || url.password ||
        url.port || !host.includes('.') || isIP(host) ||
        /\.(?:localhost|local|internal|test|invalid|example)$/i.test(host)) return null;
    if (!/(?:^|\/)(?:contact(?:-us)?|support|help)(?:\/|$|\.[a-z]+$)/i.test(url.pathname) &&
        !/^#(?:contact(?:-us)?|support|help)$/i.test(url.hash)) return null;
    url.search = '';
    return { kind: 'website', label: 'Contact the team', href: url.href };
  } catch {
    return null;
  }
}

function findContact(rows, configuredWhatsApp) {
  let email;
  let phone;
  let website;
  for (const { content, source_url } of rows) {
    for (const match of content.matchAll(/https:\/\/[^\s<>"'`\])]+/gi)) {
      const url = match[0].replace(/[.,;!?]+$/, '');
      const number = whatsappFromUrl(url);
      if (number) return makeWhatsApp(number);
      website ||= websiteContact(url, source_url);
    }
    const whatsapp = content.match(/\bwhats[ \t]*app(?:[ \t]+(?:number|phone|contact|us))?(?:[ \t]+at)?[ \t]*[:\-–]?[ \t]*(?:\*{1,2}[ \t]*)?((?:\+|00)[1-9][\d ().\t-]{5,29}\d)(?!\d)/i);
    const number = internationalPhone(whatsapp?.[1]);
    if (number) return makeWhatsApp(number);
    const address = content.match(/\b(?:(?:e-?mail(?:[ \t]+(?:us|address))?|contact[ \t]+us|reach[ \t]+us)(?:[ \t]+at)?(?:[ \t]*[:\-–][ \t]*|[ \t]+)|mailto:)([\w.%+-]+@[a-z\d.-]+\.[a-z]{2,63})\b/i);
    if (address) email ||= emailContact(address[1]);
    const telephone = content.match(/\b(?:tel(?:ephone)?|phone|call(?:[ \t]+us)?)[ \t]*[:\-–]?[ \t]*((?:\+|00)[1-9][\d ().\t-]{5,29}\d)(?!\d)/i);
    const telephoneNumber = internationalPhone(telephone?.[1]);
    if (telephoneNumber) phone ||= { kind: 'phone', label: 'Call the team', href: `tel:+${telephoneNumber}` };
  }
  const configured = internationalPhone(configuredWhatsApp);
  return configured ? makeWhatsApp(configured) : email || website || phone || null;
}

function crawlContactLines(document, pageUrl) {
  const lines = new Set();
  for (const link of document.querySelectorAll('a[href]')) {
    let url;
    try { url = new URL(link.getAttribute('href'), pageUrl).href; } catch { continue; }
    const whatsapp = whatsappFromUrl(url);
    if (whatsapp) lines.add(`WhatsApp: +${whatsapp}`);
    else if (url.startsWith('mailto:')) {
      const email = emailContact(url.slice(7).split('?')[0]);
      if (email) lines.add(`Email: ${url.slice(7).split('?')[0]}`);
    } else if (url.startsWith('tel:')) {
      const phone = internationalPhone(url.slice(4));
      if (phone) lines.add(`Phone: +${phone}`);
    } else {
      const website = websiteContact(url, pageUrl);
      if (website) lines.add(`Contact page: ${website.href}`);
    }
    if (lines.size >= 20) break;
  }
  return [...lines];
}

function needsHandoff(reply) {
  return !reply?.trim() || reply.trimStart().toUpperCase().startsWith(HANDOFF_MARKER) ||
    /^(?:I['’]m not sure about that\s*[—-]\s*it['’]s not in the information I have)/i.test(reply.trimStart());
}

function mayBeHandoff(text) {
  const prefix = text.trimStart().toLowerCase().replace('’', "'");
  const marker = HANDOFF_MARKER.toLowerCase();
  const legacy = "i'm not sure about that";
  return [marker, legacy].some((start) => start.startsWith(prefix) || prefix.startsWith(start));
}

module.exports = { HANDOFF_MARKER, HANDOFF_REPLY, internationalPhone, findContact, crawlContactLines, needsHandoff, mayBeHandoff };
