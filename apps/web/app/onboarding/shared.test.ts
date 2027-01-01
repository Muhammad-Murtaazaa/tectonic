import { describe, expect, it } from 'vitest';
import { businessTypeStepValid, cleanProfile, defaultProfile } from './shared';

// business_name is optional end to end: the JSON schema and Zod already
// allow it absent; these pin the app validation paths to the same rule.
describe('onboarding: nameless profile accepted', () => {
  it('step 1 gates on business type only, never on the name', () => {
    expect(businessTypeStepValid({ business_type: 'retail' })).toBe(true);
    expect(businessTypeStepValid({ business_type: 'retail', business_name: '' })).toBe(true);
    expect(businessTypeStepValid({ business_type: 'retail', business_name: '   ' })).toBe(true);
    expect(businessTypeStepValid({ business_name: 'Rehman Textile Mills' })).toBe(false);
    expect(businessTypeStepValid({})).toBe(false);
  });

  it('cleanProfile omits a missing/blank name instead of inventing one', () => {
    const nameless = cleanProfile({ ...defaultProfile(), business_type: 'retail' });
    expect('business_name' in nameless).toBe(false);
    expect(JSON.stringify(nameless)).not.toContain('My business');

    const blank = cleanProfile({ business_type: 'retail', business_name: '   ' });
    expect('business_name' in blank).toBe(false);

    const absent = cleanProfile({ business_type: 'services' });
    expect('business_name' in absent).toBe(false);
  });

  it('cleanProfile keeps a real name, trimmed', () => {
    const named = cleanProfile({
      business_type: 'manufacturing',
      business_name: '  Rehman Textile Mills  ',
    });
    expect(named.business_name).toBe('Rehman Textile Mills');
  });
});
