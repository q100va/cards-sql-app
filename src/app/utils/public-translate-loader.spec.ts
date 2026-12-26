import { HttpClient, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { PublicTranslateLoader } from './public-translate-loader';

describe('PublicTranslateLoader', () => {
  it('revalidates the public dictionaries when loading either language', () => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    const loader = new PublicTranslateLoader(TestBed.inject(HttpClient));
    const http = TestBed.inject(HttpTestingController);

    for (const lang of ['en', 'ru']) {
      loader.getTranslation(lang).subscribe();
      const request = http.expectOne({ method: 'GET', url: `/i18n/${lang}.json` });
      expect(request.request.headers.get('Cache-Control')).toBe('no-cache');
      request.flush({});
    }
    http.verify();
  });
});
