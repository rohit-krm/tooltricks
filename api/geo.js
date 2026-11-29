export const config = { runtime: 'edge' };

export default function handler(req) {
  const countryCode = req.headers.get('x-vercel-ip-country') || '';
  const regionCode = req.headers.get('x-vercel-ip-country-region') || '';

  let location = '';
  if (countryCode === 'IN') {
    const stateMap = {
      UP: 'Uttar Pradesh', MH: 'Maharashtra', DL: 'Delhi', KA: 'Karnataka',
      TN: 'Tamil Nadu', GJ: 'Gujarat', RJ: 'Rajasthan', WB: 'West Bengal',
      BR: 'Bihar', MP: 'Madhya Pradesh', HR: 'Haryana', PB: 'Punjab',
      TG: 'Telangana', AP: 'Andhra Pradesh', KL: 'Kerala', OR: 'Odisha'
    };
    const stateName = stateMap[regionCode] || regionCode;
    location = stateName ? `${stateName}, India` : 'India';
  } else if (countryCode) {
    try {
      const regionNames = new Intl.DisplayNames(['en'], { type: 'region' });
      location = regionNames.of(countryCode) || countryCode;
    } catch (e) {
      location = countryCode;
    }
  }

  return new Response(JSON.stringify({ ok: true, location }), {
    headers: { 'content-type': 'application/json' }
  });
}
