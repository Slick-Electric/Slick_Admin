// Indian 6-digit PIN code lookup helper (works offline via postal prefix + optional India Post API enrichment)
export interface PinLookupResult {
  city: string;
  state: string;
  source: 'exact' | 'prefix' | 'api';
}

const EXACT_PIN_MAP: Record<string, { city: string; state: string }> = {
  '560001': { city: 'Bengaluru', state: 'Karnataka' },
  '560034': { city: 'Bengaluru (Koramangala)', state: 'Karnataka' },
  '560038': { city: 'Bengaluru (Indiranagar)', state: 'Karnataka' },
  '560066': { city: 'Bengaluru (Whitefield)', state: 'Karnataka' },
  '560100': { city: 'Bengaluru (Electronic City)', state: 'Karnataka' },
  '400001': { city: 'Mumbai', state: 'Maharashtra' },
  '400050': { city: 'Mumbai (Bandra)', state: 'Maharashtra' },
  '400072': { city: 'Mumbai (Powai)', state: 'Maharashtra' },
  '411001': { city: 'Pune', state: 'Maharashtra' },
  '411057': { city: 'Pune (Hinjewadi)', state: 'Maharashtra' },
  '110001': { city: 'New Delhi', state: 'Delhi' },
  '110016': { city: 'New Delhi (Hauz Khas)', state: 'Delhi' },
  '122001': { city: 'Gurugram', state: 'Haryana' },
  '201301': { city: 'Noida', state: 'Uttar Pradesh' },
  '500001': { city: 'Hyderabad', state: 'Telangana' },
  '500081': { city: 'Hyderabad (Madhapur)', state: 'Telangana' },
  '600001': { city: 'Chennai', state: 'Tamil Nadu' },
  '600042': { city: 'Chennai (Velachery)', state: 'Tamil Nadu' },
  '700001': { city: 'Kolkata', state: 'West Bengal' },
  '380001': { city: 'Ahmedabad', state: 'Gujarat' },
  '302001': { city: 'Jaipur', state: 'Rajasthan' },
  '682001': { city: 'Kochi', state: 'Kerala' },
};

const PREFIX_2_MAP: Record<string, { city: string; state: string }> = {
  '11': { city: 'New Delhi', state: 'Delhi' },
  '12': { city: 'Gurugram', state: 'Haryana' },
  '13': { city: 'Chandigarh / Ambala', state: 'Haryana' },
  '14': { city: 'Ludhiana', state: 'Punjab' },
  '16': { city: 'Chandigarh', state: 'Chandigarh' },
  '20': { city: 'Noida / Ghaziabad', state: 'Uttar Pradesh' },
  '22': { city: 'Lucknow', state: 'Uttar Pradesh' },
  '30': { city: 'Jaipur', state: 'Rajasthan' },
  '38': { city: 'Ahmedabad', state: 'Gujarat' },
  '39': { city: 'Surat', state: 'Gujarat' },
  '40': { city: 'Mumbai', state: 'Maharashtra' },
  '41': { city: 'Pune', state: 'Maharashtra' },
  '44': { city: 'Nagpur', state: 'Maharashtra' },
  '45': { city: 'Indore', state: 'Madhya Pradesh' },
  '50': { city: 'Hyderabad', state: 'Telangana' },
  '51': { city: 'Tirupati / Anantapur', state: 'Andhra Pradesh' },
  '52': { city: 'Vijayawada', state: 'Andhra Pradesh' },
  '53': { city: 'Visakhapatnam', state: 'Andhra Pradesh' },
  '56': { city: 'Bengaluru', state: 'Karnataka' },
  '57': { city: 'Mysuru / Mangaluru', state: 'Karnataka' },
  '60': { city: 'Chennai', state: 'Tamil Nadu' },
  '64': { city: 'Coimbatore', state: 'Tamil Nadu' },
  '68': { city: 'Kochi', state: 'Kerala' },
  '69': { city: 'Thiruvananthapuram', state: 'Kerala' },
  '70': { city: 'Kolkata', state: 'West Bengal' },
  '75': { city: 'Bhubaneswar', state: 'Odisha' },
  '80': { city: 'Patna', state: 'Bihar' },
};

export async function lookupIndianPinCode(pin: string): Promise<PinLookupResult | null> {
  const clean = pin.replace(/\D/g, '');
  if (clean.length !== 6) return null;

  if (EXACT_PIN_MAP[clean]) {
    return { ...EXACT_PIN_MAP[clean], source: 'exact' };
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2200);
    const res = await fetch(`https://api.postalpincode.in/pincode/${clean}`, {
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (res.ok) {
      const json = (await res.json()) as Array<{
        Status: string;
        PostOffice?: Array<{ District: string; State: string }>;
      }>;
      const office = json?.[0]?.PostOffice?.[0];
      if (json?.[0]?.Status === 'Success' && office) {
        return {
          city: office.District,
          state: office.State,
          source: 'api',
        };
      }
    }
  } catch {
    // Fallback offline prefix lookup below
  }

  const p2 = clean.slice(0, 2);
  if (PREFIX_2_MAP[p2]) {
    return { ...PREFIX_2_MAP[p2], source: 'prefix' };
  }

  return null;
}
