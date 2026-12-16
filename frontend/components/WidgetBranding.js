import { useEffect, useState } from 'react';
import { api } from '../lib/supabaseClient';

const ENDPOINT = '/api/org/widget-branding';
const MAX_LOGO_BYTES = 512 * 1024;

function encodeLogo(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read this image.'));
    reader.onload = () => resolve(reader.result.split(',')[1]);
    reader.readAsDataURL(file);
  });
}

export default function WidgetBranding() {
  const [logo, setLogo] = useState(null);
  const [whatsapp, setWhatsapp] = useState('');
  const [loading, setLoading] = useState(true);
  const [ready, setReady] = useState(false);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    api(ENDPOINT)
      .then((data) => {
        setLogo(data.logo);
        setWhatsapp(data.whatsapp);
        setReady(true);
      })
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }, []);

  async function update(values, message) {
    setSaving(true);
    setNotice('');
    setError('');
    try {
      const body = await values;
      const data = await api(ENDPOINT, { method: 'PATCH', body: JSON.stringify(body) });
      setLogo(data.logo);
      if ('whatsapp' in body) setWhatsapp(data.whatsapp);
      setNotice(message);
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  function chooseLogo(event) {
    const file = event.target.files[0];
    event.target.value = '';
    if (!file) return;
    if (file.size > MAX_LOGO_BYTES || !['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      setNotice('');
      setError('Choose a PNG, JPEG, or WebP image up to 512 KB.');
      return;
    }
    update(encodeLogo(file).then((value) => ({ logo: value })), 'Widget logo updated.');
  }

  return (
    <section className="card mt-5 p-6">
      <h2 className="text-sm font-semibold text-ink-900">Widget logo and contact</h2>
      {loading && <p className="mt-3 text-sm text-ink-500">Loading widget settings…</p>}
      {ready && (
        <div className="mt-4 space-y-5">
          <div className="flex flex-wrap items-center gap-4">
            {logo && (
              <img src={`data:image/webp;base64,${logo}`} alt="Current widget logo"
                className="h-[72px] w-[72px] rounded-full border border-gray-200 bg-white object-contain" />
            )}
            <div className="space-y-2">
              <label htmlFor="widget-logo" className="block text-xs font-medium text-ink-700">Upload widget logo</label>
              <input id="widget-logo" type="file" accept="image/png,image/jpeg,image/webp"
                onChange={chooseLogo} disabled={saving}
                className="block max-w-full text-xs text-ink-700 file:mr-3 file:rounded-md file:border-0 file:bg-brand-50 file:px-3 file:py-2 file:text-brand-800" />
              <p className="text-xs text-ink-500">PNG, JPEG, or WebP up to 512 KB. A square image works best.</p>
              {logo && <button type="button" disabled={saving} className="text-xs text-brand-700 underline"
                onClick={() => update({ logo: null }, 'Default compass restored.')}>Restore default compass</button>}
            </div>
          </div>
          <form className="space-y-2 border-t border-gray-200 pt-4" onSubmit={(event) => {
            event.preventDefault();
            update({ whatsapp: whatsapp.trim() }, 'Public contact updated.');
          }}>
            <label htmlFor="widget-whatsapp" className="block text-xs font-medium text-ink-700">Public WhatsApp number</label>
            <p id="widget-whatsapp-help" className="text-xs text-ink-500">
              Used when your bot has no answer and your knowledge base has no WhatsApp number. Include the country code.
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <input id="widget-whatsapp" type="tel" autoComplete="off" aria-describedby="widget-whatsapp-help"
                value={whatsapp} onChange={(event) => setWhatsapp(event.target.value)} maxLength={45} disabled={saving}
                placeholder="+ country code and number" className="input-base min-w-0 flex-1 !py-2 text-[13px]" />
              <button type="submit" disabled={saving} className="btn-secondary !py-2 text-xs">Save contact</button>
            </div>
          </form>
        </div>
      )}
      {error && <p role="alert" className="mt-3 text-sm text-red-600">{error}</p>}
      {saving && <p role="status" className="mt-3 text-xs text-ink-500">Saving…</p>}
      {notice && <p role="status" className="mt-3 text-xs text-brand-700">{notice}</p>}
    </section>
  );
}
