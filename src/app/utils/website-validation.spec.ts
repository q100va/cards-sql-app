import { FormControl } from '@angular/forms';
import { changingContactsSchema } from '@shared/schemas/common.schema';
import { websiteControlSchema as homeWebsiteControl } from '@shared/schemas/home.schema';
import { websiteControlSchema as partnerWebsiteControl } from '@shared/schemas/partner.schema';
import { websiteControlSchema as userWebsiteControl } from '@shared/schemas/user.schema';
import { websiteControlSchema as volunteerWebsiteControl } from '@shared/schemas/volunteer.schema';
import { zodValidator } from './zod-validator';

describe('website contact forms', () => {
  const schemas = [homeWebsiteControl, partnerWebsiteControl, userWebsiteControl, volunteerWebsiteControl];

  it('allows editing an imported Punycode website to its Unicode form', () => {
    for (const schema of schemas) {
      const field = new FormControl('https://xn--e1afmkfd.xn--p1ai/', zodValidator(schema));
      expect(field.valid).toBeTrue();
      field.setValue(' https://пример.рф/edited ');
      expect(field.valid).toBeTrue();
      expect(changingContactsSchema.parse({ website: [field.value] }).website).toEqual(['https://пример.рф/edited']);
    }
  });

  it('preserves optional fields and ordinary schemeless and HTTP website behavior', () => {
    for (const schema of schemas) {
      const field = new FormControl<string | null>(null, zodValidator(schema));
      for (const value of [null, ' ', 'example.test', 'http://example.test/path?q=value']) {
        field.setValue(value);
        expect(field.valid).withContext(String(value)).toBeTrue();
      }
    }
  });

  it('rejects malformed domains, other schemes and userinfo without changing the Home error label', () => {
    const field = new FormControl('', zodValidator(homeWebsiteControl));
    for (const value of [
      'https://xn--a.example', 'https://-bad.example', 'https://bad..example', 'https://user@example.test', 'ftp://example.test',
    ]) {
      field.setValue(value);
      expect(field.errors).withContext(value).toEqual({ zodError: 'FORM_VALIDATION.CONTACT.INVALID_URL' });
    }
  });
});
